import { describe, it, expect } from 'vitest'
import { XINVIS, XNOSEE, XSECRT } from './door.js'
import { findExit } from './findExit.js'
import { PDINVI } from './hexFlags.js'
import { exitFlags, flagsHex, makeExit, makeRoom, NO_FLAGS } from './roomFixtures.testutil.js'

/**
 * 출구 이름 해석 테스트 — 오라클 `find_ext`(room.c:736-761).
 *
 * 규칙: 출구 목록 순서대로 이름 접두 일치(`strncmp(name, str, strlen(str))`)이면서 XNOSEE가 아니고,
 * 관찰자에게 PDINVI가 없으면 XINVIS도 아닌 출구를 세어 val번째를 고른다. XSECRT는 거르지 않는다.
 */

const DETECT_INVIS = flagsHex(PDINVI)

describe('findExit — find_ext 이식', () => {
  it('접두 일치하는 n번째 출구를 고른다', () => {
    const room = makeRoom({
      exits: [
        makeExit('서', exitFlags(), 10),
        makeExit('북', exitFlags(), 11),
        makeExit('북동', exitFlags(), 12),
      ],
    })
    expect(findExit(room, '북', 1, NO_FLAGS)?.targetRoomId).toBe(11)
    expect(findExit(room, '북', 2, NO_FLAGS)?.targetRoomId).toBe(12)
  })

  it('정확 일치만 하는 tryMove와 달리 `북` 입력이 `북동`도 고른다', () => {
    const room = makeRoom({ exits: [makeExit('북동', exitFlags(), 12)] })
    expect(findExit(room, '북', 1, NO_FLAGS)?.name).toBe('북동')
  })

  it('접두가 맞지 않으면 undefined', () => {
    const room = makeRoom({ exits: [makeExit('남', exitFlags(), 10)] })
    expect(findExit(room, '북', 1, NO_FLAGS)).toBeUndefined()
  })

  it('빈 query는 모든 출구에 접두 일치한다(strncmp 길이 0)', () => {
    const room = makeRoom({
      exits: [makeExit('서', exitFlags(), 10), makeExit('동', exitFlags(), 11)],
    })
    expect(findExit(room, '', 2, NO_FLAGS)?.targetRoomId).toBe(11)
  })

  it('서수가 0이거나 후보 수를 넘으면 undefined', () => {
    const room = makeRoom({
      exits: [makeExit('북', exitFlags(), 11), makeExit('북동', exitFlags(), 12)],
    })
    expect(findExit(room, '북', 0, NO_FLAGS)).toBeUndefined()
    expect(findExit(room, '북', 3, NO_FLAGS)).toBeUndefined()
    expect(findExit(room, '북', -1, NO_FLAGS)).toBeUndefined()
  })

  it('XNOSEE 출구는 고르지 않는다', () => {
    const room = makeRoom({
      exits: [makeExit('북', exitFlags(XNOSEE), 11), makeExit('북동', exitFlags(), 12)],
    })
    expect(findExit(room, '북', 1, NO_FLAGS)?.targetRoomId).toBe(12)
    // PDINVI가 있어도 XNOSEE는 걸러진다
    expect(findExit(room, '북', 2, DETECT_INVIS)).toBeUndefined()
  })

  it('PDINVI가 없으면 XINVIS 출구를 고르지 않는다', () => {
    const room = makeRoom({
      exits: [makeExit('북', exitFlags(XINVIS), 11), makeExit('북동', exitFlags(), 12)],
    })
    expect(findExit(room, '북', 1, NO_FLAGS)?.targetRoomId).toBe(12)
    expect(findExit(room, '북', 2, NO_FLAGS)).toBeUndefined()
  })

  it('PDINVI가 있으면 XINVIS 출구를 고른다', () => {
    const room = makeRoom({
      exits: [makeExit('북', exitFlags(XINVIS), 11), makeExit('북동', exitFlags(), 12)],
    })
    expect(findExit(room, '북', 1, DETECT_INVIS)?.targetRoomId).toBe(11)
    expect(findExit(room, '북', 2, DETECT_INVIS)?.targetRoomId).toBe(12)
  })

  it('XSECRT 출구는 이름으로 고를 수 있다', () => {
    const room = makeRoom({ exits: [makeExit('비밀문', exitFlags(XSECRT), 13)] })
    expect(findExit(room, '비밀', 1, NO_FLAGS)?.targetRoomId).toBe(13)
  })

  it('라이브 출구 객체 자체를 돌려준다(전이 함수가 in-place로 바꾸도록)', () => {
    const exit = makeExit('북', exitFlags(), 11)
    const room = makeRoom({ exits: [exit] })
    expect(findExit(room, '북', 1, NO_FLAGS)).toBe(exit)
  })

  it('출구가 없으면 undefined', () => {
    expect(findExit(makeRoom(), '북', 1, NO_FLAGS)).toBeUndefined()
  })
})
