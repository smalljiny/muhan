import { describe, it, expect } from 'vitest'
import { describedEventSchema, serverEventSchema, titleEventSchema } from '../index.js'

/** 칭호·묘사 본인 결과 이벤트(스펙 §3.3)와 정보 결과 넷의 선택 키 title. */

const accepts = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success

const title = {
  type: 'character:title',
  change: 'current',
  name: '철수',
  class: 4,
  level: 1,
  title: null,
}

describe('character:title', () => {
  it.each(['current', 'set', 'cleared'])('change %s를 받는다', (change) => {
    expect(accepts(titleEventSchema, { ...title, change })).toBe(true)
    expect(accepts(serverEventSchema, { ...title, change })).toBe(true)
  })

  it.each([null, '{빨무한}검객'])('title %o를 받는다', (value) => {
    expect(titleEventSchema.parse({ ...title, title: value }).title).toBe(value)
  })

  it.each([
    ['다른 change', { change: 'removed' }],
    ['금지 문자가 든 title', { title: '검\u200D객' }],
    ['빈 title', { title: '' }],
    ['키 없는 title', { title: undefined }],
    ['빈 name', { name: '' }],
    ['level 0', { level: 0 }],
    ['정수가 아닌 class', { class: 1.5 }],
    ['correlationId', { correlationId: 'c1' }],
    ['여분 키', { extra: 1 }],
  ])('%s를 거부한다', (_label, patch) => {
    expect(accepts(titleEventSchema, { ...title, ...patch })).toBe(false)
  })
})

describe('character:described', () => {
  // 좁히지 않는다(D10) — 금지 문자·긴 값도 받는다.
  it.each(['', '웃으며 ', '검\u200D객 ', 'a'.repeat(200)])(
    'description %o를 받는다',
    (description) => {
      const event = { type: 'character:described', description }
      expect(describedEventSchema.parse(event)).toEqual(event)
      expect(accepts(serverEventSchema, event)).toBe(true)
    },
  )

  it.each([{ correlationId: 'c1' }, { extra: 1 }, { description: null }])(
    '%o를 거부한다',
    (patch) => {
      const event = { type: 'character:described', description: '', ...patch }
      expect(accepts(describedEventSchema, event)).toBe(false)
    },
  )
})

describe('info:result 선택 키 title', () => {
  const self = { name: '철수', level: 1, class: 4 }
  const who = { ...self, race: 1 }
  const vitals = { hpCurrent: 1, hpMax: 1, mpCurrent: 0, mpMax: 0, gold: 0, defense: 0 }
  const info = (action: string, rest: object) => ({ type: 'info:result', action, ...rest })
  const players = (extra: object) => [{ ...who, marked: false, familyId: null, familyName: null, ...extra }]
  const markers = {
    hidden: false,
    poisoned: false,
    charmed: false,
    silenced: false,
    diseased: false,
  }
  const health = { ...self, ...vitals, markers, expLabel: 'goal', expValue: 0, description: '' }
  const sheet = {
    ...who,
    ...vitals,
    chaos: false,
    alignmentBand: 'neutral',
    stats: [1, 1, 1, 1, 1],
    experience: 0,
    expRemaining: 0,
    weight: 0,
    itemCount: 0,
    weaponProficiency: [0, 0, 0, 0, 0],
    realmProficiency: [0, 0, 0, 0],
    spells: [],
    effects: [],
    questProgress: 0,
    playedSeconds: 0,
  }

  it.each([
    ['who', (extra: object) => info('who', { layout: 'wide', players: players(extra) })],
    ['whois', (extra: object) => info('whois', { ...who, gender: 'male', age: 18, ...extra })],
    ['health', (extra: object) => info('health', { ...health, ...extra })],
    ['info', (extra: object) => info('info', { ...sheet, ...extra })],
  ])('%s — 키가 없거나 칭호 원문이면 받고 빈 값·금지 문자는 거부한다', (_action, build) => {
    expect(accepts(serverEventSchema, build({}))).toBe(true)
    expect(accepts(serverEventSchema, build({ title: '{빨무한}검객' }))).toBe(true)
    expect(accepts(serverEventSchema, build({ title: '' }))).toBe(false)
    expect(accepts(serverEventSchema, build({ title: '검\u200D객' }))).toBe(false)
  })
})
