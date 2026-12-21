// 오라클 search(command5.c:549-641)·track(command4.c:881-930)의 입력란 해석(search-track-skills 스펙 §3.8).
// 원본은 cmnd 인자를 읽지 않으므로 인자는 버리고 인자 없는 world:search·world:track으로 보낸다.
// 직업·실명·대기는 서버가 판정하므로 로컬 거부는 없다.

import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, type CommandLineInterpretation } from './types.js'

export type SearchTrackHandler = 'search' | 'track'

/** 검색·찾아(search)·추적(track) 동사를 인자와 무관하게 해당 와이어 명령으로 푼다. */
export function interpretSearchTrackCommand(
  handler: SearchTrackHandler,
  _parsed: ParsedCommandLine,
): CommandLineInterpretation {
  return command({ type: handler === 'search' ? 'world:search' : 'world:track' })
}
