import { describe, it, expect } from 'vitest'
import { MELEE_SKILL_TEXT } from './meleeSkillRules.js'
import type { MeleeSkill } from './meleeSkill.js'

/**
 * 직업 전투 기술의 거부 문구(고정·대명사·이름) — 원본 대조 표(스펙 §1.1.1·§1.1.3).
 * 단계 순서·질의 길이·PvP 규칙표·매혹 판정은 meleeSkillRules.test.ts가 맡는다.
 *
 * 기대 문자열은 `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command{7,8}.c` 출력에서 옮긴 리터럴이다
 * (끝의 `\n` 제외, 이름 뒤 조사는 이름의 받침에 맞춘 값). 구현 상수로 기대값을 만들지 않는다.
 */

describe('MELEE_SKILL_TEXT — 고정 거부 문구', () => {
  type FixedKey = 'classRejected' | 'noTarget' | 'notFound'
  const rows: readonly { line: string; skill: MeleeSkill; key: FixedKey; text: string }[] = [
    {
      line: 'command7.c:354',
      skill: 'backstab',
      key: 'classRejected',
      text: '도둑과 자객만 사용할 수 있는 기술입니다.',
    },
    {
      line: 'command8.c:363',
      skill: 'circle',
      key: 'classRejected',
      text: '권법가와 검사만 쓸수 있는 기술입니다.',
    },
    {
      line: 'command8.c:510',
      skill: 'bash',
      key: 'classRejected',
      text: '권법가와 검사만 쓸수 있는 기술입니다.',
    },
    {
      line: 'command8.c:1175',
      skill: 'kick',
      key: 'classRejected',
      text: '권법가만 쓸수 있는 기술입니다.',
    },
    { line: 'command7.c:358', skill: 'backstab', key: 'noTarget', text: '누구를 기습하시려구요?' },
    { line: 'command8.c:353', skill: 'circle', key: 'noTarget', text: '누구를 교란시키려구요?' },
    { line: 'command8.c:500', skill: 'bash', key: 'noTarget', text: '누굴 때립니까?' },
    { line: 'command8.c:1170', skill: 'kick', key: 'noTarget', text: '누굴 공격합니까?' },
    { line: 'command7.c:379', skill: 'backstab', key: 'notFound', text: '그런건 여기 없어요.' },
    { line: 'command8.c:376', skill: 'circle', key: 'notFound', text: '그런것은 여기 없습니다.' },
    { line: 'command8.c:523', skill: 'bash', key: 'notFound', text: '그런 것은 여기 없습니다.' },
    { line: 'command8.c:1193', skill: 'kick', key: 'notFound', text: '그런 것은 여기 없습니다.' },
  ]

  it.each(rows)('$line $skill $key', ({ skill, key, text }) => {
    expect(MELEE_SKILL_TEXT[skill][key]).toBe(text)
  })

  it('command7.c:363 기습 무기 문구', () => {
    expect(MELEE_SKILL_TEXT.backstab.weaponRequired).toBe(
      '기습을 하시려면 도나 검종류의 무기가 필요합니다.',
    )
  })

  it('무기 문구는 기습에만 있다', () => {
    expect(MELEE_SKILL_TEXT.circle.weaponRequired).toBeUndefined()
    expect(MELEE_SKILL_TEXT.bash.weaponRequired).toBeUndefined()
    expect(MELEE_SKILL_TEXT.kick.weaponRequired).toBeUndefined()
  })
})

describe('MELEE_SKILL_TEXT — 대명사 문구(MMALES 그/그녀)', () => {
  type PronounKey = 'alreadyFighting' | 'unkillable'
  const rows: readonly {
    line: string
    skill: MeleeSkill
    key: PronounKey
    male: boolean
    text: string
  }[] = [
    {
      line: 'command7.c:384',
      skill: 'backstab',
      key: 'alreadyFighting',
      male: true,
      text: '당신은 그와 싸울 수 없습니다.',
    },
    {
      line: 'command7.c:384',
      skill: 'backstab',
      key: 'alreadyFighting',
      male: false,
      text: '당신은 그녀와 싸울 수 없습니다.',
    },
    {
      line: 'command8.c:530',
      skill: 'bash',
      key: 'alreadyFighting',
      male: true,
      text: '당신은 그와 싸우는 중입니다.',
    },
    {
      line: 'command8.c:530',
      skill: 'bash',
      key: 'alreadyFighting',
      male: false,
      text: '당신은 그녀와 싸우는 중입니다.',
    },
    {
      line: 'command7.c:420',
      skill: 'backstab',
      key: 'unkillable',
      male: true,
      text: '당신은 그를 해칠수 없습니다.',
    },
    {
      line: 'command7.c:420',
      skill: 'backstab',
      key: 'unkillable',
      male: false,
      text: '당신은 그녀를 해칠수 없습니다.',
    },
    {
      line: 'command8.c:440',
      skill: 'circle',
      key: 'unkillable',
      male: true,
      text: '당신은 그를 해칠수 없습니다.',
    },
    {
      line: 'command8.c:440',
      skill: 'circle',
      key: 'unkillable',
      male: false,
      text: '당신은 그녀를 해칠수 없습니다.',
    },
    {
      line: 'command8.c:588',
      skill: 'bash',
      key: 'unkillable',
      male: true,
      text: '당신은 그를 해칠 수 없습니다.',
    },
    {
      line: 'command8.c:588',
      skill: 'bash',
      key: 'unkillable',
      male: false,
      text: '당신은 그녀를 해칠 수 없습니다.',
    },
    {
      line: 'command8.c:1253',
      skill: 'kick',
      key: 'unkillable',
      male: true,
      text: '당신은 그를 해칠 수 없습니다.',
    },
    {
      line: 'command8.c:1253',
      skill: 'kick',
      key: 'unkillable',
      male: false,
      text: '당신은 그녀를 해칠 수 없습니다.',
    },
  ]

  it.each(rows)('$line $skill $key male=$male', ({ skill, key, male, text }) => {
    expect(MELEE_SKILL_TEXT[skill][key]?.(male)).toBe(text)
  })

  it('교란·차기에는 이미 적대 문구가 없다(fighting 단계 없음)', () => {
    expect(MELEE_SKILL_TEXT.circle.alreadyFighting).toBeUndefined()
    expect(MELEE_SKILL_TEXT.kick.alreadyFighting).toBeUndefined()
  })
})

