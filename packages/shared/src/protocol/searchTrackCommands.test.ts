import { describe, it, expect } from 'vitest'
import { worldSearchCommandSchema, worldTrackCommandSchema } from '../index.js'

/**
 * 검색·추적 명령 스키마(search-track-skills 스펙 §3.2). 두 명령 모두 인자가 없고(world:hide 선례) id는 상관
 * 키(선택)다. 알 수 없는 키는 거부한다(strictObject).
 */

describe.each([
  { type: 'world:search', schema: worldSearchCommandSchema },
  { type: 'world:track', schema: worldTrackCommandSchema },
] as const)('$type 명령 스키마', ({ type, schema }) => {
  it('id 없는 최소 형태를 받는다', () => {
    expect(schema.parse({ type })).toEqual({ type })
  })

  it('id를 실은 형태를 받는다', () => {
    expect(schema.parse({ type, id: 'q1' })).toEqual({ type, id: 'q1' })
  })

  it('알 수 없는 키를 거부한다', () => {
    expect(schema.safeParse({ type, target: '철수' }).success).toBe(false)
  })

  it('문자열이 아닌 id를 거부한다', () => {
    expect(schema.safeParse({ type, id: 1 }).success).toBe(false)
  })

  it('다른 type을 거부한다', () => {
    expect(schema.safeParse({ type: 'world:hide' }).success).toBe(false)
  })
})
