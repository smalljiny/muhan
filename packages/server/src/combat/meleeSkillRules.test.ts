import { describe, it, expect } from 'vitest'
import {
  MELEE_SKILL_STEPS,
  MELEE_SKILL_TEXT,
  MELEE_SKILL_PLAYER_QUERY_MIN_BYTES,
  SKILL_PVP_RULES,
  isVictimCharmRefused,
} from './meleeSkillRules.js'
import { checkPvpGate } from './pvp.js'
import type { MeleeSkill } from './meleeSkill.js'
import { flagsHex, roomFlags } from '../world/roomFixtures.testutil.js'
import { PCHAOS } from '../world/hexFlags.js'
import { RNOKIL } from '../world/moveGates.js'

/**
 * 직업 전투 기술 규칙표 — 원본 대조 표(스펙 §1.1.1·§1.1.3, D3·D7·D8, OQ2·OQ8).
 *
 * 기대 문자열은 `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command{7,8}.c` 출력에서 옮긴 리터럴이다
 * (끝의 `\n` 제외, 이름 뒤 조사는 이름의 받침에 맞춘 값). 구현 상수로 기대값을 만들지 않는다.
 */

describe('MELEE_SKILL_STEPS — 사전 단계 순서(OQ8)', () => {
  const rows: readonly { line: string; skill: MeleeSkill; steps: readonly string[] }[] = [
    {
      line: 'command7.c:352',
      skill: 'backstab',
      steps: ['class', 'blind', 'weapon', 'wait', 'target', 'fighting', 'pvp', 'munkil', 'charm2'],
    },
    { line: 'command8.c:361', skill: 'circle', steps: ['class', 'target', 'pvp', 'wait'] },
    {
      line: 'command8.c:499',
      skill: 'bash',
      steps: ['blind', 'class', 'target', 'fighting', 'pvp', 'wait'],
    },
    { line: 'command8.c:1169', skill: 'kick', steps: ['blind', 'class', 'target', 'pvp', 'wait'] },
  ]

  it.each(rows)('$line $skill 순서', ({ skill, steps }) => {
    expect(MELEE_SKILL_STEPS[skill]).toEqual(steps)
  })

  it('교란에는 blind가 없고, 교란·차기에는 fighting이 없다', () => {
    expect(MELEE_SKILL_STEPS.circle).not.toContain('blind')
    expect(MELEE_SKILL_STEPS.circle).not.toContain('fighting')
    expect(MELEE_SKILL_STEPS.kick).not.toContain('fighting')
  })

  it('munkil·charm2는 기습만 사전 단계에서 본다', () => {
    for (const skill of ['circle', 'bash', 'kick'] as const) {
      expect(MELEE_SKILL_STEPS[skill]).not.toContain('munkil')
      expect(MELEE_SKILL_STEPS[skill]).not.toContain('charm2')
    }
  })
})

describe('MELEE_SKILL_PLAYER_QUERY_MIN_BYTES — 사람 대상 질의 길이', () => {
  const rows: readonly { line: string; skill: MeleeSkill; min: number }[] = [
    { line: 'command7.c:378', skill: 'backstab', min: 2 },
    { line: 'command8.c:375', skill: 'circle', min: 2 },
    { line: 'command8.c:522', skill: 'bash', min: 2 },
    { line: 'command8.c:1192', skill: 'kick', min: 0 },
  ]

  it.each(rows)('$line $skill 최소 $min 바이트', ({ skill, min }) => {
    expect(MELEE_SKILL_PLAYER_QUERY_MIN_BYTES[skill]).toBe(min)
  })
})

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

