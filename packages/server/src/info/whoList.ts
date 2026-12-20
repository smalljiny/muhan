/**
 * 누구(who)·사용자검색(whois) 순수 판정 — 가시성·(*) 표시·배치·이름 찾기.
 *
 * 원본 위치:
 * - 압축 판정의 전체 수(거르기 전 `sum`): command5.c:385-388, 판정식: command5.c:390
 * - 누구 가시성(운영자 예외·PINVIS 본인 예외): command5.c:430-437
 * - (*) 표시: command5.c:441-442
 * - 사용자검색 인자 검사·거부: command5.c:512-522
 * - 이름 찾기 find_who: player.c:1291
 *
 * 누구와 사용자검색의 가시성은 비대칭이다. 누구는 SUB_DM 이상 관찰자와 PINVIS 본인을 예외로
 * 두지만 사용자검색에는 예외가 없다. 은신(PHIDDN)은 두 명령 모두 보지 않는다.
 */
import { SUB_DM } from '../combat/constants.js'
import { F_ISSET, PBLIND, PDINVI, PDMINV, PINVIS } from '../world/hexFlags.js'

/** 누구 가시성 판정의 관찰자 — 본인 비교용 id, 운영자 예외용 class, 합성 P-flag. */
export interface WhoObserver {
  readonly id: string
  readonly class: number
  readonly flags: string
}

/** 누구 가시성 판정의 대상 — 본인 비교용 id와 합성 P-flag. */
export interface WhoTarget {
  readonly id: string
  readonly flags: string
}

/** 결과 배치 — 상세 목록(`wide`) 또는 2열 압축(`compact`). */
export type WhoLayout = 'wide' | 'compact'

/** 압축으로 바꾸는 접속자 수 경계 — 이 값을 넘으면 압축(command5.c:390 `sum > 30`). */
const COMPACT_THRESHOLD = 30

/**
 * 누구 목록에 대상이 나오는지(command5.c:430-437).
 *
 * PDMINV에는 본인 예외가 없다(c5:433). c5:430의 "대상이 DM" 조건은 c5:433에 포함되므로 따로 보지 않는다.
 */
export function isListedInWho(observer: WhoObserver, target: WhoTarget): boolean {
  const privileged = observer.class >= SUB_DM
  if (F_ISSET(target.flags, PDMINV) && !privileged) return false
  if (
    F_ISSET(target.flags, PINVIS) &&
    !F_ISSET(observer.flags, PDINVI) &&
    !privileged &&
    target.id !== observer.id
  ) {
    return false
  }
  return true
}

/**
 * 사용자검색이 대상을 찾는지(command5.c:520-521). 관찰자 class·본인 예외가 없다.
 *
 * 빈 인자 검사(c5:512)는 이 판정 전에 호출자가 한다.
 */
export function isFoundByWhois(observerFlags: string, targetFlags: string): boolean {
  if (F_ISSET(targetFlags, PDMINV)) return false
  if (F_ISSET(observerFlags, PBLIND)) return false
  if (F_ISSET(targetFlags, PINVIS) && !F_ISSET(observerFlags, PDINVI)) return false
  return true
}

/** 누구 행에 (*)를 붙이는지 — 대상이 PDMINV 또는 PINVIS(command5.c:441-442). */
export function isMarkedInWho(targetFlags: string): boolean {
  return F_ISSET(targetFlags, PDMINV) || F_ISSET(targetFlags, PINVIS)
}

/**
 * 누구 결과 배치(command5.c:390). `total`은 거르기 전 라이브 엔트리 수, `long`은 인자가 정확히 `l` 하나인지.
 */
export function whoLayout(total: number, long: boolean): WhoLayout {
  return total > COMPACT_THRESHOLD && !long ? 'compact' : 'wide'
}

/** ASCII A-Z만 소문자로 접는다(P4). `toLowerCase`는 ASCII 밖 문자도 바꾸므로 쓰지 않는다. */
export function foldAscii(text: string): string {
  return text.replace(/[A-Z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32))
}

/**
 * 이름이 ASCII 대소문자를 무시하고 완전히 같은 첫 엔트리를 찾는다(player.c:1291 find_who).
 * 입력 배열은 바꾸지 않는다.
 */
export function findWhoTarget<T>(
  entries: readonly T[],
  name: string,
  nameOf: (entry: T) => string,
): T | undefined {
  const wanted = foldAscii(name)
  return entries.find((entry) => foldAscii(nameOf(entry)) === wanted)
}
