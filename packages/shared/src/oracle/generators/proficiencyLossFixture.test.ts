import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { goldenFixtureSchema } from '../types.js'
import {
  buildCases,
  buildFixture,
  oracleProficiencyLoss,
  writeFixtureFile,
  type NineValues,
  type ProficiencyLossInput,
} from './proficiencyLossFixture.js'

const FIXED_CLOCK = (): Date => new Date('2026-12-23T00:00:00.000Z')

type Row = readonly [
  label: string,
  rule: ProficiencyLossInput['rule'],
  values: NineValues,
  amount: number,
  expected: NineValues,
]

const MIXED: NineValues = [100000, 1000, 0, 0, 0, 500, 0, 0, 20000]

/** combat.md "하향" 표. 기대값은 표에서 그대로 옮긴 리터럴이다. */
const SPEC_ROWS: readonly Row[] = [
  [
    '검사, 숙련 100만, 사망 뒤 경험치 933,334',
    'death',
    [1000000, 0, 0, 0, 0, 0, 0, 0, 0],
    933334,
    [934367, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  [
    '도술사, 향상에 경험치를 써 100만 남음',
    'death',
    [1024, 0, 0, 0, 0, 0, 0, 5000000, 0],
    1000000,
    [1024, 0, 0, 0, 0, 0, 0, 1001032, 0],
  ],
  [
    '전환 뒤 경험치 140만',
    'death',
    [500000, 20000, 0, 0, 0, 0, 0, 3000000, 0],
    1400000,
    [78212, 0, 0, 0, 0, 0, 0, 1322818, 0],
  ],
  ['무사 도망, 경험치 60 손실', 'lower', MIXED, 60, [99994, 994, 0, 0, 0, 488, 0, 0, 19964]],
  ['백치술, 경험치 5000 손실', 'lower', MIXED, 5000, [99445, 445, 0, 0, 0, 0, 0, 0, 16610]],
  ['잃은 경험치 9', 'lower', MIXED, 9, MIXED],
  [
    '아홉 칸이 모두 0인 캐릭터의 사망',
    'death',
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    0,
    [1024, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
]

/** 원본 식을 손으로 따라가 얻은 경계 사례. */
const EDGE_ROWS: readonly Row[] = [
  ['lower: 줄일 양 10', 'lower', MIXED, 10, [99999, 999, 0, 0, 0, 498, 0, 0, 19994]],
  [
    'lower: 한 칸만 있으면 9 이하가 남는다',
    'lower',
    [5000, 0, 0, 0, 0, 0, 0, 0, 0],
    10,
    [4999, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  [
    'lower: 줄일 양이 9 이하여도 하한을 적용한다',
    'lower',
    [0, 700, 0, 700, 0, 0, 0, 0, 0],
    9,
    [0, 1024, 0, 700, 0, 0, 0, 0, 0],
  ],
  [
    'lower: 잃은 경험치가 합보다 크다',
    'lower',
    [2000, 0, 0, 0, 0, 0, 0, 300, 0],
    1000000,
    [1024, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  [
    'lower: 줄일 양은 합에서 멈춘다',
    'lower',
    [1024, 0, 0, 0, 0, 3000, 0, 0, 0],
    8048,
    [1024, 0, 0, 0, 0, 9, 0, 0, 0],
  ],
  [
    'lower: 5억을 넘는 값',
    'lower',
    [600000000, 0, 0, 0, 0, 0, 0, 0, 700000000],
    100,
    [599999989, 0, 0, 0, 0, 0, 0, 0, 699999911],
  ],
  [
    'death: 줄일 양 9',
    'death',
    [5000, 0, 0, 0, 0, 0, 0, 0, 0],
    3967,
    [5000, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  [
    'death: 줄일 양 10',
    'death',
    [5000, 0, 0, 0, 0, 0, 0, 0, 0],
    3966,
    [4999, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  [
    'death: 줄일 양이 0이어도 하한을 적용한다',
    'death',
    [300, 200, 0, 0, 0, 0, 0, 0, 0],
    100000,
    [1024, 200, 0, 0, 0, 0, 0, 0, 0],
  ],
  [
    'death: 영역 한 칸만 있다',
    'death',
    [0, 0, 0, 0, 0, 0, 0, 50000, 0],
    10000,
    [1024, 0, 0, 0, 0, 0, 0, 11029, 0],
  ],
]

describe('proficiencyLossFixture — oracleProficiencyLoss 독립 옮겨 적기', () => {
  it.each(SPEC_ROWS)('기준 문서 표: %s', (_label, rule, values, amount, expected) => {
    expect(oracleProficiencyLoss({ rule, values, amount })).toEqual(expected)
  })

  it.each(EDGE_ROWS)('%s', (_label, rule, values, amount, expected) => {
    expect(oracleProficiencyLoss({ rule, values, amount })).toEqual(expected)
  })
})

describe('proficiencyLossFixture — buildCases', () => {
  it.each([...SPEC_ROWS, ...EDGE_ROWS])('담는다: %s', (_label, rule, values, amount, expected) => {
    expect(buildCases()).toContainEqual(
      expect.objectContaining({ input: { rule, values, amount }, expected }),
    )
  })

  it('사망 규칙에도 5억을 넘는 값이 있다', () => {
    const inputs = buildCases().map((c) => c.input)
    expect(inputs.some((i) => i.rule === 'death' && Math.max(...i.values) > 500000000)).toBe(true)
  })
})

describe('proficiencyLossFixture — buildFixture', () => {
  it('goldenFixtureSchema를 통과하고 메타가 맞다', () => {
    const fixture = buildFixture(FIXED_CLOCK)
    expect(goldenFixtureSchema.safeParse(fixture).success).toBe(true)
    expect(fixture.fn).toBe('proficiency_loss')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.oracle.generatedAt).toBe('2026-12-23T00:00:00.000Z')
  })
})

describe('proficiencyLossFixture — writeFixtureFile', () => {
  it('pretty JSON을 기록하고 재로드 시 스키마를 통과한다', () => {
    const path = join(tmpdir(), `proficiencyLoss.test.${process.pid}.json`)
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

describe('체크인된 proficiencyLoss.json fixture', () => {
  it('생성기 출력과 같다', () => {
    const url = new URL('../fixtures/proficiencyLoss.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))

    expect(parsed).toEqual(buildFixture(FIXED_CLOCK))
  })
})
