import type { Character } from '../schema/character.js'

/**
 * progression/upDmg — 잠력격발(PUPDMG, 오라클 `up_dmg()` `command9.c:196-254`)의 단일 출처 상수와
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

/**
 * 효과를 끈 시한 기술 값 — `until: null`, 대기(`readyAt`)는 입력 그대로. 잠력격발(`upDmg`)과 자기 강화
 * (`selfBuffs` 엔트리)가 함께 쓴다.
 */
export interface TimedSkillOff {
  readonly until: null
  readonly readyAt: number
}

/**
 * 효과만 끈 새 `upDmg` 값을 만든다 — `until`만 null로 두고 `readyAt`은 입력 값을 유지한다(끄기는 키 삭제가
 * 아니라 `until: null` 대입이다 — `schema/character.ts`). 만료 정리·연마 해제·강등 해제는 기존 `upDmg`를,
 * 실패 확정은 새 대기(`{ readyAt: now + 240 }`)를 넘긴다. 입력은 변이하지 않는다.
 */
export function upDmgEffectOff(upDmg: { readonly readyAt: number }): TimedSkillOff {
  return { until: null, readyAt: upDmg.readyAt }
}

/**
 * 활성(`isUpDmgActive`)일 때만 효과를 끈 새 문서를 돌려주고, 아니면 입력을 **같은 참조로** 돌려준다.
 * 정리 전 만료값(`until < now`)·`until: null`·null·키 부재는 해제 대상이 아니다(정리는 만료 정리 루틴 몫).
 * 호출처는 참조 동일성으로 "해제가 일어났는가"를 판정할 수 있다.
 */
export function releaseUpDmgIfActive<T extends Pick<Character, 'upDmg'>>(
  character: T,
  now: number,
): T {
  const upDmg = character.upDmg
  if (upDmg == null || !isUpDmgActive(character, now)) return character
  return { ...character, upDmg: upDmgEffectOff(upDmg) }
}
