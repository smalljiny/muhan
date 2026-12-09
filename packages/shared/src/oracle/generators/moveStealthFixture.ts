import type { GoldenFixture } from '../types.js'
import { makeManualFixture, writeFixtureFile } from './fixtureIo.js'

// 재생성 명령이 `import { buildFixture, writeFixtureFile }`로 소비하므로 writer를 re-export한다.
export { writeFixtureFile }

/**
 * move_stealth 골든 옮겨 적기-diff fixture 생성기 — manual 오라클.
 *
 * 원본 `command2.c:467-492`(move()의 은신 분기)를 **독립 리터럴**로 옮겨 적어(옮겨 적기 pass 2) 결정적
 * 굴림 n과 함께 결과 4종으로 감싼다:
 *   - `not-hidden`      — PHIDDN이 아니다(else 분기의 F_CLR은 무효과).
 *   - `kept`            — 자격 클래스이고 `mrand(1,100) <= chance`라 은신 유지.
 *   - `lost-roll`       — 자격 클래스지만 `n > chance`라 해제(문구 "은신술을 사용하는데 실패").
 *   - `lost-ineligible` — 자격 밖 클래스라 굴림 없이 해제(else F_CLR, 문구 없음).
 * 자격 = `class == ASSASSIN(1) || class == THIEF(8) || class > INVINCIBLE(9)`. INVINCIBLE·RANGER는 제외다
 * (hide()의 `>= CARETAKER`·RANGER 분기와 다르다).
 *
 * expected는 이 파일의 oracleOutcome에서 계산한다 — server 구현을 import하지 않는다(anti-tautology).
 * 클래스 인덱스도 mtype.h 리터럴로 직접 쓴다. MBLOCK 루프(PINVIS 조건)는 은신 결과를 바꾸지 않으므로 담지 않는다.
 *
 * SUT 소비 approve는 server가 담당한다(`packages/server/src/world/stealth.test.ts`).
 *
 * ## 재생성 (수동 트리거)
 * `.js` 확장자 ESM re-export를 소비하므로 plain `node -e`는 `.js`→`.ts` 해석에 실패한다. TS 로더(tsx)로 실행한다:
 * ```
 * cd packages/shared
 * node ../server/node_modules/tsx/dist/cli.mjs --eval "import { buildFixture, writeFixtureFile } from './src/oracle/generators/moveStealthFixture.ts'; writeFixtureFile('./src/oracle/fixtures/move_stealth.json', buildFixture(() => new Date('2026-12-09T00:00:00.000Z')))"
 * ```
 */

/** move_stealth 입력 — 클래스·레벨·민첩 보너스·실명·은신 여부·결정적 굴림값 n. */
interface MoveStealthInput {
  readonly class: number
  readonly level: number
  readonly dexBonus: number
  readonly blind: boolean
  readonly hidden: boolean
  readonly n: number
}

type MoveStealthOutcome = 'not-hidden' | 'kept' | 'lost-roll' | 'lost-ineligible'

/** 독립 옮겨 적기(pass 2) — command2.c:470-473. 상한 85, 그 뒤 실명이면 MIN(20, chance). */
function oracleChance(level: number, dexBonus: number, blind: boolean): number {
  const chance = Math.min(85, 5 + 6 * Math.trunc((level + 3) / 4) + 3 * dexBonus)
  return blind ? Math.min(20, chance) : chance
}

/** 독립 옮겨 적기 — command2.c:467-492 분기 결과. */
function oracleOutcome(input: MoveStealthInput): MoveStealthOutcome {
  if (!input.hidden) return 'not-hidden'
  const eligible = input.class === 1 || input.class === 8 || input.class > 9
  if (!eligible) return 'lost-ineligible'
  return input.n > oracleChance(input.level, input.dexBonus, input.blind) ? 'lost-roll' : 'kept'
}

/** input을 oracleOutcome으로 감싼 케이스로 만든다(expected는 독립 옮겨 적기 계산값). */
function makeCase(
  input: MoveStealthInput,
  note?: string,
): GoldenFixture<MoveStealthInput, MoveStealthOutcome>['cases'][number] {
  const base = { input, expected: oracleOutcome(input) }
  return note ? { ...base, note } : base
}

