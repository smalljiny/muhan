import { afterEach, describe, it, expect, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  mobBuyPrice,
  serverEventSchema,
  type ClientCommand,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { EmbeddedCreatureSource } from '../world/creatureFactory.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { buildSpawnTemplateIndex } from '../world/spawn.js'
import { createWorldRuntime } from '../world/worldRuntime.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { MPURIT, OPERM2, OTEMPP } from '../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { makeObjectTemplate, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { MERCHANT_MESSAGES } from './merchantGates.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 몬스터 상점 명령 라이브 월드 통합 테스트 — 실제 조립을 소켓 없이 관통한다: 임시 `rooms.json`(방에 박힌 몬스터의
 * `carry`) → `loadWorldGraph` → `createWorldRuntime` 입장 훅 → `createLiveWorldWiring`(묶음 `objectTemplates`) →
 * plugin과 같은 `buildGameCommandDeps` → 라우터 레지스트리(`shopLiveWorld.integration.test.ts` 선례).
 *
 * 합성 방(SHOP)에 MPURIT 몬스터 '문주'(carry: 단검·해석 실패 999·회복약)와 MPURIT가 아닌 '문지기'를 둔다.
 * 손님 A가 선택 → 구입(성공) → 금화 부족 거부를 하고, 구경꾼 B가 같은 방에서 `merchant:observed`를 받는다.
 * 영속은 묶음의 원시 seam(`markDirty`·`markDirtyRelocating`) 기록으로 확인한다.
 */

const SHOP = 700
const A = 'char-merchant-a'
const B = 'char-merchant-b'
const A_NAME = '손님'
const B_NAME = '구경꾼'
const NOW = 500

const DAGGER_OBJNUM = 10
const POTION_OBJNUM = 20
const MISSING_OBJNUM = 999
const POTION_VALUE = 100
const POTION_FLAGS = flagsHex(OPERM2, OTEMPP)
/** 회복약 한 개는 사고 두 번째는 못 사는 금화. */
const START_GOLD = 150

const TEMPLATES = makeTemplateIndex([
  makeObjectTemplate({ objnum: DAGGER_OBJNUM, name: '단검', keys: ['단검'], value: 5, weight: 1 }),
  makeObjectTemplate({
    objnum: POTION_OBJNUM,
    name: '회복약',
    keys: ['회복약', '약'],
    value: POTION_VALUE,
    weight: 1,
    flags: POTION_FLAGS,
  }),
])

// ── 디스크 산출물 픽스처 ─────────────────────────────────────────────────────────────────────

type RawMonster = EmbeddedCreatureSource & { rom_num: number }

function rawMonster(name: string, overrides: Partial<RawMonster> = {}): RawMonster {
  return {
    name,
    level: 2,
    hpmax: 8,
    mpmax: 0,
    dexterity: 10,
    gold: 0,
    special: 0,
    armor: 0,
    thaco: 20,
    ndice: 1,
    sdice: 4,
    pdice: 0,
    flags: NO_FLAGS,
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 10,
    piety: 10,
    experience: 5,
    alignment: 0,
    keys: [],
    inventory: [],
    rom_num: SHOP,
    ...overrides,
  }
}

const ROOMS = [
  {
    id: SHOP,
    name: '잡화점',
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    exits: [],
    items: [],
    monsters: [
      rawMonster('문주', {
        keys: ['문주'],
        flags: flagsHex(MPURIT),
        carry: [DAGGER_OBJNUM, MISSING_OBJNUM, POTION_OBJNUM, 0, 0, 0, 0, 0, 0, 0],
      }),
      rawMonster('문지기', { keys: ['문지기'], carry: [DAGGER_OBJNUM, 0, 0, 0, 0, 0, 0, 0, 0, 0] }),
    ],
    perm_mon: [],
    random: [],
    traffic: 0,
    short_desc: '잡화점',
    long_desc: '잡화점이다.',
  },
]

// ── 조립 ─────────────────────────────────────────────────────────────────────────────────────

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  vi.clearAllMocks()
})

function loadGraph(): Map<number, RoomNode> {
  const dir = mkdtempSync(join(tmpdir(), 'muhan-merchant-'))
  tempDirs.push(dir)
  writeFileSync(join(dir, 'rooms.json'), JSON.stringify(ROOMS))
  return loadWorldGraph(dir)
}

