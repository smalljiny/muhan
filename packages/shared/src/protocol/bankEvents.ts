import { z } from 'zod'
import { MAX_BANK_GOLD } from '../schema/bankAccount.js'
import { occupantRefShape } from './occupantRef.js'

/**
 * 은행 이벤트(`bank:list`·`bank:result`·`bank:observed`, bank-command-wiring 스펙 §3.2 D2·D14, v42). events.ts가
 * 상한에 가까워 shopEvents.ts 선례대로 따로 둔다.
 *
 * - 본인 결과 → `bank:result` — **행위자 본인에게만** 1건. 금화 변화는 character:stats로 먼저 가고 이
 *   이벤트가 뒤따른다(상점과 같은 순서).
 *   - balance — 현재 잔고(bankGold).
 *   - deposit·withdraw — 옮긴 금액(amount)과 처리 뒤 잔고(bankGold). `모두`인데 옮길 돈이 0이면
 *     트랜잭션 없이 amount 0 성공을 낸다(D14).
 *   - store·retrieve — 옮긴 물건 이름 목록(items). `failed: true`는 "더이상 물건을 보관시킬 수 없습니다."(store)·
 *     "가지고 있는 물건이 너무 무거워 들 수가 없습니다."(retrieve) 안내가 성공 문구 앞에 붙을 때만 싣는다.
 *   - retrieve 전용 — `vanished`(받은 직후 사라진 OEVENT·비ONEWEV 물건 이름), `goldNow`(`모두` 받아에서 MONEY
 *     물건마다 더한 뒤의 소지금, 비음수 안전 정수). action별 strict variant라 다른 action에서는 거부된다.
 * - 보관물 → `bank:list` — **행위자 본인에게만** 1건. hasAccount가 false면 계좌를 막 만든 경우다(items 빈 배열).
 * - 관찰자 통지 → `bank:observed` — 명령을 판정한 은행 방의 **본인을 뺀** 점유자 전원에게 1건씩
 *   (shop:observed 선례). actor는 occupantRef이고 store·retrieve만 있다.
 * - bankGold는 계좌 상한(MAX_BANK_GOLD, 영속 스키마 단일 출처) 안의 0 이상 정수다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 판정 거부는 error{rule_rejected, 원문}이 상관 키를 반향한다.
 */

const bankGoldSchema = z.int().min(0).max(MAX_BANK_GOLD)
const itemNamesSchema = z.array(z.string().min(1))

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
  z.strictObject({
    type: z.literal('bank:result'),
    action: z.literal('store'),
    items: itemNamesSchema,
    failed: z.literal(true).optional(),
  }),
  z.strictObject({
    type: z.literal('bank:result'),
    action: z.literal('retrieve'),
    items: itemNamesSchema,
    failed: z.literal(true).optional(),
    vanished: itemNamesSchema.optional(),
    goldNow: z.array(z.int().min(0).max(Number.MAX_SAFE_INTEGER)).optional(),
  }),
])

export const bankListEventSchema = z.strictObject({
  type: z.literal('bank:list'),
  hasAccount: z.boolean(),
  items: itemNamesSchema,
})

export const bankObservedEventSchema = z.strictObject({
  type: z.literal('bank:observed'),
  action: z.enum(['store', 'retrieve']),
  actor: z.strictObject(occupantRefShape),
  items: itemNamesSchema,
})

export type BankListEvent = z.infer<typeof bankListEventSchema>
export type BankObservedEvent = z.infer<typeof bankObservedEventSchema>
export type BankResultEvent = z.infer<typeof bankResultEventSchema>
