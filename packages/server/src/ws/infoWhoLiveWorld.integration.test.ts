import { afterEach, describe, it, expect, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  serverEventSchema,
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
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { INFO_MESSAGES } from '../info/messages.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 누구(who)·사용자검색(whois) 라이브 월드 통합 테스트 — 실제 조립을 소켓 없이 관통한다: 임시 `rooms.json` →
 * `loadWorldGraph` → `createWorldRuntime` 입장 훅 → `createLiveWorldWiring` → plugin과 같은
 * `buildGameCommandDeps` → 라우터 레지스트리(`infoLiveWorld.integration.test.ts` 선례).
 *
 * 캐릭터 둘이 진입한 뒤 A의 `who`가 두 명을 진입 순으로, A의 `whois`가 B 상세를 돌려주고, 빈 target과 없는
 * 이름은 `error{rule_rejected}`로 거부된다.
 */

const ROOM = 810
const A = 'char-who-a'
const B = 'char-who-b'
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

const CHARACTERS: Readonly<Record<string, Character>> = {
  [A]: makeCharacter({ _id: A, name: '조회자', currentRoom: ROOM, accountId: 'acct-a' }),
  [B]: makeCharacter({
    _id: B,
    name: 'Alice',
    currentRoom: ROOM,
    accountId: 'acct-b',
    level: 12,
    class: 2,
    race: 3,
    gender: 1,
    family: { id: 3 },
    playedSeconds: 86_400,
  }),
}

// ── 조립 ─────────────────────────────────────────────────────────────────────────────────────

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  vi.clearAllMocks()
})

function loadGraph(): Map<number, RoomNode> {
  const dir = mkdtempSync(join(tmpdir(), 'muhan-info-who-'))
  tempDirs.push(dir)
  writeFileSync(join(dir, 'rooms.json'), JSON.stringify(ROOMS))
  return loadWorldGraph(dir)
}

/** A·B 순으로 진입시킨 월드에서 A의 명령을 디스패치하는 실행기를 돌려준다. */
async function buildWorld(): Promise<(command: ClientCommand) => readonly ServerEvent[]> {
  const graph = loadGraph()
  const now = (): number => NOW
  const worldRuntime = createWorldRuntime(graph, {
    now,
    templates: buildSpawnTemplateIndex([]),
    events: [],
  })
  const bundle: LiveWorldWiringBundle = {
    worldGraph: graph,
    liveRegistry: createLiveCharacterRegistry(),
    characterRepo: {
      findById: (id) => Promise.resolve(CHARACTERS[id] ?? null),
      hydrateInventory: () => Promise.resolve([]),
    },
    spawnTemplates: worldRuntime.templates,
    alloc: worldRuntime.alloc,
    objectTemplates: makeTemplateIndex([]),
    markDirty: vi.fn<LiveWorldWiringBundle['markDirty']>(),
    markDirtyRelocating: vi.fn<LiveWorldWiringBundle['markDirtyRelocating']>(),
    peekPending: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 7,
    now,
    onRoomEntered: worldRuntime.onRoomEntered,
    onRoomLeft: worldRuntime.onRoomLeft,
    logger: { warn: vi.fn(), error: vi.fn() },
  }
  const wiring = createLiveWorldWiring(bundle, { sendToCharacter: vi.fn() })
  const { entry } = wiring.liveWorldBinding
  entry.place(await entry.hydrate(A))
  entry.place(await entry.hydrate(B))
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(wiring, wiring.liveWorldBinding),
  )
  return (command) => {
    const result = dispatch(
      registry,
      command,
      { accountId: 'acct-a', characterId: A },
      createPermissivePermissionAdapter(),
    )
    expect(result.outcome).toBe('handled')
    for (const event of result.events) {
      expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
    }
    return result.events
  }
}

function ruleRejected(message: string): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId: 'q1' }
}

// ── 시나리오 ─────────────────────────────────────────────────────────────────────────────────

describe('정보 명령 라이브 월드 — 누구·사용자검색', () => {
  it('누구는 진입한 두 명을 진입 순으로 wide 배치로 돌려준다', async () => {
    const run = await buildWorld()

    expect(run({ type: 'info:query', action: 'who', long: false, id: 'q1' })).toEqual([
      {
        type: 'info:result',
        action: 'who',
        layout: 'wide',
        players: [
          { name: '조회자', marked: false, level: 7, class: 4, race: 1, familyId: null, familyName: null },
          { name: 'Alice', marked: false, level: 12, class: 2, race: 3, familyId: 3, familyName: null },
        ],
      },
    ])
  })

  it('사용자검색은 B 이름으로 B 상세를 돌려준다', async () => {
    const run = await buildWorld()

    expect(run({ type: 'info:query', action: 'whois', target: 'alice', id: 'q1' })).toEqual([
      {
        type: 'info:result',
        action: 'whois',
        name: 'Alice',
        gender: 'male',
        level: 12,
        class: 2,
        race: 3,
        age: 19,
      },
    ])
  })

  it('빈 target 사용자검색은 원본 문구로 거부된다', async () => {
    const run = await buildWorld()

    expect(run({ type: 'info:query', action: 'whois', target: '', id: 'q1' })).toEqual([
      ruleRejected(INFO_MESSAGES.whoisMissingTarget),
    ])
  })

  it('없는 이름 사용자검색은 이용중이 아니라고 거부된다', async () => {
    const run = await buildWorld()

    expect(run({ type: 'info:query', action: 'whois', target: 'Bob', id: 'q1' })).toEqual([
      ruleRejected(INFO_MESSAGES.whoisNotFound),
    ])
  })
})