interface MerchantWorld {
  readonly graph: Map<number, RoomNode>
  readonly markDirty: ReturnType<typeof vi.fn<LiveWorldWiringBundle['markDirty']>>
  readonly markDirtyRelocating: ReturnType<
    typeof vi.fn<LiveWorldWiringBundle['markDirtyRelocating']>
  >
  run(characterId: string, command: ClientCommand): readonly ServerEvent[]
  inventory(characterId: string): readonly ObjectInstance[]
  gold(characterId: string): number
  observedBy(characterId: string): ServerEvent[]
  clearCalls(): void
}

async function buildWorld(): Promise<MerchantWorld> {
  const graph = loadGraph()
  const now = (): number => NOW
  const worldRuntime = createWorldRuntime(graph, {
    now,
    templates: buildSpawnTemplateIndex([]),
    events: [],
  })
  const characters = new Map([
    [A, makeCharacter({ _id: A, name: A_NAME, currentRoom: SHOP, gold: START_GOLD })],
    [B, makeCharacter({ _id: B, name: B_NAME, currentRoom: SHOP, gold: 0 })],
  ])
  const markDirty = vi.fn<LiveWorldWiringBundle['markDirty']>()
  const markDirtyRelocating = vi.fn<LiveWorldWiringBundle['markDirtyRelocating']>()
  const sendToCharacter = vi.fn<(id: string, event: ServerEvent) => void>()
  const liveRegistry = createLiveCharacterRegistry()
  const bundle: LiveWorldWiringBundle = {
    worldGraph: graph,
    liveRegistry,
    characterRepo: {
      findById: (id) => Promise.resolve(characters.get(id) ?? null),
      hydrateInventory: () => Promise.resolve([]),
    },
    spawnTemplates: worldRuntime.templates,
    alloc: worldRuntime.alloc,
    objectTemplates: TEMPLATES,
    markDirty,
    markDirtyRelocating,
    peekPending: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now,
    onRoomEntered: worldRuntime.onRoomEntered,
    onRoomLeft: worldRuntime.onRoomLeft,
    logger: { warn: vi.fn(), error: vi.fn() },
  }
  const wiring = createLiveWorldWiring(bundle, { sendToCharacter })
  for (const id of [A, B]) {
    wiring.liveWorldBinding.entry.place(await wiring.liveWorldBinding.entry.hydrate(id))
  }
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(wiring, wiring.liveWorldBinding),
  )
  const live = (id: string) => {
    const entry = liveRegistry.get(id)
    if (entry === undefined) throw new Error(`${id} 라이브 엔트리가 없다`)
    return entry
  }
  const world: MerchantWorld = {
    graph,
    markDirty,
    markDirtyRelocating,
    run(characterId, command) {
      const result = dispatch(
        registry,
        command,
        { accountId: `acct-${characterId}`, characterId },
        createPermissivePermissionAdapter(),
      )
      expect(result.outcome).toBe('handled')
      for (const event of result.events) {
        expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
      }
      return result.events
    },
    inventory: (id) => live(id).inventory,
    gold: (id) => live(id).character.gold,
    observedBy: (id) =>
      sendToCharacter.mock.calls
        .filter(([to, event]) => to === id && event.type === 'merchant:observed')
        .map(([, event]) => event),
    clearCalls() {
      markDirty.mockClear()
      markDirtyRelocating.mockClear()
      sendToCharacter.mockClear()
    },
  }
  world.clearCalls()
  return world
}

function merchantCommand(action: 'list' | 'buy', merchant: string, target?: string): ClientCommand {
  return {
    type: 'item:merchant',
    action,
    merchant,
    ...(target === undefined ? {} : { target }),
    id: `merchant-${action}`,
  }
}

function rejected(message: string, action: 'list' | 'buy'): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId: `merchant-${action}` }
}

// ── 시나리오 ─────────────────────────────────────────────────────────────────────────────────

