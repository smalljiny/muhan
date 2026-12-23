// 이전 명령의 순수 상태(web-client-command-log 스펙 §3.4). 기억한 목록은 App이, 입력줄의 글과 자리는 InputArea가 든다.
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

/** 하나 이전 명령. 쓰던 글이 있으면 기억해 둔다. */
export function recallOlder(line: InputLine, entries: readonly string[]): InputLine {
  const index = (line.recalled?.index ?? entries.length) - 1
  const text = entries[index]
  if (text === undefined) return line
  return { text, recalled: { index, draft: line.recalled?.draft ?? line } }
}

/** 하나 다음 명령. 가장 최근 명령 다음은 쓰던 줄이다. 받은 객체 그대로 돌려줘 이름 버튼이 채운 줄인지 가릴 수 있다. */
export function recallNewer(line: InputLine, entries: readonly string[]): InputLine {
  if (line.recalled === null) return line
  const { index, draft } = line.recalled
  const text = entries[index + 1]
  if (text === undefined) return draft
  return { text, recalled: { index: index + 1, draft } }
}
