import type { Character } from '../schema/character.js'

/**
 * progression/upDmg — 잠력격발(PUPDMG, 오라클 `up_dmg()` `command9.c:196-258`)의 단일 출처 상수와
 * 활성 판정. shared(`downLevel`·최대치 래퍼)와 server(명령·투영·만료 정리)가 함께 읽는다.
 *
 * 영속 필드 `upDmg: { until, readyAt }`(`schema/character.ts`)에서 효과를 **투영**으로 파생한다.
 * 오라클 `F_ISSET(PUPDMG)`에 대응하는 판정은 모든 소비처에서 `isUpDmgActive` 하나뿐이다 — 별도의
 * "켜짐"(`until != null`) 판정은 두지 않는다. 정리 전 만료값(`until != null && until < now`)은
 * 비활성으로 읽는다.
 */

/** 효과 지속 시간(초) — 오라클 `lasttime[LT_UPDMG].interval = 120`. */
export const UP_DMG_EFFECT_SEC = 120

/** 성공 시 재사용 대기(초) — 오라클 성공 분기 `ltime = t` + 대기 검사 `t - ltime < 1200`. */
export const UP_DMG_SUCCESS_COOLDOWN_SEC = 1200

/** 실패 시 재사용 대기(초) — 오라클 실패 분기 `ltime = t - 960` → 1200 - 960 = 240초. */
export const UP_DMG_FAIL_COOLDOWN_SEC = 240

/** 활성 동안 체력·도력 최대치 보너스 — 오라클 `hpmax += 100`·`mpmax += 100`. */
export const UP_DMG_VITAL_BONUS = 100

/** 활성 동안 맨손 주사위 보너스 — 오라클 `pdice += 5`. */
export const UP_DMG_DICE_BONUS = 5

/** 성공률 상한(%) — 오라클 `chance = MIN(85, ...)`. */
export const UP_DMG_CHANCE_CAP = 85

/**
 * 잠력격발 효과가 `now` 틱에 활성인가. `until`이 null이 아니고 `now <= until`이면 활성이다
 * (`isBuffActive`와 같이 `now == until`까지 활성 — 오라클 `t > ltime + interval`이면 만료).
 * `now`는 언제나 소비 시점의 틱이다(hydrate 보정은 활성 여부를 정하지 않는다).
 */
export function isUpDmgActive(character: Pick<Character, 'upDmg'>, now: number): boolean {
  const until = character.upDmg?.until
  return until != null && now <= until
}
