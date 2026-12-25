import { z } from 'zod'
import { VOTE_QUESTION_MAX, VOTE_QUESTION_TEXT_MAX } from './voteCommands.js'

/**
 * 투표 이벤트(vote-booth-ballot 스펙 §3.6). 상태 통지라 correlationId를 받지 않는다(strict).
 * 문구는 클라이언트가 `VOTE_TEXT`로 그린다.
 *
 * - `vote:composing` — 투표 시작. 안건의 모든 문항을 한 번에 싣는다(`command11.c:265-296`).
 * - `vote:recorded` — 투표를 저장했다(`command11.c:374-386`).
 */

export const voteComposingEventSchema = z.strictObject({
  type: z.literal('vote:composing'),
  // 안건 개정 번호 — `vote:cast`가 그대로 돌려보낸다(D10).
  revision: z.int().min(1),
  // 운영자가 쓴 저장 값이라 길이만 본다 — 금지 문자 검사 없음(finger:result.name 선례).
  questions: z.array(z.string().min(1).max(VOTE_QUESTION_TEXT_MAX)).min(1).max(VOTE_QUESTION_MAX),
  // 참이면 선택을 바꿀지 먼저 묻는다(`command11.c:288-295`).
  alreadyVoted: z.boolean(),
})
export type VoteComposingEvent = z.infer<typeof voteComposingEventSchema>

export const voteRecordedEventSchema = z.strictObject({ type: z.literal('vote:recorded') })
export type VoteRecordedEvent = z.infer<typeof voteRecordedEventSchema>
