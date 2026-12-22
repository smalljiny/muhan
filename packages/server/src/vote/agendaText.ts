import { VOTE_QUESTION_MAX, VOTE_QUESTION_TEXT_MAX } from 'shared'

/**
 * 안건 텍스트 해석 — 원본 `ISSUE` 파일 형식(vote-booth-ballot 스펙 §3.4).
 *
 * 첫 줄이 `<문항 수> [직업 이름]`(`command11.c:225` `sscanf("%d %s")`)이고 둘째 줄부터 한 줄이
 * 한 문항이다(`:266-287`). 원본이 조용히 오동작하던 입력은 오류나 경고로 알린다(D13).
 */
export type AgendaTextResult =
  | {
      readonly ok: true
      readonly questions: readonly string[]
      readonly warnings: readonly string[]
    }
  | { readonly ok: false; readonly error: string }

/** 운영자에게 보이는 오류·경고 문구 — 모두 포트 문구다. */
const AGENDA_TEXT_ERROR = {
  noCount: '첫 줄에 문항 수가 없습니다',
  countTooSmall: '문항 수는 1 이상이어야 합니다',
  noQuestions: '문항이 없습니다',
  blank: (no: number) => `${String(no)}번 문항이 비었습니다`,
  tooLong: (no: number) => `${String(no)}번 문항이 ${String(VOTE_QUESTION_TEXT_MAX)}자를 넘습니다`,
  controlChar: (no: number) => `${String(no)}번 문항에 제어 문자가 있습니다`,
} as const

const AGENDA_TEXT_WARNING = {
  classIgnored: '직업 제한은 원본에서도 쓰이지 않아 무시합니다',
  capped: `${String(VOTE_QUESTION_MAX)}문항까지만 씁니다`,
  linesShort: (lines: number) =>
    `문항 줄이 ${String(lines)}개뿐이라 ${String(lines)}문항으로 줄입니다`,
  linesLeft: (left: number) => `뒤의 ${String(left)}줄은 쓰지 않습니다`,
} as const

/** 머리 줄 — 문항 수와 그 뒤 나머지. `\s`가 BOM(U+FEFF)도 넘긴다. `s`는 줄 안의 `\r`·U+2028도 나머지로 받는다. */
const HEAD_PATTERN = /^\s*([+-]?\d+)(.*)$/s

const TAB = 0x09
const FIRST_PRINTABLE = 0x20
const DELETE = 0x7f

function isBlank(line: string): boolean {
  return line.trim() === ''
}

/** 탭을 뺀 U+0000-U+001F·U+007F가 있는가. */
function hasControlChar(line: string): boolean {
  return Array.from(line).some((char) => {
    const code = char.charCodeAt(0)
    return (code < FIRST_PRINTABLE && code !== TAB) || code === DELETE
  })
}

function questionError(question: string, no: number): string | null {
  if (isBlank(question)) return AGENDA_TEXT_ERROR.blank(no)
  if (question.length > VOTE_QUESTION_TEXT_MAX) return AGENDA_TEXT_ERROR.tooLong(no)
  if (hasControlChar(question)) return AGENDA_TEXT_ERROR.controlChar(no)
  return null
}

function collectWarnings(
  headRest: string,
  count: number,
  cap: number,
  lineCount: number,
): string[] {
  return [
    ...(isBlank(headRest) ? [] : [AGENDA_TEXT_WARNING.classIgnored]),
    ...(count > VOTE_QUESTION_MAX ? [AGENDA_TEXT_WARNING.capped] : []),
    // 줄이 모자라 실제로 줄어들 때만 — 79개 이상이면 위 경고가 맞는 설명이다.
    ...(lineCount < cap ? [AGENDA_TEXT_WARNING.linesShort(lineCount)] : []),
    ...(lineCount > count ? [AGENDA_TEXT_WARNING.linesLeft(lineCount - cap)] : []),
  ]
}

/** 안건 텍스트를 문항 목록으로 바꾼다. 던지지 않는다. 문항 앞뒤 공백은 보존한다. */
export function parseAgendaText(text: string): AgendaTextResult {
  const [head = '', ...rest] = text.split('\n').map((line) => line.replace(/\r$/, ''))
  const match = HEAD_PATTERN.exec(head)
  if (match === null) return { ok: false, error: AGENDA_TEXT_ERROR.noCount }

  const [, countText = '', headRest = ''] = match
  const count = Number(countText)
  if (count <= 0) return { ok: false, error: AGENDA_TEXT_ERROR.countTooSmall }

  // 파일 끝의 빈 줄들은 버린다.
  const lastFilled = rest.reduce((last, line, index) => (isBlank(line) ? last : index), -1)
  const lines = rest.slice(0, lastFilled + 1)
  // 문항 수 상한은 원본 `MIN(79,number)`(`command11.c:242`).
  const cap = Math.min(count, VOTE_QUESTION_MAX)
  const questions = lines.slice(0, cap)
  if (questions.length === 0) return { ok: false, error: AGENDA_TEXT_ERROR.noQuestions }

  for (const [index, question] of questions.entries()) {
    const error = questionError(question, index + 1)
    if (error !== null) return { ok: false, error }
  }
  return { ok: true, questions, warnings: collectWarnings(headRest, count, cap, lines.length) }
}
