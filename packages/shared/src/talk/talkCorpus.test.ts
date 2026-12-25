import { describe, it, expect } from 'vitest'
import {
  TALK_KEY_MAX,
  TALK_RESPONSE_MAX,
  talkActionSchema,
  talkCorpusSchema,
  talkEntrySchema,
} from './talkCorpus.js'

/** 대화 자원 경계 스키마(monster-keyword-talk §3.3) — 갈래별 통과·엄격성·상한. */

const entry = { key: '안녕', response: '반갑네.', action: null }

function corpus(files: Record<string, unknown>): Record<string, unknown> {
  return { generatedFrom: 'legacy/muhan/objmon/talk', encoding: 'EUC-KR→UTF-8', files }
}

describe('talkActionSchema', () => {
  const valid = [
    { kind: 'attack' },
    { kind: 'social', verb: '뽀뽀', targetPlayer: true },
    { kind: 'social', verb: '울어', targetPlayer: false },
    { kind: 'cast', spell: '회복' },
    { kind: 'give', objectId: 867 },
  ]

  it.each(valid)('$kind 갈래가 값 그대로 통과한다', (action) => {
    expect(talkActionSchema.parse(action)).toEqual(action)
  })

  it.each(valid)('$kind 갈래에 여분 키가 있으면 거부한다', (action) => {
    expect(talkActionSchema.safeParse({ ...action, extra: 1 }).success).toBe(false)
  })

  it.each([
    ['행동 표 밖 동사', { kind: 'social', verb: '없는행동', targetPlayer: false }],
    ['targetPlayer 누락', { kind: 'social', verb: '뽀뽀' }],
    ['알 수 없는 갈래', { kind: 'steal' }],
    ['빈 주문 이름', { kind: 'cast', spell: '' }],
    ['주문 이름 21자', { kind: 'cast', spell: '가'.repeat(21) }],
    ['objectId 0', { kind: 'give', objectId: 0 }],
    ['objectId 음수', { kind: 'give', objectId: -1 }],
    ['objectId 소수', { kind: 'give', objectId: 1.5 }],
  ])('%s — 거부한다', (_name, action) => {
    expect(talkActionSchema.safeParse(action).success).toBe(false)
  })
})

describe('talkEntrySchema', () => {
  it('action이 null인 항목과 빈 응답이 통과한다', () => {
    expect(talkEntrySchema.parse(entry)).toEqual(entry)
    expect(talkEntrySchema.safeParse({ ...entry, response: '' }).success).toBe(true)
  })

  it('키·응답은 상한까지 통과하고 한 글자라도 넘으면 거부한다', () => {
    expect(TALK_KEY_MAX).toBe(20)
    expect(TALK_RESPONSE_MAX).toBe(1024)
    const at = { key: '가'.repeat(20), response: '가'.repeat(1024), action: null }
    expect(talkEntrySchema.safeParse(at).success).toBe(true)
    expect(talkEntrySchema.safeParse({ ...at, key: '가'.repeat(21) }).success).toBe(false)
    expect(talkEntrySchema.safeParse({ ...at, response: '가'.repeat(1025) }).success).toBe(false)
  })

  it('빈 키·여분 키·action 누락을 거부한다', () => {
    expect(talkEntrySchema.safeParse({ ...entry, key: '' }).success).toBe(false)
    expect(talkEntrySchema.safeParse({ ...entry, ghost: true }).success).toBe(false)
    expect(talkEntrySchema.safeParse({ key: '안녕', response: '반갑네.' }).success).toBe(false)
  })
})

describe('talkCorpusSchema', () => {
  it('파일별 항목 목록이 통과한다(빈 목록 포함)', () => {
    const value = corpus({ '포졸-57': [entry], '행인-1': [] })
    expect(talkCorpusSchema.parse(value)).toEqual(value)
  })

  it('항목은 64개까지 통과하고 65개면 거부한다', () => {
    const files = (n: number) => corpus({ '포졸-57': Array.from({ length: n }, () => entry) })
    expect(talkCorpusSchema.safeParse(files(64)).success).toBe(true)
    expect(talkCorpusSchema.safeParse(files(65)).success).toBe(false)
  })

  it('파일 이름은 1~80자만 통과한다', () => {
    expect(talkCorpusSchema.safeParse(corpus({ ['가'.repeat(80)]: [] })).success).toBe(true)
    expect(talkCorpusSchema.safeParse(corpus({ ['가'.repeat(81)]: [] })).success).toBe(false)
    expect(talkCorpusSchema.safeParse(corpus({ '': [] })).success).toBe(false)
  })

  it('최상위 여분 키와 files 누락을 거부한다', () => {
    expect(talkCorpusSchema.safeParse({ ...corpus({}), extra: 1 }).success).toBe(false)
    expect(talkCorpusSchema.safeParse({ generatedFrom: 'x', encoding: 'y' }).success).toBe(false)
  })
})
