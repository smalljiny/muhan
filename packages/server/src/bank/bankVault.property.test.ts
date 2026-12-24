import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import fc from 'fast-check'
import type { Db } from 'mongodb'
import type { BankCommand, Character, ObjectInstance, ServerEvent } from 'shared'
import { intInRangeArb } from 'shared/property/arbitraries.testutil'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { MONEY } from '../items/taxonomy.js'
import { expectAllSeen } from '../property/expectAllSeen.testutil.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { createMarkObjectDeleted } from '../save/markObjectDeleted.js'
import { createMarkObjectDirty } from '../save/markObjectDirty.js'
import type { SaveEngine } from '../save/saveEngine.js'
import { FakeClock } from '../util/clock.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterEntry, type LiveCharacterEntry } from '../world/liveCharacterEntry.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../world/liveCharacterRegistry.js'
import { createMarkCharacterDirty } from '../world/markCharacterDirty.js'
import { RBANK } from '../world/roomFlags.js'
import { makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import type { BankHandlerDeps } from '../ws/bankDeps.js'
import { createBankHandler } from '../ws/handlers/bankCommand.js'
import { createBankLane, type BankLane } from './bankLane.js'
import {
  CHAR_ID,
  barrier,
  clearBankCoordinatorCollections,
  initBankCoordinatorRepos,
  rawMarkDirty,
  startBankCoordinatorEngine,
  type BankCoordinatorRepos,
} from './bankGoldCoordinator.testutil.js'
import { resolvePropertySeed } from '../property/resolvePropertySeed.testutil.js'
import { BANK_SLOT_LIMIT, loadBankVault } from './bankVault.js'

/**
 * 은행 물품 보존 property — 실제 MongoDB 단일노드 replica set·실제 저장소·SaveEngine·진입 코어 위에서 은행 명령
 * 핸들러(`item:bank` store·retrieve)를 무작위 명령열로 돌린 뒤 불변식을 단언한다(bank-command-wiring 스펙 §3.11
 * property, `docs/specs/property-testing.md` 규약).
 *
 * 명령: 보관 X·`모두` 보관·받아 X·`모두` 받아·flush tick·재접속(release → hydrate → place). 끝에 크래시 모사
 * 여부를 뽑는다.
 *
 * 1. 모든 물건 id가 (라이브 인벤 ∪ 보관 집합 겹치기 결과) 중 정확히 한 곳에 있다. 어디에도 없는 id는 `모두`
 *    받아가 금화로 바꾼 MONEY 물건뿐이고, 그 값의 합만큼 소지금이 늘었다.
 * 2. 보관 집합 길이 ≤ BANK_SLOT_LIMIT.
 * 3. 재접속 뒤에도 인벤이 같다(보류 스냅샷 겹치기).
 * 4. `shutdown()` 뒤 DB owner 분포가 1과 같다(캐릭터 소유 = 인벤, 계좌 소유 = 보관 집합, 없음 = 금화로 바뀜).
 *    DB 캐릭터 gold = 라이브 gold.
 * 크래시 모사(엔진을 내리지 않고 DB를 바로 읽음)면 금화 이외 물건이 DB에 정확히 한 건씩 있는지만 본다.
 *
 * 비-vacuity: 이번 실행 전체에서 보관 성공·받아 성공(단일·`모두`)·금화 가산·slot 한도 거부가 각각 1회 이상
 * 나왔다. 카운터마다 경로를 확실히 밟는 지정 시나리오(`EXAMPLES`)를 fast-check `examples`로 먼저 실행해 모든
 * seed에서 ≥ 1을 보장한다(무작위 표본 확률에 기대지 않는다). seed는 `resolvePropertySeed()`로 정해
 * `fc.assert`에 넘기고 비-vacuity 실패 메시지에 `<빠진 카운터, …> seed=<n>`으로 남긴다.
 * 재현: `FC_SEED=<n> pnpm --filter server exec vitest run <file>`.
 *
 * 재현성 한계: tick은 flush 발사 뒤 실제 write 완료를 기다리지 않는다(macrotask 1회만 양보). 불변식은
 * write와 다음 명령의 interleaving과 무관해야 한다.
 */

const BANK_ID = '650000000000000000000ba1'
const START_GOLD = 1000
const NAMES = ['장검', '방패', '투구', '반지', '단검', '목걸이'] as const

type Cmd =
  | { readonly kind: 'store'; readonly pick: number }
  | { readonly kind: 'storeAll' }
  | { readonly kind: 'retrieve'; readonly pick: number }
  | { readonly kind: 'retrieveAll' }
  | { readonly kind: 'tick' }
  | { readonly kind: 'reenter' }

/** 심을 물건 하나 — 처음 위치와 MONEY 여부·값. */
interface SeedSpec {
  readonly inVault: boolean
  readonly money: boolean
  readonly value: number
}

const cmdArb: fc.Arbitrary<Cmd> = fc.oneof(
  { arbitrary: intInRangeArb(0, 20).map((pick): Cmd => ({ kind: 'store', pick })), weight: 3 },
  { arbitrary: fc.constant<Cmd>({ kind: 'storeAll' }), weight: 2 },
  { arbitrary: intInRangeArb(0, 20).map((pick): Cmd => ({ kind: 'retrieve', pick })), weight: 3 },
  { arbitrary: fc.constant<Cmd>({ kind: 'retrieveAll' }), weight: 2 },
  { arbitrary: fc.constant<Cmd>({ kind: 'tick' }), weight: 2 },
  { arbitrary: fc.constant<Cmd>({ kind: 'reenter' }), weight: 1 },
)

const seedArb: fc.Arbitrary<SeedSpec> = fc.record({
  inVault: fc.boolean(),
  money: fc.boolean(),
  value: intInRangeArb(1, 500),
})

/** 보관함 채움 정도 — none: 채움 없음, oneLeft: 한 칸 남김, full: 한도까지. */
type VaultFill = 'none' | 'oneLeft' | 'full'

/** 보관 seed 수를 뺀 채움 개수 — 시작 보관 집합 길이가 한도를 넘지 않는다. */
function fillerCount(fill: VaultFill, seeds: readonly SeedSpec[]): number {
  if (fill === 'none') return 0
  const inVault = seeds.filter((spec) => spec.inVault).length
  const target = fill === 'full' ? BANK_SLOT_LIMIT : BANK_SLOT_LIMIT - 1
  return Math.max(0, target - inVault)
}

const scenarioArb = fc.record({
  seeds: fc.array(seedArb, { minLength: 1, maxLength: NAMES.length }),
  // 한도 근처 보관함도 표본에 넣어 slot 거부·`모두` 보관 실패 경로가 나오게 한다. 채움 개수는 보관 seed 수를
  // 빼서 정한다 — 시작 상태가 이미 한도를 넘으면 불변식 2가 명령과 무관하게 깨진다.
  fill: fc.constantFrom<VaultFill>('none', 'none', 'oneLeft', 'full'),
  cmds: fc.array(cmdArb, { minLength: 1, maxLength: 10 }),
  crash: fc.boolean(),
})

type Scenario = typeof scenarioArb extends fc.Arbitrary<infer T> ? T : never

/**
 * 비-vacuity 카운터마다 경로를 확실히 밟는 지정 시나리오 — `fc.assert`의 `examples`로 무작위 표본보다
 * 먼저 실행한다(이슈 #323: 무작위 30회만으로는 카운터가 확률적으로 0이 됐다). 값은 생성기 범위 안이고,
 * `crash: false`로 두어 불변식 1~4 전체를 지난다.
 */
const EXAMPLES: ReadonlyArray<[Scenario]> = [
  // 보관 한도 — storeOk(채움 199인 보관함에 장검 보관 → 200), vaultFull(두 번째 `store 0`은 남은 미착용
  // 소지품 방패를 지목해 단일 보관 한도 문구 `보관함 안에 더이상…`을 받는다).
  [
    {
      seeds: [
        { inVault: false, money: false, value: 1 },
        { inVault: false, money: false, value: 1 },
      ],
      fill: 'oneLeft',
      cmds: [
        { kind: 'store', pick: 0 },
        { kind: 'store', pick: 0 },
      ],
      crash: false,
    },
  ],
  // 받아 — retrieveOk(`retrieve 0` → 보관된 장검), retrieveAllOk(`모두` 받아), goldAdded(보관된 MONEY
  // 100냥이 `모두` 받아에서 금화로 바뀐다).
  [
    {
      seeds: [
        { inVault: true, money: false, value: 1 },
        { inVault: true, money: true, value: 100 },
      ],
      fill: 'none',
      cmds: [{ kind: 'retrieve', pick: 0 }, { kind: 'retrieveAll' }],
      crash: false,
    },
  ],
]

/** 한 번의 `fc.assert` 전체에서 센 관측 카운터 — 비-vacuity 단언용. */
// interface에는 색인 서명이 없어 `expectAllSeen`의 Record 인자로 넘길 수 없으므로 type으로 둔다.
type Stats = {
  storeOk: number
  retrieveOk: number
  retrieveAllOk: number
  goldAdded: number
  vaultFull: number
}

/** 심은 물건 — 모델이 아는 것은 id와 MONEY 값뿐이다. */
interface Seeded {
  readonly id: string
  readonly money: number | undefined
}

describe('은행 물품 보존 property (real replset)', () => {
  let harness: MongoTestDb
  let db: Db
  let repos: BankCoordinatorRepos

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_bank_vault_property_test')
    db = harness.db
    repos = await initBankCoordinatorRepos(harness)
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  interface Run {
    readonly clock: FakeClock
    readonly engine: SaveEngine
    readonly registry: LiveCharacterRegistry
    readonly entry: LiveCharacterEntry
    readonly lane: BankLane
    readonly deps: BankHandlerDeps
    readonly handler: ReturnType<typeof createBankHandler>
    readonly sent: ServerEvent[]
    readonly errors: unknown[]
  }

  function makeRun(): Run {
    const clock = new FakeClock()
    const engine = startBankCoordinatorEngine(repos, clock)
    const registry = createLiveCharacterRegistry()
    const room = makeRoom({ flags: roomFlags(RBANK) })
    const errors: unknown[] = []
    const logger = {
      warn: vi.fn(),
      error: vi.fn((context: unknown) => {
        errors.push(context)
      }),
    }
    const entry = createLiveCharacterEntry({
      characterRepo: repos.charRepo,
      liveRegistry: registry,
      resolveRoom: () => room,
      onRoomEntered: () => undefined,
      onRoomLeft: () => undefined,
      broadcastJoin: () => undefined,
      broadcastLeave: () => undefined,
      peekPendingCharacter: (id) => engine.peekPending('characters', id),
      peekPendingObjects: () => engine.peekPendingObjects(),
      whenUnfenced: (id) => engine.whenUnfenced('characters', id),
      now: () => 0,
      shiftTimers: (character) => character,
      logger,
    })
    const lane = createBankLane({ onTaskError: (err) => errors.push(err) })
    const raw = rawMarkDirty(engine)
    const sent: ServerEvent[] = []
    const unused = (): never => {
      throw new Error('금화 조정기는 이 property에서 쓰지 않는다')
    }
    const deps: BankHandlerDeps = {
      liveRegistry: registry,
      resolveRoom: () => room,
      sendToCharacter: (_id, event) => {
        sent.push(event)
      },
      sendToRoom: () => undefined,
      resolveCharacterName: () => '보존왕',
      resolveActorFlags: () => '',
      logger,
      now: () => 0,
      markCharacterDirty: createMarkCharacterDirty(raw),
      markObjectDirty: createMarkObjectDirty(raw),
      markObjectDeleted: createMarkObjectDeleted((c, id, s) => {
        engine.markDirtyRelocating(c, id, s)
      }),
      bankAccounts: repos.bankRepo,
      newBankAccountId: () => BANK_ID,
      findObjectsByOwner: (owner) => repos.objectRepo.findByOwner(owner),
      peekPendingObjects: () => engine.peekPendingObjects(),
      coordinator: { deposit: unused, withdraw: unused },
      lane,
    }
    return {
      clock,
      engine,
      registry,
      entry,
      lane,
      deps,
      handler: createBankHandler(deps),
      sent,
      errors,
    }
  }

  /** 물건·계좌·캐릭터를 DB에 심는다. 보관 물건은 계좌 소유, 나머지는 캐릭터 소유다. */
  async function seedWorld(seeds: readonly SeedSpec[], fillers: number): Promise<Seeded[]> {
    const objects: ObjectInstance[] = seeds.map((spec, i) => {
      const owner = spec.inVault
        ? ({ type: 'bank', id: BANK_ID } as const)
        : ({ type: 'character', id: CHAR_ID } as const)
      const name = NAMES[i] ?? `물건${String(i)}`
      return makeObjectInstance({
        _id: `p-${String(i)}`,
        owner,
        ...(spec.money
          ? { name: `${String(spec.value)}냥`, keys: [name], type: MONEY, value: spec.value }
          : { name, keys: [name] }),
        weight: 1,
      })
    })
    const filled = Array.from({ length: fillers }, (_, i) =>
      makeObjectInstance({
        _id: `f-${String(i).padStart(3, '0')}`,
        owner: { type: 'bank', id: BANK_ID },
        name: '돌멩이',
        keys: ['돌멩이'],
        weight: 0,
      }),
    )
    await Promise.all([
      db
        .collection<Character>('characters')
        .insertOne(makeCharacter({ _id: CHAR_ID, gold: START_GOLD })),
      db.collection('bankAccounts').insertOne({
        _id: BANK_ID as never,
        owner: CHAR_ID,
        gold: 0,
        schemaVersion: 1,
      }),
      ...[...objects, ...filled].map((o) => repos.objectRepo.insert(o)),
    ])
    return [
      ...objects.map((o) => ({ id: o._id, money: o.type === MONEY ? o.value : undefined })),
      ...filled.map((o) => ({ id: o._id, money: undefined })),
    ]
  }

  async function enter(run: Run): Promise<void> {
    run.entry.place(await run.entry.hydrate(CHAR_ID))
  }

  /** 레인이 빌 때까지 기다린다(비동기 단계는 실제 DB 조회라 macrotask 여러 번이 걸린다). */
  async function waitLaneIdle(run: Run): Promise<void> {
    while (!run.lane.isIdle(CHAR_ID)) await new Promise((resolve) => setTimeout(resolve, 1))
  }

  /** 명령 하나 — 동기 거부는 반환값, 통과하면 레인이 빌 때까지 기다린다. */
  async function runBank(run: Run, command: BankCommand, stats: Stats): Promise<void> {
    const from = run.sent.length
    const result = run.handler(command, { accountId: 'acc', characterId: CHAR_ID })
    if (result !== undefined) return
    await waitLaneIdle(run)
    for (const event of run.sent.slice(from)) {
      if (event.type === 'bank:result' && event.action === 'store') stats.storeOk++
      if (event.type === 'bank:result' && event.action === 'retrieve') {
        if (command.action === 'retrieve' && command.all === true) stats.retrieveAllOk++
        else stats.retrieveOk++
        if (event.goldNow !== undefined) stats.goldAdded++
      }
      if (event.type === 'error' && event.message.startsWith('보관함 안에 더이상'))
        stats.vaultFull++
    }
  }

  /** 지목 이름 — 보관은 지금 미착용 소지품에서, 받아는 심은 이름 목록에서 고른다. */
  function storeTarget(run: Run, pick: number): string {
    const keys = (run.registry.get(CHAR_ID)?.inventory ?? []).map((o) => o.keys[0] ?? o.name)
    return keys[pick % Math.max(keys.length, 1)] ?? NAMES[0]
  }

  async function runCmd(run: Run, cmd: Cmd, seedCount: number, stats: Stats): Promise<void> {
    const id = 'p'
    switch (cmd.kind) {
      case 'store':
        await runBank(
          run,
          { type: 'item:bank', action: 'store', target: storeTarget(run, cmd.pick), id },
          stats,
        )
        return
      case 'storeAll':
        await runBank(run, { type: 'item:bank', action: 'store', all: true, id }, stats)
        return
      case 'retrieve': {
        const target = NAMES[cmd.pick % seedCount] ?? NAMES[0]
        await runBank(run, { type: 'item:bank', action: 'retrieve', target, id }, stats)
        return
      }
      case 'retrieveAll':
        await runBank(run, { type: 'item:bank', action: 'retrieve', all: true, id }, stats)
        return
      case 'tick':
        run.clock.tick()
        await barrier()
        return
      case 'reenter':
        await reenter(run)
        return
    }
  }

  /** 세션 release 모사(종료 마킹 → release) 뒤 다시 hydrate·place한다. */
  async function reenter(run: Run): Promise<void> {
    const live = run.registry.get(CHAR_ID)
    if (live !== undefined) {
      run.deps.markCharacterDirty(CHAR_ID, live.character)
      run.entry.release(CHAR_ID)
    }
    await enter(run)
  }

  /** 불변식 1 — 정확히 한 곳, 사라진 것은 MONEY뿐이고 그 합만큼 소지금이 늘었다. */
  function assertExactlyOnce(
    seeded: readonly Seeded[],
    inventory: ReadonlySet<string>,
    vault: ReadonlySet<string>,
    gold: number,
  ): ReadonlySet<string> {
    const gone = new Set<string>()
    let converted = 0
    for (const { id, money } of seeded) {
      const places = Number(inventory.has(id)) + Number(vault.has(id))
      if (places === 1) continue
      expect(places, `${id}가 인벤과 보관 집합 둘 다에 있다`).toBe(0)
      expect(money, `금화가 아닌 ${id}가 사라졌다`).toBeDefined()
      converted += money ?? 0
      gone.add(id)
    }
    expect(gold).toBe(START_GOLD + converted)
    // 심지 않은 id가 생기지 않았다(복제 없음).
    const known = new Set(seeded.map((s) => s.id))
    for (const id of [...inventory, ...vault]) expect(known.has(id)).toBe(true)
    return gone
  }

  async function dbOwners(): Promise<Map<string, ObjectInstance['owner']>> {
    const docs = await db.collection<ObjectInstance>('objects').find({}).toArray()
    return new Map(docs.map((doc) => [doc._id, doc.owner]))
  }

  it('무작위 명령열 뒤 물건이 정확히 한 곳에 있고, 보관 집합 ≤ 200, 재접속·shutdown 뒤 분포가 같다', async () => {
    const stats: Stats = { storeOk: 0, retrieveOk: 0, retrieveAllOk: 0, goldAdded: 0, vaultFull: 0 }
    const seed = resolvePropertySeed()
    await fc.assert(
      fc.asyncProperty(scenarioArb, async ({ seeds, fill, cmds, crash }) => {
        await clearBankCoordinatorCollections(db)
        const run = makeRun()
        let shutDown = false
        try {
          const seeded = await seedWorld(seeds, fillerCount(fill, seeds))
          await enter(run)
          for (const cmd of cmds) await runCmd(run, cmd, seeds.length, stats)
          expect(run.errors).toEqual([])

          if (crash) {
            // 크래시 모사 — 엔진을 내리지 않고 DB를 바로 읽는다. 금화 이외 물건은 정확히 한 건씩 남아 있다.
            const owners = await dbOwners()
            for (const { id, money } of seeded) {
              if (money === undefined) expect(owners.has(id), `${id}가 DB에 없다`).toBe(true)
            }
            return
          }

          const live = run.registry.get(CHAR_ID)
          if (live === undefined) throw new Error('라이브가 없다')
          const vault = await loadBankVault(run.deps, CHAR_ID)
          const inventory = new Set(live.inventory.map((o) => o._id))
          const vaultIds = new Set(vault.items.map((o) => o._id))
          const gone = assertExactlyOnce(seeded, inventory, vaultIds, live.character.gold)
          // 불변식 2 — 보관 집합 길이.
          expect(vault.items.length).toBeLessThanOrEqual(BANK_SLOT_LIMIT)

          // 불변식 3 — 재접속 뒤에도 인벤이 같다.
          await reenter(run)
          const again = run.registry.get(CHAR_ID)
          expect(new Set(again?.inventory.map((o) => o._id))).toEqual(inventory)
          expect(again?.character.gold).toBe(live.character.gold)

          // 불변식 4 — shutdown 뒤 DB owner 분포가 같다.
          run.deps.markCharacterDirty(CHAR_ID, live.character)
          run.entry.release(CHAR_ID)
          shutDown = true
          await run.engine.shutdown()
          const owners = await dbOwners()
          for (const { id } of seeded) {
            const owner = owners.get(id)
            if (inventory.has(id)) expect(owner).toEqual({ type: 'character', id: CHAR_ID })
            else if (vaultIds.has(id)) expect(owner).toEqual({ type: 'bank', id: BANK_ID })
            else expect(gone.has(id) && owner === undefined).toBe(true)
          }
          const char = await db.collection<Character>('characters').findOne({ _id: CHAR_ID })
          expect(char?.gold).toBe(live.character.gold)
        } finally {
          await waitLaneIdle(run)
          if (!shutDown) await run.engine.shutdown().catch(() => undefined)
        }
      }),
      // examples는 numRuns 안에서 먼저 소비 — 무작위 30회 유지(docs/specs/property-testing.md "CI 비-vacuity 카운터").
      { numRuns: 30 + EXAMPLES.length, seed, examples: [...EXAMPLES] },
    )

    // 비-vacuity — 보관·받아(단일·모두) 성공, 금화 가산, slot 한도 거부가 이번 실행에서 실제로 나왔다.
    // 메시지에 빠진 카운터 이름 전부와 seed를 남겨 `FC_SEED`로 재현할 수 있게 한다.
    expectAllSeen(stats, seed)
  }, 180_000)
})
