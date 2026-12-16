import { describe, it, expect } from 'vitest'
import { hasFlag, XCLOSD, XCLOSS, XLOCKS } from './door.js'
import { loadWorldGraph } from './worldGraph.js'

/**
 * 출구 재설정(check_exits) 실데이터 가드 — 입장 훅이 재설정할 수 있는 출구 수와 OQ1 출구를 고정한다.
 *
 * - XCLOSS 또는 XLOCKS(능력) 출구는 입장 시 만료되면 닫히거나 잠긴다. 수가 바뀌면 월드 데이터 재생성이
 *   문 데이터를 바꾼 것이므로 원인을 확인한다.
 * - `XCLOSD ∧ ¬XCLOSS ∧ ¬XLOCKS` 출구는 재설정되지 않아 한 번 열면 재부팅 전까지 열린 채다(OQ1 divergence,
 *   `checkExits.ts` 머리 주석). 그런 출구는 방 15 '로손' 하나뿐이어야 한다.
 */

// 월드 그래프는 한 번만 적재한다(두 테스트 모두 출구 flags를 읽기만 한다).
const EXITS = [...loadWorldGraph().values()].flatMap((room) =>
  room.exits.map((exit) => ({ roomId: room.roomId, exit })),
)

function allExits() {
  return EXITS
}

describe('checkRoomExits 실데이터', () => {
  it('XCLOSS 또는 XLOCKS 출구 수를 고정한다', () => {
    const closable = allExits().filter(
      ({ exit }) => hasFlag(exit.flags, XCLOSS) || hasFlag(exit.flags, XLOCKS),
    )

    expect(closable.length).toMatchInlineSnapshot(`95`)
  })

  it('닫혀 있지만 재설정 능력이 없는 출구는 방 15 로손 하나뿐이다(OQ1)', () => {
    const stuckOpenable = allExits()
      .filter(
        ({ exit }) =>
          hasFlag(exit.flags, XCLOSD) &&
          !hasFlag(exit.flags, XCLOSS) &&
          !hasFlag(exit.flags, XLOCKS),
      )
      .map(({ roomId, exit }) => ({ roomId, name: exit.name }))

    expect(stuckOpenable).toEqual([{ roomId: 15, name: '로손' }])
  })
})
