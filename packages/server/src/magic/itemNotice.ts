import type { ItemDelivery, SpellDelivery } from './castContext.js'

/**
 * itemNotice — 주문 계열 공용 아이템 경로 통지 표(지원 T4.4·버프 T5.3·디버프 Story 6).
 *
 * 원본 주문 함수는 how(CAST·SCROLL·POTION·WAND)와 대상(자기·타인)에 따라 시전자 문구·방 통지를 가른다. 계열마다
 * 통지 키 집합 `R`은 다르지만 표 모양과 셀 해석 규칙은 같아 여기에 한 번 둔다. CAST는 칸이 없고 언제나 `cast`다.
 * 계열별 후처리(예: 지원 해독 물약의 `byPoison`)와 방 통지 여부 술어는 각 계열 표 모듈이 맡는다.
 */

/** 경로별 통지 칸 — 아이템 경로 3종 각각. */
export type ItemNoticeByDelivery<R> = Readonly<Record<ItemDelivery, R>>

/**
 * 아이템 경로 통지 표. `self`는 자기 대상, `other`는 타인(지원 전회복은 방) 대상이다. 타인 대상 물약은 물약 명령에
 * 대상 필드가 없어 도달하지 않으므로 계열 기본값으로 채워 둔다.
 */
export interface ItemNoticeTable<R> {
  readonly self: ItemNoticeByDelivery<R>
  readonly other: ItemNoticeByDelivery<R>
}

/** 아이템 경로 3종 칸을 같은 값으로 채운다. */
export function allItems<R>(r: R): ItemNoticeByDelivery<R> {
  return { scroll: r, potion: r, wand: r }
}

/** 통지 셀을 해석한다 — CAST는 `cast`, 아이템 경로는 자기/타인 칸의 경로 칸이다. */
export function itemNoticeCell<R>(
  table: ItemNoticeTable<R>,
  delivery: SpellDelivery,
  isSelf: boolean,
): R | 'cast' {
  if (delivery === 'cast') return 'cast'
  return (isSelf ? table.self : table.other)[delivery]
}
