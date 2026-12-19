import { F_CLR, F_ISSET, F_SET, OHIDDN, OPERM2, OPERMT, OTEMPP } from '../world/hexFlags.js'

/**
 * 소유 문서가 되는 순간의 최상위 플래그 전이 정책(스펙 §3.3 D7).
 *
 * 오라클은 경로마다 전이가 다르다. 정책을 함수로 나눠 변환 함수(`toOwnedObject`·
 * `toOwnedFromContained`)가 인자로 받는다. 모두 순수 함수로 새 hex 문자열을 돌려준다.
 */
export type FlagTransition = (flags: string) => string

/** OTEMPP면 OPERM2·OTEMPP 해제 — 오라클 `get`·`get_all_obj`(command2.c:1088-1091). */
function clearTemp(flags: string): string {
  return F_ISSET(flags, OTEMPP) ? F_CLR(F_CLR(flags, OPERM2), OTEMPP) : flags
}

/** OPERMT면 OPERM2 설정·OPERMT 해제 — 오라클 `get_perm_obj`의 플래그 부분(command2.c:1166-1167). */
function promotePerm(flags: string): string {
  return F_ISSET(flags, OPERMT) ? F_CLR(F_SET(flags, OPERM2), OPERMT) : flags
}

/** 바닥 줍기 — OTEMPP 해제 → OPERMT 승격 → OHIDDN 해제(오라클 `get` 성공 처리 순서). */
export const pickupTransition: FlagTransition = (flags) =>
  F_CLR(promotePerm(clearTemp(flags)), OHIDDN)

/** 단일 꺼내기 — OPERMT 승격만, OTEMPP·OHIDDN 유지(command2.c:872-873). */
export const takeSingleTransition: FlagTransition = (flags) => promotePerm(flags)

/** `모두` 꺼내기 — OTEMPP 해제 → OPERMT 승격, OHIDDN 유지(command2.c:1088-1093). */
export const takeAllTransition: FlagTransition = (flags) => promotePerm(clearTemp(flags))

/**
 * 상점 구매 복제본 — OPERM2·OPERMT·OTEMPP를 조건 없이 해제한다(command7.c:213-215 `buy`).
 * 줍기와 달리 OPERMT 승격이 없고, OHIDDN 등 다른 비트는 그대로 둔다.
 */
export const buyTransition: FlagTransition = (flags) =>
  F_CLR(F_CLR(F_CLR(flags, OPERM2), OPERMT), OTEMPP)

/**
 * 몬스터 상점 구입 새 물건 — 항등 전이(command10.c:583). 원본은 `load_obj` 결과를 그대로 `add_obj_crt`하므로
 * 방 상점 `buyTransition`의 OPERM2·OPERMT·OTEMPP 해제가 없다(스펙 D7).
 */
export const purchaseTransition: FlagTransition = (flags) => flags
