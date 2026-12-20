import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

/**
 * 작별·저장 완료·설정 결과 이벤트(`session:farewell`·`character:saved`·`character:optionSet`) 계약 테스트
 * (account-environment-commands §3.2). 셋 다 본인에게만 가는 상태 이벤트라 correlationId를 싣지 않는다.
 */
describe.each(['session:farewell', 'character:saved'])('serverEventSchema (%s)', (type) => {
  it('type만 있으면 통과한다', () => {
    expect(serverEventSchema.parse({ type })).toEqual({ type })
  })

  it('correlationId를 거부한다 (상태 이벤트·strict)', () => {
    expect(serverEventSchema.safeParse({ type, correlationId: 'c' }).success).toBe(false)
  })
})

describe('serverEventSchema (character:optionSet)', () => {
  it.each([
    { option: 'familyRecall', outcome: 'set' },
    { option: 'familyRecall', outcome: 'notInFamily' },
    { option: 'manualAttack', outcome: 'set' },
  ])('%o를 통과시킨다', (fields) => {
    const event = { type: 'character:optionSet', ...fields }
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    ['notInFamily는 패거리귀환 전용', { option: 'manualAttack', outcome: 'notInFamily' }],
    ['도망수치는 설정 목록으로 답한다', { option: 'wimpy', outcome: 'set' }],
    ['알 수 없는 outcome', { option: 'familyRecall', outcome: 'off' }],
    ['outcome 누락', { option: 'familyRecall' }],
  ])('%s — 거부한다', (_label, fields) => {
    expect(serverEventSchema.safeParse({ type: 'character:optionSet', ...fields }).success).toBe(
      false,
    )
  })

  it('correlationId를 거부한다 (상태 이벤트·strict)', () => {
    expect(
      serverEventSchema.safeParse({
        type: 'character:optionSet',
        option: 'familyRecall',
        outcome: 'set',
        correlationId: 'c',
      }).success,
    ).toBe(false)
  })
})
