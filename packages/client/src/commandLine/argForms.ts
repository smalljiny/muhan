// 명령 입력란 인자 헬퍼 — 아이템·착용 동사 해석이 공유한다(#264 D6·D7 절단·서수 규칙).

import { COMMAND_ORDINAL_MAX, COMMAND_TARGET_MAX } from 'shared/protocol'

import type { ParsedArg } from './tokenizeCommandLine.js'

/** 인자를 와이어 접두 상한(UTF-16 길이 32) 안으로 자른다. 서로게이트 쌍 글자는 쪼개지 않는다. */
export function truncateTarget(word: string): string {
  let truncated = ''
  for (const ch of word) {
    if (truncated.length + ch.length > COMMAND_TARGET_MAX) break
    truncated += ch
  }
  return truncated
}

/** 와이어 서수 범위(1~COMMAND_ORDINAL_MAX) 안인지 — 0·음수·±Infinity는 밖이다. */
export function isOrdinalInRange(ordinal: number): boolean {
  return Number.isInteger(ordinal) && ordinal >= 1 && ordinal <= COMMAND_ORDINAL_MAX
}

/** 서수 1은 생략 시 기본값과 같으므로 싣지 않는다. */
export function isDefaultOrdinal(ordinal: number): boolean {
  return ordinal === 1
}

/** 전체 지목어 — 잘린 첫 인자가 정확히 이 글자면 `모두`다. */
export const ALL_WORD = '모두'

/** 이름 지목 형태 — 서수 1은 생략한다. */
export type NameForm = { target: string; ordinal?: number }

/** 이미 자른 이름과 서수로 이름 지목을 만든다. 서수가 범위 밖이면 null. */
export function toNameForm(name: string, ordinal: number): NameForm | null {
  if (!isOrdinalInRange(ordinal)) return null
  return isDefaultOrdinal(ordinal) ? { target: name } : { target: name, ordinal }
}

/**
 * 인자 하나를 잘라 이름 지목으로 만든다. 서수가 범위 밖이면 null. 컨테이너 지목·주문 대상처럼 키 이름만 다른
 * 지목 형태가 이 결과를 옮겨 싣는다.
 */
export function toArgNameForm(arg: ParsedArg): NameForm | null {
  return toNameForm(truncateTarget(arg.word), arg.ordinal)
}