describe('SKILL_PVP_RULES — 기술용 PvP 규칙표(D7)', () => {
  const rows: readonly { line: string; skill: MeleeSkill; attackerGood: string }[] = [
    {
      line: 'command7.c:395',
      skill: 'backstab',
      attackerGood: '당신은 선해서 다른 사람을 공격할 수 없습니다.',
    },
    {
      line: 'command8.c:389',
      skill: 'circle',
      attackerGood: '당신은 선해서 다른 사용자를 공격할 수 없습니다.',
    },
    {
      line: 'command8.c:542',
      skill: 'bash',
      attackerGood: '당신은 선해서 다른 사용자를 공격할 수 없습니다.',
    },
    {
      line: 'command8.c:1207',
      skill: 'kick',
      attackerGood: '당신은 선해서 다른 사용자를 공격할 수 없습니다.',
    },
  ]

  it.each(rows)('$line $skill 규칙표', ({ skill, attackerGood }) => {
    expect(SKILL_PVP_RULES[skill]).toEqual({
      messages: {
        noKill: '이 방에서는 싸울 수 없습니다.',
        attackerGood,
        defenderGood: '그 사용자는 선해서 보호받고 있습니다.',
      },
      lowLevelGuard: false,
      cooldownIncrement: 0,
    })
  })

  it('command8.c:1206 차기 — 공격자 level 200·선함이면 attackerGood 거부(레벨 128 조건 없음)', () => {
    const result = checkPvpGate(
      {
        attacker: { flags: flagsHex(), level: 200 },
        defender: { flags: flagsHex(PCHAOS), level: 10 },
        room: { flags: roomFlags() },
        checkWarResult: true,
      },
      SKILL_PVP_RULES.kick,
    )
    expect(result).toEqual({ ok: false, reason: '당신은 선해서 다른 사용자를 공격할 수 없습니다.' })
  })

  it('command8.c:383 교란 — RNOKIL 방은 noKill 거부', () => {
    const result = checkPvpGate(
      {
        attacker: { flags: flagsHex(PCHAOS), level: 10 },
        defender: { flags: flagsHex(PCHAOS), level: 10 },
        room: { flags: roomFlags(RNOKIL) },
        checkWarResult: true,
      },
      SKILL_PVP_RULES.circle,
    )
    expect(result).toEqual({ ok: false, reason: '이 방에서는 싸울 수 없습니다.' })
  })

  it('양쪽 혼돈이면 통과하고 대기 증분은 0이다', () => {
    const result = checkPvpGate(
      {
        attacker: { flags: flagsHex(PCHAOS), level: 10 },
        defender: { flags: flagsHex(PCHAOS), level: 10 },
        room: { flags: roomFlags() },
        checkWarResult: true,
      },
      SKILL_PVP_RULES.bash,
    )
    expect(result).toEqual({ ok: true, cooldownIncrement: 0 })
  })
})

describe('isVictimCharmRefused — 교란·맹공·차기의 피해자 방향 매혹(D8·OQ2)', () => {
  const NOW = 100
  const ATTACKER = 'char-attacker'

  it('command8.c:407 피해자 매혹 중 ∧ 피해자 목록에 공격자 → 거부', () => {
    expect(
      isVictimCharmRefused({ charmedUntil: 150, charmedPlayers: [ATTACKER] }, ATTACKER, NOW),
    ).toBe(true)
  })

  it('만료 시각이 now와 같으면 아직 매혹 중이다(charmedUntil >= now)', () => {
    expect(
      isVictimCharmRefused({ charmedUntil: NOW, charmedPlayers: [ATTACKER] }, ATTACKER, NOW),
    ).toBe(true)
  })

  it('만료(charmedUntil < now)면 통과', () => {
    expect(
      isVictimCharmRefused({ charmedUntil: NOW - 1, charmedPlayers: [ATTACKER] }, ATTACKER, NOW),
    ).toBe(false)
  })

  it('charmedUntil 0은 매혹 아님이다', () => {
    expect(isVictimCharmRefused({ charmedUntil: 0, charmedPlayers: [ATTACKER] }, ATTACKER, 0)).toBe(
      false,
    )
  })

  it('피해자가 매혹 중이어도 목록에 공격자가 없으면 통과', () => {
    expect(
      isVictimCharmRefused({ charmedUntil: 150, charmedPlayers: ['char-other'] }, ATTACKER, NOW),
    ).toBe(false)
    expect(isVictimCharmRefused({ charmedUntil: 150, charmedPlayers: [] }, ATTACKER, NOW)).toBe(
      false,
    )
  })
})
