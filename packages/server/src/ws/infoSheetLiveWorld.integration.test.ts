import { afterEach, describe, it, expect, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  SPELL_NO,
  emptySpellStore,
  serverEventSchema,
  setKnown,
  type Character,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { loadWorldGraph } from '../world/worldGraph.js'
import { buildSpawnTemplateIndex } from '../world/spawn.js'
import { createWorldRuntime } from '../world/worldRuntime.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_SET, OCONTN } from '../world/hexFlags.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { ARMOR, BODY } from '../items/taxonomy.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 건강·정보 라이브 월드 통합 테스트 — 실제 조립을 소켓 없이 관통한다: 임시 `rooms.json` → `loadWorldGraph` →
 * `createWorldRuntime` 입장 훅 → `createLiveWorldWiring` → plugin과 같은 `buildGameCommandDeps` → 라우터
 * 레지스트리(`infoLiveWorld.integration.test.ts` 모양, status-health-info-commands 스펙 §3.8).
 *
 * 주문 둘(회복·삭풍)을 알고 수호진(`PPROTE`)이 걸린 캐릭터가 갑옷을 입고 보따리를 든 채 진입한다.
 * `info:query` health → 이름·hp·방어력, info → 정렬한 주문·현재 효과·소지 개수를 받고, 실명 상태의
 * health는 원문 거부가 명령 `id`를 반향한다. 정보 명령 deps의 전투상태 레지스트리도 실제 조립을 탄다.
 */

const ROOM = 801
const A = 'char-sheet-a'
const NOW = 500

const ROOMS = [
  {
    id: ROOM,
    name: '광장',
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    exits: [],
    items: [],
    monsters: [],
    perm_mon: [],
    random: [],
    traffic: 0,
    short_desc: '광장',
    long_desc: '광장이다.',
  },
]

const owner = { type: 'character', id: A } as const

/** 착용한 BODY 갑옷(armor 5) — 기본 방어도 90에서 5를 더 막는다. */
const wornArmor = makeObjectInstance({
  _id: 'obj-sheet-armor',
  owner,
  name: '가죽갑옷',
  type: ARMOR,
  wearflag: BODY,
  slot: BODY,
  equipped: true,
  armor: 5,
})

/** 미착용 보따리 — 내용물 1개(`shotscur` 1)가 소지 개수에 더해진다. */
const bag = makeObjectInstance({
  _id: 'obj-sheet-bag',
  owner,
  name: '보따리',
  flags: F_SET(NO_FLAGS, OCONTN),
  shotscur: 1,
  contains: [makeObjectInstance({ _id: 'obj-sheet-inner', name: '돌' })],
})

/** 회복(0)·삭풍(1)을 알고 수호진이 걸린 캐릭터. */
function sheetCharacter(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: A,
    name: '살펴보는이',
    currentRoom: ROOM,
    spells: setKnown(setKnown(emptySpellStore(), SPELL_NO.SVIGOR), SPELL_NO.SHURTS),
    buffs: { [String(SPELL_NO.SPROTE)]: { until: NOW + 100 } },
    playedSeconds: 97_925,
    ...overrides,
  })
}

// ── 조립 ─────────────────────────────────────────────────────────────────────────────────────

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  vi.clearAllMocks()
})

function loadGraph(): Map<number, RoomNode> {
  const dir = mkdtempSync(join(tmpdir(), 'muhan-info-sheet-'))
  tempDirs.push(dir)
  writeFileSync(join(dir, 'rooms.json'), JSON.stringify(ROOMS))
  return loadWorldGraph(dir)
}

async function buildWorld(
  character: Character,
): Promise<(command: ClientCommand) => readonly ServerEvent[]> {
  const graph = loadGraph()
  const now = (): number => NOW
  const worldRuntime = createWorldRuntime(graph, {
    now,
    templates: buildSpawnTemplateIndex([]),
    events: [],
  })
  const liveRegistry = createLiveCharacterRegistry()
  const bundle: LiveWorldWiringBundle = {
    worldGraph: graph,
    liveRegistry,
    characterRepo: {
      findById: (id) => Promise.resolve(id === A ? character : null),
      hydrateInventory: (id) => Promise.resolve(id === A ? [wornArmor, bag] : []),
    },
    spawnTemplates: worldRuntime.templates,
    alloc: worldRuntime.alloc,
    objectTemplates: makeTemplateIndex([]),
    markDirty: vi.fn<LiveWorldWiringBundle['markDirty']>(),
    markDirtyRelocating: vi.fn<LiveWorldWiringBundle['markDirtyRelocating']>(),
    peekPending: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now,
    onRoomEntered: worldRuntime.onRoomEntered,
    onRoomLeft: worldRuntime.onRoomLeft,
    logger: { warn: vi.fn(), error: vi.fn() },
  }
  const wiring = createLiveWorldWiring(bundle, { sendToCharacter: vi.fn() })
  wiring.liveWorldBinding.entry.place(await wiring.liveWorldBinding.entry.hydrate(A))
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(wiring, wiring.liveWorldBinding),
  )
  return (command) => {
    const result = dispatch(
      registry,
      command,
      { accountId: `acct-${A}`, characterId: A },
      createPermissivePermissionAdapter(),
    )
    expect(result.outcome).toBe('handled')
    for (const event of result.events) {
      expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
    }
    return result.events
  }
}

// ── 시나리오 ─────────────────────────────────────────────────────────────────────────────────

describe('건강·정보 라이브 월드', () => {
  it('건강은 이름·hp·방어력(착용 갑옷 5 + 수호진 10)을 돌려준다', async () => {
    const run = await buildWorld(sheetCharacter())

    const events = run({ type: 'info:query', action: 'health' })
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'info:result',
      action: 'health',
      name: '살펴보는이',
      hpCurrent: 42,
      defense: 25,
      markers: { charmed: false },
    })
  })

  it('정보는 정렬한 주문·현재 효과·소지 개수(착용 1 + 보따리 1 + 내용물 1)를 돌려준다', async () => {
    const run = await buildWorld(sheetCharacter())

    const events = run({ type: 'info:query', action: 'info', id: 'q2' })
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'info:result',
      action: 'info',
      name: '살펴보는이',
      spells: ['삭풍', '회복'],
      effects: ['protect'],
      itemCount: 3,
      defense: 25,
      playedSeconds: 97_925,
    })
  })

  it('실명 상태의 건강은 원문 거부가 명령 id를 반향한다', async () => {
    const run = await buildWorld(sheetCharacter({ statusEffects: { blind: { until: NOW + 10 } } }))

    expect(run({ type: 'info:query', action: 'health', id: 'q3' })).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '당신은 눈이 멀어 있습니다!',
        correlationId: 'q3',
      },
    ])
  })
})
