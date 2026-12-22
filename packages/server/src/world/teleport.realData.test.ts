import { describe, expect, it } from 'vitest'
import { hasFlag } from './door.js'
import { RONEPL } from './moveGates.js'
import { RONFML, RONMAR } from './roomFlags.js'
import { teleportCandidates } from './teleport.js'
import { loadWorldGraph } from './worldGraph.js'

/** 공간이동 목적지 실데이터 가드 — 레벨별 후보 수와 사적인 방이 후보에 없음을 고정한다(스펙 §1.1.2 실측). */

// 월드 그래프는 한 번만 적재한다(모든 테스트가 읽기만 한다).
const ROOMS = [...loadWorldGraph().values()]

describe('teleportCandidates 실데이터', () => {
  it.each([
    [1, 1545],
    [20, 1545],
    [25, 1544],
    [50, 1546],
  ])('레벨 %i의 후보는 %i개다', (level, count) => {
    expect(teleportCandidates(ROOMS, level)).toHaveLength(count)
  })

  it.each([
    ['패거리 전용(RONFML)', RONFML],
    ['기혼 전용(RONMAR)', RONMAR],
    ['1인 방(RONEPL)', RONEPL],
  ])('%s 방은 월드에 있지만 후보에는 없다', (_name, flag) => {
    const flagged = (rooms: typeof ROOMS) => rooms.filter((room) => hasFlag(room.flags, flag))
    expect(flagged(ROOMS).length).toBeGreaterThan(0)
    expect(flagged([...teleportCandidates(ROOMS, 50)])).toEqual([])
  })
})
