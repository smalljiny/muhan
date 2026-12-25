import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { selfBuffCommandSchema, selfBuffSkillSchema } from './skillCommands.js'
import { SELF_BUFF_SKILLS } from '../progression/selfBuffs.js'

/**
 * 자기 강화 기술 명령(`skill:selfBuff`) 계약 테스트(class-self-buff-skills §3.2). skill은 원본 함수 이름
 * 다섯 개 중 하나이고 상관 키 `id`만 선택으로 받는다(strict). union 등록까지 확인하려고
 * `clientCommandSchema`로도 파싱한다.
 */
describe('clientCommandSchema (skill:selfBuff)', () => {
  it.each(['haste', 'pray', 'power', 'accurate', 'meditate'])('skill %s를 통과시킨다', (skill) => {
    const command = { type: 'skill:selfBuff', skill }
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })

  it('id를 실으면 통과한다', () => {
    const command = { type: 'skill:selfBuff', skill: 'haste', id: 'c-1' }
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })

  it.each([
    ['잠력격발은 combat:upDmg 명령이다', { skill: 'upDmg' }],
    ['빈 문자열', { skill: '' }],
    ['skill 누락', {}],
    ['모르는 키 (strict)', { skill: 'haste', target: '아무개' }],
  ])('%s — 거부한다', (_label, fields) => {
    expect(clientCommandSchema.safeParse({ type: 'skill:selfBuff', ...fields }).success).toBe(false)
    expect(selfBuffCommandSchema.safeParse({ type: 'skill:selfBuff', ...fields }).success).toBe(
      false,
    )
  })

  it('skill 목록은 shared SELF_BUFF_SKILLS와 같은 배열이다', () => {
    expect(selfBuffSkillSchema.options).toEqual([...SELF_BUFF_SKILLS])
  })
})
