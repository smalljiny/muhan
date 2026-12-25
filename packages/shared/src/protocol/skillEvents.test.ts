import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

/**
 * 자기 강화 기술 이벤트(`skill:selfBuffResult`·`skill:selfBuffObserved`·`skill:selfBuffExpired`) 계약
 * 테스트(class-self-buff-skills §3.2). 셋 다 상태 이벤트라 correlationId를 싣지 않는다(strict).
 */
const ACTOR = { characterId: 'char-1', name: '아무개' }

const VALID = {
  'skill:selfBuffResult': { type: 'skill:selfBuffResult', skill: 'haste', succeeded: true },
  'skill:selfBuffObserved': {
    type: 'skill:selfBuffObserved',
    skill: 'pray',
    actor: ACTOR,
    succeeded: false,
  },
  'skill:selfBuffExpired': { type: 'skill:selfBuffExpired', skill: 'meditate' },
} as const

describe.each(Object.keys(VALID) as (keyof typeof VALID)[])('serverEventSchema (%s)', (type) => {
  const valid = VALID[type]

  it('통과 사례를 그대로 파싱한다', () => {
    expect(serverEventSchema.parse(valid)).toEqual(valid)
  })

  it.each(['haste', 'pray', 'power', 'accurate', 'meditate'])('skill %s를 통과시킨다', (skill) => {
    expect(serverEventSchema.safeParse({ ...valid, skill }).success).toBe(true)
  })

  it.each(['upDmg', '', 'HASTE'])('skill 범위 밖 %o를 거부한다', (skill) => {
    expect(serverEventSchema.safeParse({ ...valid, skill }).success).toBe(false)
  })

  it('correlationId를 거부한다 (상태 이벤트·strict)', () => {
    expect(serverEventSchema.safeParse({ ...valid, correlationId: 'c' }).success).toBe(false)
  })

  it('모르는 키를 거부한다 (strict)', () => {
    expect(serverEventSchema.safeParse({ ...valid, extra: 1 }).success).toBe(false)
  })
})

describe.each(['skill:selfBuffResult', 'skill:selfBuffObserved'] as const)(
  'serverEventSchema (%s succeeded)',
  (type) => {
    it('succeeded 누락을 거부한다', () => {
      const { succeeded: _omit, ...rest } = VALID[type]
      expect(serverEventSchema.safeParse(rest).success).toBe(false)
    })
  },
)

describe('serverEventSchema (skill:selfBuffObserved actor)', () => {
  const base = VALID['skill:selfBuffObserved']

  it.each([
    ['빈 이름', { ...ACTOR, name: '' }],
    ['ZWJ(U+200D)가 든 이름', { ...ACTOR, name: '아\u200d무개' }],
    ['빈 characterId', { ...ACTOR, characterId: '' }],
    ['모르는 키 (strict)', { ...ACTOR, kind: 'player' }],
  ])('%s — 거부한다', (_label, actor) => {
    expect(serverEventSchema.safeParse({ ...base, actor }).success).toBe(false)
  })

  it('actor 누락을 거부한다', () => {
    const { actor: _omit, ...rest } = base
    expect(serverEventSchema.safeParse(rest).success).toBe(false)
  })
})
