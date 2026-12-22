/**
 * 누적 접속 시간(`Character.playedSeconds`, 초)과 나이 — 오라클 `lasttime[LT_HOURS].interval`.
 * 나이 = 18 + floor(누적 초/86400). 키 부재는 0으로 읽는다. schema가 상한을 가져가므로 schema를 import하지 않는다.
 */

/** 누적 0초의 나이(command11.c:197). */
export const AGE_BASE_YEARS = 18
/** 하루 접속 = 한 살(command11.c:197). */
export const SECONDS_PER_AGE_YEAR = 86_400
/** 누적 상한 — 원본 `interval`의 32비트 long 상한(mstruct.h `struct lasttime`). */
export const PLAYED_SECONDS_MAX = 2_147_483_647
/** 투표할 수 있는 나이(command11.c:197). */
export const VOTING_AGE = 21
/** 결혼 최소 나이(command11.c:1134·1169). */
export const MARRIAGE_AGE = 25

/** 누적 접속 시간의 나이. 키 부재와 음수는 0초로 본다. */
export function ageFromPlayedSeconds(seconds: number | undefined): number {
  return AGE_BASE_YEARS + Math.floor(Math.max(0, seconds ?? 0) / SECONDS_PER_AGE_YEAR)
}

/**
 * 누적 접속 시간에 `delta`초를 더해 `[0, PLAYED_SECONDS_MAX]` 정수로 자른다. 주안과의 "하루 미만이면 0"
 * (magic1.c:543-545)은 하한 포화와 같다.
 */
export function addPlayedSeconds(current: number | undefined, delta: number): number {
  return Math.min(PLAYED_SECONDS_MAX, Math.max(0, Math.trunc((current ?? 0) + delta)))
}
