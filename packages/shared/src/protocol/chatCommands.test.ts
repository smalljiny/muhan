import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { CHARACTER_NAME_MAX, CHAT_TEXT_MAX } from './payloads.js'

/**
 * 채팅 명령 와이어 계약(chat-channels-and-tell 스펙 §2.2·D1). 방 채팅 chat:message는 say·yell·pose만
 * 받고, 잡담·환호는 chat:global, 이야기·대답·듣기거부는 chat:tell·chat:reply·chat:ignore로 받는다.
 * 모두 등록된 clientCommandSchema union을 거쳐 판정한다.
 */

function parses(cmd: unknown): boolean {
  return clientCommandSchema.safeParse(cmd).success
}

describe('chat:message 채널', () => {
  it.each(['say', 'yell', 'pose'])('%s 채널을 통과시킨다', (channel) => {
    expect(parses({ type: 'chat:message', channel, text: '안녕' })).toBe(true)
  })

  // 잡담은 게이트·비용이 있는 전역 채널이라 chat:global로 옮겼다(D1).
  it('broadcast 채널을 거부한다', () => {
    expect(parses({ type: 'chat:message', channel: 'broadcast', text: '안녕' })).toBe(false)
  })
})

describe('chat:global', () => {
  it.each(['broadcast', 'cheer'])('%s 채널을 통과시킨다', (channel) => {
    expect(parses({ type: 'chat:global', channel, text: '안녕' })).toBe(true)
  })

  it('id를 실어도 통과한다', () => {
    expect(parses({ type: 'chat:global', channel: 'cheer', text: '만세', id: 'c1' })).toBe(true)
  })

  it('모르는 채널(shout)을 거부한다', () => {
    expect(parses({ type: 'chat:global', channel: 'shout', text: '안녕' })).toBe(false)
  })

  it('빈 text를 거부한다', () => {
    expect(parses({ type: 'chat:global', channel: 'broadcast', text: '' })).toBe(false)
  })

  it('CHAT_TEXT_MAX자 text는 통과하고 + 1자는 거부한다', () => {
    const base = { type: 'chat:global', channel: 'broadcast' }
    expect(parses({ ...base, text: 'ㄱ'.repeat(CHAT_TEXT_MAX) })).toBe(true)
    expect(parses({ ...base, text: 'ㄱ'.repeat(CHAT_TEXT_MAX + 1) })).toBe(false)
  })
})

describe('chat:tell', () => {
  it('CHARACTER_NAME_MAX자 target은 통과한다', () => {
    expect(
      parses({ type: 'chat:tell', target: '가'.repeat(CHARACTER_NAME_MAX), text: '안녕' }),
    ).toBe(true)
  })

  it('CHARACTER_NAME_MAX + 1자 target은 거부한다', () => {
    expect(
      parses({ type: 'chat:tell', target: '가'.repeat(CHARACTER_NAME_MAX + 1), text: '안녕' }),
    ).toBe(false)
  })

  it('빈 target을 거부한다', () => {
    expect(parses({ type: 'chat:tell', target: '', text: '안녕' })).toBe(false)
  })

  it('빈 text를 거부한다', () => {
    expect(parses({ type: 'chat:tell', target: '철수', text: '' })).toBe(false)
  })

  it('CHAT_TEXT_MAX + 1자 text를 거부한다', () => {
    expect(
      parses({ type: 'chat:tell', target: '철수', text: 'ㄱ'.repeat(CHAT_TEXT_MAX + 1) }),
    ).toBe(false)
  })
})

describe('chat:reply', () => {
  it('text가 있으면 통과한다', () => {
    expect(parses({ type: 'chat:reply', text: '고마워', id: 'r1' })).toBe(true)
  })

  it('text가 없으면 거부한다', () => {
    expect(parses({ type: 'chat:reply' })).toBe(false)
  })

  it('빈 text를 거부한다', () => {
    expect(parses({ type: 'chat:reply', text: '' })).toBe(false)
  })
})

describe('chat:ignore', () => {
  it('target을 생략하면(목록 조회) 통과한다', () => {
    expect(parses({ type: 'chat:ignore' })).toBe(true)
  })

  it('target이 있으면 통과한다', () => {
    expect(parses({ type: 'chat:ignore', target: '철수' })).toBe(true)
  })

  it('빈 target과 CHARACTER_NAME_MAX + 1자 target을 거부한다', () => {
    expect(parses({ type: 'chat:ignore', target: '' })).toBe(false)
    expect(parses({ type: 'chat:ignore', target: '가'.repeat(CHARACTER_NAME_MAX + 1) })).toBe(false)
  })
})

describe('새 채팅 명령 strict', () => {
  it.each([
    ['chat:global', { type: 'chat:global', channel: 'broadcast', text: '안녕' }],
    ['chat:tell', { type: 'chat:tell', target: '철수', text: '안녕' }],
    ['chat:reply', { type: 'chat:reply', text: '안녕' }],
    ['chat:ignore', { type: 'chat:ignore' }],
  ])('%s는 모르는 키를 거부한다', (_label, cmd) => {
    expect(parses(cmd)).toBe(true)
    expect(parses({ ...cmd, extra: 1 })).toBe(false)
  })
})
