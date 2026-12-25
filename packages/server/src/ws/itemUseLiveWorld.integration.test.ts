import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `castLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import {
  SPELL_NO,
  objectSchema,
  serverEventSchema,
  type Character,
  type ClientCommand,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  START_TICK,
  expectAllSentWireValid,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { CLERIC } from '../combat/constants.js'
import { spellFailChance } from '../magic/spellFail.js'
import { toCaster } from '../magic/caster.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { SCROLL, WAND } from '../items/taxonomy.js'
import { castWaitMessage } from './castGates.js'
import { CAST_OK, castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createConnectionContext, type ConnectionContext } from './connection.js'
import { ZAP_COOLDOWN_SECONDS } from './handlers/itemUseZap.js'
import { assembleRoomChannelPort } from './liveWorldWiring.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createSessionRegistry } from './sessionRegistry.js'

/**
 * 아이템 사용 명령 라이브 통합 테스트(#205) — 명령 deps를 plugin과 같은 `buildGameCommandDeps`(시전·아이템 명령·
 * 이동 deps를 합친 `itemUse` 묶음 포함)로, 방 채널을 plugin과 같은 `assembleRoomChannelPort`로 라우터 레지스트리에
 * 연결해(`equipLiveWorld.integration.test.ts`의 `buildWorld` 선례) zap·읽어·사용이 라이브 소지품·저장 마킹·전투
 * 레지스트리·읽기 대기 저장소에 반영되는지 관통한다.
 *
 * 공통 전제(굴림 계산 근거): 시전자 A는 CLERIC(3) level 7, 주문을 하나도 모른다(아이템 경로는 습득·마나 게이트가
 * 없다). 시드 능력치 int 10 → 지능 보너스 0. CLERIC 명령 단계 spell_fail chance = 75 → 굴림 1(CAST_OK)은 성공.
 * 담긴 주문은 회복(SVIGOR) — 자기 대상이라 대상 지목이 없고, 내부 spell_fail은 failClasses []라 굴리지 않는다.
 *
 * 굴림 예산(아이템 효과 1회): 명령 단계 spell_fail `rng(1,100)` 1 + 회복 기본 `rng(1,6)` 1. 회복의 클래스 항은
 * CAST(how==CAST)에만 있어 아이템 경로에서는 굴리지 않는다. 읽어·zap·사용(막대 위임)이 모두 같은 예산이다.
 */

const A = 'char-a'
const B = 'char-b'
const A_NAME = '갑돌'
const B_NAME = '을순'
const WAND_ID = 'wand-a'
const WAND_NAME = '회복막대'
const SCROLL_ID = 'scroll-a'
const SCROLL_NAME = '회복비서'
/** 회복 기본 굴림 `rng(1,6)`. */
const VIGOR_BASE_ROLL = 1
/** 아이템 효과 1회의 굴림 큐 — 명령 단계 spell_fail 통과 → 회복 기본 굴림. */
const ITEM_VIGOR_ROLLS = [CAST_OK, VIGOR_BASE_ROLL]
const ITEM_VIGOR_CONSUMED = [
  [1, 100, CAST_OK],
  [1, 6, VIGOR_BASE_ROLL],
]

/** 막대 — 회복(SVIGOR) 충전 2. 스키마를 통과한 소유 문서. */
const vigorWand = objectSchema.parse(
  makeObjectInstance({
    _id: WAND_ID,
    owner: { type: 'character', id: A },
    name: WAND_NAME,
    keys: [WAND_NAME, '막대'],
    type: WAND,
    shotscur: 2,
    shotsmax: 2,
    magicpower: SPELL_NO.SVIGOR + 1,
  }),
)

/** 두루마리 — 회복(SVIGOR), 습득 레벨(ndice) 1. */
const vigorScroll = objectSchema.parse(
  makeObjectInstance({
    _id: SCROLL_ID,
    owner: { type: 'character', id: A },
    name: SCROLL_NAME,
    keys: [SCROLL_NAME, '비서'],
    type: SCROLL,
    ndice: 1,
    shotscur: 0,
    shotsmax: 0,
    magicpower: SPELL_NO.SVIGOR + 1,
  }),
)

interface World {
  readonly h: LiveWorldHarness
  run(actorId: string, command: ClientCommand): readonly ServerEvent[]
}

const harness = useTrackedHarness()

/** A(CLERIC, 소지품 지정)와 관찰자 B를 입장·세션 등록하고 plugin과 같은 조립으로 레지스트리를 만든다. */
async function buildWorld(inventory: readonly ObjectInstance[]): Promise<World> {
  const seeds: Character[] = [
    player(A, A_NAME, ARENA, {
      class: CLERIC,
      spells: knownSpells(),
      hpCurrent: 10,
      lastSeenTick: START_TICK,
    }),
    player(B, B_NAME, ARENA, { lastSeenTick: START_TICK }),
  ]
  const h = harness({ seeds, inventories: { [A]: inventory } })
  const sessionRegistry = createSessionRegistry()
  const socketByCtx = new Map<ConnectionContext, string>()
  for (const seed of seeds) {
    await h.enter(seed._id)
    const ctx = createConnectionContext()
    sessionRegistry.register(seed._id, `acct-${seed._id}`, ctx, () => {})
    socketByCtx.set(ctx, seed._id)
  }
  const channelPort = assembleRoomChannelPort<string>({
    resolveRoom: h.wiring.resolveRoom,
    resolveRoomById: h.wiring.resolveRoomById,
    registry: sessionRegistry,
    resolveSocket: (connection) => socketByCtx.get(connection),
    safeSend: (socket, event) => {
      h.send(socket, event)
      return true
    },
    resolveActorFlags: h.wiring.getDeps.resolveActorFlags,
    logger: { error: vi.fn() },
  })
  const registry = createCommandRegistry(
    channelPort,
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  h.clearSent()
  h.markDirty.mockClear()
  h.markDirtyRelocating.mockClear()
  return {
    h,
    run(actorId, command) {
      const result = dispatch(
        registry,
        command,
        { accountId: `acct-${actorId}`, characterId: actorId },
        createPermissivePermissionAdapter(),
      )
      expect(result.outcome).toBe('handled')
      for (const event of result.events) {
        expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
      }
      return result.events
    },
  }
}

/** 공통 굴림 전제 — CLERIC 명령 단계 spell_fail 통과. */
function expectSpellFailPasses(h: LiveWorldHarness): void {
  const s = h.state(A)
  expect(s.class).toBe(CLERIC)
  expect(s.level).toBe(7)
  expect(spellFailChance(CLERIC, s.level, toCaster(s).intBonus)).toBe(75)
}

/** 라이브 소지품 문서(없으면 undefined). */
function ownedById(h: LiveWorldHarness, objectId: string): ObjectInstance | undefined {
  return h.liveRegistry.get(A)?.inventory.find((doc) => doc._id === objectId)
}

/** objects 라우트 일반 마킹(`markDirty`) 스냅샷 목록. */
function objectMarks(h: LiveWorldHarness): ReadonlyArray<readonly [string, unknown]> {
  return h.markDirty.mock.calls.flatMap(([collection, id, snapshot]) =>
    collection === 'objects' ? [[id, snapshot] as const] : [],
  )
}

function typesOf(events: readonly ServerEvent[]): string[] {
  return events.map((e) => e.type)
}

describe('아이템 사용 명령 — 프로덕션 조립 경로', () => {
  it('(a) zap은 충전 1을 쓰고 objects를 마킹하며, CAST와 대기를 공유해 직후 CAST가 대기로 거부된다', async () => {
    const { h, run } = await buildWorld([vigorWand])
    expectSpellFailPasses(h)
    const now = h.now()

    combatRngScript.load(ITEM_VIGOR_ROLLS)
    const events = run(A, { type: 'item:zap', objectId: WAND_ID, id: 'z1' })
    expect(combatRngScript.consumed()).toEqual(ITEM_VIGOR_CONSUMED)

    expect(typesOf(events)).toEqual(['magic:cast', 'character:stats', 'inventory:updated'])
    expect(only(events, 'magic:cast')).toMatchObject({
      outcome: 'restored',
      spellName: nameOf(SPELL_NO.SVIGOR),
      delivery: 'wand',
    })
    expect(ownedById(h, WAND_ID)?.shotscur).toBe(1)
    expect(objectMarks(h)).toEqual([[WAND_ID, expect.objectContaining({ shotscur: 1 })]])
    expect(h.state(A).nextCastAt).toBe(now + ZAP_COOLDOWN_SECONDS)

    // 같은 시각의 CAST — 게이트 ⑤(대기)가 습득·마나 게이트보다 먼저 거부한다(magic1.c LT_SPELL 공유).
    combatRngScript.load([])
    const castEvents = run(A, castCommand(nameOf(SPELL_NO.SVIGOR)))
    expect(castEvents).toEqual([
      expect.objectContaining({
        type: 'error',
        code: 'rule_rejected',
        message: castWaitMessage(now, now + ZAP_COOLDOWN_SECONDS),
      }),
    ])
    expect(combatRngScript.consumed()).toEqual([])
    expectAllSentWireValid(h)
  })

  it('(b) 읽어는 두루마리를 파괴해 툼스톤을 마킹하고 읽기 대기를 기록한다', async () => {
    const { h, run } = await buildWorld([vigorScroll])
    expectSpellFailPasses(h)
    const now = h.now()
    expect(h.wiring.readCooldowns.remaining(A, now)).toBe(0)

    combatRngScript.load(ITEM_VIGOR_ROLLS)
    const events = run(A, { type: 'item:read', objectId: SCROLL_ID, id: 'r1' })
    expect(combatRngScript.consumed()).toEqual(ITEM_VIGOR_CONSUMED)

    expect(typesOf(events)).toContain('inventory:removed')
    expect(only(events, 'magic:cast')).toMatchObject({ outcome: 'restored', delivery: 'scroll' })
    expect(only(events, 'inventory:removed').ids).toEqual([SCROLL_ID])
    expect(ownedById(h, SCROLL_ID)).toBeUndefined()
    expect(h.markDirtyRelocating.mock.calls).toEqual([
      ['objects', SCROLL_ID, { _id: SCROLL_ID, deleted: true }],
    ])
    expect(h.wiring.readCooldowns.remaining(A, now)).toBeGreaterThan(0)
    expectAllSentWireValid(h)
  })

  it('(c) 사용은 막대를 zap으로 넘긴다 — 같은 충전 소모·대기 기록', async () => {
    const { h, run } = await buildWorld([vigorWand])
    expectSpellFailPasses(h)
    const now = h.now()

    combatRngScript.load(ITEM_VIGOR_ROLLS)
    const events = run(A, { type: 'item:use', objectId: WAND_ID, id: 'u1' })
    expect(combatRngScript.consumed()).toEqual(ITEM_VIGOR_CONSUMED)

    expect(typesOf(events)).toEqual(['magic:cast', 'character:stats', 'inventory:updated'])
    expect(only(events, 'magic:cast')).toMatchObject({ outcome: 'restored', delivery: 'wand' })
    expect(ownedById(h, WAND_ID)?.shotscur).toBe(1)
    expect(objectMarks(h)).toEqual([[WAND_ID, expect.objectContaining({ shotscur: 1 })]])
    expect(h.state(A).nextCastAt).toBe(now + ZAP_COOLDOWN_SECONDS)
    expectAllSentWireValid(h)
  })

  it('(d) 미등록 시전자가 zap하면 등록된 전투상태를 세션 종결(entry.release)이 지운다', async () => {
    const { h, run } = await buildWorld([vigorWand])
    // 진입은 전투를 시작하지 않는다 — zap이 대기를 쓰려고 처음 등록한다.
    h.wiring.combatRegistry.remove(A)
    expect(h.wiring.combatRegistry.get(A)).toBeUndefined()

    combatRngScript.load(ITEM_VIGOR_ROLLS)
    run(A, { type: 'item:zap', objectId: WAND_ID, id: 'z1' })
    expect(combatRngScript.remaining()).toBe(0)
    expect(h.wiring.combatRegistry.get(A)?.nextCastAt).toBe(h.now() + ZAP_COOLDOWN_SECONDS)

    h.wiring.liveWorldBinding.entry.release(A)

    expect(h.wiring.combatRegistry.get(A)).toBeUndefined()
    expect(h.liveRegistry.get(A)).toBeUndefined()
  })
})
