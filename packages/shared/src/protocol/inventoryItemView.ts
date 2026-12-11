import { z } from 'zod'

/**
 * 소지품 한 항목의 와이어 형태 — inventory:snapshot `items[]`·inventory:added `item`·inventory:updated `items[]`가
 * 이 상수 하나를 직접 참조한다(wireAttackSchema 관용구 — 스냅샷과 델타가 어긋나지 않게).
 * - id: 아이템 인스턴스 id. 학습 소비(progress:studied.consumedObjectId)·후속 제거 델타가 같은 id로 짝짓는다.
 * - name: 표시 이름. 실명·OINVIS와 무관하게 그대로 싣는다(spec D12·D14).
 * - equipped·slot: 착용 여부와 착용 슬롯. 착용하지 않았으면 slot은 null이다 — 누락이 아니라 null로 명시한다.
 * adjustment는 싣지 않는다(spec D8 — PDMAGI 관찰자 전용 정보라 상태 이벤트에 섞지 않는다).
 *
 * events.ts와 equipEvents.ts가 함께 쓰므로 별도 모듈에 둔다 — events.ts에 두면 events.ts ↔ equipEvents.ts
 * 순환 import가 된다(ESM TDZ). 공개 API는 events.ts가 같은 이름으로 다시 내보낸다.
 */
export const inventoryItemViewSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  equipped: z.boolean(),
  slot: z.int().nullable(),
})
