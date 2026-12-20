import { afterEach, describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`roomSightLiveWorld.integration.test.ts`와 같은 문서화된 예외). 귀환 시나리오는 굴림을 소비하지 않는다 —
// 소비되면 스크립트가 throw한다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import type { Character, ClientCommand, ServerEvent } from 'shared'
import { loadWorldGraph } from '../world/worldGraph.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeCreature } from '../world/roomFixtures.testutil.js'
import { FAMILY_RECALL_BASE_ROOM, RECALL_MESSAGES, RECALL_ROOM_ID } from '../world/recall.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { buildLiveWorld, drainSentEvents, roomOf } from './movementLiveWorld.testutil.js'

/**
 * 귀환 라이브 월드 통합 테스트(스펙 §3.10 server 통합) — 실제 `data/world` 그래프를 소켓 없이 관통한다.
 * 조립(저장 대기열 흉내·재접속 재현 포함)은 `movementLiveWorld.testutil.ts`가 맡는다.
 */

/** 광장 동쪽 방 — 1001과 출구로 이어진 평범한 방. */
const EAST_ROOM = 1002
const NOW = 500

const A = 'char-recall-a'
const B = 'char-recall-b'
const C = 'char-recall-c'

/** FIGHTER(4) 캐릭터 — 레벨 7 기본, 박탈 시나리오만 21로 올린다. */
function seed(
  id: string,
  name: string,
  room: number,
  overrides: Partial<Character> = {},
): Character {
  return makeCharacter({
    _id: id,
    name,
    currentRoom: room,
    accountId: `acct-${id}`,
    class: 4,
    mpCurrent: 30,
    ...overrides,
  })
}

afterEach(() => {
  drainSentEvents()
  combatRngScript.reset()
  vi.clearAllMocks()
})

function buildWorld(seeds: readonly Character[]) {
  return buildLiveWorld(seeds, { now: () => NOW })
}

/** 수신 이벤트를 `종류[:단계]` 표지로 줄인다 — 귀환 관련 이벤트만 남긴다. */
function recallTimeline(events: readonly ServerEvent[], subjectId: string): string[] {
  return events.flatMap((e) => {
    if (e.type === 'world:recallObserved' && e.actor.characterId === subjectId) {
      return [`recallObserved:${e.phase}`]
    }
    if (e.type === 'world:presence' && e.subject.characterId === subjectId) {
      return [`presence:${e.change.change}`]
    }
    return []
  })
}

const RECALL: ClientCommand = { type: 'world:recall', id: 'rc' }

describe('귀환 실제 월드 — 데이터 전제', () => {
  it('1001(광장)과 1002가 그래프에 있고 1002는 1001이 아니다', () => {
    const graph = loadWorldGraph()
    expect(roomOf(graph, RECALL_ROOM_ID).name).toBe('광장')
    expect(roomOf(graph, EAST_ROOM).roomId).not.toBe(RECALL_ROOM_ID)
  })

  it('패거리 방 3300~3315가 모두 있고 3316은 없다(OQ5)', () => {
    const graph = loadWorldGraph()
    for (let roomId = FAMILY_RECALL_BASE_ROOM; roomId <= FAMILY_RECALL_BASE_ROOM + 15; roomId++) {
      expect(graph.has(roomId), String(roomId)).toBe(true)
    }
    expect(graph.has(FAMILY_RECALL_BASE_ROOM + 16)).toBe(false)
  })
})

describe('귀환 실제 월드 — 패거리귀환', () => {
  const FAMILY_1_ROOM = FAMILY_RECALL_BASE_ROOM + 1

  it('패거리 1 + 패거리귀환 캐릭터가 1002에서 귀환하면 3301로 옮긴다', async () => {
    const w = buildWorld([
      seed(A, '패거리원', EAST_ROOM, { family: { id: 1 }, familyRecall: true }),
    ])
    await w.enter(A)

    const events = w.run(A, RECALL)

    expect(events.map((e) => e.type)).toEqual(['world:recalled', 'world:room'])
    const room = events[1]
    expect(room?.type === 'world:room' && room.roomId).toBe(FAMILY_1_ROOM)
    expect(w.liveRegistry.get(A)?.character.currentRoom).toBe(FAMILY_1_ROOM)
    expect(roomOf(w.graph, FAMILY_1_ROOM).occupants.has(A)).toBe(true)
  })

  it('패거리 1 캐릭터가 설정 패거리귀환 뒤 귀환하면 3301로 옮긴다(스펙 §3.10)', async () => {
    const w = buildWorld([seed(A, '패거리원', EAST_ROOM, { family: { id: 1 } })])
    await w.enter(A)

    const setEvents = w.run(A, { type: 'character:setOption', option: 'familyRecall' })
    const events = w.run(A, RECALL)

    expect(setEvents.map((e) => e.type)).toEqual(['character:optionSet', 'character:options'])
    expect(events.map((e) => e.type)).toEqual(['world:recalled', 'world:room'])
    const room = events[1]
    expect(room?.type === 'world:room' && room.roomId).toBe(FAMILY_1_ROOM)
    expect(w.liveRegistry.get(A)?.character.currentRoom).toBe(FAMILY_1_ROOM)
  })
})

