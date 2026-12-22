import { describe, it, expect } from 'vitest'
import { TALK_RESPONSE_MAX } from '../talk/talkCorpus.js'
import { talkObservedEventSchema, talkRepliedEventSchema } from './talkEvents.js'

/** 대화 이벤트 스키마(monster-keyword-talk Story 3, 스펙 §3.6) — 본인 결과와 방 관찰자 통지. */

const REPLIED = {
  type: 'talk:replied',
  creatureName: '포졸',
  reply: { kind: 'said', text: '안녕' },
}
const OBSERVED = {
  type: 'talk:observed',
  actor: { characterId: 'c1', name: '철수' },
  creatureName: '포졸',
  keyword: '임무',
  reply: { kind: 'said', text: '안녕' },
}

const parsesReplied = (value: unknown) => talkRepliedEventSchema.safeParse(value).success
const parsesObserved = (value: unknown) => talkObservedEventSchema.safeParse(value).success

const COMMON_REPLIES = [{ kind: 'said', text: '안녕' }, { kind: 'stare' }, { kind: 'shrug' }]

const BAD_REPLIES = [
  { kind: 'said' },
  { kind: 'said', text: '가'.repeat(TALK_RESPONSE_MAX + 1) },
  { kind: 'stare', text: '안녕' },
  { kind: 'nod' },
  null,
]

describe('talkRepliedEventSchema — 본인 결과', () => {
  it.each([...COMMON_REPLIES, { kind: 'silent' }])('응답 $kind를 받는다', (reply) => {
    const event = { ...REPLIED, reply }
    expect(talkRepliedEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    { kind: 'attack' },
    { kind: 'social', verb: '미소', perspective: 'target' },
    { kind: 'social', verb: '미소', perspective: 'observer', modifier: '가'.repeat(20) },
    { kind: 'given', itemName: '산삼' },
    { kind: 'giveRefused', reason: 'noTemplate' },
    { kind: 'giveRefused', reason: 'full' },
    { kind: 'giveRefused', reason: 'questItem' },
  ])('행동 %j를 받는다', (action) => {
    const event = { ...REPLIED, action }
    expect(talkRepliedEventSchema.parse(event)).toEqual(event)
  })

  it('응답 상한은 1024자이고 빈 응답은 받는다', () => {
    const said = (text: string) => ({ ...REPLIED, reply: { kind: 'said', text } })
    expect(TALK_RESPONSE_MAX).toBe(1024)
    expect(parsesReplied(said('가'.repeat(1024)))).toBe(true)
    expect(parsesReplied(said(''))).toBe(true)
  })

  it('응답·몬스터 이름의 색 코드와 백스페이스는 원문이라 받는다', () => {
    const reply = { kind: 'said', text: "'\u001b[31m레인\u001b[m'이 보냈나?" }
    expect(parsesReplied({ ...REPLIED, creatureName: '안개유련\b\b령', reply })).toBe(true)
  })

  it.each(BAD_REPLIES)('잘못된 응답을 거부한다(%#)', (reply) => {
    expect(parsesReplied({ ...REPLIED, reply })).toBe(false)
  })

  it.each([
    { kind: 'attack', itemName: '산삼' },
    { kind: 'social', verb: '미소' },
    { kind: 'social', verb: '미소', targeted: true },
    { kind: 'social', verb: '없는행동', perspective: 'target' },
    { kind: 'social', verb: '미소', perspective: 'target', modifier: '' },
    { kind: 'social', verb: '미소', perspective: 'target', modifier: '가'.repeat(21) },
    { kind: 'given', itemName: '' },
    { kind: 'giveRefused', reason: 'other' },
    // 유효한 행동에 여분 키 하나만 더한 것
    { kind: 'social', verb: '미소', perspective: 'target', targeted: true },
    { kind: 'given', itemName: '산삼', objectId: 1 },
    { kind: 'giveRefused', reason: 'full', itemName: '산삼' },
    { kind: 'cast', spell: '회복' },
    null,
  ])('잘못된 행동 %j를 거부한다', (action) => {
    expect(parsesReplied({ ...REPLIED, action })).toBe(false)
  })

  it('빈 이름·응답 누락·여분 키를 거부한다', () => {
    expect(parsesReplied({ ...REPLIED, creatureName: '' })).toBe(false)
    expect(parsesReplied({ ...REPLIED, reply: undefined })).toBe(false)
    expect(parsesReplied({ ...REPLIED, correlationId: 't1' })).toBe(false)
  })
})

describe('talkObservedEventSchema — 관찰자', () => {
  it.each(COMMON_REPLIES)('응답 $kind를 받는다', (reply) => {
    const event = { ...OBSERVED, reply }
    expect(talkObservedEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    { kind: 'attack' },
    { kind: 'social', verb: '미소', targeted: true },
    { kind: 'social', verb: '미소', targeted: false, modifier: '활짝' },
    { kind: 'given', itemName: '산삼' },
  ])('행동 %j를 받는다', (action) => {
    const event = { ...OBSERVED, action }
    expect(talkObservedEventSchema.parse(event)).toEqual(event)
  })

  it('keyword는 null(기본 대화)이거나 명령과 같은 1..32자다', () => {
    expect(parsesObserved({ ...OBSERVED, keyword: null })).toBe(true)
    expect(parsesObserved({ ...OBSERVED, keyword: '가'.repeat(32) })).toBe(true)
    expect(parsesObserved({ ...OBSERVED, keyword: '가'.repeat(33) })).toBe(false)
    expect(parsesObserved({ ...OBSERVED, keyword: '' })).toBe(false)
    expect(parsesObserved({ ...OBSERVED, keyword: '\u202E임무' })).toBe(false)
    expect(parsesObserved({ ...OBSERVED, keyword: undefined })).toBe(false)
  })

  it.each([...BAD_REPLIES, { kind: 'silent' }])('잘못된 응답을 거부한다(%#)', (reply) => {
    expect(parsesObserved({ ...OBSERVED, reply })).toBe(false)
  })

  it.each([
    { kind: 'giveRefused', reason: 'full' },
    { kind: 'social', verb: '미소', perspective: 'target' },
    { kind: 'social', verb: '미소', targeted: true, perspective: 'target' },
    { kind: 'given', itemName: '산삼', objectId: 1 },
    { kind: 'social', verb: '미소', targeted: true, modifier: '가'.repeat(21) },
    { kind: 'given', itemName: '' },
  ])('잘못된 행동 %j를 거부한다', (action) => {
    expect(parsesObserved({ ...OBSERVED, action })).toBe(false)
  })

  it('빈 이름·actor 누락·여분 키를 거부한다', () => {
    expect(parsesObserved({ ...OBSERVED, creatureName: '' })).toBe(false)
    expect(parsesObserved({ ...OBSERVED, actor: undefined })).toBe(false)
    expect(parsesObserved({ ...OBSERVED, actor: { ...OBSERVED.actor, level: 1 } })).toBe(false)
    expect(parsesObserved({ ...OBSERVED, correlationId: 't1' })).toBe(false)
  })
})
