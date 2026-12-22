import { describe, it, expect } from 'vitest'
import { hasFlag } from './door.js'
import { RELECT } from './roomFlags.js'
import { loadWorldGraph } from './worldGraph.js'

/**
 * 투표소 방 배치 실데이터 가드 — 투표 명령의 방 게이트(command11.c:202-205)가 기대는 방을 고정한다.
 * 목록이 바뀌면 월드 데이터 재생성이 방 플래그를 바꾼 것이므로 원인을 확인한다.
 */
describe('투표소 방 실데이터', () => {
  it('RELECT(mtype.h:335) 방은 1999 하나다', () => {
    const booths = [...loadWorldGraph().values()].filter((room) => hasFlag(room.flags, RELECT))

    expect(booths.map((room) => room.roomId)).toEqual([1999])
  })
})
