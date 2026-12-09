import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { goldenFixtureSchema } from '../types.js'
import {
  buildCases,
  buildFixture,
  oracleDebuffCast,
  writeFixtureFile,
  type DebuffCastExpected,
  type DebuffCastInput,
} from './debuffCastFixture.js'

/**
 * debuffCastFixture 생성기 테스트 — 손계산 lock · buildFixture 스키마 · writeFixtureFile 왕복 · 체크인 json.
 *
 * SUT(castDebuff) approve는 server가 담당한다(shared는 server import 불가). 여기서는 생성기의 독립
 * 옮겨 적기가 오라클 여섯 함수(magic3.c·magic7.c·magic8.c)의 마나 차감·굴림 순서를 맞게 옮겼는지
 * 손계산 값으로 lock한다 — approve와 함께 anti-tautology를 양쪽에서 잠근다.
 */

const FIXED_CLOCK = (): Date => new Date('2026-12-10T00:00:00.000Z')

/** 기본 대상 — 저항·고정·매혹불가 비트 없음. */
const PLAIN_TARGET: DebuffCastInput['target'] = {
  level: 5,
  experience: 1000,
  mrmagi: false,
  mrbefd: false,
  mpermt: false,
  mnocha: false,
}

/** 체크인 케이스에서 주문·시전자 클래스·굴림 스크립트·대상 조건이 일치하는 행을 찾는다. */
function findCase(
  spell: DebuffCastInput['spell'],
  match: (input: DebuffCastInput) => boolean,
): DebuffCastExpected {
  const found = buildCases().find((c) => c.input.spell === spell && match(c.input))
  if (found === undefined) throw new Error(`${spell} 케이스를 찾지 못했다`)
  return found.expected
}

