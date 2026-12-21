import { describe, it, expect } from 'vitest'
import {
  classChangeComposingEventSchema,
  classChangedEventSchema,
  serverEventSchema,
} from '../index.js'

/**
 * 직업전환 이벤트 스키마(스펙 §3.2). 두 이벤트 모두 필드가 없는 본인 상태 이벤트다 — 바뀐 수치는 뒤이은
 * character:stats가 싣고, 상관 키(correlationId)를 싣지 않아 strictObject가 거부한다.
 */

const accepts = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success

describe.each([
  ['progress:classChangeComposing', classChangeComposingEventSchema],
  ['progress:classChanged', classChangedEventSchema],
] as const)('%s', (type, schema) => {
  it('필드 없는 형태를 받는다', () => {
    expect(schema.parse({ type })).toEqual({ type })
  })

  it.each([{ newClass: 2 }, { class: 2 }, { text: '당신의 직업이 전환되었습니다.' }])(
    '추가 키 %o를 거부한다',
    (extra) => {
      expect(accepts(schema, { type, ...extra })).toBe(false)
    },
  )

  it('상관 키 correlationId를 거부한다(상태 이벤트)', () => {
    expect(accepts(schema, { type, correlationId: 'c1' })).toBe(false)
  })

  it('serverEventSchema가 견본을 받는다', () => {
    expect(accepts(serverEventSchema, { type })).toBe(true)
  })

  it('serverEventSchema가 correlationId를 실은 견본을 거부한다', () => {
    expect(accepts(serverEventSchema, { type, correlationId: 'c1' })).toBe(false)
  })
})
