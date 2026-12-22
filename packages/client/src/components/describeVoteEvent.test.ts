import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'
import { describeVoteEvent } from './describeVoteEvent'

// 투표 이벤트의 로그 문구 표(vote-booth-ballot 스펙 §3.7·D20). 기대 문구는 원본 리터럴이다.

const QUESTIONS = [' 1.  첫째  문항', '2. 둘째 문항']

describe('describeVoteEvent 원문 문구', () => {
  const cases: ReadonlyArray<readonly [string, ServerEvent, string]> = [
    [
      '처음 투표 — 1번 문항만, 공백 그대로 (command11.c:280)',
      { type: 'vote:composing', revision: 1, questions: QUESTIONS, alreadyVoted: false },
      ' 1.  첫째  문항',
    ],
    [
      '이미 투표 (command11.c:290)',
      { type: 'vote:composing', revision: 1, questions: QUESTIONS, alreadyVoted: true },
      '당신은 이미 투표를 했습니다.',
    ],
    ['투표 기록 (command11.c:384)', { type: 'vote:recorded' }, '투표를 하였습니다.'],
  ]
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeVoteEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeVoteEvent 그 밖 이벤트', () => {
  it('투표 이벤트가 아니면 undefined', () => {
    expect(describeVoteEvent({ type: 'forge:made' })).toBeUndefined()
  })
})
