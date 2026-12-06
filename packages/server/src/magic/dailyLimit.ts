/**
 * dailyLimit.ts — 완치 같은 일일 횟수 제한 주문의 판정 순수 함수.
 *
 * 오라클 출처:
 * - `misc.c:495-519` `dec_daily` — 날짜가 바뀌었으면 `cur = max`, `ltime = t`로 리셋한 뒤
 *   `cur == 0`이면 실패, 아니면 `cur--` 후 성공.
 * - `player.c:64` `init_ply` — `max = MAX(10, 10 + (((level+3)/4) - 5) / 3)` (C 정수 나눗셈).
 * - `magic5.c:283·330` — 완치(자기·타인 시전)가 `dec_daily(&ply_ptr->daily[DL_FHEAL])`를 부른다.
 *
 * 포트 결정:
 * - D1: 날짜 경계는 Asia/Seoul 자정이다(오라클 서버의 지역 시간 `localtime`).
 * - D3: `max`는 저장하지 않고 리셋 시점의 레벨로 호출자가 계산해 넘긴다.
 * - D7: 오라클은 `tm_yday`만 비교해 정확히 1년 뒤 같은 날을 같은 날로 본다. 포트는 연도까지 비교한다.
 *
 * 이 모듈은 repo 계층(`characterBackfill.ts`)이 순환 없이 소비하도록 import를 두지 않는다.
 */

/** 일일 횟수 카운터 — 남은 횟수와 마지막 리셋 시각(epoch 초). */
export interface DailyCounter {
  readonly cur: number
  readonly lastReset: number
}

/** `consumeDaily` 판정 결과 — 허용 여부와 저장할 다음 카운터. */
export interface DailyConsumeResult {
  readonly allowed: boolean
  readonly next: DailyCounter
}

/** 일일 최대치 하한 — player.c:64의 `MAX(10, ...)`. */
const DAILY_MAX_FLOOR = 10

/** Asia/Seoul 날짜를 'YYYY-MM-DD'로 내는 포매터 — 모듈 로드 때 한 번만 만든다(D1). */
const SEOUL_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** 완치 일일 최대 횟수. C 정수 나눗셈의 0 쪽 절삭을 `Math.trunc`로 옮긴다. */
export function fullHealDailyMax(level: number): number {
  const scaled = Math.trunc((level + 3) / 4)
  return Math.max(DAILY_MAX_FLOOR, DAILY_MAX_FLOOR + Math.trunc((scaled - 5) / 3))
}

/** epoch 초를 Asia/Seoul 기준 'YYYY-MM-DD' 날짜 키로 바꾼다. */
export function seoulDayKey(epochSec: number): string {
  return SEOUL_DATE_FORMAT.format(new Date(epochSec * 1000))
}

/**
 * 일일 횟수를 1 소비한다(`dec_daily` 이식). 입력을 변형하지 않고 새 카운터를 돌려준다.
 * 거부일 때도 리셋 결과가 있으면 `next`에 담는다.
 */
export function consumeDaily(
  counter: DailyCounter,
  max: number,
  nowEpochSec: number,
): DailyConsumeResult {
  const isSameDay = seoulDayKey(counter.lastReset) === seoulDayKey(nowEpochSec)
  const next: DailyCounter = isSameDay ? { ...counter } : { cur: max, lastReset: nowEpochSec }
  if (next.cur === 0) return { allowed: false, next }
  return { allowed: true, next: { ...next, cur: next.cur - 1 } }
}