describe('debuffCastFixture — 손계산 lock(anti-tautology)', () => {
  it('혼동 MAGE L7 int0 [1,3,4]: spell_fail 1(≤85 성공) → dur 0+3+4=7, 마나 30→20, 굴림 3', () => {
    expect(
      findCase(
        'befuddle',
        (i) =>
          i.caster.class === 5 &&
          i.rolls.join() === '1,3,4' &&
          !i.target.mrmagi &&
          !i.target.mrbefd,
      ),
    ).toEqual({ kind: 'applied', mpAfter: 20, rngConsumed: 3, flag: 51, dur: 7 })
  })

  it('혼동 MAGE 실패 [100]: 100 > 85 → 실패 분기에서 마나 10 차감, 굴림 1', () => {
    expect(findCase('befuddle', (i) => i.rolls.join() === '100')).toEqual({
      kind: 'failed',
      mpAfter: 20,
      rngConsumed: 1,
    })
  })

  it('혼동 MAX(5,·) 하한 [1,1,1]: dur 2 → 5', () => {
    expect(findCase('befuddle', (i) => i.rolls.join() === '1,1,1')).toMatchObject({
      kind: 'applied',
      dur: 5,
    })
  })

  it('혼동 MRMAGI·MRBEFD 대상은 dur 3(굴림은 그대로 3회 소비)', () => {
    expect(findCase('befuddle', (i) => i.target.mrmagi)).toMatchObject({ dur: 3, rngConsumed: 3 })
    expect(findCase('befuddle', (i) => i.target.mrbefd)).toMatchObject({ dur: 3, rngConsumed: 3 })
  })

  it('혼동 DM 시전자는 spell_fail을 굴리지 않는다(굴림 2)', () => {
    expect(findCase('befuddle', (i) => i.caster.class === 12)).toEqual({
      kind: 'applied',
      mpAfter: 20,
      rngConsumed: 2,
      flag: 51,
      dur: 7,
    })
  })

  it('실명 SUB_DM: 굴림 0, 마나 15 차감, MBLIND(49)', () => {
    expect(findCase('blind', (i) => i.caster.class === 11)).toEqual({
      kind: 'applied',
      mpAfter: 15,
      rngConsumed: 0,
      flag: 49,
    })
  })

  it('실명 MAGE spell_fail 실패 [100]: 마나 15 차감, 굴림 1', () => {
    expect(findCase('blind', (i) => i.caster.class === 5)).toEqual({
      kind: 'failed',
      mpAfter: 15,
      rngConsumed: 1,
    })
  })

  it('공포 MAGE [5,1]: dur 600+5*10=650, MFEARS(47), 마나 30→15, 굴림 2', () => {
    expect(
      findCase(
        'fear',
        (i) =>
          i.caster.class === 5 && i.rolls.join() === '5,1' && !i.target.mrmagi && !i.target.mpermt,
      ),
    ).toEqual({ kind: 'applied', mpAfter: 15, rngConsumed: 2, flag: 47, dur: 650 })
  })

  it('공포 MAGE 실패 [5,100]: dur 굴림 뒤 spell_fail 실패, 마나는 이미 차감', () => {
    expect(findCase('fear', (i) => i.rolls.join() === '5,100')).toEqual({
      kind: 'failed',
      mpAfter: 15,
      rngConsumed: 2,
    })
  })

  it('공포 MRMAGI 대상은 dur 650/2=325', () => {
    expect(findCase('fear', (i) => i.target.mrmagi)).toMatchObject({ kind: 'applied', dur: 325 })
  })

  it('공포 MPERMT 면역: {resisted, mpAfter 15, rngConsumed 2}', () => {
    expect(findCase('fear', (i) => i.target.mpermt && i.caster.class === 5)).toEqual({
      kind: 'resisted',
      mpAfter: 15,
      rngConsumed: 2,
    })
  })

  it('공포 MPERMT + INVINCIBLE 시전자: spell_fail 무굴림이라 굴림 1', () => {
    expect(findCase('fear', (i) => i.target.mpermt && i.caster.class === 9)).toEqual({
      kind: 'resisted',
      mpAfter: 15,
      rngConsumed: 1,
    })
  })

  it('봉합구 SUB_DM: {applied, rngConsumed 0, dur 3600}, MSILNC(48), 마나 30→18', () => {
    expect(findCase('silence', (i) => i.caster.class === 11 && !i.target.mrmagi)).toEqual({
      kind: 'applied',
      mpAfter: 18,
      rngConsumed: 0,
      flag: 48,
      dur: 3600,
    })
  })

  it('봉합구 MRMAGI 1800, MAGE 실패는 굴림 1', () => {
    expect(findCase('silence', (i) => i.target.mrmagi)).toMatchObject({
      kind: 'applied',
      dur: 1800,
    })
    expect(findCase('silence', (i) => i.caster.class === 5)).toEqual({
      kind: 'failed',
      mpAfter: 18,
      rngConsumed: 1,
    })
  })

  it('이혼대법 동레벨 [10]: dur 300+10*10=400, MCHARM(50), 마나 30→15', () => {
    expect(
      findCase(
        'charm',
        (i) => i.caster.level === i.target.level && !i.target.mnocha && !i.target.mrmagi,
      ),
    ).toEqual({ kind: 'applied', mpAfter: 15, rngConsumed: 1, flag: 50, dur: 400 })
  })

  it('이혼대법 반탄(대상 레벨 높음·MNOCHA): {resisted, mpAfter 15, rngConsumed 1}', () => {
    const resisted = { kind: 'resisted', mpAfter: 15, rngConsumed: 1 }
    expect(findCase('charm', (i) => i.caster.level < i.target.level)).toEqual(resisted)
    expect(findCase('charm', (i) => i.target.mnocha)).toEqual(resisted)
  })

  it('이혼대법 MRMAGI 대상은 dur 400/2=200', () => {
    expect(findCase('charm', (i) => i.target.mrmagi)).toMatchObject({ kind: 'applied', dur: 200 })
  })

  it('백치술 DM L20 [1,1,1,1,1]: dice(5,5,1)=6 → 180, 마나 불변', () => {
    expect(findCase('drainExp', (i) => i.target.experience === 1000)).toEqual({
      kind: 'applied',
      mpAfter: 30,
      rngConsumed: 5,
      expLoss: 180,
    })
  })

  it('백치술 MIN(loss, exp) 절단과 exp 0 → expLoss 0', () => {
    expect(findCase('drainExp', (i) => i.target.experience === 100)).toMatchObject({ expLoss: 100 })
    expect(findCase('drainExp', (i) => i.target.experience === 0)).toMatchObject({
      kind: 'applied',
      expLoss: 0,
    })
  })
})

