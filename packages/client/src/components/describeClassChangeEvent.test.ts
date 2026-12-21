import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeClassChangeEvent } from './describeClassChangeEvent'
import { describeEvent } from './describeEvent'

// 직업전환 이벤트의 로그 문구 표(class-change-command 스펙 §3.7). 원본의 빨간색과 앞뒤 줄바꿈은 버리고,
// 확인 질문 두 줄은 공백 하나로 이으며 프롬프트 끝 입력 표시(`: `)는 버린다.

type Case = readonly [string, ServerEvent, string]

describe('describeClassChangeEvent 원문 문구', () => {
  const cases: readonly Case[] = [
    [
      'progress:classChangeComposing',
      { type: 'progress:classChangeComposing' },
      // command7.c:1181-1187
      '직업전환을 하려면 경험치 10만이 필요합니다. 정말로 직업전환을 하시겠습니까?(예/아니오)',
    ],
    [
      'progress:classChanged',
      { type: 'progress:classChanged' },
      // command7.c:1168
      '당신의 직업이 전환되었습니다.',
    ],
  ]
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeClassChangeEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeClassChangeEvent 그 밖 이벤트', () => {
  it('직업전환 이벤트가 아니면 undefined', () => {
    expect(describeClassChangeEvent({ type: 'forge:made' })).toBe(undefined)
    expect(
      describeClassChangeEvent({ type: 'item:incinerated', itemName: '사과', jackpot: false }),
    ).toBe(undefined)
  })
})
