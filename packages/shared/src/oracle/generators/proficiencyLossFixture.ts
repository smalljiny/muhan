import type { GoldenFixture } from '../types.js'
import { makeManualFixture, writeFixtureFile } from './fixtureIo.js'

// 재생성 명령이 `import { buildFixture, writeFixtureFile }`로 소비하므로 writer를 re-export한다.
export { writeFixtureFile }

/**
 * 숙련 하향 골든 fixture 생성기 — manual 오라클.
 *
 * 원본 `lower_prof`(command10.c:324-372)와 사망 블록(creature.c:415-454)을 server 코드와 별개로 옮겨
 * 적는다. server를 import하지 않아야 두 사본의 옮겨 적기 실수가
 * `packages/server/src/progression/proficiencyLoss.test.ts`의 approve에서 드러난다.
 *
 * ## 재생성 (수동 트리거)
 * ```
 * cd packages/shared
 * node ../server/node_modules/tsx/dist/cli.mjs --eval "import { buildFixture, writeFixtureFile } from './src/oracle/generators/proficiencyLossFixture.ts'; writeFixtureFile('./src/oracle/fixtures/proficiencyLoss.json', buildFixture(() => new Date('2026-12-23T00:00:00.000Z')))"
 * ```
 */

/** 도·검·봉·창·궁, 땅·바람·불·물 순서의 아홉 칸. */
export type NineValues = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]

/** `amount`는 `lower`면 잃은 경험치, `death`면 손실 뒤 경험치다. */
export interface ProficiencyLossInput {
  readonly rule: 'lower' | 'death'
  readonly values: NineValues
  readonly amount: number
}

/** 원본 두 함수가 공유하는 본문. 변수 이름과 문장 순서를 C와 맞춘다. */
export function oracleProficiencyLoss({
  rule,
  values,
  amount,
}: ProficiencyLossInput): readonly number[] {
  // C의 proficiency[0..4]와 realm[0..3]을 한 줄로 이은 지역 사본이다.
  const cell = [...values]
  const total = cell.reduce((sum, value) => sum + value, 0)

  let profloss = rule === 'lower' ? Math.min(amount, total) : Math.max(0, total - amount - 1024)
  let below = 0
  while (profloss > 9 && below < 9) {
    below = 0
    for (let n = 0; n < 9; n += 1) {
      // C는 `profloss/(9-n)`을 두 문장에서 되풀이하지만 그 사이 profloss가 그대로라 같은 몫이다.
      const quotient = Math.trunc(profloss / (9 - n))
      const lowered = (cell[n] ?? 0) - quotient
      profloss -= quotient
      if (lowered < 0) {
        below += 1
        profloss -= lowered
        cell[n] = 0
      } else {
        cell[n] = lowered
      }
    }
  }

  let best = 0
  for (let n = 1; n < 5; n += 1) {
    if ((cell[n] ?? 0) > (cell[best] ?? 0)) best = n
  }
  if ((cell[best] ?? 0) < 1024) cell[best] = 1024
  return cell
}

/** 무사 도망·백치술 줄과 경계 사례가 함께 쓰는 여러 칸 문서. */
const MIXED: NineValues = [100000, 1000, 0, 0, 0, 500, 0, 0, 20000]
const ZERO: NineValues = [0, 0, 0, 0, 0, 0, 0, 0, 0]
const ONE_WEAPON: NineValues = [5000, 0, 0, 0, 0, 0, 0, 0, 0]
const HUGE: NineValues = [600000000, 0, 0, 0, 0, 0, 0, 0, 700000000]

/**
 * combat.md "하향" 표의 일곱 줄과 경계 사례.
 *
 * `lower`에 잃은 경험치 0을 넣은 사례는 최대 무기 칸이 1024 이상인 것만 둔다. 그보다 작으면 원본은
 * 1024로 올리지만 서버는 입력을 그대로 돌려주기로 정했다(combat.md "숙련 하향" D3).
 */
const INPUTS: readonly (readonly [note: string, input: ProficiencyLossInput])[] = [
  [
    '표: 검사, 사망 뒤 경험치 933,334',
    { rule: 'death', values: [1000000, 0, 0, 0, 0, 0, 0, 0, 0], amount: 933334 },
  ],
  [
    '표: 도술사, 향상에 경험치를 써 100만 남음',
    { rule: 'death', values: [1024, 0, 0, 0, 0, 0, 0, 5000000, 0], amount: 1000000 },
  ],
  [
    '표: 전환 뒤 경험치 140만',
    { rule: 'death', values: [500000, 20000, 0, 0, 0, 0, 0, 3000000, 0], amount: 1400000 },
  ],
  ['표: 무사 도망, 경험치 60 손실', { rule: 'lower', values: MIXED, amount: 60 }],
  ['표: 백치술, 경험치 5000 손실', { rule: 'lower', values: MIXED, amount: 5000 }],
  ['표: 잃은 경험치 9', { rule: 'lower', values: MIXED, amount: 9 }],
  ['표: 아홉 칸이 모두 0인 사망', { rule: 'death', values: ZERO, amount: 0 }],
  ['lower: 잃은 경험치 0', { rule: 'lower', values: MIXED, amount: 0 }],
  ['lower: 줄일 양 10', { rule: 'lower', values: MIXED, amount: 10 }],
  ['lower: 한 칸만 있고 줄일 양 10', { rule: 'lower', values: ONE_WEAPON, amount: 10 }],
  [
    'lower: 최대 칸 동률, 줄일 양이 9 이하여도 하한 적용',
    { rule: 'lower', values: [0, 700, 0, 700, 0, 0, 0, 0, 0], amount: 9 },
  ],
  [
    'lower: 최대 칸 동률에서 줄인 뒤 하한 적용',
    { rule: 'lower', values: [0, 0, 1024, 0, 1024, 0, 0, 0, 0], amount: 500 },
  ],
  [
    'lower: 잃은 경험치가 합보다 크다',
    { rule: 'lower', values: [2000, 0, 0, 0, 0, 0, 0, 300, 0], amount: 1000000 },
  ],
  [
    'lower: 줄일 양은 합에서 멈춘다',
    { rule: 'lower', values: [1024, 0, 0, 0, 0, 3000, 0, 0, 0], amount: 8048 },
  ],
  ['lower: 5억을 넘는 값', { rule: 'lower', values: HUGE, amount: 100 }],
  ['death: 줄일 양 9', { rule: 'death', values: ONE_WEAPON, amount: 3967 }],
  ['death: 줄일 양 10', { rule: 'death', values: ONE_WEAPON, amount: 3966 }],
  [
    'death: 줄일 양 0이어도 하한 적용',
    { rule: 'death', values: [300, 200, 0, 0, 0, 0, 0, 0, 0], amount: 100000 },
  ],
  [
    'death: 영역 한 칸만 있다',
    { rule: 'death', values: [0, 0, 0, 0, 0, 0, 0, 50000, 0], amount: 10000 },
  ],
  ['death: 5억을 넘는 값', { rule: 'death', values: HUGE, amount: 500000001 }],
]

export function buildCases(): GoldenFixture<ProficiencyLossInput, readonly number[]>['cases'] {
  return INPUTS.map(([note, input]) => ({ input, expected: oracleProficiencyLoss(input), note }))
}

/** 케이스를 골든 fixture로 감싼다. `generatedAt`은 주입 clock으로 결정적 스탬프. */
export function buildFixture(
  clock: () => Date,
): GoldenFixture<ProficiencyLossInput, readonly number[]> {
  return makeManualFixture(
    'proficiency_loss',
    'command10.c:324-372, creature.c:415-454',
    buildCases(),
    clock,
  )
}
