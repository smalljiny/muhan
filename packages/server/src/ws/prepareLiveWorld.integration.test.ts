import { afterEach, describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`recallLiveWorld.integration.test.ts`와 같은 문서화된 예외). 경계·이동 시나리오는 굴림을 소비하지 않는다 —
// 소비되면 스크립트가 throw한다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import type { Character, ClientCommand } from 'shared'
import { loadWorldGraph } from '../world/worldGraph.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { PREPARE_MESSAGES } from '../world/trapPrepare.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { buildLiveWorld, drainSentEvents, roomOf } from './movementLiveWorld.testutil.js'

/**
 * 경계 도착 해제 라이브 월드 통합 테스트(스펙 §3.5·§3.10, D8) — 실제 `data/world` 그래프에서 경계 → 이동 → 다시 경계를
 * 라우터 `dispatch`로 관통한다. 조립은 `movementLiveWorld.testutil.ts`가 맡고, 대기시간은 묶음 시계 seam으로 넘긴다.
 */

/** 광장(trap 0)과 그 동쪽 방(trap 0). */
const PLAZA = 1001
const PLAZA_EAST = 1002
/** 사막의 입구(trap 0) — 북쪽이 혼돈의 땅 입구 3601(trap 49, 정의 없는 값). */
const DESERT_GATE = 3051
const CHAOS_GATE = 3601
/** FIGHTER(4) 경계 대기 15초(`prepareInterval`). */
const INTERVAL = 15
const START = 500

const A = 'char-prepare-a'

/** FIGHTER(4) 레벨 7 캐릭터. */
function seed(room: number): Character {
  return makeCharacter({
    _id: A,
    name: '경계자',
    currentRoom: room,
    accountId: `acct-${A}`,
    class: 4,
  })
}

/** 시각을 앞으로 돌릴 수 있는 시계 seam을 단 월드. */
function buildWorld(room: number) {
  let tick = START
  const world = buildLiveWorld([seed(room)], { now: () => tick })
  return {
    ...world,
    advance(seconds: number) {
      tick += seconds
    },
  }
}

const PREPARE: ClientCommand = { type: 'world:prepare', id: 'pp' }
const move = (direction: string): ClientCommand => ({ type: 'world:move', direction, id: 'mv' })

afterEach(() => {
  drainSentEvents()
  combatRngScript.reset()
  vi.clearAllMocks()
})

describe('경계 실제 월드 — 데이터 전제', () => {
  it('1001·1002·3051은 trap 0이고 3601은 trap 49다', () => {
    const graph = loadWorldGraph()
    expect(roomOf(graph, PLAZA).trap).toBe(0)
    expect(roomOf(graph, PLAZA_EAST).trap).toBe(0)
    expect(roomOf(graph, DESERT_GATE).trap).toBe(0)
    expect(roomOf(graph, CHAOS_GATE).trap).toBe(49)
  })
})

describe('경계 실제 월드 — 도착 방 함정 번호에 따른 해제(D8)', () => {
  it('경계 뒤 trap 0 방으로 이동하면 경계가 꺼지고, 대기시간이 지나면 다시 경계가 성공한다', async () => {
    const w = buildWorld(PLAZA)
    await w.enter(A)

    expect(w.run(A, PREPARE)).toEqual([{ type: 'world:prepared' }])
    expect(w.liveRegistry.get(A)?.character.trapPrepare).toEqual({
      active: true,
      readyAt: START + INTERVAL,
    })

    expect(w.run(A, move('동'))).toEqual([
      expect.objectContaining({ type: 'world:room', roomId: PLAZA_EAST }),
    ])
    expect(w.liveRegistry.get(A)?.character.trapPrepare).toEqual({
      active: false,
      readyAt: START + INTERVAL,
    })
    expect(w.pending(A)).toMatchObject({
      currentRoom: PLAZA_EAST,
      trapPrepare: { active: false, readyAt: START + INTERVAL },
    })

    // 경계는 꺼졌지만 대기는 남는다 — "이미"가 아니라 대기 문구다.
    expect(w.run(A, PREPARE)).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: `${INTERVAL}초동안 기다리세요.`,
        correlationId: 'pp',
      },
    ])

    w.advance(INTERVAL)
    expect(w.run(A, PREPARE)).toEqual([{ type: 'world:prepared' }])
    expect(w.liveRegistry.get(A)?.character.trapPrepare).toEqual({
      active: true,
      readyAt: START + 2 * INTERVAL,
    })
  })

  it('경계 뒤 3601(trap 49)로 이동하면 경계가 남아 다시 경계가 "이미"로 거부된다', async () => {
    const w = buildWorld(DESERT_GATE)
    await w.enter(A)

    expect(w.run(A, PREPARE)).toEqual([{ type: 'world:prepared' }])
    expect(w.run(A, move('북'))).toEqual([
      expect.objectContaining({ type: 'world:room', roomId: CHAOS_GATE }),
    ])
    expect(w.liveRegistry.get(A)?.character).toMatchObject({
      currentRoom: CHAOS_GATE,
      trapPrepare: { active: true, readyAt: START + INTERVAL },
    })

    w.advance(INTERVAL)
    expect(w.run(A, PREPARE)).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: PREPARE_MESSAGES.already,
        correlationId: 'pp',
      },
    ])
    expect(PREPARE_MESSAGES.already).toBe('당신은 이미 함정들을 주의하고 있습니다.')
  })
})
