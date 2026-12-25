import { z } from 'zod'
import { CHARACTER_NAME_MAX } from './payloads.js'

/**
 * 사용자정보 이벤트(user-finger-lookup 스펙 §3.6·D14). 상태 통지라 correlationId를 받지 않는다(strict).
 * 문구는 클라이언트가 `FINGER_TEXT`로, 종족·직업은 정수 코드를 라벨 표로 그린다.
 *
 * - `finger:result` — 조회 결과(`command11.c:430-466`). 시각은 모두 epoch ms다.
 */

/** 접속 상태 — 비접속의 `lastSeenAt`이 null이면 마지막 접속 기록이 없다(D5). */
const fingerPresenceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('online') }),
  z.strictObject({ kind: z.literal('offline'), lastSeenAt: z.int().min(0).nullable() }),
])

/** 편지 줄 — `arrived.at`은 가장 최근 편지의 보낸 시각이다. */
const fingerMailSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('none') }),
  z.strictObject({ kind: z.literal('arrived'), at: z.int().min(0) }),
])

export const fingerResultEventSchema = z.strictObject({
  type: z.literal('finger:result'),
  // 저장 이름이라 길이만 본다 — 금지 문자 검사 없음(mail:letters.sender 선례, #338).
  name: z.string().min(1).max(CHARACTER_NAME_MAX),
  race: z.int(),
  class: z.int(),
  presence: fingerPresenceSchema,
  // null이면 편지 줄을 그리지 않는다(투명 위장 갈래 F9).
  mail: fingerMailSchema.nullable(),
})
export type FingerResultEvent = z.infer<typeof fingerResultEventSchema>
