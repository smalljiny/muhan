import { describe, it, expect } from 'vitest'
import { hasFlag } from './door.js'
import { RPAWNS, RREPAI, RSHOPP } from './roomFlags.js'
import { loadWorldGraph } from './worldGraph.js'

/**
 * 상점 방 배치 실데이터 가드 — 상점 명령이 기대는 방 배치를 고정한다.
 *
 * - RSHOPP 방은 진열 목록을 roomId+1 방(창고)에서 읽는다(command7.c list·buy). 17곳 모두 창고 방이 있어야 한다.
 * - RPAWNS(전당포)는 방 1004 하나, RREPAI(수리점)는 방 1025 하나다.
 * 수가 바뀌면 월드 데이터 재생성이 방 플래그를 바꾼 것이므로 원인을 확인한다.
 */

// 월드 그래프는 한 번만 적재한다(모든 테스트가 방 flags를 읽기만 한다).
const GRAPH = loadWorldGraph()
const ROOMS = [...GRAPH.values()]

function roomIdsWith(bit: number): number[] {
  return ROOMS.filter((room) => hasFlag(room.flags, bit))
    .map((room) => room.roomId)
    .sort((a, b) => a - b)
}

const SHOP_ROOMS = [
  618, 715, 1010, 1012, 1023, 1029, 1031, 1044, 1046, 1048, 1071, 1077, 2651, 3188, 3297, 3374,
  3476,
]

describe('상점 방 실데이터', () => {
  it('RSHOPP 방은 17곳이다', () => {
    expect(roomIdsWith(RSHOPP)).toEqual(SHOP_ROOMS)
  })

  it.each(SHOP_ROOMS)('RSHOPP 방 %i은 roomId+1 창고 방을 가진다', (roomId) => {
    expect(GRAPH.has(roomId + 1)).toBe(true)
  })

  it('RPAWNS 방은 1004 하나다', () => {
    expect(roomIdsWith(RPAWNS)).toEqual([1004])
  })

  it('RREPAI 방은 1025 하나다', () => {
    expect(roomIdsWith(RREPAI)).toEqual([1025])
  })
})
