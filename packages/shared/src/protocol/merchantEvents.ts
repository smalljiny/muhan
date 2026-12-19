import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'

/**
 * 몬스터 상점(선택·구입) 목록·결과·관찰 이벤트(monster-shop-purchase 스펙 §3.4 D3, v34). events.ts가
 * 상한에 가까워 shopEvents.ts 선례대로 따로 둔다. 방 상점(shop:*)과 몬스터 지목·매진 칸·문구가 달라
 * 별도 이벤트 셋이다.
 *
 * - 선택 → `merchant:list` — **행위자 본인에게만** 1건. 몬스터 판매 슬롯을 순서대로 이름과 구입가로 싣고,
 *   템플릿 해석에 실패한 칸은 매진(null)이다.
 * - 구입 결과 → `merchant:result` — **행위자 본인에게만** 1건. amount는 건넨 금화(물건 값)다. 판정 거부는
 *   이 이벤트가 아니라 error{rule_rejected, 원문}이다.
 * - 관찰자 통지 → `merchant:observed` — 같은 방의 **본인을 뺀** 점유자 전원에게 1건씩(shop:observed 선례).
 *   투명한 행위자를 보지 못하는 관찰자에게는 보내지 않으므로 actor는 항상 occupantRef이다. 선택은 관찰
 *   통지가 없다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 거부만 error가 상관 키를 반향한다.
 */

// 선택 목록 — price는 구입가(max(10, value))라 0 이상 정수다. null은 매진 칸이다.
export const merchantListEventSchema = z.strictObject({
  type: z.literal('merchant:list'),
  merchant: z.string().min(1),
  items: z.array(
    z
      .strictObject({
        name: z.string().min(1),
        price: z.int().min(0),
      })
      .nullable(),
  ),
})

// 본인 구입 결과 — item은 새로 만든 물건 이름, amount는 건넨 금화다.
export const merchantResultEventSchema = z.strictObject({
  type: z.literal('merchant:result'),
  merchant: z.string().min(1),
  item: z.string().min(1),
  amount: z.int().min(0),
})

// 관찰자 통지 — "{M}이 {m}에게 {i}를 구입할 돈 {amt}냥을 줍니다."를 클라이언트가 그린다.
export const merchantObservedEventSchema = z.strictObject({
  type: z.literal('merchant:observed'),
  actor: z.strictObject(occupantRefShape),
  merchant: z.string().min(1),
  item: z.string().min(1),
  amount: z.int().min(0),
})
