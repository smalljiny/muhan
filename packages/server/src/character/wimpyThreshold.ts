/**
 * 도망수치 해석 — 오라클 `set()` `설정 도망수치 [N]`(command5.c:937-942).
 *
 * 원본:
 *   `WIMPYVALUE = cmnd->val[1] == 1L ? 10 : cmnd->val[1];`
 *   `WIMPYVALUE = MAX(WIMPYVALUE, 2);`
 * 인자를 생략하면 파서가 `val[1] = 1`을 넣으므로 생략과 1은 구별되지 않고 둘 다 10이 된다.
 *
 * `WIMPYVALUE`는 `carry[0]`(`mstruct.h:201-202`)이고 i386 빌드에서 `short`다. C `long` 값을
 * 대입하면 하위 16비트만 남아 부호 있는 값으로 읽힌다. 이 잘림은 출시판 동작(as-shipped)이라
 * 그대로 옮긴다(D9) — 예: 65566 → 30, 32768 → −32768 → MAX → 2. 1 비교는 잘림 전 값으로 한다
 * (65537은 10이 아니라 short 1 → 2).
 *
 * 입력 범위(C `long` 32비트)는 프로토콜 스키마가 막는다. 결과는 항상 2 ~ 32767이라
 * `setWimpy`의 하한 검사와 캐릭터 스키마 `threshold: z.int().min(2)`를 그대로 통과한다.
 * 골든 fixture: `shared/src/oracle/fixtures/wimpy_threshold.json`.
 */

/** 인자 생략(파서 기본값 1) 시 저장하는 도망수치 — command5.c:939. */
export const WIMPY_DEFAULT_THRESHOLD = 10

/** 도망수치 하한 — command5.c:940 `MAX(WIMPYVALUE, 2)`. */
export const WIMPY_MIN_THRESHOLD = 2

/** 32비트 정수를 i386 `short` 대입처럼 하위 16비트 부호 있는 값으로 읽는다. */
function toInt16(t: number): number {
  const low = ((t % 65536) + 65536) % 65536
  return low >= 32768 ? low - 65536 : low
}

/** 설정 값(생략 가능)을 저장할 도망수치로 해석한다. 결과는 2 ~ 32767 정수. */
export function resolveWimpyThreshold(value?: number): number {
  const raw = value === undefined || value === 1 ? WIMPY_DEFAULT_THRESHOLD : value
  return Math.max(toInt16(raw), WIMPY_MIN_THRESHOLD)
}
