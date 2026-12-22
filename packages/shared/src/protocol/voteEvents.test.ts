import { describe, it, expect } from 'vitest'
import { serverEventSchema, voteComposingEventSchema, voteRecordedEventSchema } from './index.js'

/** 투표 이벤트 스키마(vote-booth-ballot 스펙 §3.6). 원본 위치: `vote_cmnd`, `command11.c:252-388`. */

const composing = (over: Record<string, unknown> = {}) => ({
  type: 'vote:composing',
  revision: 1,
  questions: ['1. 첫 문항', '2. 둘째 문항'],
  alreadyVoted: false,
  ...over,
})

describe('vote:composing', () => {
  it.each([
    ['첫 투표', composing()],
    ['이미 투표함', composing({ alreadyVoted: true })],
    ['문항 79개', composing({ questions: Array.from({ length: 79 }, () => '가') })],
    ['500자 문항', composing({ questions: ['가'.repeat(500)] })],
    // 운영자가 쓴 저장 값이라 길이만 본다(finger:result.name 선례).
    ['금지 문자가 든 문항', composing({ questions: ['가\u202e나\u200d다\n라'] })],
  ])('%s — 스키마와 serverEventSchema가 그대로 받는다', (_name, event) => {
    expect(voteComposingEventSchema.parse(event)).toEqual(event)
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    ['문항 0개', { questions: [] }],
    ['문항 80개', { questions: Array.from({ length: 80 }, () => '가') }],
    ['501자 문항', { questions: ['가'.repeat(501)] }],
    ['빈 문항', { questions: ['1. 첫 문항', ''] }],
    ['questions null', { questions: null }],
    ['revision 0', { revision: 0 }],
    ['revision 소수', { revision: 1.5 }],
    ['alreadyVoted 누락', { alreadyVoted: undefined }],
    ['불리언이 아닌 alreadyVoted', { alreadyVoted: 1 }],
    ['모르는 키', { correlationId: 'cmd-1' }],
  ])('%s을(를) 거부한다', (_name, over) => {
    expect(voteComposingEventSchema.safeParse(composing(over)).success).toBe(false)
    expect(serverEventSchema.safeParse(composing(over)).success).toBe(false)
  })
})

describe('vote:recorded', () => {
  it('필드 없이 스키마와 serverEventSchema가 그대로 받는다', () => {
    const event = { type: 'vote:recorded' }
    expect(voteRecordedEventSchema.parse(event)).toEqual(event)
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it('모르는 키를 거부한다', () => {
    const event = { type: 'vote:recorded', choices: 'A' }
    expect(voteRecordedEventSchema.safeParse(event).success).toBe(false)
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })
})