/**
 * 케이스를 조립한다:
 *   - 자격 클래스 경계: THIEF·ASSASSIN·10·11·12 L5/B2(chance 23) n=23 kept·n=24 lost-roll.
 *   - 자격 밖: INVINCIBLE 9·RANGER 7·FIGHTER 4는 n=1이어도 lost-ineligible.
 *   - 상한 85: THIEF L100 B7(176→85) n=85 kept·n=86 lost-roll.
 *   - 실명 상한: THIEF L100 B7 → 20, n=20 kept·n=21 lost-roll.
 *   - 비은신: THIEF·RANGER·FIGHTER → not-hidden.
 */
export function buildCases(): GoldenFixture<MoveStealthInput, MoveStealthOutcome>['cases'] {
  const cases: GoldenFixture<MoveStealthInput, MoveStealthOutcome>['cases'] = []

  // 자격 클래스 경계 (L5/B2 → chance 23).
  for (const cls of [8, 1, 10, 11, 12]) {
    const chance = oracleChance(5, 2, false)
    const at = { class: cls, level: 5, dexBonus: 2, blind: false, hidden: true }
    cases.push(makeCase({ ...at, n: chance }, `class ${cls}: n==chance(${chance}) → kept(경계)`))
    cases.push(makeCase({ ...at, n: chance + 1 }, `class ${cls}: n==chance+1 → lost-roll`))
  }

  // 정수 나눗셈 lock — L6 → L4=2, chance 17. 실수 나눗셈·반올림이면 경계가 어긋난다.
  const l6 = { class: 8, level: 6, dexBonus: 0, blind: false, hidden: true }
  cases.push(makeCase({ ...l6, n: 17 }, 'THIEF L6 B0 정수 나눗셈: n=17 kept(경계)'))
  cases.push(makeCase({ ...l6, n: 18 }, 'THIEF L6 B0 정수 나눗셈: n=18 lost-roll'))

  // 실명이어도 chance가 20 미만이면 그대로 — L1 B0 chance 11.
  const lowBlind = { class: 8, level: 1, dexBonus: 0, blind: true, hidden: true }
  cases.push(makeCase({ ...lowBlind, n: 11 }, '실명 THIEF L1 B0 chance 11 유지: n=11 kept'))
  cases.push(makeCase({ ...lowBlind, n: 12 }, '실명 THIEF L1 B0 chance 11 유지: n=12 lost-roll'))

  // 음수 chance — 하한 없음(L1 B-4 → -1).
  cases.push(
    makeCase(
      { class: 8, level: 1, dexBonus: -4, blind: false, hidden: true, n: 1 },
      'THIEF L1 B-4 chance -1: n=1 lost-roll',
    ),
  )

  // 자격 밖 — 굴림 없이 해제.
  for (const cls of [9, 7, 4]) {
    cases.push(
      makeCase(
        { class: cls, level: 5, dexBonus: 2, blind: false, hidden: true, n: 1 },
        `class ${cls}: 자격 밖 → lost-ineligible`,
      ),
    )
  }

  // 상한 85.
  const capped = { class: 8, level: 100, dexBonus: 7, blind: false, hidden: true }
  cases.push(makeCase({ ...capped, n: 85 }, 'THIEF 176 → 상한 85: n=85 kept'))
  cases.push(makeCase({ ...capped, n: 86 }, 'THIEF 상한 85: n=86 lost-roll'))

  // 실명 상한 20(상한 85 뒤).
  const blind = { ...capped, blind: true }
  cases.push(makeCase({ ...blind, n: 20 }, '실명 THIEF 85 → 20: n=20 kept'))
  cases.push(makeCase({ ...blind, n: 21 }, '실명 THIEF 20: n=21 lost-roll'))

  // 비은신.
  for (const cls of [8, 7, 4]) {
    cases.push(
      makeCase(
        { class: cls, level: 5, dexBonus: 2, blind: false, hidden: false, n: 1 },
        `class ${cls}: 비은신 → not-hidden`,
      ),
    )
  }

  return cases
}

/** 케이스를 골든 fixture로 감싼다. `generatedAt`은 주입 clock으로 결정적 스탬프. */
export function buildFixture(
  clock: () => Date,
): GoldenFixture<MoveStealthInput, MoveStealthOutcome> {
  return makeManualFixture('move_stealth', 'command2.c:467-492', buildCases(), clock)
}
