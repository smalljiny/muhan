import { type Character, type SupportEffect } from 'shared'
import { F_SET, PPOISN, PDISEA, PBLIND, PSILNC, PFEARS } from '../world/hexFlags.js'

/**
 * statusEffects — 명명 상태이상(Story 1 characterSchema.statusEffects)의 부여·만료 순수 헬퍼와
 * 명명 필드 → combat flag hex 뷰 변환.
 *
 * 만료 관례: statusEffects의 until은 befuddledUntil/charmedUntil과 동일한 절대-틱 만료다(잔여-틱
 * 아님). 현재 틱 now를 파라미터로 받아 `until < now`이면 비활성, `until >= now`이면 활성으로 본다.
 *
 * 변환 계약: Character에는 combat flags 필드가 없다(flags는 라이브 PlayerCombatState 담당). 따라서
 * 병합 대상이 없어, ZERO_FLAGS(16자 0)에서 활성 명명 상태이상 비트만 F_SET한 fresh hex를 반환한다.
 * 소비측은 combat의 F_ISSET(projectedHex, PBLIND) 관용을 그대로 써서 읽는다. 이 모듈은 순수 부여·해제·
 * 판정·변환 헬퍼만 노출하고, 라이브 소비측은 `ws/statusGrant.ts`(특수공격 상태 부여)와
 * `combat/healthPulse.ts`(health-pulse 분기 판정·DoT)가 맡는다(둘 다 #189에서 추가).
 *
 * immutability: 모든 grant는 입력 Character·기존 statusEffects 객체를 변형하지 않고 새 객체를 반환한다.
 */

/**
 * 8바이트(16자) 0 기반 flag hex. PDISEA=41·PBLIND=42·PFEARS=43·PSILNC=44가 byte 5에 안착하도록
 * full-width에서 시작한다.
 */
const ZERO_FLAGS = '0000000000000000'

/**
 * 무기한 만료값 — 해독·사망으로만 해제되는 상태이상의 `until`에 넣는다(D3).
 *
 * 오라클 `F_SET`(예: PPOISN·PDISEA·PBLIND)은 지속시간이 없는 플래그 세팅이다. 해제 경로는 해독 주문
 * (`curepoison`·`rm_disease`·`rm_blind`)과 사망뿐이다. 절대-틱 만료 관례(`until >= now`면 활성)를 그대로
 * 쓰면서 "만료 없음"을 표현하려고 정수 최대값을 둔다. `Number.MAX_SAFE_INTEGER`는 정수라
 * characterSchema의 `z.int().min(0)`을 통과하고, 어떤 현실적 틱 값보다 커서 만료되지 않는다.
 */
export const INDEFINITE_UNTIL = Number.MAX_SAFE_INTEGER

/** poison until/interval을 세팅한 새 Character를 반환한다(기존 statusEffects 병합, 입력 불변). */
export function grantPoison(character: Character, until: number, interval: number): Character {
  return {
    ...character,
    statusEffects: { ...character.statusEffects, poison: { until, interval } },
  }
}

/** disease until/interval을 세팅한 새 Character를 반환한다(기존 statusEffects 병합, 입력 불변). */
export function grantDisease(character: Character, until: number, interval: number): Character {
  return {
    ...character,
    statusEffects: { ...character.statusEffects, disease: { until, interval } },
  }
}

/** blind until을 세팅한 새 Character를 반환한다(간격 없음 — 시야 차단은 주기 피해가 아니다). */
export function grantBlind(character: Character, until: number): Character {
  return {
    ...character,
    statusEffects: { ...character.statusEffects, blind: { until } },
  }
}

/**
 * silence until을 세팅한 새 Character를 반환한다(blind 대칭 — 간격 없음, 발화 차단은 주기 피해가 아니다).
 *
 * 시전 경로 미연결 — 플레이어 대상 디버프 부여는 본 토픽 범위 밖(debuffEffects는
 * `target.kind !== 'creature'`에서 보류 유지)이다. 이 헬퍼는 순수 상태 전이만 제공한다.
 */
export function grantSilence(character: Character, until: number): Character {
  return {
    ...character,
    statusEffects: { ...character.statusEffects, silence: { until } },
  }
}

/**
 * fear until을 세팅한 새 Character를 반환한다(blind 대칭 — 간격 없음).
 *
 * 시전 경로 미연결 — 플레이어 대상 디버프 부여는 본 토픽 범위 밖(debuffEffects는
 * `target.kind !== 'creature'`에서 보류 유지)이다. 이 헬퍼는 순수 상태 전이만 제공한다.
 */
export function grantFear(character: Character, until: number): Character {
  return {
    ...character,
    statusEffects: { ...character.statusEffects, fear: { until } },
  }
}

/**
 * poison 필드를 해제한 새 Character를 반환한다(grant* 대칭, 입력 불변). statusEffects가 없으면 입력을
 * 그대로 반환한다(cure effect가 상태이상 없는 대상에 걸려도 무해). 얕은 복사본에서 키를 제거해 입력
 * Character·기존 statusEffects 객체를 변형하지 않는다(Story 10 cure 소비 — curepoison magic2.c:231 F_CLR).
 */
