import { describe, it, expect } from 'vitest'
import {
  clientCommandSchema,
  serverEventSchema,
  meleeSkillSchema,
  meleeSkillCommandSchema,
  meleeSkillResultEventSchema,
  meleeSkillReceivedEventSchema,
  meleeSkillObservedEventSchema,
} from '../index.js'

/**
 * 직업 전투 기술 와이어(melee-attack-skills 스펙 §3.2·D2·D9·D14) 계약 테스트. 명령 `skill:melee`는 대상
 * 필수(targetOrdinalPayloadSchema spread)이고 instanceId 지목은 두지 않는다. 세 이벤트는 상태 이벤트라
 * correlationId가 없고, 교란(circle)은 died가 항상 false다.
 */
const SKILLS = ['backstab', 'circle', 'bash', 'kick'] as const
const CREATURE = { kind: 'creature', instanceId: 'r1:c0', name: '고블린' }
const PLAYER = { kind: 'player', characterId: 'char-2', name: '철수' }
const ACTOR = { characterId: 'char-1', name: '아무개' }

describe('skill:melee 명령', () => {
  const base = { type: 'skill:melee', skill: 'kick', target: '고블린' }

  it.each(SKILLS)('skill %s를 통과시킨다', (skill) => {
    const command = { ...base, skill }
    expect(clientCommandSchema.parse(command)).toEqual(command)
    expect(meleeSkillCommandSchema.parse(command)).toEqual(command)
  })

  it('ordinal·id를 실으면 통과한다', () => {
    const command = { ...base, ordinal: 2, id: 'c-1' }
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })

  it('meleeSkillSchema 선택지는 네 기술 키다', () => {
    expect(meleeSkillSchema.options).toEqual(['backstab', 'circle', 'bash', 'kick'])
  })

  it.each([
    ['범위 밖 skill', { skill: 'trip' }],
    ['target 누락', { target: undefined }],
    ['빈 target', { target: '' }],
    ['ordinal 0', { ordinal: 0 }],
    ['ordinal 소수', { ordinal: 1.5 }],
    ['instanceId 지목 (D14)', { instanceId: 'r1:c0' }],
    ['모르는 키 (strict)', { extra: true }],
  ])('%s — 거부한다', (_label, fields) => {
    const command = { ...base, ...fields }
    expect(clientCommandSchema.safeParse(command).success).toBe(false)
    expect(meleeSkillCommandSchema.safeParse(command).success).toBe(false)
  })
})

describe('skill:meleeResult', () => {
  const valid = {
    type: 'skill:meleeResult',
    skill: 'bash',
    target: CREATURE,
    succeeded: true,
    damage: 12,
    died: false,
    targetHealth: null,
  }

  it.each([CREATURE, PLAYER])('target 판별 유니온 %o를 통과시킨다', (target) => {
    const event = { ...valid, target }
    expect(serverEventSchema.parse(event)).toEqual(event)
    expect(meleeSkillResultEventSchema.parse(event)).toEqual(event)
  })

  it('교란 실패(damage 0·died false)를 통과시킨다', () => {
    const event = { ...valid, skill: 'circle', succeeded: false, damage: 0 }
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it.each([
    ['damage 음수', { damage: -1 }],
    ['damage 소수', { damage: 1.5 }],
    ['교란에 died true (refine)', { skill: 'circle', died: true }],
    ['correlationId (상태 이벤트·strict)', { correlationId: 'c' }],
    ['target kind 범위 밖', { target: { kind: 'item', instanceId: 'x', name: '칼' } }],
    ['creature target에 characterId', { target: { ...CREATURE, characterId: 'c' } }],
  ])('%s — 거부한다', (_label, fields) => {
    expect(serverEventSchema.safeParse({ ...valid, ...fields }).success).toBe(false)
  })
})

describe('skill:meleeReceived', () => {
  const valid = {
    type: 'skill:meleeReceived',
    skill: 'backstab',
    attacker: ACTOR,
    attackerMale: true,
    succeeded: true,
    damage: 30,
    died: true,
  }

  it('통과 사례를 그대로 파싱한다', () => {
    expect(serverEventSchema.parse(valid)).toEqual(valid)
    expect(meleeSkillReceivedEventSchema.parse(valid)).toEqual(valid)
  })

  it('attacker null(보지 못하는 공격자)을 통과시킨다', () => {
    expect(serverEventSchema.safeParse({ ...valid, attacker: null }).success).toBe(true)
  })

  it('attackerMale 누락을 거부한다', () => {
    const { attackerMale: _omit, ...rest } = valid
    expect(serverEventSchema.safeParse(rest).success).toBe(false)
  })

  it.each([
    ['이름 금지 문자 (selfBuffObserved 선례)', { attacker: { ...ACTOR, name: '아무\n개' } }],
    ['교란에 died true (refine)', { skill: 'circle', damage: 0 }],
    ['damage 음수', { damage: -3 }],
    ['correlationId', { correlationId: 'c' }],
  ])('%s — 거부한다', (_label, fields) => {
    expect(serverEventSchema.safeParse({ ...valid, ...fields }).success).toBe(false)
  })
})

describe('skill:meleeObserved', () => {
  const valid = {
    type: 'skill:meleeObserved',
    skill: 'kick',
    actor: ACTOR,
    actorMale: false,
    target: PLAYER,
    succeeded: true,
    died: false,
  }

  it.each([CREATURE, PLAYER])('target %o를 통과시킨다', (target) => {
    const event = { ...valid, target }
    expect(serverEventSchema.parse(event)).toEqual(event)
    expect(meleeSkillObservedEventSchema.parse(event)).toEqual(event)
  })

  it('actorMale 누락을 거부한다', () => {
    const { actorMale: _omit, ...rest } = valid
    expect(serverEventSchema.safeParse(rest).success).toBe(false)
  })

  it.each([
    ['피해 수치 damage 키', { damage: 5 }],
    ['교란에 died true (refine)', { skill: 'circle', died: true }],
    ['actor 이름 금지 문자', { actor: { ...ACTOR, name: '아무\t개' } }],
    ['correlationId', { correlationId: 'c' }],
  ])('%s — 거부한다', (_label, fields) => {
    expect(serverEventSchema.safeParse({ ...valid, ...fields }).success).toBe(false)
  })
})

describe('world:unveiled cause skill', () => {
  it('cause skill을 통과시킨다 (D9)', () => {
    const event = { type: 'world:unveiled', actor: ACTOR, cause: 'skill' }
    expect(serverEventSchema.parse(event)).toEqual(event)
  })
})
