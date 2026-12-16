import { z } from 'zod'

/**
 * 주문 전달 경로(delivery) — 원작 `how`(CAST·SCROLL·POTION·WAND)에 대응하는 단일 출처(#205 G1·G7).
 *
 * 서버 시전 파이프(`server/src/magic/castContext.ts`)는 이 정의를 가져와 다시 내보내고, 와이어(magic:cast의
 * 선택 필드 `delivery`)는 아이템 경로 3종만 싣는다 — cast는 필드 생략이 유일한 표현이다(기존 이벤트와 같다).
 */

/** 아이템 전달 경로 3종 — 테스트·분류가 경로를 순회할 때 쓰는 튜플. */
export const ITEM_DELIVERIES = ['scroll', 'potion', 'wand'] as const

/** 전달 경로 4종 — cast와 아이템 경로 3종. */
export const deliverySchema = z.enum(['cast', ...ITEM_DELIVERIES])

/** 아이템 전달 경로 — CAST가 아닌 3종. 와이어 `delivery` 필드가 쓴다. */
export const itemDeliverySchema = z.enum(ITEM_DELIVERIES)

export type SpellDelivery = z.infer<typeof deliverySchema>
export type ItemDelivery = z.infer<typeof itemDeliverySchema>
