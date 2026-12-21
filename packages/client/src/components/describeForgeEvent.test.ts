import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describeForgeEvent } from './describeForgeEvent'

// 대장간 이벤트의 로그 문구 표(smithy-forge-commands 스펙 §3.5·D10). 앞뒤 줄바꿈·끝 공백을 버리고 안쪽
// 줄바꿈은 공백 하나로 잇는다. 원문의 겹친 공백은 그대로 둔다.

type Case = readonly [string, ServerEvent, string]

const ACTOR = { characterId: 'c-1', name: '철수' }

describe('describeForgeEvent 원문 문구', () => {
  const cases: readonly Case[] = [
    [
      'forge:composing forge',
      { type: 'forge:composing', variant: 'forge', classBarred: false },
      // command7.c:714
      '어떤 종류의 무기를 원하십니까? 1. 도 2. 검 3. 봉 4. 창 5. 궁 ?',
    ],
    [
      'forge:composing newforge',
      { type: 'forge:composing', variant: 'newforge', classBarred: false },
      // command7.c:929
      '어떤 종류의 무기를 원하십니까? 1. 도 2. 검 3. 봉 4. 창 5. 궁 ?',
    ],
    [
      'forge:made',
      { type: 'forge:made' },
      // command7.c:848
      '주인이 당신에게 새로 제작된 무기를 건네줍니다.',
    ],
    [
      'forge:observed',
      { type: 'forge:observed', actor: ACTOR },
      // command7.c:849
      '철수님이   무기를  제련하였습니다.',
    ],
  ]
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeForgeEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeForgeEvent 그 밖 이벤트', () => {
  it('대장간 이벤트가 아니면 undefined', () => {
    expect(describeForgeEvent({ type: 'item:incinerated', itemName: '사과', jackpot: false })).toBe(
      undefined,
    )
  })
})
