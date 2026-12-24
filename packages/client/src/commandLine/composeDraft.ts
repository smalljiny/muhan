// 글쓰기 칸의 글 규칙(web-client-compose-box 스펙 §3.2~§3.4). 상태도 화면도 모르는 순수 함수다.
// 줄 수 표시와 송신이 모두 draftLines의 결과를 써서 보인 줄 수와 보낸 줄 수가 같다.
import {
  BOARD_LINE_MAX_BYTES,
  BOARD_MAX_LINES,
  BOARD_TITLE_MAX_BYTES,
  MAIL_LINE_MAX_BYTES,
  MAIL_MAX_LINES,
  legacyByteWidth,
  normalizeChatText,
  stripForbiddenChatChars,
} from 'shared/protocol'

export type DraftKind = 'mail' | 'board'

/** 보낼 글. lines는 draftLines의 결과이고, title은 제목 칸의 글 그대로다. */
export type Draft =
  | { readonly kind: 'mail'; readonly lines: readonly string[] }
  | { readonly kind: 'board'; readonly title: string; readonly lines: readonly string[] }

/** 줄바꿈으로 끝낸 결과. send의 text는 마침표 줄을 뺀 글이다. */
export type DraftFinish =
  { readonly kind: 'send'; readonly text: string } | { readonly kind: 'cancel' }

interface DraftLimits {
  readonly lineMaxBytes: number
  readonly maxLines: number
}

export const DRAFT_LIMITS: Readonly<Record<DraftKind, DraftLimits>> = {
  mail: { lineMaxBytes: MAIL_LINE_MAX_BYTES, maxLines: MAIL_MAX_LINES },
  board: { lineMaxBytes: BOARD_LINE_MAX_BYTES, maxLines: BOARD_MAX_LINES },
}

// 오래된 브라우저에는 Intl.Segmenter가 없다. 그때는 코드 포인트로 나눈다.
const graphemeSegmenter =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('ko', { granularity: 'grapheme' })
    : null

/** 가르지 않을 단위로 나눈다. 묶음 하나가 상한보다 길 때만 그 묶음을 코드 포인트로 가른다. */
function splitUnits(line: string, maxBytes: number): string[] {
  if (graphemeSegmenter === null) return Array.from(line)
  return Array.from(graphemeSegmenter.segment(line), ({ segment }) => segment).flatMap((cluster) =>
    legacyByteWidth(cluster) > maxBytes ? Array.from(cluster) : [cluster],
  )
}

function wrapLine(line: string, maxBytes: number): string[] {
  if (legacyByteWidth(line) <= maxBytes) return [line]
  const wrapped: string[] = []
  let current = ''
  let used = 0
  for (const unit of splitUnits(line, maxBytes)) {
    const width = legacyByteWidth(unit)
    if (used + width > maxBytes) {
      wrapped.push(current)
      current = ''
      used = 0
    }
    current += unit
    used += width
  }
  return [...wrapped, current]
}

/** 칸의 글을 와이어의 줄로 바꾼다. 긴 줄은 자르지 않고 다음 줄로 나누며, 끝의 빈 줄만 뺀다. */
export function draftLines(kind: DraftKind, text: string): string[] {
  const { lineMaxBytes } = DRAFT_LIMITS[kind]
  const lines = text
    .split(/\r\n|\r|\n/)
    .flatMap((line) => wrapLine(stripForbiddenChatChars(line), lineMaxBytes))
  const lastFilled = lines.reduce((last, line, index) => (line === '' ? last : index), -1)
  return lines.slice(0, lastFilled + 1)
}

/** 보낼 제목. 금지 문자만 지우고 앞뒤 공백은 남긴다. */
export function draftTitle(title: string): string {
  return stripForbiddenChatChars(title)
}

// 공백과 보이지 않는 문자뿐이면 빈 글이다. 채팅 본문과 같은 판정을 쓴다.
function isBlank(text: string): boolean {
  return normalizeChatText(text) === ''
}

function titleProblem(title: string): string | null {
  if (legacyByteWidth(title) > BOARD_TITLE_MAX_BYTES) {
    return `제목은 한글로 ${BOARD_TITLE_MAX_BYTES / 2}자까지 쓸 수 있습니다.`
  }
  return isBlank(title) ? '제목을 써야 합니다.' : null
}

/** 보낼 수 없는 까닭. 여럿이면 스펙 §3.3 표의 위의 것이고, 보낼 수 있으면 null이다. */
export function draftProblem(draft: Draft): string | null {
  const { maxLines } = DRAFT_LIMITS[draft.kind]
  if (draft.lines.length > maxLines) return `${maxLines}줄까지 쓸 수 있습니다.`
  const problem = draft.kind === 'board' ? titleProblem(draftTitle(draft.title)) : null
  if (problem !== null) return problem
  return draft.lines.every(isBlank) ? '내용을 써야 합니다.' : null
}

/**
 * 글이 before에서 after로 바뀐 것이 끝내는 Enter인지 가린다. 아니면 null이다.
 *
 * 글의 끝에 줄바꿈 하나만 더해졌고 그 앞 줄이 `.` 하나면 보내고, 게시글에서 `!!` 하나면 그만둔다.
 */
export function finishByNewline(
  kind: DraftKind,
  before: string,
  after: string,
): DraftFinish | null {
  if (after !== `${before}\n`) return null
  const lastLineStart = before.lastIndexOf('\n') + 1
  const lastLine = before.slice(lastLineStart)
  if (lastLine === '.') {
    return { kind: 'send', text: before.slice(0, Math.max(0, lastLineStart - 1)) }
  }
  return kind === 'board' && lastLine === '!!' ? { kind: 'cancel' } : null
}
