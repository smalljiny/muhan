import { foldAscii } from '../info/whoList.js'

/**
 * chat/ignoreList — 듣기거부 목록 순수 함수(command9.c:597-634, 스펙 §3.5).
 *
 * 목록은 접속 단위 상태(`ChatSessionState.ignored`, D9)에 있고 최근 추가가 앞이다. 포함 검사·삭제는 ASCII
 * 대소문자를 무시한다(`find_who`와 같은 `foldAscii`). 목록 문자열은 클라이언트가 그린다(`chat:ignoreList.names`).
 */

/** 토글 결과 — 새 목록, 바뀐 이름(삭제면 목록에 있던 표기), 바뀐 방향. */
export interface IgnoreToggle {
  readonly list: readonly string[]
  readonly name: string
  readonly change: 'added' | 'removed'
}

/** 이름이 목록에 있는지(대소문자 무시). */
export function isIgnored(list: readonly string[], name: string): boolean {
  const wanted = foldAscii(name)
  return list.some((entry) => foldAscii(entry) === wanted)
}

/** 목록에 있으면 빼고, 없으면 앞에 붙인다. 입력 배열은 바꾸지 않는다. */
export function toggleIgnored(list: readonly string[], name: string): IgnoreToggle {
  const wanted = foldAscii(name)
  const index = list.findIndex((entry) => foldAscii(entry) === wanted)
  if (index === -1) return { list: [name, ...list], name, change: 'added' }
  return {
    list: list.filter((_, i) => i !== index),
    name: list[index] ?? name,
    change: 'removed',
  }
}
