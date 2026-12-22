import { describe, expect, it } from 'vitest'
import { TRADE_TEXT, type ServerEvent } from 'shared/protocol'

import { describeEvent } from './describeEvent'
import { describeTradeEvent } from './describeTradeEvent'

// 교환 이벤트의 로그 문구 표(item-trade-command 스펙 §3.7). 원본의 `\n` 구분 대신 TRADE_TEXT 줄들을 한 행에
// 공백으로 잇는다(태워·소각 선례). 큰따옴표가 두 줄에 걸친 대사라 순서가 어긋나면 따옴표가 깨진다.

type Case = readonly [string, ServerEvent, readonly string[], string]

const ACTOR = { characterId: 'c-1', name: '철수' }

const CASES: readonly Case[] = [
  [
    '본인, 줄 것 없음',
    { type: 'item:traded', traderName: '상인', itemName: '사과', rewardName: null },
    [TRADE_TEXT.thanksNoReward('상인', '사과'), TRADE_TEXT.nothingToGive],
    // command10.c:750-752
    '상인이(가) "고맙습니다! 사과이(가) 필요했는데 잘됐군요. 그런데 당신에게 줄게 없는데.."라고 말합니다.',
  ],
  [
    '본인, 보상 있음',
    { type: 'item:traded', traderName: '상인', itemName: '사과', rewardName: '장검' },
    [TRADE_TEXT.thanks('상인', '사과'), TRADE_TEXT.repay('장검'), TRADE_TEXT.gives('상인', '장검')],
    // command10.c:767-770
    '상인가 "고맙습니다. 절 위해 사과를 찾아주시다니.. 당신에게 장검로 보답을 하고싶습니다."라고 말합니다. 상인가 당신에게 장검를 줍니다.',
  ],
  [
    '관찰자',
    { type: 'item:tradeObserved', actor: ACTOR, traderName: '상인', itemName: '사과' },
    [TRADE_TEXT.observed('철수', '상인', '사과')],
    // command10.c:753 · command10.c:771
    '철수님이 상인에게 사과를 교환합니다.',
  ],
]

describe('describeTradeEvent', () => {
  it.each(CASES)('%s', (_label, event, lines, expected) => {
    expect(describeTradeEvent(event)).toBe(lines.join(' '))
    expect(describeTradeEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })

  it('교환 이벤트가 아니면 undefined다', () => {
    const burned: ServerEvent = { type: 'item:burned', action: 'wear', itemName: '사과' }
    expect(describeTradeEvent(burned)).toBeUndefined()
  })
})
