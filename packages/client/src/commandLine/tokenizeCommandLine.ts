// 명령 입력 줄 토크나이저 — 오라클 lowercize(misc.c:57-68)와 parse(command1.c:505-580)를 순수 함수로 옮긴다.
// 마지막 단어가 동사, 앞 단어가 인자다. 숫자 조각은 직전 항목(동사 포함)의 서수가 된다.
// 원본의 20바이트 절단은 하지 않는다(절단은 상위 해석 단계가 한다). 원본은 조각을 24바이트로 자른 뒤
// 숫자를 판정하므로 숫자 24자 이상으로 시작하는 조각을 서수로 보지만, 여기서는 조각 전체로 판정한다.

/** 인자 한 개 — 단어와 그 서수(숫자가 안 붙었으면 1). */
export type ParsedArg = { word: string; ordinal: number }

/** parse 결과 — verbValue는 원본 val[0](동사 바로 뒤 숫자, 없으면 1). */
export type ParsedCommandLine = { verb: string; args: ParsedArg[]; verbValue: number }

/** 원본 mtype.h:51의 COMMANDMAX — 서수 슬롯 수가 여기 닿으면 토큰화를 멈춘다. */
export const COMMAND_MAX = 7

/** COMMANDMAX에 닿았을 때 남기는 항목 수(원본 num = 5: 동사 + 인자 4개). */
const CUTOFF_ITEM_COUNT = 5

/** 말하기 줄의 동사 — 원본 parse가 말하기 줄에 붙이는 동사(say 항목으로 풀린다). */
export const SPEECH_VERB = '말'
const SPEECH_ENDINGS: ReadonlySet<string> = new Set([' ', '.', '!', '?'])
const NUMERIC_PIECE = /^-?[0-9]*$/

/** 슬롯 하나 — ordinal이 undefined면 아직 서수가 안 붙은 항목이다. */
type Slot = { readonly word: string; readonly ordinal: number | undefined }

/** 원본 parse의 n·m 상태. slots.length가 n, filled가 m(값이 확정된 슬롯 수)이다. */
type SlotState = {
  readonly slots: readonly Slot[]
  readonly filled: number
  readonly stopped: boolean
}

/** ASCII A-Z만 소문자로 바꾼다(원본 lowercize, flag 0). */
function lowercizeAscii(line: string): string {
  return line.replace(/[A-Z]/g, (ch) => ch.toLowerCase())
}

/** 끝 글자가 공백·마침표·느낌표·물음표면 말하기다(원본 517-519). */
export function isSpeech(line: string): boolean {
  return line.length > 0 && SPEECH_ENDINGS.has(line[line.length - 1] ?? '')
}

/** 마지막 공백 기준으로 앞부분과 동사로 나눈다. 공백이 없으면 줄 전체가 동사다(원본 522-527). */
function splitVerb(line: string): { head: string; verb: string } {
  const lastSpace = line.lastIndexOf(' ')
  return { head: lastSpace < 0 ? '' : line.slice(0, lastSpace), verb: line.slice(lastSpace + 1) }
}

/** 숫자 조각을 서수 값으로 — atol처럼 `-` 단독·빈 숫자는 0, 안전 정수 밖은 ±Infinity. */
function toOrdinal(piece: string): number {
  const digits = piece.startsWith('-') ? piece.slice(1) : piece
  const sign = piece.startsWith('-') ? -1 : 1
  const value = digits === '' ? 0 : Number(digits)
  return Number.isSafeInteger(value) ? (value === 0 ? 0 : sign * value) : sign * Infinity
}

/** 조각 하나를 원본 555-567 규칙으로 슬롯에 넣는다. 직전 항목에 서수가 없고 숫자면 그 서수, 아니면 새 인자. */
function assignPiece({ slots, filled }: SlotState, piece: string): SlotState {
  const appended = [...slots, { word: piece, ordinal: undefined }]
  // n == m: 모든 항목에 값이 있으면 숫자여도 새 인자가 된다(원본 555-558).
  if (slots.length === filled) return { slots: appended, filled, stopped: false }
  if (!NUMERIC_PIECE.test(piece)) return { slots: appended, filled: filled + 1, stopped: false }
  const ordinal = toOrdinal(piece)
  const withOrdinal = slots.map((slot, i) => (i === filled ? { ...slot, ordinal } : slot))
  return { slots: withOrdinal, filled: filled + 1, stopped: false }
}

/** 조각을 넣고, 서수 슬롯이 COMMANDMAX에 닿으면 동사 + 인자 4개만 남기고 멈춘다(원본 570-573). */
function placePiece(state: SlotState, piece: string): SlotState {
  if (state.stopped) return state
  const next = assignPiece(state, piece)
  if (next.filled < COMMAND_MAX) return next
  return { ...next, slots: next.slots.slice(0, CUTOFF_ITEM_COUNT), stopped: true }
}

/** 줄 한 개를 동사·인자·동사 값으로 토큰화한다. */
export function tokenizeCommandLine(line: string): ParsedCommandLine {
  const lowered = lowercizeAscii(line)
  if (lowered === '') return { verb: '', args: [], verbValue: 0 }
  if (isSpeech(lowered)) {
    return { verb: SPEECH_VERB, args: [{ word: lowered, ordinal: 1 }], verbValue: 1 }
  }
  const { head, verb } = splitVerb(lowered)
  const pieces = head.split(/[ #]/).filter((piece) => piece !== '')
  const initial: SlotState = {
    slots: [{ word: verb, ordinal: undefined }],
    filled: 0,
    stopped: false,
  }
  const [verbSlot, ...argSlots] = pieces.reduce(placePiece, initial).slots
  return {
    verb,
    args: argSlots.map((slot) => ({ word: slot.word, ordinal: slot.ordinal ?? 1 })),
    verbValue: verbSlot?.ordinal ?? 1,
  }
}
