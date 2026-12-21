import { describe, it, expect } from 'vitest'
import { TURN_COOLDOWN_SKILL_TEXT } from './turnCooldownSkillText.js'
import { MPOISN } from '../world/hexFlags.js'
import type { TurnCooldownSkill } from './turnCooldownSkill.js'

/**
 * 서버 거부 문구 — 원본 대조 표(스펙 §1.1.1·§1.1.3). 끝의 `\n`은 뺀 리터럴이다.
 */

describe('TURN_COOLDOWN_SKILL_TEXT — 클래스·대상 없음·언데드 아님', () => {
  const rows: readonly {
    skill: TurnCooldownSkill
    classOnly: string
    noCreature: string
    notUndead: string | undefined
  }[] = [
    // command7.c:1220 · command7.c:1227
    {
      skill: 'magic_stop',
      classOnly: '포졸만이 혈도봉쇄를 사용할수 있습니다.',
      noCreature: '그런 괴물은 존재하지 않습니다.',
      notUndead: undefined,
    },
    // command7.c:1325 · command7.c:1333
    {
      skill: 'poison_mon',
      classOnly: '자객만이 가능합니다.',
      noCreature: '그런 괴물은 존재하지 않습니다.',
      notUndead: undefined,
    },
    // magic3.c:176 · magic3.c:185 · magic3.c:191
    {
      skill: 'turn',
      classOnly: '불제자와 무사만이 방혼술을 사용할수 있습니다.',
      noCreature: '그런 괴물은 존재하지 않습니다.',
      notUndead: '죽은 괴물에게만 사용가능합니다.',
    },
    // magic3.c:303 · magic3.c:312
    {
      skill: 'absorb',
      classOnly: '도술사만이 흡성대법을 사용할수 있습니다.',
      noCreature: '그런 괴물은 존재하지 않습니다.',
      notUndead: undefined,
    },
  ]

  it.each(rows)('$skill 문구', ({ skill, classOnly, noCreature, notUndead }) => {
    const text = TURN_COOLDOWN_SKILL_TEXT[skill]
    expect(text.classOnly).toBe(classOnly)
    expect(text.noCreature).toBe(noCreature)
    expect(text.notUndead).toBe(notUndead)
  })
})

describe('TURN_COOLDOWN_SKILL_TEXT — MUNKIL 그/그녀(MMALES)', () => {
  const rows: readonly { skill: TurnCooldownSkill; male: string; female: string }[] = [
    // command7.c:1246
    {
      skill: 'magic_stop',
      male: '당신은 그의 혈도를 봉쇄할수 없습니다.',
      female: '당신은 그녀의 혈도를 봉쇄할수 없습니다.',
    },
    // command7.c:1353
    {
      skill: 'poison_mon',
      male: '당신은 그를 중독시킬수 없습니다.',
      female: '당신은 그녀를 중독시킬수 없습니다.',
    },
    // magic3.c:214
    {
      skill: 'turn',
      male: '당신은 그의 혼을 소멸시킬 수 없습니다.',
      female: '당신은 그녀의 혼을 소멸시킬 수 없습니다.',
    },
    // magic3.c:335
    {
      skill: 'absorb',
      male: '당신은 그의 기를 흡수할수 없습니다.',
      female: '당신은 그녀의 기를 흡수할수 없습니다.',
    },
  ]

  it.each(rows)(
    '$skill unkillable(true) "그" / unkillable(false) "그녀"',
    ({ skill, male, female }) => {
      expect(TURN_COOLDOWN_SKILL_TEXT[skill].unkillable(true)).toBe(male)
      expect(TURN_COOLDOWN_SKILL_TEXT[skill].unkillable(false)).toBe(female)
    },
  )
})

describe('MPOISN', () => {
  // command7.c:1379 — F_SET(crt_ptr, MPOISN), mtype.h:427
  it('몬스터 중독 비트는 16이다', () => {
    expect(MPOISN).toBe(16)
  })
})
