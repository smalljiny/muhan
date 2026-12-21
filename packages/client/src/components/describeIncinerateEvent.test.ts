import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describeIncinerateEvent } from './describeIncinerateEvent'

// 태워·소각 이벤트의 로그 문구 표(item-burn-appraise 스펙 §3.5·D4). 사람 이름에는 `님`을 붙이고 물건 조사는
// `을(를)`로 병기한다. 원본의 `\n` 구분 대신 한 행에 공백으로 잇는다.

type Case = readonly [string, ServerEvent, string]

const ACTOR = { characterId: 'c-1', name: '철수' }

describe('describeIncinerateEvent 본인(item:incinerated)', () => {
  const cases: readonly Case[] = [
    [
      '행운 없음',
      { type: 'item:incinerated', itemName: '사과', jackpot: false },
      // command2.c:1738 · command2.c:1744
      '당신은 사과을(를) 태웠습니다. 당신은 약간의 상금과 경험을 받았습니다.',
    ],
    [
      '행운',
      { type: 'item:incinerated', itemName: '사과', jackpot: true },
      // command2.c:1738 · command2.c:1744 · command2.c:1746
      '당신은 사과을(를) 태웠습니다. 당신은 약간의 상금과 경험을 받았습니다. 신이 당신의 정성이 갸륵해서 경험치와 돈벼락을 내립니다.',
    ],
  ]
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeIncinerateEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeIncinerateEvent 관찰자(item:incinerateObserved)', () => {
  const cases: readonly Case[] = [
    [
      '행운 없음',
      { type: 'item:incinerateObserved', actor: ACTOR, itemName: '사과', jackpot: false },
      // command2.c:1739
      '철수님이 사과을(를) 태웠습니다.',
    ],
    [
      '행운',
      { type: 'item:incinerateObserved', actor: ACTOR, itemName: '사과', jackpot: true },
      // command2.c:1739 · command2.c:1747
      '철수님이 사과을(를) 태웠습니다. 신이 철수님에게 경험치와 돈벼락을 내립니다.',
    ],
  ]
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeIncinerateEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeIncinerateEvent 다른 이벤트', () => {
  it('태워 이벤트가 아니면 undefined다', () => {
    const burned: ServerEvent = { type: 'item:burned', action: 'wear', itemName: '사과' }
    expect(describeIncinerateEvent(burned)).toBeUndefined()
  })
})
