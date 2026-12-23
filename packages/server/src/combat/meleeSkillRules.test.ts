import { describe, it, expect } from 'vitest'
import {
  MELEE_SKILL_STEPS,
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
 * (끝의 `\n` 제외). 구현 상수로 기대값을 만들지 않는다.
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
