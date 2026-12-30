import { z } from 'zod'
import { inventoryItemViewSchema } from './inventoryItemView.js'

/**
 * 착용·벗기·무장·쥐기 이벤트와 소지품 갱신 델타(스펙 §3.2, v27).
 *
 * 파일 크기 예산에 따라 itemEvents.ts 선례대로 따로 두고 serverEventSchema가 참조만 한다.
 * 모든 이벤트는 상태 이벤트라 correlationId를 싣지 않는다 — 거부만 error{rule_rejected}가 상관 키를 반향한다.
 * 본인 반환 순서와 관찰자 통지는 결과별로 다음과 같다.
 * - 착용·무장·쥐기 성공(단일·`모두`): inventory:updated → item:equipped / 관찰자 item:observed{wear|wield|hold}
 * - 벗기 성공(단일·`모두`): inventory:updated → item:unequipped / 관찰자 item:observed{remove}
 * - 소각(착용·무장): inventory:removed → item:burned / 관찰자 없음(오라클 방 문구 없음)
 * - 튕김(착용): item:bounced / 관찰자 item:observed{bounce}
 * - 튕김(무장·쥐기): inventory:removed → item:bounced → world:room / 관찰자 item:observed{bounce} → world:room
 * - 장비 조회: inventory:snapshot{reason:'equipment'} / 관찰자 없음
 * - 게이트 거부: error{rule_rejected, 오라클 문구} 1개 / 관찰자 없음
 * character:stats는 보내지 않는다(D12).
 */

// 착용 슬롯 번호의 범위(오라클 1..MAXWEAR, 서버 items/taxonomy.ts MAXWEAR = 20). wearflag는 착용 게이트를 통과한
// 유효 슬롯에서만 싣는다.
const WEARFLAG_MIN = 1
const WEARFLAG_MAX = 20
export const wearflagSchema = z.int().min(WEARFLAG_MIN).max(WEARFLAG_MAX).nullable()

// wearflag는 단일 착용(action wear, 이름 하나)일 때만 값을 싣는다 — item:equipped와 item:observed가 이 규칙
// 하나를 공유한다. 이름 목록은 이벤트마다 필드 이름이 달라 호출자가 넘긴다.
export function isWearflagOnlyForSingleWear(
  e: { action: string; wearflag: number | null },
  names: readonly string[],
): boolean {
  return e.wearflag === null || (e.action === 'wear' && names.length === 1)
}
export const WEARFLAG_ONLY_FOR_SINGLE_WEAR = {
  path: ['wearflag'],
  message: 'action이 wear이고 이름이 하나일 때만 wearflag가 값을 가진다',
}

// 소지품 갱신 델타 — **본인에게만**. 착용 상태(equipped·slot)가 바뀐 항목을 싣는다. 클라는 같은 id 항목을
// 제자리 교체하고 모르는 id는 무시한다(inventory:added·inventory:removed의 짝).
// `refresh`는 본인 명령 없이 바뀐 갱신의 표지다(world:room 선례) — 자동 반격에서 무기를 떨어뜨렸을 때만 `true`를
// 싣는다. 클라이언트는 이 표지가 있으면 항목은 교체하되 직전 조작의 일시 오류는 지우지 않는다.
export const inventoryUpdatedEventSchema = z.strictObject({
  type: z.literal('inventory:updated'),
  items: z.array(inventoryItemViewSchema).min(1),
  refresh: z.literal(true).optional(),
})

// 착용·무장·쥐기 결과 — **본인에게만**. items는 입은·무장한·쥔 이름이다. wearflag는 단일 착용일 때만 그
// 아이템의 wearflag(문구 선택용)이고, `모두` 착용·무장·쥐기는 null이다 — 그래서 action이 wear가 아니거나 이름이
// 둘 이상이면 null이다.
export const itemEquippedEventSchema = z
  .strictObject({
    type: z.literal('item:equipped'),
    action: z.enum(['wear', 'wield', 'hold']),
    items: z.array(z.string()).min(1),
    wearflag: wearflagSchema,
  })
  .refine((e) => isWearflagOnlyForSingleWear(e, e.items), WEARFLAG_ONLY_FOR_SINGLE_WEAR)

// 벗기 결과 — **본인에게만**. items는 벗은 이름(슬롯 순서)이다.
export const itemUnequippedEventSchema = z.strictObject({
  type: z.literal('item:unequipped'),
  items: z.array(z.string()).min(1),
})

// 소각 결과 — **본인에게만**. 착용·무장 게이트가 물건을 태웠다. 소지품에서의 제거는 앞선 inventory:removed가 알린다.
export const itemBurnedEventSchema = z.strictObject({
  type: z.literal('item:burned'),
  action: z.enum(['wear', 'wield']),
  itemName: z.string(),
})

// 성향 튕김 결과 — **본인에게만**. 착용 튕김은 상태가 바뀌지 않고, 무장·쥐기 튕김은 물건이 방 바닥으로 간다
// (앞선 inventory:removed·뒤이은 world:room이 알린다). v28에서 아이템 사용 튕김 drink·read·zap을 더했다 — 무장·쥐기와
// 같이 물건이 바닥으로 가고 관찰자 통지가 없다(itemUseEvents.ts 머리말, #205 OQ1).
export const itemBouncedEventSchema = z.strictObject({
  type: z.literal('item:bounced'),
  action: z.enum(['wear', 'wield', 'hold', 'drink', 'read', 'zap']),
  itemName: z.string(),
})
