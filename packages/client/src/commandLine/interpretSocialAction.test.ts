import { describe, it, expect } from 'vitest'
import { CHAT_TEXT_MAX } from 'shared/protocol'

import { interpretCommandLine } from './interpretCommandLine.js'
import { interpretSocialVerb } from './interpretSocialAction.js'

// 대상 단어 상한(shared CHAT_TARGET_MAX = 64)을 한 글자 넘는 단어.
const OVER_TARGET = 'a'.repeat(65)

describe('interpretCommandLine — 감정표현(chat:action, 스펙 §3.4·D9)', () => {
  it.each([
    ['웃어', { type: 'chat:action', action: '웃어' }],
    ['철수 웃어', { type: 'chat:action', action: '웃어', target: '철수', text: '철수' }],
    ['철수 크게 웃어', { type: 'chat:action', action: '웃어', target: '철수', text: '철수 크게' }],
    [
      '고블린 2 찔러',
      { type: 'chat:action', action: '찔러', target: '고블린', ordinal: 2, text: '고블린 2' },
    ],
    ['응', { type: 'chat:action', action: '응' }],
    ['웃', { type: 'chat:action', action: '웃어' }],
  ])('%s → chat:action', (line, expected) => {
    expect(interpretCommandLine(line)).toEqual({ kind: 'command', command: expected })
  })

  it('대상 질의는 토크나이저 소문자, 부사는 원문 그대로 싣는다', () => {
    expect(interpretCommandLine('Kim Big Smile 웃어')).toEqual({
      kind: 'command',
      command: { type: 'chat:action', action: '웃어', target: 'kim', text: 'Kim Big Smile' },
    })
  })

  it('대상 단어가 상한을 넘으면 target·ordinal을 빼고 text는 유지한다', () => {
    expect(interpretCommandLine(`${OVER_TARGET} 3 웃어`)).toEqual({
      kind: 'command',
      command: { type: 'chat:action', action: '웃어', text: `${OVER_TARGET} 3` },
    })
  })

  it('본문이 상한을 넘으면 송신하지 않고 너무 깁니다로 거부한다', () => {
    const head = '가'.repeat(CHAT_TEXT_MAX + 1)
    expect(interpretCommandLine(`${head} 웃어`)).toEqual({
      kind: 'reject',
      message: '너무 깁니다.',
    })
  })

  it('서수가 1 미만이면 target·ordinal을 함께 뺀다', () => {
    expect(interpretCommandLine('고블린 0 찔러')).toEqual({
      kind: 'command',
      command: { type: 'chat:action', action: '찔러', text: '고블린 0' },
    })
  })

  it('말하기 줄(끝이 마침표)은 방 말하기다', () => {
    const said = { type: 'chat:message', channel: 'say', text: '웃어.' }
    expect(interpretCommandLine('웃어.')).toEqual({ kind: 'command', command: said })
  })
})

describe('interpretSocialVerb — 정규 동사 좁힘', () => {
  const parsed = { verb: '보아', args: [], verbValue: 1 }

  it('감정표현 허용 목록 밖 동사는 passthrough다', () => {
    expect(interpretSocialVerb('없는동사', parsed, '')).toEqual({ kind: 'passthrough' })
  })

  it('허용 목록 안 동사는 chat:action으로 해석한다', () => {
    expect(interpretSocialVerb('보아', parsed, '')).toEqual({
      kind: 'command',
      command: { type: 'chat:action', action: '보아' },
    })
  })
})
