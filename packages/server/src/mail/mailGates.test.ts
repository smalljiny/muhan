import { describe, it, expect } from 'vitest'
import { hasFlag } from '../world/door.js'
import { RNOKIL } from '../world/moveGates.js'
import { RPOSTO } from '../world/roomFlags.js'
import { roomFlags } from '../world/roomFixtures.testutil.js'
import { checkMailSendSync, checkPostOffice } from './mailGates.js'

/**
 * 우편 동기 게이트 원문 표 — post.c print 인자(앞뒤 줄바꿈 버림). 원문 대조:
 * `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/post.c | sed -n '28,194p'`.
 * 다층 guard — 각 거부는 앞 게이트를 모두 통과한 입력에서 나온다.
 */
const POST_OFFICE = roomFlags(RPOSTO)
const PLAIN_ROOM = roomFlags()

describe('RPOSTO — mtype.h 우체국 방 비트', () => {
  it('RPOSTO는 10이다', () => {
    expect(RPOSTO).toBe(10)
  })

  it('비트 10만 켠 방은 우체국이고 비트 11(RNOKIL)만 켠 방은 아니다', () => {
    expect(hasFlag(roomFlags(10), RPOSTO)).toBe(true)
    expect(hasFlag(roomFlags(RNOKIL), RPOSTO)).toBe(false)
    expect(checkPostOffice(roomFlags(10), 'read')).toEqual({ ok: true })
    expect(checkPostOffice(roomFlags(11), 'read')).toEqual({
      ok: false,
      message: '이곳은 우체국이 아닙니다.',
    })
  })
})

describe('checkMailSendSync — postsend 판정 순서(post.c:39-47)', () => {
  it.each([
    {
      line: 'post.c:40',
      name: '우체국 아님 + 인자 없음 → 우체국이 먼저',
      roomFlags: PLAIN_ROOM,
      recipient: undefined,
      message: '여기는 우체국이 아닙니다.',
    },
    {
      line: 'post.c:40',
      name: '우체국 아님 + 인자 있음',
      roomFlags: PLAIN_ROOM,
      recipient: '철수',
      message: '여기는 우체국이 아닙니다.',
    },
    {
      line: 'post.c:45',
      name: '우체국 + 인자 없음',
      roomFlags: POST_OFFICE,
      recipient: undefined,
      message: '누구한테 편지를 보내시려구요?',
    },
    {
      line: 'post.c:45',
      name: '우체국 + 빈 인자',
      roomFlags: POST_OFFICE,
      recipient: '',
      message: '누구한테 편지를 보내시려구요?',
    },
  ])('$line $name', ({ roomFlags: flags, recipient, message }) => {
    expect(checkMailSendSync({ roomFlags: flags, recipient })).toEqual({ ok: false, message })
  })

  it('우체국 + 인자 있음 → 통과', () => {
    expect(checkMailSendSync({ roomFlags: POST_OFFICE, recipient: '철수' })).toEqual({ ok: true })
  })
})

describe('checkPostOffice — postread·postdelete 우체국 게이트', () => {
  it.each([
    { line: 'post.c:144', action: 'read' as const, message: '이곳은 우체국이 아닙니다.' },
    { line: 'post.c:183', action: 'delete' as const, message: '이곳은 우체국이 아닙니다.' },
  ])('$line $action — 우체국 아님 → 거부(보내기 문구 "여기는"과 다름)', ({ action, message }) => {
    const result = checkPostOffice(PLAIN_ROOM, action)
    expect(result).toEqual({ ok: false, message })
    expect(result).not.toEqual({ ok: false, message: '여기는 우체국이 아닙니다.' })
  })

  it.each(['read', 'delete'] as const)('%s — 우체국 → 통과', (action) => {
    expect(checkPostOffice(POST_OFFICE, action)).toEqual({ ok: true })
  })
})
