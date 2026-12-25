import type { GoldenFixture } from '../types.js'
import { makeManualFixture, writeFixtureFile } from './fixtureIo.js'

// 재생성 명령이 `import { buildFixture, writeFixtureFile }`로 소비하므로 writer를 re-export한다.
export { writeFixtureFile }

/**
 * hide_chance 골든 옮겨 적기-diff fixture 생성기 — manual 오라클.
 *
 * 원본 `command5.c:765-796`(hide 자기 은신 분기)의 클래스별 chance 식과 실명 상한을 **독립 리터럴**로
 * 옮겨 적어(옮겨 적기 pass 2) 결정적 굴림 n과 함께 성공/실패(boolean, 성공 = `n <= chance`) 케이스로
 * 감싼다. SUT `hideSucceeds`(server/world/stealth)는 pass 1 구현이므로 approve가 두 결과의 불일치를 잡는다.
 *
 * expected는 이 파일의 oracleChance에서 계산한다 — server 구현을 import하지 않는다(anti-tautology).
 * 클래스 인덱스도 server 상수를 참조하지 않고 mtype.h 리터럴로 직접 쓴다
 * (ASSASSIN 1·FIGHTER 4·MAGE 5·RANGER 7·THIEF 8·INVINCIBLE 9·CARETAKER 10·SUB_DM 11·DM 12).
 *
 * 원본 순서: 클래스 식(THIEF·ASSASSIN·class>=CARETAKER는 MIN(90,…), RANGER는 상한 없음, 그 밖은 MIN(90,…))을
 * 먼저 계산한 **뒤** PBLIND면 `MIN(chance, 20)`. 그래서 RANGER의 100 초과 chance도 실명이면 20이 된다.
 *
 * SUT 소비 approve는 server가 담당한다(`packages/server/src/world/stealth.test.ts`).
 *
 * ## 재생성 (수동 트리거)
 * `.js` 확장자 ESM re-export를 소비하므로 plain `node -e`는 `.js`→`.ts` 해석에 실패한다. TS 로더(tsx)로 실행한다:
 * ```
 * cd packages/shared
 * node ../server/node_modules/tsx/dist/cli.mjs --eval "import { buildFixture, writeFixtureFile } from './src/oracle/generators/hideChanceFixture.ts'; writeFixtureFile('./src/oracle/fixtures/hide_chance.json', buildFixture(() => new Date('2026-12-09T00:00:00.000Z')))"
 * ```
 */

/** hide_chance 굴림 입력 — 클래스·레벨·민첩 보너스(bonus[dexterity])·실명 여부·결정적 굴림값 n. */
interface HideChanceInput {
  readonly class: number
  readonly level: number
  readonly dexBonus: number
  readonly blind: boolean
  readonly n: number
}

/**
 * 독립 옮겨 적기(pass 2) — command5.c:765-780. L4 = (level+3)/4 (C 정수 나눗셈 = Math.trunc).
 * 하한 없음 — 음수 chance는 그대로 둔다(어떤 n(1-100)도 실패).
 */
function oracleChance(cls: number, level: number, dexBonus: number, blind: boolean): number {
  const l4 = Math.trunc((level + 3) / 4)
  let chance: number
  if (cls === 8 || cls === 1 || cls >= 10) {
    chance = Math.min(90, 5 + 6 * l4 + 3 * dexBonus) // THIEF·ASSASSIN·class >= CARETAKER
  } else if (cls === 7) {
    chance = 5 + 10 * l4 + 3 * dexBonus // RANGER — 상한 없음
  } else {
    chance = Math.min(90, 5 + 2 * l4 + 3 * dexBonus)
  }
  // 클래스 식 뒤에 실명 상한(command5.c:779-780).
  return blind ? Math.min(chance, 20) : chance
}

/** 독립 옮겨 적기 굴림 — `mrand(1,100) <= chance`면 성공(true). */
function oracleSucceeds(input: HideChanceInput): boolean {
  return input.n <= oracleChance(input.class, input.level, input.dexBonus, input.blind)
}

/** input을 oracleSucceeds로 감싼 케이스로 만든다(expected는 독립 옮겨 적기 계산값). */
function makeCase(
  input: HideChanceInput,
  note?: string,
): GoldenFixture<HideChanceInput, boolean>['cases'][number] {
  const base = { input, expected: oracleSucceeds(input) }
  return note ? { ...base, note } : base
}

