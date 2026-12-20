import type { GoldenFixture } from '../types.js'
import { makeManualFixture, writeFixtureFile } from './fixtureIo.js'

// 재생성 명령이 `import { buildFixture, writeFixtureFile }`로 소비하므로 writer를 re-export한다.
export { writeFixtureFile }

/**
 * self_buff_duration 골든 옮겨 적기-diff fixture 생성기 — manual 오라클.
 *
 * 원본 `command9.c`의 다섯 자기 강화 기술 성공 분기 지속 식(`interval = ...`)을 **독립 리터럴**로
 * 옮겨 적어(옮겨 적기 pass 2) 기술 × 레벨 케이스로 감싼다. SUT `selfBuffDuration`
 * (`progression/selfBuffs.ts`)은 pass 1 구현이므로 approve가 두 결과의 불일치를 잡는다.
 *
 * expected는 이 파일의 oracleDuration에서 계산한다 — shared 규칙 표도 server도 import하지 않는다
 * (anti-tautology).
 *
 * 원본 식(circle = (level+3)/4, C 정수 나눗셈):
 *   - 활보법 haste    `:125-126` `120L + 60L * (((level+3)/4)/5)`
 *   - 신원법 pray     `:184`     `300L`
 *   - 기공집결 power  `:297-298` `120L + 60L * (((level+3)/4)/5)`
 *   - 살기충전 accurate `:359-360` `150L + 60L * (((level+3)/4)/5)`
 *   - 참선 meditate   `:416-417` `150L + 60L * (((level+3)/4)/5)`
 *
 * SUT 소비 approve는 `packages/shared/src/progression/selfBuffs.test.ts`가 담당한다.
 *
 * ## 재생성 (수동 트리거)
 * `.js` 확장자 ESM re-export를 소비하므로 plain `node -e`는 `.js`→`.ts` 해석에 실패한다. TS 로더(tsx)로 실행한다:
 * ```
 * cd packages/shared
 * node ../server/node_modules/tsx/dist/cli.mjs --eval "import { buildFixture, writeFixtureFile } from './src/oracle/generators/selfBuffDurationFixture.ts'; writeFixtureFile('./src/oracle/fixtures/self_buff_duration.json', buildFixture(() => new Date('2026-12-21T00:00:00.000Z')))"
 * ```
 */

/** self_buff_duration 입력 — 기술 이름(원본 함수 이름)·레벨. */
interface SelfBuffDurationInput {
  readonly skill: string
  readonly level: number
}

type SelfBuffDurationCases = GoldenFixture<SelfBuffDurationInput, number>['cases']

/** 원본 함수 이름 순서(command9.c 등장 순서). */
const ORACLE_SKILLS = ['haste', 'pray', 'power', 'accurate', 'meditate'] as const

/** circle/5가 바뀌는 경계 주변 레벨 — circle 1·4|5·5|6·9|10·10. */
const ORACLE_LEVELS = [1, 16, 17, 20, 21, 36, 37, 40] as const

/** 독립 옮겨 적기(pass 2) — command9.c 성공 분기 `interval`. C 정수 나눗셈 = Math.trunc. */
function oracleDuration(skill: (typeof ORACLE_SKILLS)[number], level: number): number {
  const fiveCircles = Math.trunc(oracleCircle(level) / 5)
  switch (skill) {
    case 'haste':
    case 'power':
      return 120 + 60 * fiveCircles
    case 'accurate':
    case 'meditate':
      return 150 + 60 * fiveCircles
    case 'pray':
      return 300
  }
}

/** 원본 `circle = (level + 3) / 4`(C 정수 나눗셈). */
function oracleCircle(level: number): number {
  return Math.trunc((level + 3) / 4)
}

/** 케이스를 조립한다 — 다섯 기술 × ORACLE_LEVELS. */
export function buildCases(): SelfBuffDurationCases {
  return ORACLE_SKILLS.flatMap((skill) =>
    ORACLE_LEVELS.map((level) => ({
      input: { skill, level },
      expected: oracleDuration(skill, level),
      note: `${skill} L${level} circle ${oracleCircle(level)}`,
    })),
  )
}

/** 케이스를 골든 fixture로 감싼다. `generatedAt`은 주입 clock으로 결정적 스탬프. */
export function buildFixture(clock: () => Date): GoldenFixture<SelfBuffDurationInput, number> {
  return makeManualFixture(
    'self_buff_duration',
    'command9.c:125-126·184·297-298·359-360·416-417',
    buildCases(),
    clock,
  )
}
