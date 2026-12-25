import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { goldenFixtureSchema } from '../types.js'
import {
  buildCases,
  buildFixture,
  oracleBuffCast,
  writeFixtureFile,
  type BuffCastExpected,
  type BuffCastInput,
} from './buffCastFixture.js'

/**
 * buffCastFixture 생성기 테스트 — 손계산 lock · buildFixture 스키마 · writeFixtureFile 왕복 · 체크인 json.
 *
 * SUT(castBuff) approve는 server가 담당한다(shared는 server import 불가). 여기서는 생성기의 독립
 * 옮겨 적기가 오라클 열네 함수(magic2-7.c)의 마나 차감·굴림·은둔법 전투 검사 순서를 맞게 옮겼는지
 * 손계산 값으로 lock한다 — approve와 함께 anti-tautology를 양쪽에서 잠근다.
 */

const FIXED_CLOCK = (): Date => new Date('2026-12-10T00:00:00.000Z')
const DIVERGENCE = 'A6 §11 divergence'

/** 기본 시전자 — FIGHTER L8 int0(chance (2+0)*5+10 = 20), 마나 30. */
const FIGHTER_L8: BuffCastInput['caster'] = { class: 4, level: 8, intBonus: 0, mpCurrent: 30 }

/** 체크인 케이스에서 주문과 조건이 일치하는 행을 하나 찾는다(여럿이면 던진다). */
function findRow(
  spell: BuffCastInput['spell'],
  match: (input: BuffCastInput) => boolean,
): { readonly expected: BuffCastExpected; readonly note: string } {
  const found = buildCases().filter((c) => c.input.spell === spell && match(c.input))
  if (found.length !== 1) throw new Error(`${spell} 케이스가 ${found.length}개다`)
  const [row] = found
  if (row === undefined) throw new Error('도달 불가')
  return { expected: row.expected, note: row.note ?? '' }
}

describe('buffCastFixture — 손계산 lock(anti-tautology)', () => {
  it('수호진 FIGHTER L8 int0 [1]: spell_fail 1≤20 → 마나 30→20, 굴림 1, dur MAX(300,1200)=1200', () => {
    const { expected } = findRow(
      'protection',
      (i) => i.caster.class === 4 && i.rolls.join() === '1' && !i.inCombat && !i.rpmext,
    )
    expect(expected).toEqual({ kind: 'applied', mpAfter: 20, rngConsumed: 1, dur: 1200 })
  })

  it('선악감지는 spell_fail을 굴리지 않는다: 굴림 0, 마나 6 차감', () => {
    const { expected } = findRow('knowAlignment', () => true)
    expect(expected).toEqual({ kind: 'applied', mpAfter: 24, rngConsumed: 0, dur: 1200 })
  })

  it('은둔법 전투 중 MAGE [1]: spell_fail 통과 뒤 거부 — 마나 불변, 굴림 1', () => {
    const { expected } = findRow('invisibility', (i) => i.inCombat && i.rolls.join() === '1')
    expect(expected).toEqual({ kind: 'rejected', mpAfter: 30, rngConsumed: 1 })
  })

  it('은둔법 전투 중이어도 spell_fail 실패면 failed — 마나 15 차감(magic3.c:433-436이 :439보다 먼저)', () => {
    const { expected } = findRow('invisibility', (i) => i.inCombat && i.rolls.join() === '100')
    expect(expected).toEqual({ kind: 'failed', mpAfter: 15, rngConsumed: 1 })
  })

  it('발광 L8: 기대 dur은 A6 §11 복원값 300+2*300=900이고 note에 as-shipped 600을 남긴다', () => {
    const { expected, note } = findRow('light', (i) => !i.rpmext && i.rolls.join() === '1')
    expect(expected).toEqual({ kind: 'applied', mpAfter: 25, rngConsumed: 1, dur: 900 })
    expect(note).toContain(DIVERGENCE)
    expect(note).toContain('600')
  })

  it('발광 RPMEXT: 복원값 900+600=1500, as-shipped는 여전히 600', () => {
    const { expected, note } = findRow('light', (i) => i.rpmext)
    expect(expected).toMatchObject({ kind: 'applied', dur: 1500 })
    expect(note).toContain(`${DIVERGENCE}: as-shipped 600`)
  })

  it('은둔법 B=-2: as-shipped 1200-1200=0, 복원값 MAX(300,0)=300', () => {
    const { expected, note } = findRow('invisibility', (i) => i.caster.intBonus === -2)
    expect(expected).toMatchObject({ kind: 'applied', dur: 300 })
    expect(note).toContain(`${DIVERGENCE}: as-shipped 0`)
  })

  it('부양술 B=-4: as-shipped 2400-2400=0, 복원값 300', () => {
    const { expected, note } = findRow('levitate', (i) => i.caster.intBonus === -4)
    expect(expected).toMatchObject({ kind: 'applied', dur: 300 })
    expect(note).toContain(`${DIVERGENCE}: as-shipped 0`)
  })

  it('방열진 B=-2는 표준식 MAX(300) 하한이라 divergence가 아니다', () => {
    const { expected, note } = findRow('resistFire', (i) => i.caster.intBonus === -2)
    expect(expected).toMatchObject({ kind: 'applied', dur: 300 })
    expect(note).not.toContain(DIVERGENCE)
  })

  it('클래스 보너스 +60*L4(L8 → 120): 수호진 CLERIC·성현진 PALADIN·은둔법·감지 2종 MAGE = 1320', () => {
    const bonusRows: ReadonlyArray<readonly [BuffCastInput['spell'], number]> = [
      ['protection', 3],
      ['bless', 6],
      ['invisibility', 5],
      ['detectInvisible', 5],
      ['detectMagic', 5],
    ]
    for (const [spell, cls] of bonusRows) {
      const { expected } = findRow(
        spell,
        (i) => i.caster.class === cls && i.caster.intBonus === 0 && !i.inCombat,
      )
      expect(expected).toMatchObject({ kind: 'applied', dur: 1320 })
    }
  })

  it('RPMEXT 비상술 +600 → 1800, 방열진 +800 → 2000', () => {
    expect(findRow('fly', (i) => i.rpmext).expected).toMatchObject({ dur: 1800 })
    expect(findRow('resistFire', (i) => i.rpmext).expected).toMatchObject({ dur: 2000 })
  })

  it('은둔법 외 주문은 inCombat을 보지 않는다(수호진 전투 중 → applied)', () => {
    expect(findRow('protection', (i) => i.inCombat).expected).toMatchObject({ kind: 'applied' })
  })

  it('chance 표 밖 DM 수호진: 굴림 0으로 applied', () => {
    expect(findRow('protection', (i) => i.caster.class === 12).expected).toEqual({
      kind: 'applied',
      mpAfter: 20,
      rngConsumed: 0,
      dur: 1200,
    })
  })
})

