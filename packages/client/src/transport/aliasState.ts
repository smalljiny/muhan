// 줄임말 표 상태 전이 — alias:table은 표 전체를 싣는 스냅샷이라 entries를 새 배열로 통째로 옮긴다(command-aliases D3).
import type { AliasEntry, ServerEvent } from 'shared/protocol'

type AliasTableEvent = Extract<ServerEvent, { type: 'alias:table' }>

/** alias:table의 entries와 같은 값의 새 배열 — 스냅샷이 이벤트 객체와 배열을 공유하지 않게 한다. */
export function aliasesFromTable(event: AliasTableEvent): readonly AliasEntry[] {
  return [...event.entries]
}
