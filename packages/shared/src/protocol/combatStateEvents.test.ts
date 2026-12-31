import { describe, it, expect } from 'vitest'
import { combatStateEventSchema, serverEventSchema } from '../index.js'

/** 본인의 싸움 상태 이벤트(`combat:state`, combat-state-notice 스펙 §3.1). */

const stateOf = (fighting: unknown, opponentIds: unknown) => ({
  type: 'combat:state',
  fighting,
  opponentIds,
})

/** 이벤트 스키마와 판별 union이 같은 답을 내는지 함께 본다. */
const SCHEMAS = [
  ['이벤트 스키마', combatStateEventSchema],
  ['판별 union', serverEventSchema],
] as const

describe.each(SCHEMAS)('combat:state — %s', (_name, schema) => {
  it.each([
    ['싸우지 않음', stateOf(false, [])],
    ['여러 상대', stateOf(true, ['c-2', 'c-1'])],
    ['싸우지만 보이는 상대가 없음', stateOf(true, [])],
  ])('입력과 같은 값으로 돌려준다: %s', (_label, event) => {
    expect(schema.parse(event)).toEqual(event)
  })

  // 자리와 코드를 함께 본다. 다른 까닭(모르는 type 등)으로 거부된 것을 통과로 세지 않으려는 것이다.
  it.each([
    ['싸우지 않는데 상대가 있음', stateOf(false, ['c-1']), ['opponentIds'], 'custom'],
    ['빈 식별자', stateOf(true, ['']), ['opponentIds', 0], 'too_small'],
    ['fighting 누락', { type: 'combat:state', opponentIds: [] }, ['fighting'], 'invalid_type'],
    ['상대 누락', { type: 'combat:state', fighting: true }, ['opponentIds'], 'invalid_type'],
    ['모르는 키', { ...stateOf(true, []), name: '늑대' }, [], 'unrecognized_keys'],
    ['상관 키', { ...stateOf(true, []), correlationId: 'h1' }, [], 'unrecognized_keys'],
  ])('거부한다: %s', (_label, event, path, code) => {
    const issue = schema.safeParse(event).error?.issues[0]
    expect(issue && { path: issue.path, code: issue.code }).toEqual({ path, code })
  })
})