describe('귀환 실제 월드 — 재배치와 관찰자', () => {
  it('다른 방에서 귀환하면 출발 방 B와 1001의 C가 통지를 받고 A는 1001로 옮겨 저장된다', async () => {
    const w = buildWorld([
      seed(A, '귀환자', EAST_ROOM),
      seed(B, '구경꾼', EAST_ROOM),
      seed(C, '광장지기', RECALL_ROOM_ID),
    ])
    await w.enter(A)
    await w.enter(B)
    await w.enter(C)
    w.clearSent()

    const events = w.run(A, RECALL)

    expect(events.map((e) => e.type)).toEqual(['world:recalled', 'world:room'])
    expect(events[0]).toEqual({ type: 'world:recalled', mpDrained: false })
    const room = events[1]
    expect(room?.type === 'world:room' && room.roomId).toBe(RECALL_ROOM_ID)

    expect(recallTimeline(w.sentTo(B), A)).toEqual(['recallObserved:vanished', 'presence:exited'])
    expect(recallTimeline(w.sentTo(C), A)).toEqual(['presence:entered', 'recallObserved:appeared'])
    expect(recallTimeline(w.sentTo(A), A)).toEqual([])

    expect(roomOf(w.graph, EAST_ROOM).occupants.has(A)).toBe(false)
    expect(roomOf(w.graph, RECALL_ROOM_ID).occupants.has(A)).toBe(true)
    expect(w.liveRegistry.get(A)?.character.currentRoom).toBe(RECALL_ROOM_ID)
    expect(w.pending(A)?.currentRoom).toBe(RECALL_ROOM_ID)

    // 다음 world:room도 광장이다(인자 없는 봐).
    const look = w.run(A, { type: 'info:query', action: 'look', target: '', id: 'look' })
    expect(look).toEqual([
      expect.objectContaining({
        type: 'info:result',
        action: 'look',
        view: expect.objectContaining({ roomId: RECALL_ROOM_ID }) as unknown,
      }),
    ])
  })
})

describe('귀환 실제 월드 — 도력 박탈', () => {
  it('레벨 21 캐릭터는 character:stats.mpCurrent가 0이고 재접속 hydrate 뒤에도 0이다', async () => {
    const w = buildWorld([seed(A, '고수', EAST_ROOM, { level: 21 })])
    await w.enter(A)

    const events = w.run(A, RECALL)

    expect(events.map((e) => e.type)).toEqual(['world:recalled', 'character:stats', 'world:room'])
    expect(events[0]).toEqual({ type: 'world:recalled', mpDrained: true })
    expect(events[1]).toMatchObject({ type: 'character:stats', mpCurrent: 0 })
    expect(w.wiring.attackDeps.combatRegistry.get(A)?.mpCurrent).toBe(0)
    expect(w.pending(A)).toMatchObject({ mpCurrent: 0, currentRoom: RECALL_ROOM_ID })

    w.release(A)
    expect(w.liveRegistry.get(A)).toBeUndefined()
    await w.enter(A)

    const rehydrated = w.liveRegistry.get(A)?.character
    expect(rehydrated?.mpCurrent).toBe(0)
    expect(rehydrated?.currentRoom).toBe(RECALL_ROOM_ID)
    expect(w.wiring.attackDeps.combatRegistry.get(A)?.mpCurrent).toBe(0)
  })
})

describe('귀환 실제 월드 — 전투 중 거부', () => {
  it('몬스터와 전투 중이면 rule_rejected 원문으로 거부하고 방이 그대로다', async () => {
    const w = buildWorld([seed(A, '싸움꾼', EAST_ROOM)])
    roomOf(w.graph, EAST_ROOM).creatures.push(
      makeCreature(`${EAST_ROOM}:recall-goblin`, '고블린', { enemies: [A] }),
    )
    await w.enter(A)
    w.clearSent()

    expect(w.run(A, RECALL)).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: RECALL_MESSAGES.fighting,
        correlationId: 'rc',
      },
    ])
    expect(RECALL_MESSAGES.fighting).toBe('당신은 싸우고 있는 중입니다!!')
    expect(w.liveRegistry.get(A)?.character.currentRoom).toBe(EAST_ROOM)
    expect(roomOf(w.graph, EAST_ROOM).occupants.has(A)).toBe(true)
    expect(roomOf(w.graph, RECALL_ROOM_ID).occupants.has(A)).toBe(false)
  })
})
