import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeEvent } from './describeEvent'
import { describeQuestEvent } from './describeQuestEvent'

/** 임무 완료 문구(quest-completion-rewards 스펙 §3.5) — 갈래별 원문 문장을 공백으로 이은 한 행이다. */

type QuestSource = Extract<ServerEvent, { type: 'quest:completed' }>['source']

// source가 늘면 컴파일이 깨지도록 Record로 전수를 고정한다.
const EXPECTED: Record<QuestSource, string> = {
  get: '임무를 완수하였습니다. 버리지 마십시요!. 버리면 다시는 주울 수가 없습니다. 당신은 경험치 500를 받았습니다.',
  getAll:
    '임무를 완수하였습니다! 버리지 마십시요!. 버리면 다시 주울 수 없습니다. 당신은 경험치 500 을 받았습니다.',
  trade:
    '임무를 완수했습니다! 버리지 마십시요! 당신은 버리면 그걸 다시 주울 수 없습니다. 당신은 경험치 500 를 얻었습니다.',
  talk: '임무 달성!  그것을 버리지 마십시요. 당신은 경험치 500를 얻었습니다.',
  kill: '축하합니다. 당신은 임무를 달성하였습니다. 당신은 경험치 500를 얻었습니다.',
}

const SOURCES: readonly QuestSource[] = ['get', 'getAll', 'trade', 'talk', 'kill']

describe('describeQuestEvent', () => {
  it.each(SOURCES)('%s 완료를 한 행으로 그리고 describeEvent도 같다', (source) => {
    const event: ServerEvent = { type: 'quest:completed', source, experience: 500 }
    expect(describeQuestEvent(event)).toBe(EXPECTED[source])
    expect(describeEvent(event)).toBe(EXPECTED[source])
  })

  it('이미 완료한 임무 안내를 한 행으로 그리고 describeEvent도 같다', () => {
    const event: ServerEvent = { type: 'quest:alreadyCompleted' }
    const expected = '당신은 이미 임무를 달성하여 경험치를 받을 자격이 없습니다.'
    expect(describeQuestEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })

  it('다른 이벤트는 undefined다', () => {
    expect(describeQuestEvent({ type: 'board:composing' })).toBeUndefined()
  })
})
