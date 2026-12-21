import { describe, it, expect } from 'vitest'
import {
  turnCooldownSkillSchema,
  turnCooldownSkillCommandSchema,
  turnCooldownOutcomeSchema,
  turnCooldownSkillResultEventSchema,
  turnCooldownSkillObservedEventSchema,
} from './index.js'

/**
 * 직업 대기 공유 기술 와이어(turn-cooldown-skills 스펙 §3.2·D2·D6·D12) 계약 테스트. 스키마는 배럴(./index.js)
 * 에서 가져와 export를 함께 확인한다. union 등록은 Story 3이라 여기서는 개별 스키마만 파싱한다.
 * 결과 갈래 outcome은 기술별 허용 집합(§3.2 허용 표)과 피해·처치 일관성 refine으로 고정한다.
 */
const SKILLS = ['magic_stop', 'poison_mon', 'turn', 'absorb'] as const
const TARGET = { instanceId: 'r1:c0', name: '해골' }
const ACTOR = { characterId: 'char-1', name: '아무개' }

describe('skill:turnCooldown 명령', () => {
  const base = { type: 'skill:turnCooldown', skill: 'turn', target: '해골' }

  it.each(SKILLS)('skill %s를 통과시킨다', (skill) => {
    const command = { ...base, skill }
    expect(turnCooldownSkillCommandSchema.parse(command)).toEqual(command)
  })

  it('turnCooldownSkillSchema 선택지는 네 기술 키다', () => {
    expect(turnCooldownSkillSchema.options).toEqual([...SKILLS])
  })

  it('id 없이도 통과한다 (id 선택)', () => {
    expect(turnCooldownSkillCommandSchema.safeParse(base).success).toBe(true)
  })

  it.each([
    ['ordinal 1 (하한)', { ordinal: 1 }],
    ['ordinal 99 (상한)', { ordinal: 99 }],
    ['ordinal·id', { ordinal: 2, id: 'c-1' }],
    ['target 32자 (상한)', { target: '가'.repeat(32) }],
  ])('%s — 통과한다', (_label, fields) => {
    const command = { ...base, ...fields }
    expect(turnCooldownSkillCommandSchema.parse(command)).toEqual(command)
  })

  it.each([
    ['범위 밖 skill', { skill: 'kick' }],
    ['target 누락', { target: undefined }],
    ['빈 target', { target: '' }],
    ['target 33자', { target: '가'.repeat(33) }],
    ['ordinal 0', { ordinal: 0 }],
    ['ordinal 100', { ordinal: 100 }],
    ['ordinal 소수', { ordinal: 1.5 }],
    ['instanceId 지목', { instanceId: 'r1:c0' }],
    ['모르는 키 (strict)', { extra: true }],
    ['다른 type', { type: 'skill:melee' }],
  ])('%s — 거부한다', (_label, fields) => {
    expect(turnCooldownSkillCommandSchema.safeParse({ ...base, ...fields }).success).toBe(false)
  })
})

describe('turnCooldownOutcomeSchema', () => {
  it('선택지는 다섯 갈래다', () => {
    expect(turnCooldownOutcomeSchema.options).toEqual([
      'resisted',
      'applied',
      'damaged',
      'destroyed',
      'backlash',
    ])
  })
})

/** §3.2 허용 표의 통과 칸 12개 — [skill, outcome, damage, died]. */
const ALLOWED_CELLS = [
  ['magic_stop', 'resisted', 0, false],
  ['magic_stop', 'applied', 0, false],
  ['magic_stop', 'damaged', 12, false],
  ['poison_mon', 'resisted', 0, false],
  ['poison_mon', 'applied', 0, false],
  ['poison_mon', 'damaged', 7, true],
  ['turn', 'resisted', 0, false],
  ['turn', 'damaged', 9, false],
  ['turn', 'destroyed', 0, true],
  ['absorb', 'resisted', 0, false],
  ['absorb', 'damaged', 180, true],
  ['absorb', 'backlash', 0, false],
] as const

/** 도달 불가 칸 — 기술마다 허용 표의 "—" 칸 전부. */
const UNREACHABLE_CELLS = [
  ['magic_stop', 'destroyed', 0, true],
  ['magic_stop', 'backlash', 0, false],
  ['poison_mon', 'destroyed', 0, true],
  ['poison_mon', 'backlash', 0, false],
  ['turn', 'applied', 0, false],
  ['turn', 'backlash', 0, false],
  ['absorb', 'applied', 0, false],
  ['absorb', 'destroyed', 0, true],
] as const

const resultOf = (skill: string, outcome: string, damage: number, died: boolean) => ({
  type: 'skill:turnCooldownResult',
  skill,
  target: TARGET,
  outcome,
  damage,
  died,
})

const observedOf = (skill: string, outcome: string, damage: number, died: boolean) => ({
  type: 'skill:turnCooldownObserved',
  skill,
  actor: ACTOR,
  target: TARGET,
  outcome,
  damage,
  died,
})

