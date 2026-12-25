import { afterEach, describe, it, expect, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serverEventSchema, type ClientCommand, type RoomNode, type ServerEvent } from 'shared'
import type { EmbeddedCreatureSource } from '../world/creatureFactory.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { buildSpawnTemplateIndex } from '../world/spawn.js'
import { createWorldRuntime } from '../world/worldRuntime.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { ARMOR, BODY } from '../items/taxonomy.js'
import { INFO_MESSAGES } from '../info/messages.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 정보 명령 라이브 월드 통합 테스트 — 실제 조립을 소켓 없이 관통한다: 임시 `rooms.json`(방에 박힌 몬스터) →
 * `loadWorldGraph` → `createWorldRuntime` 입장 훅 → `createLiveWorldWiring` → plugin과 같은
 * `buildGameCommandDeps` → 라우터 레지스트리(`merchantLiveWorld.integration.test.ts` 선례).
 *
 * 진입한 캐릭터가 `info:query` compare·status·time을 보내 `info:result`를 받고, 빈 target compare는
 * `error{rule_rejected}`로 거부된다. 게임 시각은 묶음의 `currentHour`가 이동 deps를 거쳐 그대로 오고,
 * 실제 시간은 프로덕션 벽시계(`Date.now`)다.
 */

const ROOM = 800
const A = 'char-info-a'
const NOW = 500
/** 묶음 게임 시각 — 이동 deps를 거쳐 정보 명령까지 같은 참조로 오는지 가른다. */
const GAME_HOUR = 7

// ── 디스크 산출물 픽스처 ─────────────────────────────────────────────────────────────────────

type RawMonster = EmbeddedCreatureSource & { rom_num: number }

function rawMonster(name: string): RawMonster {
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
    keys: [name],
    inventory: [],
    rom_num: ROOM,
  }
}

const ROOMS = [
  {
    id: ROOM,
    name: '광장',
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    exits: [],
    items: [],
    monsters: [rawMonster('오크')],
    perm_mon: [],
    random: [],
    traffic: 0,
    short_desc: '광장',
    long_desc: '광장이다.',
  },
]

/** 미착용 BODY 갑옷(armor 15) — 원본 비교 판정으로 30레벨 이상 방어구다. */
const armorPlate = makeObjectInstance({
  _id: 'obj-plate',
  objnum: 30,
  owner: { type: 'character', id: A },
  name: '판금갑옷',
  keys: ['갑옷'],
  type: ARMOR,
  wearflag: BODY,
  armor: 15,
})

// ── 조립 ─────────────────────────────────────────────────────────────────────────────────────

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  vi.clearAllMocks()
})

function loadGraph(): Map<number, RoomNode> {
  const dir = mkdtempSync(join(tmpdir(), 'muhan-info-'))
  tempDirs.push(dir)
  writeFileSync(join(dir, 'rooms.json'), JSON.stringify(ROOMS))
  return loadWorldGraph(dir)
}

async function buildWorld(): Promise<(command: ClientCommand) => readonly ServerEvent[]> {
  const graph = loadGraph()
  const now = (): number => NOW
  const worldRuntime = createWorldRuntime(graph, {
    now,
    templates: buildSpawnTemplateIndex([]),
    events: [],
  })
  const character = makeCharacter({ _id: A, name: '조회자', currentRoom: ROOM })
  const liveRegistry = createLiveCharacterRegistry()
  const bundle: LiveWorldWiringBundle = {
    worldGraph: graph,
    liveRegistry,
    characterRepo: {
      findById: (id) => Promise.resolve(id === A ? character : null),
      hydrateInventory: (id) => Promise.resolve(id === A ? [armorPlate] : []),
    },
    spawnTemplates: worldRuntime.templates,
    alloc: worldRuntime.alloc,
    objectTemplates: makeTemplateIndex([]),
    markDirty: vi.fn<LiveWorldWiringBundle['markDirty']>(),
    markDirtyRelocating: vi.fn<LiveWorldWiringBundle['markDirtyRelocating']>(),
    peekPending: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => GAME_HOUR,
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

describe('정보 명령 라이브 월드 — 비교·상태·시간', () => {
  it('소지품 갑옷을 비교해 방어구 판정을 돌려준다', async () => {
    const run = await buildWorld()

    expect(run({ type: 'info:query', action: 'compare', target: '갑옷', id: 'q1' })).toEqual([
      { type: 'info:result', action: 'compare', item: '판금갑옷', kind: 'armor', minLevel: 30 },
    ])
  })

  it('빈 target 비교는 원본 문구로 거부된다', async () => {
    const run = await buildWorld()

    expect(run({ type: 'info:query', action: 'compare', target: '', id: 'q1' })).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: INFO_MESSAGES.compareNoArg,
        correlationId: 'q1',
      },
    ])
  })

  it('방에 박힌 몬스터의 체력 막대를 돌려준다', async () => {
    const run = await buildWorld()

    expect(run({ type: 'info:query', action: 'status', target: '오크', id: 'q1' })).toEqual([
      { type: 'info:result', action: 'status', name: '오크', cells: 15, tier: 'cyan' },
    ])
  })

  it('게임 시각은 묶음의 currentHour, 실제 시간은 벽시계 epoch ms다', async () => {
    const run = await buildWorld()

    const before = Date.now()
    const events = run({ type: 'info:query', action: 'time', id: 'q1' })
    const after = Date.now()

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'info:result', action: 'time', gameHour: GAME_HOUR })
    const realTimeMs = (events[0] as { realTimeMs: number }).realTimeMs
    expect(realTimeMs).toBeGreaterThanOrEqual(before)
    expect(realTimeMs).toBeLessThanOrEqual(after)
  })
})
