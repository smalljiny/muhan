import { describe, it, expect } from 'vitest'
import { clientCommandSchema, serverEventSchema, TALK_TEXT } from '../index.js'

/** 대화 와이어(monster-keyword-talk Story 3, 스펙 §3.6) — 판별 유니온 등록과 배럴 노출. */

describe('판별 유니온 등록', () => {
  it.each([
    { type: 'talk:ask', target: '포졸' },
    { type: 'talk:ask', target: '포졸', ordinal: 2, keyword: '임무', id: 't1' },
    { type: 'talk:ask', instanceId: '64:c0', keyword: '임무' },
  ])('clientCommandSchema가 $type 명령을 받아 같은 값으로 돌려준다', (command) => {
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })

  it('clientCommandSchema가 대상 지목이 없는 talk:ask를 거부한다', () => {
    expect(clientCommandSchema.safeParse({ type: 'talk:ask' }).success).toBe(false)
  })

  it.each([
    { type: 'talk:replied', creatureName: '포졸', reply: { kind: 'silent' } },
    {
      type: 'talk:replied',
      creatureName: '포졸',
      reply: { kind: 'said', text: '안녕' },
      action: { kind: 'given', itemName: '산삼' },
    },
    {
      type: 'talk:observed',
      actor: { characterId: 'c1', name: '철수' },
      creatureName: '포졸',
      keyword: null,
      reply: { kind: 'stare' },
    },
  ])('serverEventSchema가 $type 이벤트를 받아 같은 값으로 돌려준다', (event) => {
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it('serverEventSchema가 silent 응답의 talk:observed를 거부한다', () => {
    const event = {
      type: 'talk:observed',
      actor: { characterId: 'c1', name: '철수' },
      creatureName: '포졸',
      keyword: '임무',
      reply: { kind: 'silent' },
    }
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })

  it('TALK_TEXT를 배럴이 노출한다', () => {
    expect(TALK_TEXT.notHere).toBe('그런 것은 여기 없습니다.')
  })
})
