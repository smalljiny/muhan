import { z } from 'zod'
import { correlationIdFieldSchema, targetOrdinalPayloadSchema } from './payloads.js'

/**
 * 은행 명령(`item:bank`, bank-command-wiring 스펙 §3.2 D2, v42). commands.ts가 상한에 가까워
 * 따로 두고 clientCommandSchema에는 union 등록 한 줄만 더한다(shopEvents.ts 선례).
 *
 * action 판별 유니온이다(info:query 선례).
 * - balance(잔액) — 인자가 없다(strict).
 * - deposit(입금)·withdraw(출금) — `amount`(정수 1..MAX_SAFE_INTEGER)와 `all: true`(`모두`) 중 최대 하나다.
 *   둘 다 없으면 스키마는 통과시키고 서버가 "얼마를 입금하시려고요?"·"얼마를 출금하시려고요?"로 거부한다
 *   (오라클 인자 수 ≠ 1). 계좌 id는 싣지 않는다 — 서버가 캐릭터 id로 계좌를 찾는다.
 * - list(보관물, 인자 없음) — strict.
 * - store(보관물 X·모두·모든X) — `target`(이름) 또는 `all: true` 필수. `all`의 `target`은 `모든X`의 X다.
 *   `ordinal`(1..99)은 `target`이 있고 `all`이 없을 때만 받는다.
 * - retrieve(받아 X·모두·모든X) — store와 같은 형태지만 `target`·`all`이 모두 없어도 통과시키고 서버가 원문으로
 *   거부한다.
 * - `target` 상한은 COMMAND_TARGET_MAX다 — commands.ts 상점 지목 필드(itemNameShape)와 같은 출처
 *   (targetOrdinalPayloadSchema)를 쓴다. commands.ts는 내보내지 않으므로 같은 모양을 여기 둔다.
 *
 * id는 상관 키(선택) — 결과는 상관 키 없는 상태 이벤트(bank:result)이고 거부만 error가 이 id를
 * correlationId로 반향한다.
 */

const AMOUNT_WITH_ALL_MESSAGE = 'amount와 all은 함께 올 수 없다'
const ORDINAL_FORM_MESSAGE = 'ordinal은 target이 있고 all이 없을 때만 허용한다'
const STORE_TARGET_MESSAGE = 'store는 target 또는 all이 필요하다'

// 물건 이름·서수·`all` 필드 — 상점 itemNameShape와 같은 출처(targetOrdinalPayloadSchema)다.
const vaultItemShape = {
  target: targetOrdinalPayloadSchema.shape.target.optional(),
  ordinal: targetOrdinalPayloadSchema.shape.ordinal,
  all: z.literal(true).optional(),
}

type VaultItemFields = {
  target?: string | undefined
  ordinal?: number | undefined
  all?: true | undefined
}

// 서수는 이름 지목(target 있음, all 없음)일 때만 의미가 있다.
function hasOrdinalOnlyWithName(command: VaultItemFields): boolean {
  return (
    command.ordinal === undefined || (command.target !== undefined && command.all === undefined)
  )
}

// 보관·받아 공통 모양 — 대상 필수 여부만 다르다.
function vaultMoveSchema<A extends 'store' | 'retrieve'>(action: A) {
  return z
    .strictObject({
      type: z.literal('item:bank'),
      action: z.literal(action),
      ...vaultItemShape,
      id: correlationIdFieldSchema,
    })
    .refine(hasOrdinalOnlyWithName, { path: ['ordinal'], message: ORDINAL_FORM_MESSAGE })
}

// 입출금 공통 모양 — Zod 4의 refine은 ZodObject를 그대로 돌려줘 discriminatedUnion 멤버로 둘 수 있다.
function goldMoveSchema<A extends 'deposit' | 'withdraw'>(action: A) {
  return z
    .strictObject({
      type: z.literal('item:bank'),
      action: z.literal(action),
      amount: z.int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
      all: z.literal(true).optional(),
      id: correlationIdFieldSchema,
    })
    .refine((command) => command.amount === undefined || command.all === undefined, {
      message: AMOUNT_WITH_ALL_MESSAGE,
    })
}

export const bankCommandSchema = z.discriminatedUnion('action', [
  z.strictObject({
    type: z.literal('item:bank'),
    action: z.literal('balance'),
    id: correlationIdFieldSchema,
  }),
  goldMoveSchema('deposit'),
  goldMoveSchema('withdraw'),
  z.strictObject({
    type: z.literal('item:bank'),
    action: z.literal('list'),
    id: correlationIdFieldSchema,
  }),
  vaultMoveSchema('store').refine(
    (command) => command.target !== undefined || command.all !== undefined,
    { message: STORE_TARGET_MESSAGE },
  ),
  vaultMoveSchema('retrieve'),
])

export type BankCommand = z.infer<typeof bankCommandSchema>
