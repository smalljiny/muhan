import { z } from 'zod'

/**
 * 소지품 한 항목의 와이어 형태 — inventory:snapshot `items[]`·inventory:added `item`·inventory:updated `items[]`가
 * 이 상수 하나를 직접 참조한다(wireAttackSchema 관용구 — 스냅샷과 델타가 어긋나지 않게).
 * - id: 아이템 인스턴스 id. 학습 소비(progress:studied.consumedObjectId)·후속 제거 델타가 같은 id로 짝짓는다.
 * - name: 표시 이름. 실명·OINVIS와 무관하게 그대로 싣는다(spec D12·D14).
 * - equipped·slot: 착용 여부와 착용 슬롯. 착용하지 않았으면 slot은 null이다 — 누락이 아니라 null로 명시한다.
 * - useVerb(v29, #205 T12.2): 종류별 사용 동사 — 물약 drink(마셔)·두루마리 read(읽어)·막대 zap. 소지품 패널이 종류별
 *   버튼을 고르는 키다. 그 밖의 종류는 필드를 **생략**한다 — 15종 중 3종만 값이 있고, 생략이 "동사 없음"의 유일한
 *   표현이다(magic:cast `delivery` 선례 — null을 두지 않아 표현이 하나다). 종류 번호(object.type)를 그대로 싣지 않는
 *   것은 클라이언트가 오라클 종류 표를 다시 갖지 않게 하려는 것이다.
 * - equipVerb(v97, #559): 그 물건을 착용하는 명령의 종류 — wear(입어)·wield(무장)·hold(쥐어). 착용할 수 없는 물건과,
 *   HELD 가운데 사용 동사가 있거나 누가 쥐어도 거부되는 물건은 useVerb처럼 필드를 **생략**한다. 착용한 물건에도 싣는다.
 *   한 물건에 useVerb와 함께 있을 수 있다(WIELD인 물약). 부위 번호(wearflag)를 그대로 싣지 않는 것도 useVerb와 같은
 *   까닭이다. 고르는 규칙은 서버의 `toInventoryItemView`가 갖는다.
 * adjustment는 싣지 않는다(spec D8 — PDMAGI 관찰자 전용 정보라 상태 이벤트에 섞지 않는다).
 *
 * inventoryEvents.ts와 equipEvents.ts가 함께 쓰므로 별도 모듈에 둔다 — events.ts에 두면 events.ts ↔ equipEvents.ts
 * 순환 import가 된다(ESM TDZ). 공개 API는 events.ts가 같은 이름으로 다시 내보낸다.
 */
/** 소지품 사용 동사 — 물약·두루마리·막대의 원본 명령(drink·readscroll·zap)에 대응한다. */
export const itemUseVerbSchema = z.enum(['drink', 'read', 'zap'])

/** 소지품 착용 동사 — 입어·무장·쥐어 명령(item:wear·item:wield·item:hold)에 대응한다. */
export const itemEquipVerbSchema = z.enum(['wear', 'wield', 'hold'])

export const inventoryItemViewSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  equipped: z.boolean(),
  slot: z.int().nullable(),
  useVerb: itemUseVerbSchema.optional(),
  equipVerb: itemEquipVerbSchema.optional(),
})

export type ItemUseVerb = z.infer<typeof itemUseVerbSchema>
export type ItemEquipVerb = z.infer<typeof itemEquipVerbSchema>
