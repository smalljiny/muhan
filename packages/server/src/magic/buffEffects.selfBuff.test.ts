import { describe, it, expect } from 'vitest'
import type { Character, SelfBuffSkill } from 'shared'
import { projectBuffFlags } from './buffEffects.js'
import { F_ISSET, PHASTE, PPRAYD, PPOWER, PSLAYE, PMEDIT } from '../world/hexFlags.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'

/**
 * projectBuffFlags — 자기 강화 기술 다섯 개의 비트 투영(class-self-buff-skills D13).
 *
 * 기대 비트는 프로덕션 매핑(`SELF_BUFF_FLAG`)에서 파생하지 않고 mtype.h 값을 리터럴로 적는다 —
 * 매핑이 틀려도 테스트가 함께 움직이지 않게 한다(flags.test.ts anti-drift 원칙).
 */

const NOW = 1000
const UNTIL = NOW + 100

/** 기술 → 비트(mtype.h:364·367·397-399 리터럴). */
const EXPECTED_BIT: Readonly<Record<SelfBuffSkill, number>> = {
  haste: 19,
  pray: 22,
  power: 52,
  accurate: 53,
  meditate: 54,
}

const SKILLS = Object.keys(EXPECTED_BIT) as SelfBuffSkill[]

/** hex에서 세팅된 비트 인덱스를 오름차순으로 뽑는다(64비트 전수 조회). */
function setBits(hex: string): number[] {
  const bits: number[] = []
  for (let bit = 0; bit < 64; bit++) {
    if (F_ISSET(hex, bit)) bits.push(bit)
  }
  return bits
}

function withSelfBuffs(skills: readonly SelfBuffSkill[], until: number | null = UNTIL): Character {
  const selfBuffs = Object.fromEntries(
    skills.map((skill) => [skill, { until, readyAt: UNTIL + 500 }]),
  )
  return makeCharacter({ selfBuffs })
}

describe('hexFlags — 자기 강화 비트 상수', () => {
  it('mtype.h 값과 같다', () => {
    expect([PHASTE, PPRAYD, PPOWER, PSLAYE, PMEDIT]).toEqual([19, 22, 52, 53, 54])
  })
})

describe('projectBuffFlags — 자기 강화 기술 비트', () => {
  for (const skill of SKILLS) {
    it(`${skill} 활성이면 대응 비트(${EXPECTED_BIT[skill]})만 선다`, () => {
      expect(setBits(projectBuffFlags(withSelfBuffs([skill]), NOW))).toEqual([EXPECTED_BIT[skill]])
    })

    it(`${skill}이 now == until이면 아직 활성이다`, () => {
      expect(setBits(projectBuffFlags(withSelfBuffs([skill]), UNTIL))).toEqual([
        EXPECTED_BIT[skill],
      ])
    })

    it(`${skill}의 until이 null이면 비트가 서지 않는다`, () => {
      expect(setBits(projectBuffFlags(withSelfBuffs([skill], null), NOW))).toEqual([])
    })

    it(`${skill}의 정리 전 만료값(until < now)이면 비트가 서지 않는다`, () => {
      expect(setBits(projectBuffFlags(withSelfBuffs([skill]), UNTIL + 1))).toEqual([])
    })
  }

  it('다섯 개 동시 활성이면 다섯 비트가 모두 선다', () => {
    expect(setBits(projectBuffFlags(withSelfBuffs(SKILLS), NOW))).toEqual([19, 22, 52, 53, 54])
  })

  it('selfBuffs가 없거나 비어 있으면 비트가 없다', () => {
    expect(setBits(projectBuffFlags(makeCharacter(), NOW))).toEqual([])
    expect(setBits(projectBuffFlags(makeCharacter({ selfBuffs: {} }), NOW))).toEqual([])
  })
})
