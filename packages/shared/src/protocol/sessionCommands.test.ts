import { describe, expect, it } from 'vitest'
import { clientCommandSchema, serverEventSchema } from '../index.js'

const CREATE = {
  type: 'session:createCharacter',
  name: '한별',
  gender: 1,
  class: 2,
  race: 3,
  stats: [12, 10, 12, 10, 10],
  weapon: 2,
  alignment: 1,
}

const DELETE = { type: 'session:deleteCharacter', characterId: 'char-1', confirm: '찐짜로' }

const accepts = (frame: object): boolean => clientCommandSchema.safeParse(frame).success

describe('session:createCharacter', () => {
  it.each([
    ['name', 'x', 'x'.repeat(256), '', 'x'.repeat(257)],
    ['gender', 1, 2, 0, 3],
    ['class', 1, 8, 0, 9],
    ['race', 1, 8, 0, 9],
    ['weapon', 1, 5, 0, 6],
    ['alignment', 1, 2, 0, 3],
  ])('%s은 양 끝을 받고 그 바깥을 거부한다', (field, low, high, below, above) => {
    expect(accepts({ ...CREATE, [field]: low })).toBe(true)
    expect(accepts({ ...CREATE, [field]: high })).toBe(true)
    expect(accepts({ ...CREATE, [field]: below })).toBe(false)
    expect(accepts({ ...CREATE, [field]: above })).toBe(false)
  })

  it.each([0, 1, 2, 3, 4])('%i번째 능력치는 3과 18을 받고 2와 19를 거부한다', (index) => {
    // 나머지는 가장 낮은 값이라 합은 언제나 54 이하다.
    const withStat = (value: number) => ({
      ...CREATE,
      stats: [3, 3, 3, 3, 3].map((low, i) => (i === index ? value : low)),
    })

    expect(accepts(withStat(3))).toBe(true)
    expect(accepts(withStat(18))).toBe(true)
    expect(accepts(withStat(2))).toBe(false)
    expect(accepts(withStat(19))).toBe(false)
  })

  it('능력치의 합은 54까지 받고 55를 거부한다', () => {
    expect(accepts({ ...CREATE, stats: [12, 10, 12, 10, 10] })).toBe(true)
    expect(accepts({ ...CREATE, stats: [13, 10, 12, 10, 10] })).toBe(false)
  })

  it.each([
    ['능력치 넷', { stats: [10, 10, 10, 10] }],
    ['능력치 여섯', { stats: [9, 9, 9, 9, 9, 9] }],
    ['소수 능력치', { stats: [10.5, 10, 10, 10, 10] }],
    ['소수 직업', { class: 1.5 }],
    ['글로 적은 직업', { class: '1' }],
    ['모르는 키', { level: 10 }],
    ['65자 id', { id: 'x'.repeat(65) }],
  ])('%s은(는) 거부한다', (_label, change) => {
    expect(accepts({ ...CREATE, ...change })).toBe(false)
  })

  it.each(['name', 'gender', 'class', 'race', 'stats', 'weapon', 'alignment'])(
    '%s이(가) 빠지면 거부한다',
    (field) => {
      expect(accepts({ ...CREATE, [field]: undefined })).toBe(false)
    },
  )

  it('id는 있어도 되고 없어도 된다', () => {
    expect(accepts(CREATE)).toBe(true)
    expect(accepts({ ...CREATE, id: 'c1' })).toBe(true)
  })
})

describe('session:deleteCharacter', () => {
  it('확인하는 글은 1자부터 256자까지 받는다', () => {
    expect(accepts({ ...DELETE, confirm: 'x' })).toBe(true)
    expect(accepts({ ...DELETE, confirm: 'x'.repeat(256) })).toBe(true)
    expect(accepts({ ...DELETE, confirm: '' })).toBe(false)
    expect(accepts({ ...DELETE, confirm: 'x'.repeat(257) })).toBe(false)
  })

  it('빈 characterId와 모르는 키를 거부하고 id를 받는다', () => {
    expect(accepts({ ...DELETE, id: 'd1' })).toBe(true)
    expect(accepts({ ...DELETE, characterId: '' })).toBe(false)
    expect(accepts({ ...DELETE, name: '한별' })).toBe(false)
  })
})

describe('session:nameRejected', () => {
  it.each(['empty', 'too_long', 'forbidden_char', 'space', 'stacked_marks', 'taken'])(
    '까닭 %s을(를) 받는다',
    (reason) => {
      const event = { type: 'session:nameRejected', reason }
      expect(serverEventSchema.parse(event)).toEqual(event)
      expect(serverEventSchema.parse({ ...event, correlationId: 'c1' })).toEqual({
        ...event,
        correlationId: 'c1',
      })
    },
  )

  it('모르는 까닭과 모르는 키를 거부한다', () => {
    const event = { type: 'session:nameRejected', reason: 'taken' }
    expect(serverEventSchema.safeParse({ ...event, reason: 'rude' }).success).toBe(false)
    expect(serverEventSchema.safeParse({ ...event, name: '한별' }).success).toBe(false)
  })
})
