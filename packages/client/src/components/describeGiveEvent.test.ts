import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describeGiveEvent } from './describeGiveEvent'

// 줘 이벤트의 로그 문구 표(item-give-command 스펙 §3.5·D4·D17). 사람 이름에는 `님`을 붙이고, 몬스터 받는이는
// 이름 그대로, 물건 조사는 `을(를)`로 병기한다. 받는 사람이 투명한 주는 사람을 못 보면 `누군가가`다.

type Case = readonly [string, ServerEvent, string]

const ITEM = { itemName: '단검', amount: null }
const GOLD = { itemName: null, amount: 500 }

describe('describeGiveEvent 본인 결과(item:given)', () => {
  const cases: readonly Case[] = [
    [
      '물건 → 사람',
      { type: 'item:given', recipientName: '무한도사', recipientKind: 'player', ...ITEM },
      '당신은 무한도사님에게 단검을(를) 줍니다.',
    ],
    [
      '금화 → 사람',
      { type: 'item:given', recipientName: '무한도사', recipientKind: 'player', ...GOLD },
      '당신은 무한도사님에게 500냥을 주었습니다.',
    ],
    [
      '금화 → 몬스터',
      { type: 'item:given', recipientName: '경비병', recipientKind: 'creature', ...GOLD },
      '당신은 경비병에게 500냥을 주었습니다.',
    ],
  ]
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeGiveEvent(event)).toBe(expected)
  })
})

describe('describeGiveEvent 받는 사람(item:received)', () => {
  const cases: readonly Case[] = [
    [
      '물건, 주는이 보임',
      { type: 'item:received', giverName: '무한도사', ...ITEM },
      '무한도사님이 당신에게 단검을(를) 줍니다.',
    ],
    [
      '물건, 주는이 투명(null)',
      { type: 'item:received', giverName: null, ...ITEM },
      '누군가가 당신에게 단검을(를) 줍니다.',
    ],
    [
      '금화, 주는이 보임',
      { type: 'item:received', giverName: '무한도사', ...GOLD },
      '무한도사님이 당신에게 500냥을 주었습니다.',
    ],
    [
      '금화, 주는이 투명(null)',
      { type: 'item:received', giverName: null, ...GOLD },
      '누군가가 당신에게 500냥을 주었습니다.',
    ],
  ]
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeGiveEvent(event)).toBe(expected)
  })
})

describe('describeGiveEvent 관찰자(item:giveObserved)', () => {
  const base = { type: 'item:giveObserved', giverName: '무한도사' } as const
  const cases: readonly Case[] = [
    [
      '물건 → 사람',
      { ...base, recipientName: '홍길동', recipientKind: 'player', ...ITEM },
      '무한도사님이 홍길동님에게 단검을(를) 줍니다.',
    ],
    [
      '금화 → 사람',
      { ...base, recipientName: '홍길동', recipientKind: 'player', ...GOLD },
      '무한도사님이 홍길동님에게 500냥을 주었습니다.',
    ],
    [
      '금화 → 몬스터',
      { ...base, recipientName: '경비병', recipientKind: 'creature', ...GOLD },
      '무한도사님이 경비병에게 500냥을 주었습니다.',
    ],
  ]
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeGiveEvent(event)).toBe(expected)
  })
})

describe('describeGiveEvent 그 밖의 이벤트', () => {
  it('줘 이벤트가 아니면 undefined를 돌려준다', () => {
    const event: ServerEvent = { type: 'item:droppedGold', amount: 10, gold: 90 }
    expect(describeGiveEvent(event)).toBeUndefined()
  })
})

describe('describeEvent 위임', () => {
  it('item:given을 줘 문구로 그린다', () => {
    const event: ServerEvent = {
      type: 'item:given',
      recipientName: '경비병',
      recipientKind: 'creature',
      ...GOLD,
    }
    expect(describeEvent(event)).toBe('당신은 경비병에게 500냥을 주었습니다.')
  })

  it('item:received를 줘 문구로 그린다', () => {
    const event: ServerEvent = { type: 'item:received', giverName: null, ...ITEM }
    expect(describeEvent(event)).toBe('누군가가 당신에게 단검을(를) 줍니다.')
  })

  it('item:giveObserved를 줘 문구로 그린다', () => {
    const event: ServerEvent = {
      type: 'item:giveObserved',
      giverName: '무한도사',
      recipientName: '홍길동',
      recipientKind: 'player',
      ...ITEM,
    }
    expect(describeEvent(event)).toBe('무한도사님이 홍길동님에게 단검을(를) 줍니다.')
  })
})
