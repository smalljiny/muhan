import { describe, expect, it } from 'vitest'
import { SPELL_NAME_MAX } from '../talk/talkCorpus.js'
import { talkObservedEventSchema, talkRepliedEventSchema } from './talkEvents.js'

/** 대화 이벤트의 주문 행동 variant(monster-talk-cast 스펙 §3.6) — 본인은 수치를 받고 관찰자는 받지 않는다. */

const REPLIED = {
  type: 'talk:replied',
  creatureName: '포졸',
  reply: { kind: 'said', text: '안녕' },
}
const OBSERVED = {
  type: 'talk:observed',
  actor: { characterId: 'c1', name: '철수' },
  creatureName: '포졸',
  keyword: '치료',
  reply: { kind: 'said', text: '안녕' },
}

const parsesReplied = (action: unknown) =>
  talkRepliedEventSchema.safeParse({ ...REPLIED, action }).success
const parsesObserved = (action: unknown) =>
  talkObservedEventSchema.safeParse({ ...OBSERVED, action }).success
const cast = (result: unknown, spellName: unknown = '회복') => ({ kind: 'cast', spellName, result })

const COMMON_RESULTS = [
  { kind: 'buff', effect: 'protection' },
  { kind: 'buff', effect: 'earthShield' },
  { kind: 'light' },
  { kind: 'debuff', effect: 'befuddle' },
  { kind: 'debuff', effect: 'fear' },
]

const ACTOR_RESULTS = [
  { kind: 'support', effect: { kind: 'heal', amount: 0 } },
  { kind: 'support', effect: { kind: 'fullHeal' } },
  { kind: 'support', effect: { kind: 'restore', amount: 7, manaRestored: true } },
  { kind: 'support', effect: { kind: 'cure', status: 'poison' } },
  ...COMMON_RESULTS,
  { kind: 'offensive', damage: 0, died: false },
  { kind: 'offensive', damage: 12, died: true },
]

const SEEN_RESULTS = [
  { kind: 'support' },
  ...COMMON_RESULTS,
  { kind: 'offensive', died: false },
  { kind: 'offensive', died: true },
]

// 본인·관찰자 모두 거부하는 결과.
const BAD_RESULTS = [
  { kind: 'light', effect: 'light' },
  { kind: 'buff', effect: 'light' },
  { kind: 'buff' },
  { kind: 'buff', effect: 'bless', duration: 300 },
  { kind: 'debuff', effect: 'blind' },
  { kind: 'debuff', effect: 'charm' },
  { kind: 'debuff' },
  { kind: 'debuff', effect: 'fear', duration: 9 },
  { kind: 'offensive' },
  { kind: 'failed' },
  null,
  undefined,
]

const BAD_SPELL_NAMES = ['', '가'.repeat(SPELL_NAME_MAX + 1), null]

describe('talk:replied 주문 행동', () => {
  it.each(ACTOR_RESULTS)('결과 %j를 그대로 받는다', (result) => {
    const event = { ...REPLIED, action: cast(result) }
    expect(talkRepliedEventSchema.parse(event)).toEqual(event)
  })

  it.each([{ kind: 'castRefused' }, { kind: 'castApology' }])('$kind를 받는다', (action) => {
    const event = { ...REPLIED, action }
    expect(talkRepliedEventSchema.parse(event)).toEqual(event)
    expect(parsesReplied({ ...action, spellName: '회복' })).toBe(false)
  })

  it.each([
    ...BAD_RESULTS,
    { kind: 'support' },
    { kind: 'support', effect: { kind: 'heal', amount: -1 } },
    { kind: 'offensive', damage: -1, died: false },
    { kind: 'offensive', damage: 1.5, died: false },
    { kind: 'offensive', damage: 1 },
    { kind: 'offensive', died: true },
  ])('잘못된 결과 %j를 거부한다', (result) => {
    expect(parsesReplied(cast(result))).toBe(false)
  })
})

describe('talk:observed 주문 행동', () => {
  it.each(SEEN_RESULTS)('결과 %j를 그대로 받는다', (result) => {
    const event = { ...OBSERVED, action: cast(result) }
    expect(talkObservedEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    ...BAD_RESULTS,
    { kind: 'support', effect: { kind: 'heal', amount: 3 } },
    { kind: 'offensive', damage: 12, died: false },
  ])('수치가 실렸거나 잘못된 결과 %j를 거부한다', (result) => {
    expect(parsesObserved(cast(result))).toBe(false)
  })

  it.each([{ kind: 'castRefused' }, { kind: 'castApology' }])(
    '$kind는 관찰자에게 없다',
    (action) => {
      expect(parsesObserved(action)).toBe(false)
    },
  )
})

describe('주문 행동 공통 필드', () => {
  const light = { kind: 'light' }

  it('주문 이름은 1자부터 20자까지다', () => {
    expect(SPELL_NAME_MAX).toBe(20)
    for (const name of ['빛', '가'.repeat(20)]) {
      expect(parsesReplied(cast(light, name))).toBe(true)
      expect(parsesObserved(cast(light, name))).toBe(true)
    }
  })

  it.each(BAD_SPELL_NAMES)('주문 이름 %j를 거부한다', (name) => {
    expect(parsesReplied(cast(light, name))).toBe(false)
    expect(parsesObserved(cast(light, name))).toBe(false)
  })

  it.each([
    { kind: 'cast', spell: '회복' },
    { ...cast(light), spell: '회복' },
  ])('자원 형태나 여분 키가 든 %j를 거부한다', (action) => {
    expect(parsesReplied(action)).toBe(false)
    expect(parsesObserved(action)).toBe(false)
  })
})
