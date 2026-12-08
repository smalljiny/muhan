import { CARETAKER, CLERIC, DM, MAGE, SUB_DM } from '../combat/constants.js'

/** 주문 계열 클래스(CLERIC·MAGE·CARETAKER) 재시전 간격(초) — magic1.c:107. */
const SPELLCASTER_COOLDOWN_SECONDS = 3
/** 운영자(DM·SUB_DM) 재시전 간격(초) — magic1.c:109, 대기 없음. */
const STAFF_COOLDOWN_SECONDS = 0
/** 그 외 클래스 재시전 간격(초) — magic1.c:111. */
const DEFAULT_COOLDOWN_SECONDS = 5

/**
 * castCooldown.ts — 시전 성공 직후 걸리는 재시전 대기시간 간격 spellCooldownSeconds(magic1.c:103-112).
 *
 * 오라클은 주문 핸들러가 0이 아닌 값을 반환했을 때만 `lasttime[LT_SPELL]`을 갱신한다:
 *
 * ```
 * if(n) {
 *     ply_ptr->lasttime[LT_SPELL].ltime = t;
 *     if(class == CLERIC || class == MAGE || class == CARETAKER) interval = 3;
 *     else if(class == DM || class == SUB_DM)                     interval = 0;
 *     else                                                        interval = 5;
 * }
 * ```
 *
 * 이 모듈은 간격만 계산하는 순수 함수다. "언제 거느냐"(`hit`·`self`에만, #122 D6)와 `nextCastAt`
 * 갱신은 시전 핸들러 담당이다. INVINCIBLE(9)은 오라클 분기에 없으므로 "그 외" 5초로 떨어진다.
 *
 * @param cls 시전자 클래스 인덱스(`combat/constants.ts`).
 * @returns   재시전까지 기다려야 하는 초.
 */
export function spellCooldownSeconds(cls: number): number {
  if (cls === CLERIC || cls === MAGE || cls === CARETAKER) return SPELLCASTER_COOLDOWN_SECONDS
  if (cls === DM || cls === SUB_DM) return STAFF_COOLDOWN_SECONDS
  return DEFAULT_COOLDOWN_SECONDS
}