describe('debuffCastFixture — 케이스 구성', () => {
  it('케이스 수는 24이고 행마다 note가 있다', () => {
    const cases = buildCases()
    expect(cases).toHaveLength(24)
    for (const c of cases) expect(c.note?.length ?? 0).toBeGreaterThan(0)
  })

  it('주문별 행 수: 혼동 6·실명 3·공포 5·봉합구 3·이혼대법 4·백치술 3', () => {
    const count = (spell: DebuffCastInput['spell']): number =>
      buildCases().filter((c) => c.input.spell === spell).length
    expect([
      count('befuddle'),
      count('blind'),
      count('fear'),
      count('silence'),
      count('charm'),
      count('drainExp'),
    ]).toEqual([6, 3, 5, 3, 4, 3])
  })

  it('모든 행이 굴림 스크립트를 정확히 다 소비한다', () => {
    for (const c of buildCases()) expect(c.expected.rngConsumed).toBe(c.input.rolls.length)
  })
})

describe('debuffCastFixture — oracleDebuffCast 굴림 부족', () => {
  it('스크립트가 모자라면 던진다', () => {
    expect(() =>
      oracleDebuffCast({
        spell: 'befuddle',
        caster: { class: 5, level: 7, intBonus: 0, mpCurrent: 30 },
        target: PLAIN_TARGET,
        rolls: [1],
      }),
    ).toThrow()
  })
})

describe('debuffCastFixture — buildFixture', () => {
  it('goldenFixtureSchema를 통과하고 fn/method/source가 맞다', () => {
    const fixture = buildFixture(FIXED_CLOCK)
    expect(goldenFixtureSchema.safeParse(fixture).success).toBe(true)
    expect(fixture.fn).toBe('debuff_cast_target')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.oracle.source).toBe(
      'magic3.c:667-810, magic7.c:423-526, magic8.c:182-291·299-423·432-556·662-781',
    )
  })

  it('generatedAt이 주입 clock으로 결정적이다', () => {
    expect(buildFixture(FIXED_CLOCK).oracle.generatedAt).toBe('2026-12-10T00:00:00.000Z')
  })
})

describe('debuffCastFixture — writeFixtureFile', () => {
  it('pretty JSON을 기록하고 재로드 시 스키마를 통과한다', () => {
    const path = join(tmpdir(), `debuff_cast.test.${process.pid}.json`)
    try {
      writeFixtureFile(path, buildFixture(FIXED_CLOCK))
      const raw = readFileSync(path, 'utf8')
      expect(raw).toContain('\n  ')
      const parsed: unknown = JSON.parse(raw)
      expect(goldenFixtureSchema.safeParse(parsed).success).toBe(true)
    } finally {
      rmSync(path, { force: true })
    }
  })
})

describe('체크인된 debuff_cast.json 골든 fixture', () => {
  it('goldenFixtureSchema를 통과하고 생성기 출력과 같다', () => {
    const url = new URL('../fixtures/debuff_cast.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
    const result = goldenFixtureSchema.safeParse(parsed)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.oracle.method).toBe('manual')
      expect(result.data.cases).toHaveLength(24)
    }
    expect(parsed).toEqual(buildFixture(FIXED_CLOCK))
  })
})
