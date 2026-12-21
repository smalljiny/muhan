import { describe, it, expect } from 'vitest'
import { meleeSkillSchema } from 'shared'
import { MELEE_SKILLS } from './meleeSkill.js'

/**
 * 직업 전투 기술 키 목록의 단일 출처 확인(melee-attack-skills D2) — 와이어 enum(shared meleeSkillSchema)과
 * 서버 규칙 표 키(MELEE_SKILLS)가 같은 순서의 같은 배열이다(skill:selfBuff 선례).
 */
describe('meleeSkillSchema ↔ MELEE_SKILLS', () => {
  it('와이어 skill 선택지가 서버 기술 키 목록과 같다', () => {
    expect(meleeSkillSchema.options).toEqual([...MELEE_SKILLS])
  })
})
