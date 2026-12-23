import { z } from 'zod'
import { containsForbiddenNameChars } from './chatText.js'
import { CHARACTER_NAME_MAX, correlationIdFieldSchema } from './payloads.js'

/**
 * 사용자정보 명령 와이어(user-finger-lookup 스펙 §3.6·D14). 원본 위치: `pfinger`, `command11.c:394-467`.
 *
 * - `finger:lookup` — 접속하지 않은 캐릭터까지 이름으로 찾아 정보를 본다.
 *
 * 판정 분담: 스키마는 형식(이름 길이·금지 문자)만 본다. 빈 이름(F1)은 서버가 원문으로 거부하므로
 * 스키마를 통과한다.
 */

/** 원문 문구(`command11.c`, iconv -f euc-kr). 줄바꿈과 접두 문구 뒤 공백은 버린다. */
export const FINGER_TEXT = {
  // command11.c:406 (F1)
  needName: '누구의 정보를 보고 싶으세요?',
  // command11.c:415·426 (F3·F5)
  noSuchUser: '그런 사용자는 없습니다.',
  // command11.c:420·448 (F4·F10)
  forbidden: '당신은 그 사용자의 정보를 볼 수 없습니다.',
  // command11.c:432·442 (F7·F9) — 뒤에 공백 한 칸과 ctime이 붙는다
  lastSeenPrefix: '마지막 접속시간:',
  // command11.c:454 (F11)
  online: '현재 접속 중 입니다.',
  // command11.c:459 (F12)
  noMail: '받은 편지가 없습니다.',
  // command11.c:466 (F14) — 뒤에 공백 한 칸과 ctime이 붙는다
  newMailPrefix: '새 편지가 도착한 날짜:',
  // 포트 문구 — 마지막 접속 시각이 없는 문서(D5)
  lastSeenUnknown: '기록 없음',
  // 포트 문구 — 캐릭터별 직렬 레인 가득 참
  busy: '사용자 정보를 찾고 있습니다. 잠시 후 다시 하세요.',
  // 포트 문구 — 저장소 오류
  internal: '사용자 정보를 처리할 수 없습니다',
} as const

export const fingerLookupCommandSchema = z.strictObject({
  type: z.literal('finger:lookup'),
  name: z
    .string()
    .max(CHARACTER_NAME_MAX)
    .refine((name) => !containsForbiddenNameChars(name), '이름에 금지 문자가 있다'),
  id: correlationIdFieldSchema,
})
export type FingerLookupCommand = z.infer<typeof fingerLookupCommandSchema>
