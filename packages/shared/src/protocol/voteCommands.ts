import { z } from 'zod'
import { correlationIdFieldSchema } from './payloads.js'

/**
 * 투표 명령 와이어(vote-booth-ballot 스펙 §3.6). 원본 위치: `vote`·`vote_cmnd`, `command11.c:184-388`.
 *
 * - `vote:open` — 투표소에서 현재 안건의 문항을 받는다.
 * - `vote:cast` — 문항 순서대로 모은 선택을 한 번에 확정한다.
 *
 * 판정 분담: 스키마는 형식(선택 글자·길이)만 본다. 나이·투표소·안건·개정 번호·문항 수 일치는
 * 서버가 판정한다.
 */

/** 안건 하나의 문항 수 상한(`command11.c:242` `MIN(79,number)`). */
export const VOTE_QUESTION_MAX = 79

/** 문항 한 줄의 길이 상한 — 포트가 정한 값이다. */
export const VOTE_QUESTION_TEXT_MAX = 500

/** 고를 수 있는 선택(`command11.c:327`). 원본처럼 대문자로 저장한다(`:333`). */
export const VOTE_CHOICES = 'ABCDEFG'

/** 원문 문구(`command11.c`, iconv -f euc-kr). 줄바꿈은 버리고 프롬프트의 끝 공백은 남긴다. */
export const VOTE_TEXT = {
  // command11.c:199
  tooYoung: '당신은 투표할 나이가 아닙니다.',
  // command11.c:203
  notBooth: '투표소가 아닙니다.',
  // command11.c:210
  noAgenda: '투표할 안건이 없네요.',
  // command11.c:216
  closed: '현재 투표할 안건이 없습니다.',
  // command11.c:290
  alreadyVoted: '당신은 이미 투표를 했습니다.',
  // command11.c:291
  changePrompt: '당신의 선택을 바꾸시겠습니까? (y/n): ',
  // command11.c:281·313·360
  choicePrompt: '당신의 선택은? : ',
  // command11.c:320
  aborted: '중단합니다.',
  // command11.c:328
  invalidChoice: '잘못된 선택입니다. 중단합니다.',
  // command11.c:384
  recorded: '투표를 하였습니다.',
  // 포트 문구 — 문항을 받은 뒤 안건이 바뀜(D10)
  agendaChanged: '투표 안건이 바뀌었습니다. 다시 투표하세요.',
  // 포트 문구 — 직렬 레인 가득 참
  busy: '투표를 처리하고 있습니다. 잠시 후 다시 하세요.',
  // 포트 문구 — 저장소 오류
  internal: '투표를 처리할 수 없습니다',
} as const

export const voteOpenCommandSchema = z.strictObject({
  type: z.literal('vote:open'),
  id: correlationIdFieldSchema,
})
export type VoteOpenCommand = z.infer<typeof voteOpenCommandSchema>

export const voteCastCommandSchema = z.strictObject({
  type: z.literal('vote:cast'),
  // `vote:composing`이 알려 준 안건 개정 번호 — 그사이 안건이 바뀌었는지 서버가 대조한다(D10).
  revision: z.int().min(1),
  // 글자 하나가 문항 하나의 선택이다 — VOTE_CHOICES 글자, 1..VOTE_QUESTION_MAX자.
  choices: z.string().regex(/^[A-G]{1,79}$/),
  id: correlationIdFieldSchema,
})
export type VoteCastCommand = z.infer<typeof voteCastCommandSchema>
