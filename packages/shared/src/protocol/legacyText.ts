import { z } from 'zod'
import { legacyByteWidth } from '../naming/legacyByteWidth.js'
import { containsForbiddenChatChars } from './chatText.js'

/**
 * 원본 바이트 폭 상한 문자열 스키마의 단일 출처. 게시판·편지·메모·공지의 와이어와 저장 스키마,
 * 칭호·묘사가 함께 쓴다. label은 거부 문구의 조사 "이"에 맞는 이름표다.
 */

/** 원본 바이트 폭이 maxBytes 이하인 문자열. 빈 문자열을 받는다. 금지 문자는 보지 않는다. */
export function legacyBytesSchema(maxBytes: number, label: string) {
  return (
    z
      .string()
      // 코드 포인트 수는 바이트 폭을 넘지 않으므로 큰 입력을 refine 전에 싸게 거른다.
      .max(maxBytes, { abort: true })
      .refine((text) => legacyByteWidth(text) <= maxBytes, `${label}이 ${maxBytes}바이트를 넘는다`)
  )
}

/** legacyBytesSchema에 본문 금지 문자 없음을 더한다. 와이어의 본문과 줄이 쓴다. */
export function legacyChatTextSchema(maxBytes: number, label: string) {
  return legacyBytesSchema(maxBytes, label).refine(
    (text) => !containsForbiddenChatChars(text),
    `${label}에 금지 문자가 있다`,
  )
}
