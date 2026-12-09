import type { GoldenFixture } from '../types.js'
import { makeManualFixture, writeFixtureFile } from './fixtureIo.js'

// 재생성 명령이 `import { buildFixture, writeFixtureFile }`로 소비하므로 writer를 re-export한다.
export { writeFixtureFile }

/**
 * up_dmg_chance 골든 옮겨 적기-diff fixture 생성기 — manual 오라클.
 *
 * 원본 `command9.c:196-258`(up_dmg 잠력격발)의 성공률 식(`:224-226`)을 **독립 리터럴**로 옮겨 적어
 * (옮겨 적기 pass 2) 결정적 굴림 n과 함께 성공/실패(boolean, 성공 = `n <= chance`) 케이스로 감싼다.
 * SUT `upDmgSucceeds`(server/combat/upDmg)는 pass 1 구현이므로 approve가 두 결과의 불일치를 잡는다.
 *
 * expected는 이 파일의 oracleChance에서 계산한다 — server 구현도 shared 잠력격발 상수도 import하지 않는다
 * (anti-tautology). 상한 85는 리터럴로 쓴다.
 *
 * 원본 식: `chance = MIN(85, ((level+3)/4)*20 + bonus[dexterity])`. 클래스는 식에 없으므로 입력에 넣지
 * 않는다(무적 자격 검사는 핸들러 단위 테스트가 맡는다). 하한 없음.
 *
 * SUT 소비 approve는 server가 담당한다(`packages/server/src/combat/upDmg.test.ts`).
 *
 * ## 재생성 (수동 트리거)
 * `.js` 확장자 ESM re-export를 소비하므로 plain `node -e`는 `.js`→`.ts` 해석에 실패한다. TS 로더(tsx)로 실행한다:
 * ```
 * cd packages/shared
 * node ../server/node_modules/tsx/dist/cli.mjs --eval "import { buildFixture, writeFixtureFile } from './src/oracle/generators/upDmgChanceFixture.ts'; writeFixtureFile('./src/oracle/fixtures/up_dmg_chance.json', buildFixture(() => new Date('2026-12-09T00:00:00.000Z')))"
 * ```
 */

/** up_dmg_chance 굴림 입력 — 레벨·민첩 보너스(bonus[dexterity])·결정적 굴림값 n. */
interface UpDmgChanceInput {
  readonly level: number
  readonly dexBonus: number
  readonly n: number
}

type UpDmgChanceCases = GoldenFixture<UpDmgChanceInput, boolean>['cases']

/** 독립 옮겨 적기(pass 2) — command9.c:224. L4 = (level+3)/4 (C 정수 나눗셈 = Math.trunc). */
function oracleChance(level: number, dexBonus: number): number {
  return Math.min(85, Math.trunc((level + 3) / 4) * 20 + dexBonus)
}

/** 독립 옮겨 적기 굴림 — command9.c:226 `mrand(1,100) <= chance`면 성공(true). */
function oracleSucceeds(input: UpDmgChanceInput): boolean {
  return input.n <= oracleChance(input.level, input.dexBonus)
}

/** input을 oracleSucceeds로 감싼 케이스로 만든다(expected는 독립 옮겨 적기 계산값). */
function makeCase(input: UpDmgChanceInput, note: string): UpDmgChanceCases[number] {
  return { input, expected: oracleSucceeds(input), note }
}

/** 한 chance에 굴림 경계 4케이스(n=chance·chance+1·1·100)를 만든다. */
function rollBoundaries(level: number, dexBonus: number, label: string): UpDmgChanceCases {
  const chance = oracleChance(level, dexBonus)
  return [
    makeCase({ level, dexBonus, n: chance }, `${label}: n==chance(${chance}) → 성공(경계)`),
    makeCase({ level, dexBonus, n: chance + 1 }, `${label}: n==chance+1 → 실패`),
    makeCase({ level, dexBonus, n: 1 }, `${label}: n=1 → 성공`),
    makeCase({ level, dexBonus, n: 100 }, `${label}: n=100 → 실패`),
  ]
}

/**
 * 케이스를 조립한다(각 입력마다 rollBoundaries 4케이스):
 *   - L4 경계(dexBonus 0): level 1·4(20), 5·8(40), 9·12(60), 13(80) — trunc((level+3)/4)가 1→2→3→4로 바뀌는 지점.
 *   - 상한 85: level 13에서 dexBonus 4(84 미달)·5(85 정확)·7(87 → 85 잘림).
 *   - 하한 쪽: level 1 dexBonus -4(16). level 1 dexBonus 0(20)은 L4 경계 묶음에 이미 있다.
 */
export function buildCases(): UpDmgChanceCases {
  const l4Levels = [1, 4, 5, 8, 9, 12, 13]
  return [
    ...l4Levels.flatMap((level) => rollBoundaries(level, 0, `L${level} B0 L4 경계`)),
    ...rollBoundaries(13, 4, 'L13 B4 상한 미달(84)'),
    ...rollBoundaries(13, 5, 'L13 B5 정확히 상한(85)'),
    ...rollBoundaries(13, 7, 'L13 B7 상한 초과 87 → 85'),
    ...rollBoundaries(1, -4, 'L1 B-4 하한 쪽(16)'),
  ]
}

/** 케이스를 골든 fixture로 감싼다. `generatedAt`은 주입 clock으로 결정적 스탬프. */
export function buildFixture(clock: () => Date): GoldenFixture<UpDmgChanceInput, boolean> {
  return makeManualFixture('up_dmg_chance', 'command9.c:196-258', buildCases(), clock)
}
