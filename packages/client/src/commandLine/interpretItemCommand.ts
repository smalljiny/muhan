// 오라클 get(command2.c:694-)·drop(command2.c:1260-)의 인자 해석을 순수 함수로 옮긴다(스펙 §3.3).
// 동사 종류가 아니라 인자 수로 가른다 — 1인자는 바닥 줍기·버리기, 2인자 이상은 꺼내기·넣기이고 셋째 이후
// 인자는 버린다(D10). 와이어가 받지 못하는 서수·금액은 보내지 않고 원본 실패 문구로 거부한다(D6).

import { COMMAND_ORDINAL_MAX, COMMAND_TARGET_MAX, type ClientCommand } from 'shared/protocol'
import type { ParsedArg, ParsedCommandLine } from './tokenizeCommandLine.js'
import type { CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 거부의 원본 문구(스펙 §3.1·§3.3). */
export const ITEM_LOCAL_REJECT = {
  getNothing: '뭘 주우시게요?',
  dropNothing: '무엇을 버리실려구요?',
  moneyNotPositive: '돈의 단위는 음수가 될수 없습니다.',
  moneyTooMuch: '당신은 그만큼의 돈을 가지고 있지 않습니다.',
  getItemMissing: '그런건 여기 없어요.',
  carriedItemMissing: '당신은 그런것을 갖고 있지 않습니다.',
  takeContainerMissing: '그런것은 보이지 않습니다.',
  takeItemMissing: '그 안에 그런것은 없어요.',
  putContainerMissing: '그런 물건은 없습니다.',
} as const

const ALL_WORD = '모두'
const ALL_PREFIX = '모든'
const MONEY_SUFFIX = '냥'
/** atol이 읽는 앞부분 — 앞 공백류(C isspace)를 건너뛴 뒤 부호 하나와 ASCII 숫자. */
const ATOL_PREFIX = /^[ \t\n\v\f\r]*([+-]?[0-9]+)/

type NameForm = { target: string; ordinal?: number }
type AllForm = { all: true; target?: string }
type ItemForm = NameForm | AllForm
type ContainerForm = { containerTarget: string; containerOrdinal?: number }

/** 두 인자 명령의 어순과 실패 문구 — 꺼내기는 컨테이너가 앞, 넣기는 물건이 앞이다. */
type ContainerCommandSpec = {
  type: 'item:take' | 'item:put'
  item: ParsedArg
  container: ParsedArg
  containerMissing: string
  itemMissing: string
}

/** 인자를 와이어 접두 상한(UTF-16 길이 32) 안으로 자른다. 서로게이트 쌍 글자는 쪼개지 않는다. */
function truncateTarget(word: string): string {
  let truncated = ''
  for (const ch of word) {
    if (truncated.length + ch.length > COMMAND_TARGET_MAX) break
    truncated += ch
  }
  return truncated
}

function reject(message: string): CommandLineInterpretation {
  return { kind: 'reject', message }
}

function command(cmd: ClientCommand): CommandLineInterpretation {
  return { kind: 'command', command: cmd }
}

/** 와이어 서수 범위(1~COMMAND_ORDINAL_MAX) 안인지 — 0·음수·±Infinity는 밖이다. */
function isOrdinalInRange(ordinal: number): boolean {
  return Number.isInteger(ordinal) && ordinal >= 1 && ordinal <= COMMAND_ORDINAL_MAX
}

/** 서수 1은 생략 시 기본값과 같으므로 싣지 않는다. */
function isDefaultOrdinal(ordinal: number): boolean {
  return ordinal === 1
}

/** `모두`·`모든[X]` 판정. `모든`·`모든모두`는 필터 없는 전체다(오라클 926·1057, EQUAL 빈 접두). */
function toAllForm(word: string): AllForm | null {
  if (word === ALL_WORD) return { all: true }
  if (!word.startsWith(ALL_PREFIX)) return null
  const filter = word.slice(ALL_PREFIX.length)
  return filter === '' || filter === ALL_WORD ? { all: true } : { all: true, target: filter }
}

/** 물건 지목 — `모두`·`모든X`면 서수를 버리고 all, 아니면 이름 + 서수. 서수가 범위 밖이면 null. */
function toItemForm(arg: ParsedArg): ItemForm | null {
  const word = truncateTarget(arg.word)
  const allForm = toAllForm(word)
  if (allForm) return allForm
  if (!isOrdinalInRange(arg.ordinal)) return null
  return isDefaultOrdinal(arg.ordinal) ? { target: word } : { target: word, ordinal: arg.ordinal }
}

/** 컨테이너 지목 — 서수는 버리지 않고 범위 밖이면 null(컨테이너 문구로 거부된다). */
function toContainerForm(arg: ParsedArg): ContainerForm | null {
  if (!isOrdinalInRange(arg.ordinal)) return null
  const containerTarget = truncateTarget(arg.word)
  return isDefaultOrdinal(arg.ordinal)
    ? { containerTarget }
    : { containerTarget, containerOrdinal: arg.ordinal }
}

/** 1인자 drop의 `냥` 판정 — 글자 수 2 이상이고 냥으로 끝난다(원본 len > 2 바이트). */
function isMoneyWord(word: string): boolean {
  return Array.from(word).length >= 2 && word.endsWith(MONEY_SUFFIX)
}

/** drop_money(1444-1483) — atol 금액이 1 미만이면 음수 문구, 안전 정수 초과면 "그만큼의 돈" 문구. */
function interpretDropMoney(word: string): CommandLineInterpretation {
  const digits = ATOL_PREFIX.exec(word)?.[1]
  const amount = digits === undefined ? 0 : Number(digits)
  if (amount < 1) return reject(ITEM_LOCAL_REJECT.moneyNotPositive)
  if (amount > Number.MAX_SAFE_INTEGER) return reject(ITEM_LOCAL_REJECT.moneyTooMuch)
  return command({ type: 'item:dropGold', amount })
}

/** 꺼내기·넣기 — 오라클처럼 컨테이너를 먼저 보고, 그다음 물건을 본다. */
function interpretContainerCommand(spec: ContainerCommandSpec): CommandLineInterpretation {
  const container = toContainerForm(spec.container)
  if (!container) return reject(spec.containerMissing)
  const item = toItemForm(spec.item)
  if (!item) return reject(spec.itemMissing)
  return command({ type: spec.type, ...item, ...container })
}

function interpretGet(args: readonly ParsedArg[]): CommandLineInterpretation {
  const [first, second] = args
  if (!first) return reject(ITEM_LOCAL_REJECT.getNothing)
  if (!second) {
    const item = toItemForm(first)
    return item ? command({ type: 'item:get', ...item }) : reject(ITEM_LOCAL_REJECT.getItemMissing)
  }
  return interpretContainerCommand({
    type: 'item:take',
    item: second,
    container: first,
    containerMissing: ITEM_LOCAL_REJECT.takeContainerMissing,
    itemMissing: ITEM_LOCAL_REJECT.takeItemMissing,
  })
}

function interpretDrop(args: readonly ParsedArg[]): CommandLineInterpretation {
  const [first, second] = args
  if (!first) return reject(ITEM_LOCAL_REJECT.dropNothing)
  if (!second) {
    // 냥 판정은 모두보다 먼저이고, 냥 인자에 붙은 서수는 보지 않는다(오라클 1282-1294).
    const word = truncateTarget(first.word)
    if (isMoneyWord(word)) return interpretDropMoney(word)
    const item = toItemForm(first)
    return item
      ? command({ type: 'item:drop', ...item })
      : reject(ITEM_LOCAL_REJECT.carriedItemMissing)
  }
  return interpretContainerCommand({
    type: 'item:put',
    item: first,
    container: second,
    containerMissing: ITEM_LOCAL_REJECT.putContainerMissing,
    itemMissing: ITEM_LOCAL_REJECT.carriedItemMissing,
  })
}

/** get·drop 동사의 인자를 와이어 명령 또는 원본 거부 문구로 푼다. 동사 값(verbValue)은 쓰지 않는다. */
export function interpretItemCommand(
  handler: 'get' | 'drop',
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  return handler === 'get' ? interpretGet(parsed.args) : interpretDrop(parsed.args)
}
