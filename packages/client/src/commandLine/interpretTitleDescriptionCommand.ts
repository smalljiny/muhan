// 오라클 set_title(alias.c:322-351)·clear_title(alias.c:353-370)·description(command12.c:463-498)의 입력란
// 해석(title-description-commands 스펙 §3.6). 원본은 인자가 아니라 원문 줄(fullstr)에서 마지막 공백 앞을
// 값으로 쓰므로 여기서도 원문 줄을 받는다 — 대소문자와 앞·안쪽·끝 공백이 그대로 남는다.
// 길이는 원본처럼 금지 문자를 지우기 전 폭으로 잰다. 지우면 폭이 줄기만 하므로 와이어 상한을 넘지 않는다.

import {
  DESCRIPTION_LINE_MAX_BYTES,
  legacyByteWidth,
  stripForbiddenNameChars,
  TITLE_DESCRIPTION_TEXT,
  TITLE_MAX_BYTES,
} from 'shared/protocol'

import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 원문 줄을 받는 세 동사의 오라클 함수 이름. */
export type TitleDescriptionHandler = 'set_title' | 'clear_title' | 'description'

/** 동사 해석이 고른 함수 이름이 이 모듈의 것인지. */
export function isTitleDescriptionHandler(name: string | null): name is TitleDescriptionHandler {
  return name === 'set_title' || name === 'clear_title' || name === 'description'
}

/** 원문 줄의 마지막 `' '` 앞부분(원본 cut_command) — 토크나이저의 동사 분리 기준과 같아야 한다. 공백이 없으면 `''`다. */
function rawHeadOf(line: string): string {
  const lastSpace = line.lastIndexOf(' ')
  return lastSpace < 0 ? '' : line.slice(0, lastSpace)
}

/** 이름 금지 문자를 지운 값. 공백만 남으면 빈 문자열이다 — 와이어가 받지 않는 값이다. */
function visibleTextOf(head: string): string {
  const text = stripForbiddenNameChars(head)
  return text.trim() === '' ? '' : text
}

/** 칭호 — 인자가 없거나 보이는 글자가 없으면 보기, 폭 78을 넘으면 거부, 그 밖은 원문 그대로 설정한다. */
function interpretTitle(parsed: ParsedCommandLine, line: string): CommandLineInterpretation {
  if (parsed.args.length === 0) return command({ type: 'character:showTitle' })
  const head = rawHeadOf(line)
  if (legacyByteWidth(head) > TITLE_MAX_BYTES) return reject(TITLE_DESCRIPTION_TEXT.titleTooLong)
  const title = visibleTextOf(head)
  return command(
    title === '' ? { type: 'character:showTitle' } : { type: 'character:setTitle', title },
  )
}

/** 묘사 — 동사만이면 지우기, 동사를 포함한 줄이 폭 31을 넘으면 거부, 그 밖은 원문 몸통을 보낸다. */
function interpretDescription(line: string): CommandLineInterpretation {
  if (line.includes(' ') && legacyByteWidth(line) > DESCRIPTION_LINE_MAX_BYTES)
    return reject(TITLE_DESCRIPTION_TEXT.descriptionTooLong)
  return command({
    type: 'character:setDescription',
    description: visibleTextOf(rawHeadOf(line)),
  })
}

/** 세 동사의 줄 하나를 토크나이저 결과와 원문 줄로 해석한다. 칭호삭제는 인자를 읽지 않는다. 던지지 않는다. */
export function interpretTitleDescription(
  handler: TitleDescriptionHandler,
  parsed: ParsedCommandLine,
  line: string,
): CommandLineInterpretation {
  switch (handler) {
    case 'set_title':
      return interpretTitle(parsed, line)
    case 'clear_title':
      return command({ type: 'character:clearTitle' })
    case 'description':
      return interpretDescription(line)
  }
}
