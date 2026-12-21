import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { approve, goldenFixtureSchema, type GoldenFixture } from 'shared'
import type { CombatRng, DiceSpec } from './dice.js'
import { createScriptedMrand } from '../world/scriptedMrand.testutil.js'
import {
  backstabDamage,
  bashChance,
  bashDamage,
  circleChance,
  kickChance,
  type SkillAttacker,
  type SkillTarget,
} from './meleeSkill.js'
import { F_SET, MNOCIR, MUNDED } from '../world/hexFlags.js'

/**
 * 체크인된 melee_skill.json 골든 fixture approve — expected는 shared `meleeSkillFixture.ts`의 독립
 * 옮겨 적기, SUT는 `meleeSkill.ts` 구현이다(anti-tautology). 피해 케이스는 fixture의 `rolls`를
 * 스크립트 rng로 재생하고, 굴림 개수·범위가 생성기와 같은지도 함께 확인한다.
 */

type ChanceOp = 'circle_chance' | 'bash_chance' | 'kick_chance'
type FixtureInput =
  | {
      op: ChanceOp
      attacker: SkillAttacker
      target: Omit<SkillTarget, 'flags'> & { munded: boolean; nocir: boolean }
    }
  | { op: 'backstab_damage'; dice: DiceSpec; attackerClass: number; rolls: number[] }
  | {
      op: 'bash_damage'
      weapon: DiceSpec | null
      selfDice: DiceSpec
      attackerClass: number
      targetHp: number
      rolls: number[]
    }

const CHANCE: Record<ChanceOp, (a: SkillAttacker, t: SkillTarget) => number> = {
  circle_chance: circleChance,
  bash_chance: bashChance,
  kick_chance: kickChance,
}

/** fixture의 MUNDED·MNOCIR boolean을 대상 flag hex로 바꾼다. */
function toTarget(t: Extract<FixtureInput, { op: ChanceOp }>['target']): SkillTarget {
  let flags = ''
  if (t.munded) flags = F_SET(flags, MUNDED)
  if (t.nocir) flags = F_SET(flags, MNOCIR)
  return { kind: t.kind, level: t.level, dexterity: t.dexterity, flags }
}

/** `rolls`를 재생해 `run`을 실행한다 — 굴림이 모자라거나 범위 밖이면 throw, 남아도 throw. */
function replay<T>(rolls: readonly number[], run: (rng: CombatRng) => T): T {
  const script = createScriptedMrand(rolls)
  const result = run(script.rng)
  if (script.remaining() !== 0) {
    throw new Error(
      `굴림 개수 불일치: fixture ${rolls.length}개, 남은 굴림 ${script.remaining()}개`,
    )
  }
  return result
}

function sut(input: FixtureInput): unknown {
  switch (input.op) {
    case 'backstab_damage':
      return replay(input.rolls, (rng) =>
        backstabDamage(rng, { dice: input.dice, attackerClass: input.attackerClass }),
      )
    case 'bash_damage':
      return replay(input.rolls, (rng) =>
        bashDamage(rng, {
          weapon: input.weapon,
          selfDice: input.selfDice,
          attackerClass: input.attackerClass,
          targetHp: input.targetHp,
        }),
      )
    default:
      return CHANCE[input.op](input.attacker, toTarget(input.target))
  }
}

function loadFixture(): GoldenFixture<FixtureInput, unknown> {
  // 크로스 패키지 읽기: fixture는 shared 소유, SUT는 server 소유(upDmg.test.ts 선례).
  const url = new URL('../../../shared/src/oracle/fixtures/melee_skill.json', import.meta.url)
  const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
  const result = goldenFixtureSchema.safeParse(parsed)
  expect(result.success).toBe(true)
  if (!result.success) throw new Error('melee_skill.json 스키마 실패')
  return result.data as GoldenFixture<FixtureInput, unknown>
}

describe('체크인된 melee_skill.json 골든 fixture', () => {
  const FIXTURE = loadFixture()

  it('manual 오라클이고 다섯 op를 모두 담는다', () => {
    const fixture = FIXTURE
    expect(fixture.fn).toBe('melee_skill')
    expect(fixture.oracle.method).toBe('manual')
    const ops = new Set(fixture.cases.map((c) => c.input.op))
    expect([...ops].sort()).toEqual([
      'backstab_damage',
      'bash_chance',
      'bash_damage',
      'circle_chance',
      'kick_chance',
    ])
  })

  it('approve가 meleeSkill.ts SUT로 전 케이스를 throw 없이 통과한다', () => {
    expect(() => approve(FIXTURE, sut)).not.toThrow()
  })

  it('음성 대조 — 결과를 바꾼 SUT는 approve가 거부한다', () => {
    const offByOne = (input: FixtureInput): unknown => {
      const out = sut(input)
      if (typeof out === 'number') return out + 1
      const obj = out as { damage: number; ledgerAmount: number }
      return { ...obj, damage: obj.damage + 1 }
    }
    expect(() => approve(FIXTURE, offByOne)).toThrow(/불일치/)
  })
})
