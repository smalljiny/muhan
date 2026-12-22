// 투표 이벤트의 로그 한 행 문구를 만드는 순수 함수(vote-booth-ballot 스펙 §3.7·D20). describeEvent는 위임만 한다.
// 문구는 shared VOTE_TEXT 하나를 쓴다. 이미 투표한 사람에게 묻는 y/n 질문과 2번 이후 문항은 composer
// 자리표시·힌트가 맡으므로 여기서 그리지 않는다.
import { VOTE_TEXT, type ServerEvent } from 'shared/protocol'

/** 투표 이벤트 한 행의 표시 문자열. undefined면 투표 이벤트가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeVoteEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    // command11.c:280(1번 문항)·:290(이미 투표)
    case 'vote:composing':
      return event.alreadyVoted ? VOTE_TEXT.alreadyVoted : event.questions[0]
    // command11.c:384
    case 'vote:recorded':
      return VOTE_TEXT.recorded
    default:
      return undefined
  }
}