/** chance 경계 2케이스(n=chance 성공, n=chance+1 실패)를 덧붙인다. */
function pushBoundary(
  cases: GoldenFixture<HideChanceInput, boolean>['cases'],
  cls: number,
  level: number,
  dexBonus: number,
  blind: boolean,
  label: string,
): void {
  const chance = oracleChance(cls, level, dexBonus, blind)
  cases.push(
    makeCase(
      { class: cls, level, dexBonus, blind, n: chance },
      `${label}: n==chance(${chance}) → 성공(경계)`,
    ),
  )
  cases.push(
    makeCase({ class: cls, level, dexBonus, blind, n: chance + 1 }, `${label}: n==chance+1 → 실패`),
  )
}

/**
 * 케이스를 조립한다:
 *   - 클래스 식 lock: L5/B2(L4=2)에서 THIEF·ASSASSIN·10·11·12(23), RANGER(31), FIGHTER·MAGE·INVINCIBLE(15) 경계.
 *   - 상한 90: THIEF L100 B7(176→90), 그 밖 FIGHTER L160 B7(106→90).
 *   - RANGER 무상한: L100 B7 chance 276 → n=100 성공.
 *   - 실명 상한 순서: RANGER L100 B7 → 20 경계, FIGHTER L1 B0 → 7 유지.
 *   - 음수 chance: FIGHTER L1 B-4 → -5, n=1 실패.
 */
export function buildCases(): GoldenFixture<HideChanceInput, boolean>['cases'] {
  const cases: GoldenFixture<HideChanceInput, boolean>['cases'] = []

  // 클래스 식 경계 lock (L5/B2 → L4=2).
  for (const cls of [8, 1, 10, 11, 12])
    pushBoundary(cases, cls, 5, 2, false, `class ${cls} 6*L4 식`)
  pushBoundary(cases, 7, 5, 2, false, 'RANGER 10*L4 식')
  for (const cls of [4, 5, 9]) pushBoundary(cases, cls, 5, 2, false, `class ${cls} 2*L4 식`)

  // 정수 나눗셈 lock — L6 → (6+3)/4 = 2.25 → L4=2. 실수 나눗셈·반올림이면 경계가 어긋난다.
  pushBoundary(cases, 8, 6, 0, false, 'THIEF L6 B0 정수 나눗셈(17)')
  pushBoundary(cases, 7, 6, 0, false, 'RANGER L6 B0 정수 나눗셈(25)')
  pushBoundary(cases, 4, 6, 0, false, 'FIGHTER L6 B0 정수 나눗셈(9)')

  // 상한 90.
  cases.push(
    makeCase(
      { class: 8, level: 100, dexBonus: 7, blind: false, n: 90 },
      'THIEF 176 → 상한 90: n=90 성공',
    ),
  )
  cases.push(
    makeCase(
      { class: 8, level: 100, dexBonus: 7, blind: false, n: 91 },
      'THIEF 상한 90: n=91 실패',
    ),
  )
  for (const cls of [1, 10, 11, 12])
    cases.push(
      makeCase(
        { class: cls, level: 100, dexBonus: 7, blind: false, n: 91 },
        `class ${cls} 176 → 상한 90: n=91 실패`,
      ),
    )
  cases.push(
    makeCase(
      { class: 4, level: 160, dexBonus: 7, blind: false, n: 90 },
      '그 밖 106 → 상한 90: n=90 성공',
    ),
  )
  cases.push(
    makeCase(
      { class: 4, level: 160, dexBonus: 7, blind: false, n: 91 },
      '그 밖 상한 90: n=91 실패',
    ),
  )

  // RANGER 무상한 — chance>100.
  cases.push(
    makeCase(
      { class: 7, level: 100, dexBonus: 7, blind: false, n: 100 },
      'RANGER 무상한 chance=276: n=100 성공',
    ),
  )

  // 실명 상한은 클래스 식 뒤.
  cases.push(
    makeCase(
      { class: 7, level: 100, dexBonus: 7, blind: true, n: 20 },
      '실명 RANGER 276 → 20: n=20 성공',
    ),
  )
  cases.push(
    makeCase(
      { class: 7, level: 100, dexBonus: 7, blind: true, n: 21 },
      '실명 RANGER 20: n=21 실패',
    ),
  )
  pushBoundary(cases, 4, 1, 0, true, '실명 FIGHTER L1 B0 chance 7 유지')

  // 음수 chance — 하한 없음.
  cases.push(
    makeCase({ class: 4, level: 1, dexBonus: -4, blind: false, n: 1 }, '음수 chance(-5): n=1 실패'),
  )

  return cases
}

/** 케이스를 골든 fixture로 감싼다. `generatedAt`은 주입 clock으로 결정적 스탬프. */
export function buildFixture(clock: () => Date): GoldenFixture<HideChanceInput, boolean> {
  return makeManualFixture('hide_chance', 'command5.c:765-796', buildCases(), clock)
}
