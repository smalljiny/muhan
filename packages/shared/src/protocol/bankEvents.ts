import { z } from 'zod'
import { MAX_BANK_GOLD } from '../schema/bankAccount.js'

/**
 * 은행 결과 이벤트(`bank:result`, bank-command-wiring 스펙 §3.2 D2·D14, v42). events.ts가 상한에 가까워
 * shopEvents.ts 선례대로 따로 둔다. 지금은 금화 variant만 싣는다(물품 variant는 S10이 더한다).
 *
 * - 본인 결과 → `bank:result` — **행위자 본인에게만** 1건. 금화 변화는 character:stats로 먼저 가고 이
 *   이벤트가 뒤따른다(상점과 같은 순서).
 *   - balance — 현재 잔고(bankGold).
 *   - deposit·withdraw — 옮긴 금액(amount)과 처리 뒤 잔고(bankGold). `모두`인데 옮길 돈이 0이면
 *     트랜잭션 없이 amount 0 성공을 낸다(D14).
 * - bankGold는 계좌 상한(MAX_BANK_GOLD, 영속 스키마 단일 출처) 안의 0 이상 정수다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 판정 거부는 error{rule_rejected, 원문}이 상관 키를 반향한다.
 */

const bankGoldSchema = z.int().min(0).max(MAX_BANK_GOLD)

export const bankResultEventSchema = z.discriminatedUnion('action', [
  z.strictObject({
    type: z.literal('bank:result'),
    action: z.literal('balance'),
    bankGold: bankGoldSchema,
  }),
  z.strictObject({
    type: z.literal('bank:result'),
    action: z.enum(['deposit', 'withdraw']),
    amount: z.int().min(0),
    bankGold: bankGoldSchema,
  }),
])

export type BankResultEvent = z.infer<typeof bankResultEventSchema>
