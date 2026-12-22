import { describe, expect, it } from 'vitest'
import {
  serverEventSchema,
  type MarriageNotice,
  type MarriageResult,
  type ServerEvent,
} from 'shared/protocol'

import { describeEvent } from './describeEvent'
import { describeMarriageEvent } from './describeMarriageEvent'

/** 결혼·이혼·사랑말 결과 문구(marriage-commands 스펙 §3.6, command11.c:1139-1328). 기대값은 원문 글자 그대로다. */

const NAME = '가람'

// kind가 늘면 컴파일이 깨지도록 Record로 전수를 고정한다.
const RESULTS: { [K in MarriageResult['kind']]: [Extract<MarriageResult, { kind: K }>, string] } = {
  proposed: [{ kind: 'proposed', name: NAME }, '당신은 가람님에게 결혼을 신청하였습니다.'],
  proposalCancelled: [{ kind: 'proposalCancelled' }, '결혼 신청을 취소합니다.'],
  accepted: [{ kind: 'accepted', name: NAME }, '당신은 가람님의 결혼신청을 받아들입니다.'],
  divorceRequested: [
    { kind: 'divorceRequested' },
    '당신은 당신의 배우자에게 이혼신청을 하였습니다.',
  ],
  divorceCancelled: [{ kind: 'divorceCancelled' }, '이혼 신청을 취소합니다.'],
  divorced: [{ kind: 'divorced', name: NAME }, '당신은 가람님의 이혼신청을 받아들입니다.'],
  spouseGone: [{ kind: 'spouseGone' }, '당신의 배우자는 존재하지 않습니다.'],
}

const NOTICES: Record<MarriageNotice['kind'], string> = {
  proposalReceived: '가람님이 당신에게 결혼을 신청합니다.',
  proposalAccepted: '가람님이 당신의 결혼신청을 받아들였습니다.',
  divorceReceived: '가람님이 당신에게 이혼신청을 하였습니다.',
  divorceAccepted: '가람님이 당신의 이혼신청을 받아들였습니다.',
}

const said = (direction: 'sent' | 'received', name: string | null): ServerEvent => ({
  type: 'marriage:said',
  direction,
  name,
  text: '안녕',
})

const CASES: Array<{ event: ServerEvent; expected: string }> = [
  ...Object.values(RESULTS).map(([result, expected]) => ({
    event: { type: 'marriage:result' as const, result },
    expected,
  })),
  ...(Object.keys(NOTICES) as Array<MarriageNotice['kind']>).map((kind) => ({
    event: { type: 'marriage:notice' as const, notice: { kind, name: NAME } },
    expected: NOTICES[kind],
  })),
  { event: said('sent', NAME), expected: '당신은 가람님에게 "안녕"라고 이야기합니다.' },
  { event: said('received', NAME), expected: '가람님이(가) 당신에게 "안녕"라고 이야기합니다.' },
  // 가려진 이름은 `님` 없이 누군가다(%M).
  { event: said('sent', null), expected: '당신은 누군가에게 "안녕"라고 이야기합니다.' },
  { event: said('received', null), expected: '누군가이(가) 당신에게 "안녕"라고 이야기합니다.' },
]

describe('describeMarriageEvent', () => {
  it.each(CASES)('원문 그대로 그리고 describeEvent도 같다: $expected', ({ event, expected }) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(describeMarriageEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })

  it('다른 이벤트는 undefined다', () => {
    expect(
      describeMarriageEvent({ type: 'group:lost', role: 'leader', name: NAME }),
    ).toBeUndefined()
  })
})