export function clearPoison(character: Character): Character {
  if (character.statusEffects === undefined) return character
  const next = { ...character.statusEffects }
  delete next.poison
  return { ...character, statusEffects: next }
}

/** disease 필드를 해제한 새 Character를 반환한다(rm_disease magic7.c:583 F_CLR, 입력 불변). */
export function clearDisease(character: Character): Character {
  if (character.statusEffects === undefined) return character
  const next = { ...character.statusEffects }
  delete next.disease
  return { ...character, statusEffects: next }
}

/** blind 필드를 해제한 새 Character를 반환한다(rm_blind magic8.c:134 F_CLR, 입력 불변). */
export function clearBlind(character: Character): Character {
  if (character.statusEffects === undefined) return character
  const next = { ...character.statusEffects }
  delete next.blind
  return { ...character, statusEffects: next }
}

/** cure 효과가 해제하는 상태 이름 — 프로토콜 `SupportEffect` cure 갈래의 `status`와 같은 집합이다. */
export type CureStatus = Extract<SupportEffect, { kind: 'cure' }>['status']

/**
 * 해제 상태 이름 → clear 헬퍼 표(단일 출처). 즉발 cure dispatch(`magic/instantEffects.ts` CURE_HANDLERS의
 * spellNo→헬퍼)와 플레이어 지원 시전의 대상 반영(`ws/applySupportEffect.ts`의 status→헬퍼)이 함께 쓴다.
 * `Record`가 상태 누락을 컴파일에서 막는다.
 */
export const CURE_CLEARERS: Readonly<Record<CureStatus, (character: Character) => Character>> = {
  poison: clearPoison,
  disease: clearDisease,
  blind: clearBlind,
}

/**
 * silence 필드를 해제한 새 Character를 반환한다(clearBlind 대칭, 입력 불변).
 *
 * 시전 경로 미연결 — 플레이어 대상 디버프 해제도 본 토픽 범위 밖이다.
 */
export function clearSilence(character: Character): Character {
  if (character.statusEffects === undefined) return character
  const next = { ...character.statusEffects }
  delete next.silence
  return { ...character, statusEffects: next }
}

/**
 * fear 필드를 해제한 새 Character를 반환한다(clearBlind 대칭, 입력 불변).
 *
 * 시전 경로 미연결 — 플레이어 대상 디버프 해제도 본 토픽 범위 밖이다.
 */
export function clearFear(character: Character): Character {
  if (character.statusEffects === undefined) return character
  const next = { ...character.statusEffects }
  delete next.fear
  return { ...character, statusEffects: next }
}

/** 절대-틱 만료 판정 — 효과가 존재하고 until >= now이면 활성. */
export function isActive(effect: { until: number } | undefined, now: number): boolean {
  return effect !== undefined && effect.until >= now
}

/** poison이 활성(만료 안 됨)인지. */
export function isPoisonActive(character: Character, now: number): boolean {
  return isActive(character.statusEffects?.poison, now)
}

/** disease가 활성(만료 안 됨)인지. */
export function isDiseaseActive(character: Character, now: number): boolean {
  return isActive(character.statusEffects?.disease, now)
}

/** 오라클 `ill`(player.c:580) — poison 또는 disease가 활성인지. health-pulse 분기 판정 술어. */
export function isIll(character: Character, now: number): boolean {
  return isPoisonActive(character, now) || isDiseaseActive(character, now)
}

/** blind가 활성(만료 안 됨)인지. */
export function isBlindActive(character: Character, now: number): boolean {
  return isActive(character.statusEffects?.blind, now)
}

/** silence가 활성(만료 안 됨)인지. 시전 경로 미연결 — 판정만 제공한다. */
export function isSilenceActive(character: Character, now: number): boolean {
  return isActive(character.statusEffects?.silence, now)
}

/** fear가 활성(만료 안 됨)인지. 시전 경로 미연결 — 판정만 제공한다. */
export function isFearActive(character: Character, now: number): boolean {
  return isActive(character.statusEffects?.fear, now)
}

/**
 * 명명 상태이상 → combat flag hex 뷰 변환. 활성(만료 안 된) 효과만 대응 P-flag 비트를 세팅한다:
 * poison→PPOISN(16), disease→PDISEA(41), blind→PBLIND(42), fear→PFEARS(43), silence→PSILNC(44).
 * 만료 효과는 제외한다. PFEARS·PSILNC도 PBLIND와 같은 byte 5에 안착하므로 ZERO_FLAGS 16자 폭에서
 * 절단 없이 세팅된다. 반환 hex는 F_ISSET로 읽을 수 있다(소비측의 combat flag 관용 무파괴).
 */
export function projectStatusFlags(character: Character, now: number): string {
  let hex = ZERO_FLAGS
  if (isPoisonActive(character, now)) hex = F_SET(hex, PPOISN)
  if (isDiseaseActive(character, now)) hex = F_SET(hex, PDISEA)
  if (isBlindActive(character, now)) hex = F_SET(hex, PBLIND)
  if (isFearActive(character, now)) hex = F_SET(hex, PFEARS)
  if (isSilenceActive(character, now)) hex = F_SET(hex, PSILNC)
  return hex
}
