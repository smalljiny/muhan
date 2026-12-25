// 이전 명령의 순수 상태(web-client-command-log 스펙 §3.4, web-client-history-prefix 스펙 §3.1).
// 기억한 목록은 App이, 입력줄의 글과 자리는 InputArea가 든다.
// 더 갈 곳이 없으면 받은 줄을 그대로 돌려줘, 호출자가 키를 처리했는지 참조로 가린다.
import { appendBounded } from '../transport/appendBounded'

export const COMMAND_HISTORY_LIMIT = 100

export interface InputLine {
  readonly text: string
  /** 불러온 명령의 자리와 그 전에 쓰던 줄. 새로 쓰는 글이면 null이다. */
  readonly recalled: { readonly index: number; readonly draft: InputLine } | null
}

export function typedLine(text: string): InputLine {
  return { text, recalled: null }
}

/** 바로 앞과 같은 글은 넣지 않고, 상한을 넘으면 오래된 것부터 뺀다. */
export function rememberCommand(entries: readonly string[], text: string): readonly string[] {
  if (entries.at(-1) === text) return entries
  return appendBounded(entries, text, COMMAND_HISTORY_LIMIT)
}

/** 불러오기 전에 쓰던 줄. */
function draftOf(line: InputLine): InputLine {
  return line.recalled?.draft ?? line
}

/**
 * 부를 명령인지. 쓰던 글이 공백뿐이면 모두 부르고, 아니면 그 글로 시작하는 것만 부른다.
 * 지금 보이는 글과 같으면 키가 듣지 않는 것처럼 보여 건너뛴다. 쓰던 글과 같은 것도 돌아올 때 그렇게 보여 건너뛴다.
 */
function isRecallable(line: InputLine, entry: string): boolean {
  const prefix = draftOf(line).text
  if (prefix.trim() === '') return true
  return entry.startsWith(prefix) && entry !== prefix && entry !== line.text
}

/** 하나 이전 명령. 쓰던 글이 있으면 기억해 둔다. */
export function recallOlder(line: InputLine, entries: readonly string[]): InputLine {
  const before = line.recalled?.index ?? entries.length
  const matches = entries.slice(0, before).map((entry) => isRecallable(line, entry))
  const index = matches.lastIndexOf(true)
  const text = entries[index]
  if (text === undefined) return line
  return { text, recalled: { index, draft: draftOf(line) } }
}

/** 하나 다음 명령. 더 없으면 쓰던 줄이다. 받은 객체 그대로 돌려줘 이름 버튼이 채운 줄인지 가릴 수 있다. */
export function recallNewer(line: InputLine, entries: readonly string[]): InputLine {
  if (line.recalled === null) return line
  const { index: after, draft } = line.recalled
  const index = entries.findIndex((entry, at) => at > after && isRecallable(line, entry))
  const text = entries[index]
  if (text === undefined) return draft
  return { text, recalled: { index, draft } }
}