describe('MELEE_SKILL_TEXT — 이름 문구', () => {
  type NameKey = 'magicOnly' | 'enchantedOnly' | 'charm2' | 'playerCharmed'
  const rows: readonly { line: string; skill: MeleeSkill; key: NameKey; text: string }[] = [
    {
      line: 'command7.c:445',
      skill: 'backstab',
      key: 'magicOnly',
      text: '당신의 무기는 고블린에게는 아무 소용이 없습니다.',
    },
    {
      line: 'command7.c:451',
      skill: 'backstab',
      key: 'enchantedOnly',
      text: '당신의 무기는 고블린에게 아무 소용이 없습니다.',
    },
    {
      line: 'command8.c:593',
      skill: 'bash',
      key: 'magicOnly',
      text: '당신의 무기가 고블린에게 아무소용이 없는듯 합니다.',
    },
    {
      line: 'command8.c:600',
      skill: 'bash',
      key: 'enchantedOnly',
      text: '당신의 무기가 고블린에게 아무 소용이 없는듯 합니다.',
    },
    {
      line: 'command8.c:1258',
      skill: 'kick',
      key: 'magicOnly',
      text: '당신의 공격이 고블린에게 아무소용이 없는듯 합니다.',
    },
    {
      line: 'command8.c:1265',
      skill: 'kick',
      key: 'enchantedOnly',
      text: '당신의 공격이 고블린에게 아무 소용이 없는듯 합니다.',
    },
    {
      line: 'command7.c:425',
      skill: 'backstab',
      key: 'charm2',
      text: '당신은  고블린을  너무 좋아해서   그렇게 할 용기가   나지 않는군요.',
    },
    {
      line: 'command7.c:414',
      skill: 'backstab',
      key: 'playerCharmed',
      text: '당신은 철수를 아끼기 때문에 그를 해칠 수 없습니다.',
    },
    {
      line: 'command8.c:408',
      skill: 'circle',
      key: 'playerCharmed',
      text: '당신은 철수를 너무 좋아해서 그렇게 할 수 없습니다.',
    },
    {
      line: 'command8.c:561',
      skill: 'bash',
      key: 'playerCharmed',
      text: '당신은 철수를 너무 좋아해 그렇게 할 수 없습니다.',
    },
    {
      line: 'command8.c:1226',
      skill: 'kick',
      key: 'playerCharmed',
      text: '당신은 철수를 너무 좋아해 그렇게 할 수 없습니다.',
    },
  ]

  it.each(rows)('$line $skill $key', ({ skill, key, text }) => {
    const name = key === 'playerCharmed' ? '철수' : '고블린'
    expect(MELEE_SKILL_TEXT[skill][key]?.(name)).toBe(text)
  })

  it('이름의 받침이 바뀌면 조사도 바뀐다', () => {
    expect(MELEE_SKILL_TEXT.backstab.charm2?.('철수')).toBe(
      '당신은  철수를  너무 좋아해서   그렇게 할 용기가   나지 않는군요.',
    )
    expect(MELEE_SKILL_TEXT.backstab.playerCharmed('홍길동')).toBe(
      '당신은 홍길동을 아끼기 때문에 그를 해칠 수 없습니다.',
    )
    expect(MELEE_SKILL_TEXT.circle.playerCharmed('홍길동')).toBe(
      '당신은 홍길동을 너무 좋아해서 그렇게 할 수 없습니다.',
    )
    expect(MELEE_SKILL_TEXT.bash.playerCharmed('홍길동')).toBe(
      '당신은 홍길동을 너무 좋아해 그렇게 할 수 없습니다.',
    )
    expect(MELEE_SKILL_TEXT.kick.playerCharmed('홍길동')).toBe(
      '당신은 홍길동을 너무 좋아해 그렇게 할 수 없습니다.',
    )
  })

  it('교란에는 MMGONL·MENONL 문구가 없고, 매혹2는 기습에만 있다', () => {
    expect(MELEE_SKILL_TEXT.circle.magicOnly).toBeUndefined()
    expect(MELEE_SKILL_TEXT.circle.enchantedOnly).toBeUndefined()
    expect(MELEE_SKILL_TEXT.circle.charm2).toBeUndefined()
    expect(MELEE_SKILL_TEXT.bash.charm2).toBeUndefined()
    expect(MELEE_SKILL_TEXT.kick.charm2).toBeUndefined()
  })
})
