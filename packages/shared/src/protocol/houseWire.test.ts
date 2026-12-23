import { describe, it, expect } from 'vitest'
import { clientCommandSchema, HOUSE_INVITES_MAX, HOUSE_TEXT, serverEventSchema } from '../index.js'

/** 초대 명령·이벤트의 와이어 등록(private-house-invite 스펙 §3.4). 규칙은 개별 스키마 테스트가 맡는다. */

const LIST = { type: 'house:inviteList', names: ['가람', 'arin'] }
const CHANGED = { type: 'house:inviteChanged', name: '가람', change: 'first' }

describe('clientCommandSchema — 초대', () => {
  it.each([
    { type: 'house:invite', target: '' },
    { type: 'house:invite', target: '가람', id: 'h1' },
  ])('%o를 받는다', (command) => {
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })
})

describe('serverEventSchema — 초대', () => {
  it.each([LIST, CHANGED])('$type 이벤트를 받는다', (event) => {
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it('결혼 이벤트가 유니온에 남아 있다', () => {
    const event = { type: 'marriage:result', result: { kind: 'spouseGone' } }
    expect(serverEventSchema.parse(event)).toEqual(event)
  })
})

describe('공개 export', () => {
  it('서버·클라이언트가 함께 쓰는 문구 표와 상한을 내보낸다', () => {
    expect(HOUSE_TEXT.noHouse).toBe('당신은 사용할 권한이 없습니다.')
    expect(HOUSE_INVITES_MAX).toBe(10)
  })
})
