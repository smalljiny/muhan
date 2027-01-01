import { z } from 'zod'

/**
 * 관리 명령의 결과 와이어(essential-admin-commands 스펙 §3.4·§3.5). 친 사람에게만 보내는 상태 통지라 correlationId를
 * 받지 않는다(strict). 문구는 클라이언트가 그린다.
 *
 * - `users` — 접속자 목록. 차례는 들어온 차례이고, 숨거나 투명한 사람과 끊겨 기다리는 사람도 싣는다.
 *   원본(dm1.c:234)이 보이던 접속 주소와 마지막 명령은 싣지 않는다. 주소는 개인정보이고, 마지막 명령에는 귓속말이
 *   들어간다.
 * - `restricted` — 계정을 막았거나(`released` false) 풀었다(true). `name`은 친 글자가 아니라 저장된 이름이다.
 */
const adminUserSchema = z.strictObject({
  name: z.string().min(1),
  level: z.int().min(1),
  class: z.int(),
  // PDMINV 또는 PINVIS.
  invisible: z.boolean(),
  // 방을 찾지 못하면 null이다.
  room: z.strictObject({ roomId: z.int(), name: z.string() }).nullable(),
  // 마지막 명령 뒤 지난 초(내림).
  idleSeconds: z.int().min(0),
  // 접속이 끊겨 다시 붙기를 기다린다.
  disconnected: z.boolean(),
})

export const adminResultEventSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    type: z.literal('admin:result'),
    kind: z.literal('users'),
    users: z.array(adminUserSchema),
  }),
  z.strictObject({
    type: z.literal('admin:result'),
    kind: z.literal('restricted'),
    name: z.string().min(1),
    released: z.boolean(),
  }),
])
export type AdminResultEvent = z.infer<typeof adminResultEventSchema>
