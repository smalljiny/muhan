// 오라클 vote(command11.c:184-249)의 입력란 해석(vote-booth-ballot 스펙 §3.7). 원본은 cmnd 인자를 읽지
// 않으므로 인자를 모두 버리고 로컬 거부 없이 vote:open만 보낸다. 이어지는 줄 대화는 서버의
// vote:composing을 받아 composer vote 갈래가 맡는다.

import { command, type CommandLineInterpretation } from './types.js'

/** 투표 동사를 `vote:open`으로 푼다. */
export function interpretVoteCommand(): CommandLineInterpretation {
  return command({ type: 'vote:open' })
}
