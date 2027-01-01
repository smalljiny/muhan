import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  buyPrice,
  repairCost,
  sellPrice,
  serverEventSchema,
  type ClientCommand,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — `doorLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
// 상점 deps의 rng는 시전 deps 인스턴스(= defaultCombatRng)라 팔아 이중 지급·수리 굴림이 이 큐에서 나간다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import type { RawItem } from '../world/itemInstance.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { buildSpawnTemplateIndex } from '../world/spawn.js'
import { createWorldRuntime } from '../world/worldRuntime.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { exitFlags, NO_FLAGS, roomFlags } from '../world/roomFixtures.testutil.js'
import { RPAWNS, RREPAI, RSHOPP } from '../world/roomFlags.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { MISC, SHARP } from '../items/taxonomy.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 상점 명령 라이브 월드 통합 테스트 — 실제 조립을 소켓 없이 관통한다: 임시 `rooms.json` → `loadWorldGraph`
 * (monsterInventoryDrop 통합 테스트 선례) → `createWorldRuntime` 입장 훅 → `createLiveWorldWiring` →
 * plugin과 같은 `buildGameCommandDeps` → 라우터 레지스트리.
 *
 * 합성 그래프: 상점(SHOP, RSHOPP) —'동'→ 전당포(PAWN, RPAWNS) —'동'→ 수리점(REPAIR, RREPAI). 창고 방은 상점
 * 번호 + 1(STOCK)이고 바닥에 '단검'을 둔다. 손님 A가 품목 → 사 → (이동) 가치 → 팔아 → (이동) 수리를 하고, 구경꾼
 * B가 같은 방에서 따라다니며 `shop:observed`를 받는다. 영속은 묶음의 원시 seam(`markDirty`·
 * `markDirtyRelocating`) 기록으로 확인한다.
 */

const SHOP = 600
const STOCK = SHOP + 1
const PAWN = 610
const REPAIR = 620
const A = 'char-shop-a'
const B = 'char-shop-b'
const A_NAME = '손님'
const B_NAME = '구경꾼'
const START_GOLD = 1000
const NOW = 500
const EAST = '동'

const DAGGER_VALUE = 100
const OLD_SWORD_ID = '650000000000000000000e01'
const OLD_SWORD_VALUE = 200

// ── 디스크 산출물 픽스처 ─────────────────────────────────────────────────────────────────────

function rawItem(name: string, overrides: Partial<RawItem> = {}): RawItem {
  return {
    name,
    description: '',
    keys: [name],
    type: MISC,
    value: 0,
    weight: 1,
    adjustment: 0,
    shotsmax: 0,
    shotscur: 0,
    ndice: 0,
    sdice: 0,
    pdice: 0,
    armor: 0,
    wearflag: 0,
    magicpower: 0,
    magicrealm: 0,
    special: 0,
    questnum: 0,
    flags: NO_FLAGS,
    contains: [],
    ...overrides,
  }
}

interface RawRoomInput {
  readonly id: number
  readonly name: string
  readonly flags?: number[]
  readonly eastTo?: number
  readonly items?: RawItem[]
}

function rawRoom(input: RawRoomInput): Record<string, unknown> {
  return {
    id: input.id,
    name: input.name,
    flags: input.flags ?? roomFlags(),
    exits:
      input.eastTo === undefined
        ? []
        : [{ name: EAST, room: input.eastTo, flags: exitFlags(), key: 0 }],
    items: input.items ?? [],
    monsters: [],
    perm_mon: [],
    random: [],
    traffic: 0,
    short_desc: input.name,
    long_desc: `${input.name}이다.`,
  }
}

const ROOMS = [
  rawRoom({ id: SHOP, name: '상점', flags: roomFlags(RSHOPP), eastTo: PAWN }),
  rawRoom({
    id: STOCK,
    name: '창고',
    items: [rawItem('단검', { value: DAGGER_VALUE, weight: 1 })],
  }),
  rawRoom({ id: PAWN, name: '전당포', flags: roomFlags(RPAWNS), eastTo: REPAIR }),
  rawRoom({ id: REPAIR, name: '수리점', flags: roomFlags(RREPAI) }),
]

/** 손님이 들고 들어오는 낡은 검 — 무기(SHARP)·비인챈트·내구도 2/20(멀쩡하지 않음). */
function oldSword(): ObjectInstance {
  return makeObjectInstance({
    _id: OLD_SWORD_ID,
    owner: { type: 'character', id: A },
    name: '낡은검',
    keys: ['낡은검'],
    type: SHARP,
    value: OLD_SWORD_VALUE,
    weight: 2,
    shotsmax: 20,
    shotscur: 2,
  })
}

// ── 조립 ─────────────────────────────────────────────────────────────────────────────────────

const tempDirs: string[] = []

beforeEach(() => {
  combatRngScript.reset()
})

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  vi.clearAllMocks()
})

function loadGraphFrom(rooms: readonly Record<string, unknown>[]): Map<number, RoomNode> {
  const dir = mkdtempSync(join(tmpdir(), 'muhan-shop-'))
  tempDirs.push(dir)
  writeFileSync(join(dir, 'rooms.json'), JSON.stringify(rooms))
  return loadWorldGraph(dir)
}

interface ShopWorld {
  readonly graph: Map<number, RoomNode>
  readonly markDirty: ReturnType<typeof vi.fn<LiveWorldWiringBundle['markDirty']>>
  readonly markDirtyRelocating: ReturnType<
    typeof vi.fn<LiveWorldWiringBundle['markDirtyRelocating']>
  >
  readonly sendToCharacter: ReturnType<typeof vi.fn<(id: string, event: ServerEvent) => void>>
  run(characterId: string, command: ClientCommand): readonly ServerEvent[]
  inventory(characterId: string): readonly ObjectInstance[]
  gold(characterId: string): number
  observedBy(characterId: string): ServerEvent[]
  clearCalls(): void
}

async function buildWorld(): Promise<ShopWorld> {
  const graph = loadGraphFrom(ROOMS)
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
      hydrateInventory: (id) => Promise.resolve(id === A ? [oldSword()] : []),
    },
    spawnTemplates: worldRuntime.templates,
    alloc: worldRuntime.alloc,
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
  const world: ShopWorld = {
    graph,
    markDirty,
    markDirtyRelocating,
    sendToCharacter,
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
        .filter(([to, event]) => to === id && event.type === 'shop:observed')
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

const shop = (
  action: Extract<ClientCommand, { type: 'item:shop' }>['action'],
  target?: string,
): ClientCommand => ({
  type: 'item:shop',
  action,
  ...(target === undefined ? {} : { target }),
  id: `shop-${action}`,
})

/** A와 B가 함께 동쪽 방으로 옮긴다(B가 계속 같은 방 관찰자로 남는다). */
function moveBothEast(world: ShopWorld, expectedRoom: number): void {
  for (const id of [A, B]) {
    const events = world.run(id, { type: 'world:move', direction: EAST })
    expect(events.map((e) => e.type)).not.toContain('error')
  }
  expect(world.graph.get(expectedRoom)?.occupants).toEqual(new Set([A, B]))
  world.clearCalls()
}

function observed(action: string, item: string, phase?: string): ServerEvent {
  return {
    type: 'shop:observed',
    action,
    actor: { characterId: A, name: A_NAME },
    item,
    ...(phase === undefined ? {} : { phase }),
  } as ServerEvent
}

// ── 시나리오 ─────────────────────────────────────────────────────────────────────────────────

describe('상점 명령 라이브 월드 — 품목 → 사 → 가치 → 팔아 → 수리', () => {
  it('실서버 조립 경로로 다섯 명령을 관통하고 마킹 seam·관찰 통지에 기록한다', async () => {
    const world = await buildWorld()

    // 품목 — 창고 방(SHOP + 1)을 방 번호 리졸버로 찾는다. 상태·마킹·관찰 통지가 없다.
    expect(world.run(A, shop('list'))).toEqual([
      { type: 'shop:list', items: [{ name: '단검', price: buyPrice(DAGGER_VALUE), kind: null }] },
    ])
    expect(world.markDirty).not.toHaveBeenCalled()
    expect(world.observedBy(B)).toEqual([])

    // 사 — 새 소유 문서 upsert 마킹 → 캐릭터 금화 차감 마킹(꼬리 이동 seam), 같은 방 B가 관찰한다. 창고 원본은
    // 그대로다.
    const bought = world.run(A, shop('buy', '단검'))
    expect(bought.map((e) => e.type)).toEqual(['inventory:added', 'character:stats', 'shop:result'])
    expect(bought.at(-1)).toEqual({
      type: 'shop:result',
      action: 'buy',
      item: '단검',
      amount: buyPrice(DAGGER_VALUE),
    })
    const dagger = world.inventory(A).find((o) => o.name === '단검')
    if (dagger === undefined) throw new Error('산 단검이 소지품에 없다')
    expect(world.gold(A)).toBe(START_GOLD - buyPrice(DAGGER_VALUE))
    expect(world.markDirty.mock.calls.map(([collection, id]) => [collection, id])).toEqual([
      ['objects', dagger._id],
    ])
    expect(world.markDirty).toHaveBeenCalledWith(
      'objects',
      dagger._id,
      expect.objectContaining({ name: '단검', owner: { type: 'character', id: A } }),
    )
    expect(world.markDirtyRelocating.mock.calls).toEqual([
      ['characters', A, expect.objectContaining({ gold: START_GOLD - buyPrice(DAGGER_VALUE) })],
    ])
    // 더하는 쪽(새 문서) 먼저 — 금화가 빠지는 캐릭터 마킹이 뒤다(D8).
    expect(world.markDirty.mock.invocationCallOrder[0]).toBeLessThan(
      world.markDirtyRelocating.mock.invocationCallOrder[0] ?? Number.NEGATIVE_INFINITY,
    )
    expect(world.graph.get(STOCK)?.items.map((i) => i.name)).toEqual(['단검'])
    expect(world.observedBy(B)).toEqual([observed('buy', '단검')])

    // 가치 — 전당포에서는 판매가(pawn). 상태·마킹은 없고 관찰 통지만 있다.
    moveBothEast(world, PAWN)
    expect(world.run(A, shop('value', '단검'))).toEqual([
      {
        type: 'shop:result',
        action: 'value',
        item: '단검',
        amount: sellPrice(DAGGER_VALUE),
        valueKind: 'pawn',
        objectId: dagger._id,
      },
    ])
    expect(world.markDirty).not.toHaveBeenCalled()
    expect(world.observedBy(B)).toEqual([observed('value', '단검')])
    world.clearCalls()

    // 팔아 — 이중 지급 굴림 1회(9가 아님). 캐릭터 금화 마킹 → 물건 툼스톤(꼬리 이동 seam).
    combatRngScript.load([1])
    const sold = world.run(A, shop('sell', '단검'))
    expect(sold.map((e) => e.type)).toEqual(['inventory:removed', 'character:stats', 'shop:result'])
    expect(sold.at(-1)).toEqual({
      type: 'shop:result',
      action: 'sell',
      item: '단검',
      amount: sellPrice(DAGGER_VALUE),
    })
    expect(combatRngScript.remaining()).toBe(0)
    const goldAfterSell = START_GOLD - buyPrice(DAGGER_VALUE) + sellPrice(DAGGER_VALUE)
    expect(world.gold(A)).toBe(goldAfterSell)
    expect(world.inventory(A).some((o) => o._id === dagger._id)).toBe(false)
    expect(world.markDirty).toHaveBeenCalledWith(
      'characters',
      A,
      expect.objectContaining({ gold: goldAfterSell }),
    )
    expect(world.markDirtyRelocating).toHaveBeenCalledWith('objects', dagger._id, {
      _id: dagger._id,
      deleted: true,
    })
    // 더하는 쪽(금화) 먼저 — 캐릭터 마킹이 툼스톤보다 앞선다(D8).
    expect(world.markDirty.mock.invocationCallOrder[0]).toBeLessThan(
      world.markDirtyRelocating.mock.invocationCallOrder[0] ?? Number.NEGATIVE_INFINITY,
    )
    expect(world.observedBy(B)).toEqual([observed('sell', '단검')])

    // 수리 — 파손 굴림(1..100) → 내구도 굴림(5..9). 비인챈트라 하향 굴림은 없다.
    moveBothEast(world, REPAIR)
    combatRngScript.load([50, 7])
    const repaired = world.run(A, shop('repair', '낡은검'))
    expect(repaired.map((e) => e.type)).toEqual([
      'inventory:updated',
      'character:stats',
      'shop:result',
    ])
    expect(repaired.at(-1)).toEqual({
      type: 'shop:result',
      action: 'repair',
      item: '낡은검',
      amount: repairCost(OLD_SWORD_VALUE),
    })
    expect(combatRngScript.remaining()).toBe(0)
    const sword = world.inventory(A).find((o) => o._id === OLD_SWORD_ID)
    const repairedShots = Math.trunc((20 * 7) / 10)
    expect(sword?.shotscur).toBe(repairedShots)
    expect(world.gold(A)).toBe(goldAfterSell - repairCost(OLD_SWORD_VALUE))
    expect(world.markDirty.mock.calls.map(([collection, id]) => [collection, id])).toEqual([
      ['objects', OLD_SWORD_ID],
    ])
    expect(world.markDirty).toHaveBeenCalledWith(
      'objects',
      OLD_SWORD_ID,
      expect.objectContaining({ shotscur: repairedShots }),
    )
    expect(world.markDirtyRelocating.mock.calls).toEqual([
      [
        'characters',
        A,
        expect.objectContaining({ gold: goldAfterSell - repairCost(OLD_SWORD_VALUE) }),
      ],
    ])
    expect(world.markDirty.mock.invocationCallOrder[0]).toBeLessThan(
      world.markDirtyRelocating.mock.invocationCallOrder[0] ?? Number.NEGATIVE_INFINITY,
    )
    expect(world.observedBy(B)).toEqual([observed('repair', '낡은검', 'handover')])
    // 행위자 본인에게는 관찰 통지를 보내지 않는다.
    expect(world.observedBy(A)).toEqual([])
  })

  it('수리 파손이면 물건을 툼스톤 마킹하고 관찰자는 건넴·파손 두 통지를 받는다', async () => {
    const world = await buildWorld()
    moveBothEast(world, PAWN)
    moveBothEast(world, REPAIR)

    // 파손: broke = 1 + bonusOf(piety) ≤ 5이고 shotscur > 0.
    combatRngScript.load([1])
    const events = world.run(A, shop('repair', '낡은검'))

    // 파손이면 내구도 굴림을 소비하지 않는다.
    expect(combatRngScript.remaining()).toBe(0)
    expect(events.at(-1)).toEqual({
      type: 'shop:result',
      action: 'repair',
      item: '낡은검',
      amount: repairCost(OLD_SWORD_VALUE),
      broken: true,
    })
    expect(world.inventory(A).some((o) => o._id === OLD_SWORD_ID)).toBe(false)
    expect(world.gold(A)).toBe(START_GOLD)
    expect(world.markDirtyRelocating).toHaveBeenCalledWith('objects', OLD_SWORD_ID, {
      _id: OLD_SWORD_ID,
      deleted: true,
    })
    expect(world.observedBy(B)).toEqual([
      observed('repair', '낡은검', 'handover'),
      observed('repair', '낡은검', 'broken'),
    ])
  })

  it('상점 플래그가 없는 방(전당포)에서 품목은 원문으로 거부된다', async () => {
    const world = await buildWorld()
    moveBothEast(world, PAWN)

    expect(world.run(A, shop('list'))).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '여기는 상점이 아닙니다.',
        correlationId: 'shop-list',
      },
    ])
  })
})
