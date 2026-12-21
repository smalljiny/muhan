import { describe, it, expect } from 'vitest'
import { clientCommandSchema, worldPeekCommandSchema, worldStealCommandSchema } from '../index.js'

/**
 * 엿봐·훔쳐 명령 스키마(peek-steal-skills 스펙 §3.5, D2). 이름·서수 필드는 targetOrdinalPayloadSchema
 * 규칙(1..32자, 서수 1..99·생략 = 1)을 그대로 쓰고, 훔쳐의 대상은 victim·victimOrdinal에 싣는다.
 * 알 수 없는 키는 거부한다(strictObject).
 */

const accepts = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success

describe('worldPeekCommandSchema', () => {
  it('대상 이름만 실은 최소 형태를 받는다', () => {
    const command = { type: 'world:peek', target: '주정뱅이' }
    expect(worldPeekCommandSchema.parse(command)).toEqual(command)
  })

  it('서수·id를 실은 형태를 받는다', () => {
    const command = { type: 'world:peek', target: '주정뱅이', ordinal: 2, id: 'p1' }
    expect(worldPeekCommandSchema.parse(command)).toEqual(command)
  })

  it.each([0, 100])('범위 밖 서수 %d를 거부한다', (ordinal) => {
    expect(accepts(worldPeekCommandSchema, { type: 'world:peek', target: '철수', ordinal })).toBe(
      false,
    )
  })

  it('빈 target을 거부한다', () => {
    expect(accepts(worldPeekCommandSchema, { type: 'world:peek', target: '' })).toBe(false)
  })

  it('33자 target을 거부한다', () => {
    expect(accepts(worldPeekCommandSchema, { type: 'world:peek', target: 'a'.repeat(33) })).toBe(
      false,
    )
  })

  it('알 수 없는 키를 거부한다', () => {
    expect(
      accepts(worldPeekCommandSchema, { type: 'world:peek', target: '철수', victim: '영희' }),
    ).toBe(false)
  })
})

describe('worldStealCommandSchema', () => {
  it('물건·대상 이름만 실은 최소 형태를 받는다', () => {
    const command = { type: 'world:steal', target: '소주', victim: '주정뱅이' }
    expect(worldStealCommandSchema.parse(command)).toEqual(command)
  })

  it('서수 둘과 id를 실은 형태를 받는다', () => {
    const command = {
      type: 'world:steal',
      target: '소주',
      ordinal: 2,
      victim: '주정뱅이',
      victimOrdinal: 3,
      id: 's1',
    }
    expect(worldStealCommandSchema.parse(command)).toEqual(command)
  })

  it('victim 누락을 거부한다', () => {
    expect(accepts(worldStealCommandSchema, { type: 'world:steal', target: '소주' })).toBe(false)
  })

  it('빈 victim을 거부한다', () => {
    expect(
      accepts(worldStealCommandSchema, { type: 'world:steal', target: '소주', victim: '' }),
    ).toBe(false)
  })

  it.each([0, 100])('범위 밖 victimOrdinal %d를 거부한다', (victimOrdinal) => {
    const command = { type: 'world:steal', target: '소주', victim: '철수', victimOrdinal }
    expect(accepts(worldStealCommandSchema, command)).toBe(false)
  })

  it.each([0, 100])('범위 밖 물건 ordinal %d를 거부한다', (ordinal) => {
    const command = { type: 'world:steal', target: '소주', victim: '철수', ordinal }
    expect(accepts(worldStealCommandSchema, command)).toBe(false)
  })

  it('알 수 없는 키를 거부한다', () => {
    const command = { type: 'world:steal', target: '소주', victim: '철수', recipient: '영희' }
    expect(accepts(worldStealCommandSchema, command)).toBe(false)
  })
})

describe('clientCommandSchema — 엿봐·훔쳐 명령', () => {
  it.each([
    { type: 'world:peek', target: '주정뱅이', ordinal: 2, id: 'p1' },
    { type: 'world:steal', target: '소주', ordinal: 2, victim: '주정뱅이', victimOrdinal: 3 },
  ])('$type 명령을 받아 입력과 같은 값으로 돌려준다', (command) => {
    const result = clientCommandSchema.safeParse(command)
    expect(result.success).toBe(true)
    expect(result.data).toEqual(command)
  })
})
