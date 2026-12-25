import type { GoldenFixture } from '../types.js'
import { makeManualFixture, writeFixtureFile } from './fixtureIo.js'

// 재생성 명령이 `import { buildFixture, writeFixtureFile }`로 소비하므로 writer를 re-export한다.
export { writeFixtureFile }

/**
 * wimpy_threshold 골든 옮겨 적기-diff fixture 생성기 — manual 오라클.
 *
 * 원본 `command5.c:937-942`(set() `설정 도망수치 [N]`)의 도망수치 해석을 **독립 리터럴**로 옮겨 적어
 * (옮겨 적기 pass 2) 입력값별 저장 임계값 케이스로 감싼다. SUT `resolveWimpyThreshold`
 * (server/character/wimpyThreshold)는 pass 1 구현이므로 approve가 두 결과의 불일치를 잡는다.
 *
 * expected는 이 파일의 oracleThreshold에서 계산한다 — server 구현을 import하지 않는다(anti-tautology).
 * 기본값 10·하한 2는 리터럴로 쓴다.
 *
 * 원본 식:
 *   `WIMPYVALUE = cmnd->val[1] == 1L ? 10 : cmnd->val[1];`
 *   `WIMPYVALUE = MAX(WIMPYVALUE, 2);`
 * `WIMPYVALUE`는 `carry[0]`(`mstruct.h:201-202`, i386 `short`)이라 대입 때 하위 16비트만 남는다.
 * 인자 생략 시 파서가 `val[1] = 1`을 넣으므로 생략과 1은 구별되지 않는다. JSON에 undefined가 없어
 * 생략은 `value: null`로 적는다.
 *
 * SUT 소비 approve는 server가 담당한다(`packages/server/src/character/wimpyThreshold.test.ts`).
 *
 * ## 재생성 (수동 트리거)
 * `.js` 확장자 ESM re-export를 소비하므로 plain `node -e`는 `.js`→`.ts` 해석에 실패한다. TS 로더(tsx)로 실행한다.
 * 동적 import로 적어 정적 import 문이 SUT 참조 검사(grep)에 걸리지 않게 한다:
 * ```
 * cd packages/shared
 * node ../server/node_modules/tsx/dist/cli.mjs --eval "import('./src/oracle/generators/wimpyThresholdFixture.ts').then((m) => m.writeFixtureFile('./src/oracle/fixtures/wimpy_threshold.json', m.buildFixture(() => new Date('2026-12-09T00:00:00.000Z'))))"
 * ```
 */

/** wimpy_threshold 입력 — 설정 값(null = 인자 생략). */
interface WimpyThresholdInput {
  readonly value: number | null
}

type WimpyThresholdCases = GoldenFixture<WimpyThresholdInput, number>['cases']

/** 독립 옮겨 적기 — i386 `short` 대입: 하위 16비트를 부호 있는 값으로 읽는다. */
function oracleShort(t: number): number {
  const low = ((t % 65536) + 65536) % 65536
  return low >= 32768 ? low - 65536 : low
}

/** 독립 옮겨 적기(pass 2) — command5.c:939-940. 생략은 파서가 1을 넣은 것과 같다. */
function oracleThreshold(input: WimpyThresholdInput): number {
  const raw = input.value === null || input.value === 1 ? 10 : input.value
  return Math.max(oracleShort(raw), 2)
}

/** input을 oracleThreshold로 감싼 케이스로 만든다(expected는 독립 옮겨 적기 계산값). */
function makeCase(value: number | null, note: string): WimpyThresholdCases[number] {
  const input = { value }
  return { input, expected: oracleThreshold(input), note }
}

/** 스펙 §3.2 표 16행 — note는 표의 근거 열 문구다. */
export function buildCases(): WimpyThresholdCases {
  return [
    makeCase(null, '생략: val[1] = 1 → 10'),
    makeCase(1, '1: 생략과 구별할 수 없다 → 10'),
    makeCase(0, '0: MAX → 2'),
    makeCase(-5, '−5: MAX → 2'),
    makeCase(2, '2: 하한 그대로'),
    makeCase(3, '3: 그대로'),
    makeCase(30, '30: 그대로'),
    makeCase(32767, '32767: short 최댓값'),
    makeCase(32768, '32768: short −32768 → MAX 2'),
    makeCase(65535, '65535: short −1 → MAX 2'),
    makeCase(65536, '65536: short 0 → MAX 2'),
    makeCase(65537, '65537: val ≠ 1이라 10으로 바꾸지 않는다. short 1 → MAX 2'),
    makeCase(65566, '65566: short 30'),
    makeCase(-65506, '−65506: short 30'),
    makeCase(2147483647, '2147483647: short −1 → MAX 2'),
    makeCase(-2147483648, '−2147483648: short 0 → MAX 2'),
  ]
}

/** 케이스를 골든 fixture로 감싼다. `generatedAt`은 주입 clock으로 결정적 스탬프. */
export function buildFixture(clock: () => Date): GoldenFixture<WimpyThresholdInput, number> {
  return makeManualFixture('wimpy_threshold', 'command5.c:937-942', buildCases(), clock)
}
