import { z } from 'zod'

/**
 * 은행 명령(`item:bank`, bank-command-wiring 스펙 §3.2 D2, v42). commands.ts가 상한에 가까워
 * 따로 두고 clientCommandSchema에는 union 등록 한 줄만 더한다(shopEvents.ts 선례).
 *
 * action 판별 유니온이다(info:query 선례). 지금은 금화 action만 싣는다.
 * - balance(잔액) — 인자가 없다(strict).
 * - deposit(입금)·withdraw(출금) — `amount`(정수 1..MAX_SAFE_INTEGER)와 `all: true`(`모두`) 중 최대 하나다.
 *   둘 다 없으면 스키마는 통과시키고 서버가 "얼마를 입금하시려고요?"·"얼마를 출금하시려고요?"로 거부한다
 *   (오라클 인자 수 ≠ 1). 계좌 id는 싣지 않는다 — 서버가 캐릭터 id로 계좌를 찾는다.
 * - 물품 action(list·store·retrieve)은 물품 묶음(S10)이 이 유니온에 더한다.
 *
 * id는 상관 키(선택) — 결과는 상관 키 없는 상태 이벤트(bank:result)이고 거부만 error가 이 id를
 * correlationId로 반향한다.
 */

const AMOUNT_WITH_ALL_MESSAGE = 'amount와 all은 함께 올 수 없다'

// 입출금 공통 모양 — Zod 4의 refine은 ZodObject를 그대로 돌려줘 discriminatedUnion 멤버로 둘 수 있다.
function goldMoveSchema<A extends 'deposit' | 'withdraw'>(action: A) {
  return z
    .strictObject({
      type: z.literal('item:bank'),
      action: z.literal(action),
      amount: z.int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
      all: z.literal(true).optional(),
      id: z.string().optional(),
    })
    .refine((command) => command.amount === undefined || command.all === undefined, {
      message: AMOUNT_WITH_ALL_MESSAGE,
    })
}

export const bankCommandSchema = z.discriminatedUnion('action', [
  z.strictObject({
    type: z.literal('item:bank'),
    action: z.literal('balance'),
    id: z.string().optional(),
  }),
  goldMoveSchema('deposit'),
  goldMoveSchema('withdraw'),
])

export type BankCommand = z.infer<typeof bankCommandSchema>
