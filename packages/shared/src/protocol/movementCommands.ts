import { z } from 'zod'
import { correlationIdFieldSchema, targetOrdinalPayloadSchema } from './payloads.js'

/**
 * 이동 확장 명령(귀환·경계·눌러, movement-command-extensions 스펙 §3.3 D10, v45). commands.ts가 상한에 가까워
 * bankCommands.ts 선례대로 따로 두고 clientCommandSchema에는 variant 이름만 나열해 등록한다.
 *
 * - `world:recall`(귀환·귀)·`world:prepare`(경계) — 인자가 없다(strict). 원본이 인자를 읽지 않으므로 클라이언트가
 *   인자를 버린다.
 * - `world:push`(눌러·밀어) — `target` 생략은 원본 "인자 없음"이고 서버가 "무얼 누릅니까?"로 거부한다(빈 문자열
 *   지목 대신 생략을 쓴다). `target` 상한은 COMMAND_TARGET_MAX, `ordinal`(1..99)은 `target`이 있을 때만 받는다.
 *
 * id는 상관 키(선택) — 결과는 상관 키 없는 상태 이벤트이고 거부만 error가 이 id를 correlationId로 반향한다.
 *
 * `world:go`(가·들어가, exit-prefix-go-command 스펙 §3.2 D2·D3, v55) — 원본 `go`(command6.c:76-356). `exit`는
 * 출구 이름 접두, `exitOrdinal`(1..99, 생략 = 1)은 같은 접두 출구 중 몇 번째인지다(`find_ext`, room.c:736-761).
 * `exit` 생략은 원본 "인자 없음"이고 서버가 "어디로 가고 싶으세요?"로 거부한다. `exitOrdinal`은 `exit`가 있을
 * 때만 받는다. 결과·거부 이벤트는 `world:move`와 같다(새 이벤트 없음).
 */

const ORDINAL_WITHOUT_TARGET_MESSAGE = 'ordinal은 target이 있을 때만 허용한다'

export const recallCommandSchema = z.strictObject({
  type: z.literal('world:recall'),
  id: correlationIdFieldSchema,
})

export const prepareCommandSchema = z.strictObject({
  type: z.literal('world:prepare'),
  id: correlationIdFieldSchema,
})

export const pushCommandSchema = z
  .strictObject({
    type: z.literal('world:push'),
    target: targetOrdinalPayloadSchema.shape.target.optional(),
    ordinal: targetOrdinalPayloadSchema.shape.ordinal,
    id: correlationIdFieldSchema,
  })
  .refine((command) => command.ordinal === undefined || command.target !== undefined, {
    path: ['ordinal'],
    message: ORDINAL_WITHOUT_TARGET_MESSAGE,
  })

export const goCommandSchema = z
  .strictObject({
    type: z.literal('world:go'),
    exit: targetOrdinalPayloadSchema.shape.target.optional(), // 1..COMMAND_TARGET_MAX(32), 출구 이름 접두
    exitOrdinal: targetOrdinalPayloadSchema.shape.ordinal, // 1..99, 생략 = 1
    id: correlationIdFieldSchema,
  })
  .refine((c) => c.exitOrdinal === undefined || c.exit !== undefined, {
    path: ['exitOrdinal'],
    message: 'exitOrdinal은 exit가 있을 때만 허용한다',
  })

export type RecallCommand = z.infer<typeof recallCommandSchema>
export type PrepareCommand = z.infer<typeof prepareCommandSchema>
export type PushCommand = z.infer<typeof pushCommandSchema>
export type GoCommand = z.infer<typeof goCommandSchema>
