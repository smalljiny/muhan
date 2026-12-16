import { z } from 'zod'

/**
 * 아이템 사용(마셔·먹어·읽어·zap·사용) 결과 중 주문 효과가 아닌 것(#205 OQ1, v28). 주문 효과는 magic:cast가
 * 싣는다(magicEvents.ts 머리말). 같은 형태의 기존 이벤트가 있으면 넓히고 새 이벤트는 하나만 둔다.
 * - 본인 소비 문구 → `item:consumed`. action은 원본 문구가 있는 drink("당신은 %1i을 먹었습니다.", magic1.c:589·651)와
 *   read(파괴 문구, :457·480 — 명령 단계 spell_fail과 성공이 같은 문구)뿐이다. zap은 소비 문구가 없다(:761-763·
 *   802-807). 충전 수·파괴는 소지품 델타(inventory:updated·inventory:removed)가 알린다.
 * - 방 소비 문구("%M이 %1i을 먹었습니다.", :590·652) → `item:observed` action `drink`(itemEvents.ts).
 * - 성향 튕김(마셔 :618, 읽어 :423, zap :727) → `item:bounced` action `drink`·`read`·`zap`(equipEvents.ts). 물건은
 *   바닥으로 가고(inventory:removed → item:bounced → world:room) 관찰자 통지는 없다.
 *
 * 본인 반환 순서: (투명 해제) → 효과 magic:cast 등 → item:consumed → 소지품 델타 / 관찰자 item:observed{drink}.
 * 상태 이벤트라 correlationId를 싣지 않는다 — 거부만 error{rule_rejected}가 상관 키를 반향한다.
 */

// 본인 소비 결과 — **본인에게만**. itemName은 소비한 아이템 표시 이름이다.
export const itemConsumedEventSchema = z.strictObject({
  type: z.literal('item:consumed'),
  action: z.enum(['drink', 'read']),
  itemName: z.string(),
})