describe('몬스터 상점 명령 라이브 월드 — 선택 → 구입 → 금화 부족', () => {
  it('방에 박힌 몬스터의 carry를 템플릿 인덱스로 해석해 팔고, 마킹 seam·관찰 통지에 기록한다', async () => {
    const world = await buildWorld()
    expect(world.graph.get(SHOP)?.creatures[0]?.carry).toEqual([
      DAGGER_OBJNUM,
      MISSING_OBJNUM,
      POTION_OBJNUM,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    ])

    // 선택 — 슬롯 순서, 해석 실패 칸 null, 가격 max(10, value). 상태·마킹·관찰 통지가 없다.
    expect(world.run(A, merchantCommand('list', '문주'))).toEqual([
      {
        type: 'merchant:list',
        merchant: '문주',
        items: [{ name: '단검', price: 10 }, null, { name: '회복약', price: POTION_VALUE }],
      },
    ])
    expect(world.markDirty).not.toHaveBeenCalled()
    expect(world.observedBy(B)).toEqual([])

    // 구입 — 새 소유 문서 upsert 마킹 → 캐릭터 금화 차감 마킹(꼬리 이동 seam), 같은 방 B가 관찰한다.
    const bought = world.run(A, merchantCommand('buy', '문주', '회복약'))
    expect(bought.map((e) => e.type)).toEqual([
      'inventory:added',
      'character:stats',
      'merchant:result',
    ])
    expect(bought.at(-1)).toEqual({
      type: 'merchant:result',
      merchant: '문주',
      item: '회복약',
      amount: mobBuyPrice(POTION_VALUE),
    })
    const potion = world.inventory(A).find((o) => o.name === '회복약')
    if (potion === undefined) throw new Error('산 회복약이 소지품에 없다')
    // 원본 구입은 플래그를 바꾸지 않는다(D7) — 방 상점 buyTransition이면 OPERM2·OTEMPP가 꺼진다.
    expect(potion.flags).toBe(POTION_FLAGS)
    const goldAfter = START_GOLD - mobBuyPrice(POTION_VALUE)
    expect(world.gold(A)).toBe(goldAfter)
    expect(world.markDirty.mock.calls.map(([collection, id]) => [collection, id])).toEqual([
      ['objects', potion._id],
    ])
    expect(world.markDirty).toHaveBeenCalledWith(
      'objects',
      potion._id,
      expect.objectContaining({ name: '회복약', owner: { type: 'character', id: A } }),
    )
    expect(world.markDirtyRelocating.mock.calls).toEqual([
      ['characters', A, expect.objectContaining({ gold: goldAfter })],
    ])
    // 더하는 쪽(새 문서) 먼저 — 금화가 빠지는 캐릭터 마킹이 뒤다(D8).
    expect(world.markDirty.mock.invocationCallOrder[0]).toBeLessThan(
      world.markDirtyRelocating.mock.invocationCallOrder[0] ?? Number.NEGATIVE_INFINITY,
    )
    expect(world.observedBy(B)).toEqual([
      {
        type: 'merchant:observed',
        actor: { characterId: A, name: A_NAME },
        merchant: '문주',
        item: '회복약',
        amount: mobBuyPrice(POTION_VALUE),
      },
    ])
    expect(world.observedBy(A)).toEqual([])
    world.clearCalls()

    // 금화 부족 — 몬스터 대사 원문 거부. 금화·소지품·마킹·관찰 통지가 바뀌지 않는다.
    expect(world.run(A, merchantCommand('buy', '문주', '회복약'))).toEqual([
      rejected(MERCHANT_MESSAGES.noGold('문주', mobBuyPrice(POTION_VALUE)), 'buy'),
    ])
    expect(world.gold(A)).toBe(goldAfter)
    expect(world.inventory(A)).toHaveLength(1)
    expect(world.markDirty).not.toHaveBeenCalled()
    expect(world.markDirtyRelocating).not.toHaveBeenCalled()
    expect(world.observedBy(B)).toEqual([])
  })

  it('MPURIT가 아닌 몬스터는 선택·구입 모두 원문으로 거부된다', async () => {
    const world = await buildWorld()

    expect(world.run(A, merchantCommand('list', '문지기'))).toEqual([
      rejected(MERCHANT_MESSAGES.listNotMerchant('문지기'), 'list'),
    ])
    expect(world.run(A, merchantCommand('buy', '문지기', '단검'))).toEqual([
      rejected(MERCHANT_MESSAGES.buyNotMerchant('문지기'), 'buy'),
    ])
    expect(world.markDirty).not.toHaveBeenCalled()
  })
})
