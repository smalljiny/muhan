import { describe, it, expect, expectTypeOf } from 'vitest'
import { turnCooldownSkillSchema, turnCooldownOutcomeSchema } from 'shared'
import { TURN_COOLDOWN_SKILLS, type TurnCooldownOutcome } from './turnCooldownSkill.js'

/**
 * 직업 대기 공유 기술 키·결과 갈래의 단일 출처 확인(turn-cooldown-skills D2) — 와이어 enum(shared
 * turnCooldownSkillSchema·turnCooldownOutcomeSchema)과 서버 규칙 모듈(TURN_COOLDOWN_SKILLS·
 * TurnCooldownOutcome)이 같다(meleeSkill.wire.test.ts 선례).
 */
describe('turnCooldownSkillSchema ↔ TURN_COOLDOWN_SKILLS', () => {
  it('와이어 skill 선택지가 서버 기술 키 목록과 같은 순서의 같은 배열이다', () => {
    expect(turnCooldownSkillSchema.options).toEqual([...TURN_COOLDOWN_SKILLS])
  })
})

describe('turnCooldownOutcomeSchema ↔ TurnCooldownOutcome', () => {
  // 망라 표 — TurnCooldownOutcome에 값이 늘거나 줄면 컴파일 오류가 난다
  const SERVER_OUTCOMES: Record<TurnCooldownOutcome, true> = {
    resisted: true,
    applied: true,
    damaged: true,
    destroyed: true,
    backlash: true,
  }

  it('와이어 outcome 선택지가 서버 결과 갈래 값 집합과 같다', () => {
    expect([...turnCooldownOutcomeSchema.options].sort()).toEqual(
      Object.keys(SERVER_OUTCOMES).sort(),
    )
  })

  it('와이어 outcome 타입이 서버 결과 갈래 타입과 같다', () => {
    expectTypeOf<
      (typeof turnCooldownOutcomeSchema.options)[number]
    >().toEqualTypeOf<TurnCooldownOutcome>()
  })
})
