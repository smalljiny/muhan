import { z } from 'zod'
import { CHAT_TEXT_MAX, correlationIdFieldSchema } from './payloads.js'

/**
 * 관리 명령 와이어(essential-admin-commands 스펙 §3.1).
 *
 * - `admin:run` — 관리 명령 전부. 무엇을 할지는 `action.kind`로 가른다. `line`은 친 줄 그대로다 — 권한이 없을 때
 *   없는 명령의 답에 싣고, 기록에도 남긴다.
 *
 * 판정 분담: 스키마는 형식만 본다. 역할, 빈 `text`, `args`의 문법은 서버가 본다 — 인자가 틀린 것을 역할보다 먼저 알리지 않는다.
 * 역할을 바꾸는 action은 두지 않는다. 역할은 운영 도구로만 바꾼다.
 */
const adminActionSchema = z.discriminatedUnion('kind', [
  // 전 서버 공지 — text는 동사 앞의 글이다.
  z.strictObject({ kind: z.literal('broadcast'), text: z.string().max(CHAT_TEXT_MAX) }),
  // 접속자 목록 — 결과는 admin:result의 users다.
  z.strictObject({ kind: z.literal('users') }),
  // 계정 제한 — args는 동사 앞의 글을 공백으로 나눈 단어다. 한 줄에서 나오므로 글자 수도 단어 수도 줄의 상한 안이다.
  z.strictObject({
    kind: z.literal('restrict'),
    args: z.array(z.string().min(1).max(CHAT_TEXT_MAX)).max(CHAT_TEXT_MAX),
  }),
])

export const adminRunCommandSchema = z.strictObject({
  type: z.literal('admin:run'),
  line: z.string().min(1).max(CHAT_TEXT_MAX),
  action: adminActionSchema,
  id: correlationIdFieldSchema,
})
export type AdminRunCommand = z.infer<typeof adminRunCommandSchema>