describe('skill:turnCooldownResult 허용 표', () => {
  it.each(ALLOWED_CELLS)(
    '%s %s (damage %i, died %s) — 통과한다',
    (skill, outcome, damage, died) => {
      const event = resultOf(skill, outcome, damage, died)
      expect(turnCooldownSkillResultEventSchema.parse(event)).toEqual(event)
    },
  )

  it.each(UNREACHABLE_CELLS)(
    '%s %s — 도달 불가 칸이라 거부한다',
    (skill, outcome, damage, died) => {
      const event = resultOf(skill, outcome, damage, died)
      expect(turnCooldownSkillResultEventSchema.safeParse(event).success).toBe(false)
    },
  )
})

describe('skill:turnCooldownObserved 허용 표', () => {
  it.each(ALLOWED_CELLS)(
    '%s %s (damage %i, died %s) — 통과한다',
    (skill, outcome, damage, died) => {
      const event = observedOf(skill, outcome, damage, died)
      expect(turnCooldownSkillObservedEventSchema.parse(event)).toEqual(event)
    },
  )

  it.each(UNREACHABLE_CELLS)(
    '%s %s — 도달 불가 칸이라 거부한다',
    (skill, outcome, damage, died) => {
      const event = observedOf(skill, outcome, damage, died)
      expect(turnCooldownSkillObservedEventSchema.safeParse(event).success).toBe(false)
    },
  )
})

describe.each([
  ['skill:turnCooldownResult', resultOf, turnCooldownSkillResultEventSchema],
  ['skill:turnCooldownObserved', observedOf, turnCooldownSkillObservedEventSchema],
] as const)('%s 일관성 refine', (_type, make, schema) => {
  it('방혼술 소멸에 damage 5 — 거부한다 (damage > 0 ⇒ damaged, D6)', () => {
    expect(schema.safeParse(make('turn', 'destroyed', 5, true)).success).toBe(false)
  })

  it.each([
    ['혈도봉쇄 applied', 'magic_stop', 'applied'],
    ['독살포 resisted', 'poison_mon', 'resisted'],
    ['흡성대법 backlash', 'absorb', 'backlash'],
  ])('%s에 damage 3 — 거부한다', (_label, skill, outcome) => {
    expect(schema.safeParse(make(skill, outcome, 3, false)).success).toBe(false)
  })

  it.each([
    ['혈도봉쇄 resisted', 'magic_stop', 'resisted'],
    ['독살포 applied', 'poison_mon', 'applied'],
    ['흡성대법 backlash', 'absorb', 'backlash'],
  ])('%s에 died true — 거부한다 (died는 damaged·destroyed만)', (_label, skill, outcome) => {
    expect(schema.safeParse(make(skill, outcome, 0, true)).success).toBe(false)
  })

  it('방혼술 destroyed에 died false — 거부한다 (destroyed ⇒ died)', () => {
    expect(schema.safeParse(make('turn', 'destroyed', 0, false)).success).toBe(false)
  })

  it('혈도봉쇄 damaged에 damage 0 — 통과한다 (hp 1 급소)', () => {
    expect(schema.safeParse(make('magic_stop', 'damaged', 0, false)).success).toBe(true)
  })

  it('방혼술 damaged 처치 — 통과한다', () => {
    expect(schema.safeParse(make('turn', 'damaged', 1, true)).success).toBe(true)
  })

  it.each([
    ['damage 음수', -1],
    ['damage 실수', 1.5],
  ])('%s — 거부한다', (_label, damage) => {
    expect(schema.safeParse(make('absorb', 'damaged', damage, false)).success).toBe(false)
  })

  it.each([
    ['모르는 skill', { skill: 'kick' }],
    ['모르는 outcome', { outcome: 'missed' }],
    ['correlationId (상태 이벤트·strict)', { correlationId: 'c' }],
    ['target 모르는 키 (strict)', { target: { ...TARGET, kind: 'creature' } }],
    ['target 빈 instanceId', { target: { ...TARGET, instanceId: '' } }],
    ['target 빈 name', { target: { ...TARGET, name: '' } }],
    ['died 누락', { died: undefined }],
    ['damage 누락', { damage: undefined }],
  ])('%s — 거부한다', (_label, fields) => {
    expect(
      schema.safeParse({ ...make('magic_stop', 'damaged', 4, false), ...fields }).success,
    ).toBe(false)
  })
})

describe('skill:turnCooldownObserved 관찰자 필드', () => {
  const valid = observedOf('poison_mon', 'damaged', 7, false)

  it('actor 이름 금지 문자 — 거부한다 (actorSchema)', () => {
    const event = { ...valid, actor: { ...ACTOR, name: 'a\u200Db' } }
    expect(turnCooldownSkillObservedEventSchema.safeParse(event).success).toBe(false)
  })

  it('대명사 필드 actorMale — 거부한다 (원문 "그의" 고정)', () => {
    const event = { ...valid, actorMale: true }
    expect(turnCooldownSkillObservedEventSchema.safeParse(event).success).toBe(false)
  })

  it('actor 누락 — 거부한다', () => {
    const { actor: _omit, ...rest } = valid
    expect(turnCooldownSkillObservedEventSchema.safeParse(rest).success).toBe(false)
  })
})