describe('buffCastFixture — oracleBuffCast 입력 가드', () => {
  it('굴림 스크립트가 모자라면 던진다', () => {
    expect(() =>
      oracleBuffCast({
        spell: 'protection',
        caster: FIGHTER_L8,
        rpmext: false,
        inCombat: false,
        rolls: [],
      }),
    ).toThrow()
  })

  it('마나가 비용보다 적으면 던진다 — 마나 검사는 게이트 ⑧ 영역이라 fixture 행이 될 수 없다', () => {
    expect(() =>
      oracleBuffCast({
        spell: 'fly',
        caster: { ...FIGHTER_L8, mpCurrent: 14 },
        rpmext: false,
        inCombat: false,
        rolls: [1],
      }),
    ).toThrow()
  })
})

describe('buffCastFixture — 케이스 구성', () => {
  it('케이스 수는 42이고 행마다 note가 있다', () => {
    const cases = buildCases()
    expect(cases).toHaveLength(42)
    for (const c of cases) expect(c.note?.length ?? 0).toBeGreaterThan(0)
  })

  it('divergence note는 정확히 4행이다(발광 2·은둔법 1·부양술 1)', () => {
    const marked = buildCases().filter((c) => c.note?.includes(DIVERGENCE))
    expect(marked.map((c) => c.input.spell).sort()).toEqual([
      'invisibility',
      'levitate',
      'light',
      'light',
    ])
  })

  it('열네 주문이 모두 성공 행을 하나 이상 가진다', () => {
    const applied = new Set(
      buildCases()
        .filter((c) => c.expected.kind === 'applied')
        .map((c) => c.input.spell),
    )
    expect(applied.size).toBe(14)
  })

  it('spell_fail 실패 행은 선악감지를 뺀 13주문에 하나 이상씩 있다', () => {
    const failed = new Set(
      buildCases()
        .filter((c) => c.expected.kind === 'failed')
        .map((c) => c.input.spell),
    )
    expect(failed.size).toBe(13)
    expect(failed.has('knowAlignment')).toBe(false)
  })

  it('applied 행만 dur을 싣는다', () => {
    for (const c of buildCases()) expect('dur' in c.expected).toBe(c.expected.kind === 'applied')
  })

  it('모든 행이 굴림 스크립트를 정확히 다 소비한다', () => {
    for (const c of buildCases()) expect(c.expected.rngConsumed).toBe(c.input.rolls.length)
  })
})

describe('buffCastFixture — buildFixture', () => {
  it('goldenFixtureSchema를 통과하고 fn/method/source가 맞다', () => {
    const fixture = buildFixture(FIXED_CLOCK)
    expect(goldenFixtureSchema.safeParse(fixture).success).toBe(true)
    expect(fixture.fn).toBe('buff_cast')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.oracle.source).toBe(
      'magic2.c:284-326·336-452, magic3.c:20-145·407-538, magic4.c:20-133·142-253, ' +
        'magic5.c:480-568·578-668·679-769, magic6.c:20-111·120-207, magic7.c:18-110·121-212·223-313',
    )
  })

  it('generatedAt이 주입 clock으로 결정적이다', () => {
    expect(buildFixture(FIXED_CLOCK).oracle.generatedAt).toBe('2026-12-10T00:00:00.000Z')
  })
})

describe('buffCastFixture — writeFixtureFile', () => {
  it('pretty JSON을 기록하고 재로드 시 스키마를 통과한다', () => {
    const path = join(tmpdir(), `buff_cast.test.${process.pid}.json`)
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

describe('체크인된 buff_cast.json 골든 fixture', () => {
  it('goldenFixtureSchema를 통과하고 생성기 출력과 같다', () => {
    const url = new URL('../fixtures/buff_cast.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
    const result = goldenFixtureSchema.safeParse(parsed)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.oracle.method).toBe('manual')
      expect(result.data.cases).toHaveLength(42)
    }
    expect(parsed).toEqual(buildFixture(FIXED_CLOCK))
  })
})
