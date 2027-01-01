// 이전 명령에서 버튼으로 둘 후보를 고른다. 암호를 적은 글이 화면과 저장소에 남지 않게, 명령으로 풀리는 글만 준다.
import type { AliasEntry } from 'shared/protocol'

import { expandAlias } from './expandAlias.js'
import { isAdminRun } from './interpretAdminCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { isRoomSay } from './roomSay.js'

/** 한 캐릭터가 둘 수 있는 버튼의 수. */
export const FAVORITES_MAX = 5
const CANDIDATES_MAX = 10
/** 코드 포인트로 센다. */
const TEXT_MAX = 80
/** `암호`와, 같은 동사로 풀리는 줄임 `암`. `암살자` 같은 다른 말은 아니다. */
const PASSWORD_WORD = /암호|(?:^|\s)암(?![가-힣])/u

interface FavoriteCandidatesInput {
  /** 오래된 것부터. */
  readonly history: readonly string[]
  readonly aliases: readonly AliasEntry[]
  /** 이미 넣은 명령. */
  readonly favorites: readonly string[]
}

/** 앞뒤 공백을 뗀 글. 비었거나 너무 길어 버튼으로 둘 수 없으면 null이다. */
export function favoriteText(value: string): string | null {
  const text = value.trim()
  return text === '' || [...text].length > TEXT_MAX ? null : text
}

/** 추천 줄에서 버튼을 가르는 값. 종류로 시작해 다른 버튼의 키와 겹치지 않는다. */
export const favoriteKeyOf = (text: string): string => JSON.stringify(['favorite', text])

/** 붙여 넣은 글은 자모로 풀려 있을 수 있어 모아서 본다. */
const mentionsPassword = (line: string): boolean => PASSWORD_WORD.test(line.normalize('NFC'))

/**
 * `암호 북`이나 `암호 비밀!`은 다른 명령으로 풀리므로, `암호`가 든 줄은 풀지 않고 뺀다.
 * 관리 명령은 권한이 없는 사람에게 명령이 있다는 것이 드러나지 않게 뺀다.
 */
function isSafeCommand(line: string): boolean {
  if (mentionsPassword(line)) return false
  const result = interpretCommandLine(line)
  return result.kind === 'command' && !isAdminRun(result)
}

function isFavorable(text: string, aliases: readonly AliasEntry[]): boolean {
  // 인자를 버리는 줄임말이면 친 암호가 펼친 조각에 나타나지 않는다.
  if (mentionsPassword(text)) return false
  const segments = expandAlias(aliases, text)
  // 친 글만 보면 본문이 `$* 암호`인 줄임말로 친 암호가 나온다.
  if (segments !== null) return segments.length > 0 && segments.every(isSafeCommand)
  return isSafeCommand(text) && !isRoomSay(text, aliases)
}

/** 고를 수 있는 글을 앞뒤 공백을 떼어 최근 것부터 준다. */
export function favoriteCandidates({
  history,
  aliases,
  favorites,
}: FavoriteCandidatesInput): readonly string[] {
  const seen = new Set(favorites.map((text) => text.trim()))
  const found: string[] = []
  for (const entry of [...history].reverse()) {
    if (found.length === CANDIDATES_MAX) break
    const text = favoriteText(entry)
    if (text === null || seen.has(text)) continue
    seen.add(text)
    if (isFavorable(text, aliases)) found.push(text)
  }
  return found
}
