// 입력줄의 글을 지금 보내면 방 말하기가 되는지 가린다. 보낼 때와 같은 함수로 풀어 결과가 어긋나지 않게 한다.
import type { AliasEntry } from 'shared/protocol'

import { expandAlias } from './expandAlias.js'
import { interpretCommandLine } from './interpretCommandLine.js'

/** 방 말하기로 나가는 줄이면 참. 줄임말이 펼치는 줄은 조각마다 결과가 달라 거짓이다. */
export function isRoomSay(line: string, aliases: readonly AliasEntry[]): boolean {
  if (expandAlias(aliases, line) !== null) return false
  const result = interpretCommandLine(line)
  if (result.kind !== 'command') return false
  const { command } = result
  return command.type === 'chat:message' && command.channel === 'say'
}
