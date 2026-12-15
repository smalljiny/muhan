import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describeItemEvent } from './describeItemEvent'

// 아이템 결과·관찰 이벤트의 로그 문구 표(#224 G7). 원본 문구는 legacy/muhan/src/command2.c 줄 번호로 적는다.
// 조사는 받침 판정 유틸이 없어 `을(를)`·`이(가)`로 병기한다(기존 관례). 고정 조사가 붙는 `<N>냥을`은 원문 그대로다.

type ItemObservedEvent = Extract<ServerEvent, { type: 'item:observed' }>

// 단일 버리기 제물 문구(1340)와 `모두` 버리기 제물 문구(1573) — `모두`는 경험치를 주지 않는다.
const SACRIFICE_TEXT = '당신의 물건을 제물로 바쳤습니다. 당신은 약간의 상금과 경험을 받았습니다.'
const SACRIFICE_ALL_TEXT = '당신의 물건을 제물로 바쳤습니다. 당신은 약간의 상금을 받았습니다.'

function observed(overrides: Partial<ItemObservedEvent> = {}): ItemObservedEvent {
  return {
    type: 'item:observed',
    actor: { characterId: 'c2', name: '무한도사' },
    action: 'get',
    itemNames: ['단검'],
    containerName: null,
    amount: null,
    wearflag: null,
    ...overrides,
  }
}

describe('describeItemEvent 본인 결과 이벤트', () => {
  const cases: readonly (readonly [string, ServerEvent, string])[] = [
    // command2.c 1331
    [
      'item:dropped 일반(1개)',
      { type: 'item:dropped', items: ['단검'], sacrificed: false, all: false },
      '당신은 단검을(를) 버렸습니다.',
    ],
    // command2.c 1570 — 이웃한 같은 이름은 `<이름> N개`로 묶는다
    [
      'item:dropped 일반(여럿, 이웃 묶음)',
      { type: 'item:dropped', items: ['단검', '사과', '사과'], sacrificed: false, all: true },
      '당신은 단검, 사과 2개을(를) 버렸습니다.',
    ],
    // command2.c 1331 + 1340 — 단일 버리기 제물은 상금과 경험을 준다
    [
      'item:dropped 단일 제물',
      { type: 'item:dropped', items: ['단검'], sacrificed: true, all: false },
      `당신은 단검을(를) 버렸습니다. ${SACRIFICE_TEXT}`,
    ],
    // command2.c 1570 + 1573 — `모두` 버리기 제물은 상금만 준다(경험치 없음)
    [
      'item:dropped `모두` 제물(여럿)',
      { type: 'item:dropped', items: ['단검', '사과', '사과'], sacrificed: true, all: true },
      `당신은 단검, 사과 2개을(를) 버렸습니다. ${SACRIFICE_ALL_TEXT}`,
    ],
    // command2.c 1478
    [
      'item:droppedGold',
      { type: 'item:droppedGold', amount: 37, gold: 500 },
      '당신은 37냥을 버렸습니다.',
    ],
    // command2.c 1429
    [
      'item:put 넣음',
      { type: 'item:put', items: ['단검'], containerName: '보따리', destroyed: [] },
      '당신은 단검을(를) 보따리 안에 넣습니다.',
    ],
    // command2.c 1418 — 원문 어순 `<물건>을 <컨테이너>가 삼켜 버려 …`
    [
      'item:put 소멸',
      { type: 'item:put', items: [], containerName: '쓰레기통', destroyed: ['단검'] },
      '단검을(를) 쓰레기통이(가) 삼켜 버려 흔적도 없이 사라집니다!',
    ],
    [
      'item:put 혼합(넣음 + 소멸)',
      {
        type: 'item:put',
        items: ['사과', '사과'],
        containerName: '쓰레기통',
        destroyed: ['단검'],
      },
      '당신은 사과 2개을(를) 쓰레기통 안에 넣습니다. 단검을(를) 쓰레기통이(가) 삼켜 버려 흔적도 없이 사라집니다!',
    ],
    // command2.c 877
    [
      'item:taken 물건',
      { type: 'item:taken', items: ['단검'], containerName: '보따리', gold: null },
      '당신은 보따리에서 단검을(를) 꺼냅니다.',
    ],
    // command2.c 877 + 891 — 단일 꺼내기는 금화 이름도 싣는다
    [
      'item:taken 금화(이름 포함)',
      { type: 'item:taken', items: ['37냥'], containerName: '보따리', gold: 537 },
      '당신은 보따리에서 37냥을(를) 꺼냅니다. 당신은 이제 537냥을 가지고 있습니다.',
    ],
    // command2.c 1109 — `모두` 꺼내기는 금화 이름을 빼고 gold로만 알린다
    [
      'item:taken 금화만(items 빔)',
      { type: 'item:taken', items: [], containerName: '보따리', gold: 537 },
      '당신은 이제 537냥을 가지고 있습니다.',
    ],
    // command2.c 1137 + 1109
    [
      'item:taken 여럿 + 금화',
      { type: 'item:taken', items: ['단검', '사과'], containerName: '보따리', gold: 537 },
      '당신은 보따리에서 단검, 사과을(를) 꺼냅니다. 당신은 이제 537냥을 가지고 있습니다.',
    ],
    // command2.c 1025
    [
      'item:gotAll 물건',
      { type: 'item:gotAll', items: ['단검', '단검'], gold: null },
      '당신은 단검 2개을(를) 줍습니다.',
    ],
    // command2.c 1025 + 1027
    [
      'item:gotAll 금화 포함',
      { type: 'item:gotAll', items: ['단검', '37냥'], gold: 537 },
      '당신은 단검, 37냥을(를) 줍습니다. 당신은 이제 537냥을 가지고 있습니다.',
    ],
    // command2.c 1025 + 1027 — 바닥에 금화만 있으면 items는 금화 이름 하나다
    [
      'item:gotAll 금화만',
      { type: 'item:gotAll', items: ['37냥'], gold: 537 },
      '당신은 37냥을(를) 줍습니다. 당신은 이제 537냥을 가지고 있습니다.',
    ],
  ]

  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeItemEvent(event)).toBe(expected)
    // describeEvent가 같은 문구로 위임한다
    expect(describeEvent(event)).toBe(expected)
  })

  it('모든 결과 문구는 한 줄이다', () => {
    for (const [, event] of cases) {
      expect(describeItemEvent(event)).not.toMatch(/[\r\n]/)
    }
  })
})

describe('describeItemEvent item:observed', () => {
  const cases: readonly (readonly [string, ItemObservedEvent, string])[] = [
    // command2.c 804
    ['get 1개', observed(), '무한도사이(가) 단검을(를) 줍습니다.'],
    // command2.c 1024
    [
      'get 여럿(이웃 묶음)',
      observed({ itemNames: ['단검', '단검', '사과'] }),
      '무한도사이(가) 단검 2개, 사과을(를) 줍습니다.',
    ],
    // command2.c 1332
    ['drop 1개', observed({ action: 'drop' }), '무한도사이(가) 단검을(를) 버렸습니다.'],
    // command2.c 1569
    [
      'drop 여럿',
      observed({ action: 'drop', itemNames: ['단검', '사과'] }),
      '무한도사이(가) 단검, 사과을(를) 버렸습니다.',
    ],
    // command2.c 1481 — `냥` 버리기는 itemNames가 비고 amount를 싣는다(Story 1 리뷰 LOW1)
    [
      'drop 금액(itemNames 빔)',
      observed({ action: 'drop', itemNames: [], amount: 37 }),
      '무한도사이(가) 37냥을 버렸습니다.',
    ],
    // command2.c 1430
    [
      'put 컨테이너',
      observed({ action: 'put', containerName: '보따리' }),
      '무한도사이(가) 단검을(를) 보따리안에 넣었습니다.',
    ],
    // command2.c 1418 — OCNDES 단일 넣기도 관찰자는 사라진 물건 이름으로 put을 받는다. 원문 방 문구는
    // `<actor>이 <물건>을 <컨테이너>에 넣습니다.`지만 관찰 이벤트가 OCNDES를 가르지 않아 일반 넣기(1430)
    // 문구로 그린다(현재 동작 고정).
    [
      'put OCNDES 컨테이너(단일)',
      observed({ action: 'put', containerName: '쓰레기통' }),
      '무한도사이(가) 단검을(를) 쓰레기통안에 넣었습니다.',
    ],
    // command2.c 878
    [
      'take 컨테이너',
      observed({ action: 'take', containerName: '보따리' }),
      '무한도사이(가) 보따리에서 단검을(를) 꺼냅니다.',
    ],
    // command2.c 1135
    [
      'take 여럿',
      observed({ action: 'take', itemNames: ['단검', '사과'], containerName: '보따리' }),
      '무한도사이(가) 보따리에서 단검, 사과을(를) 꺼냅니다.',
    ],
  ]

  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeItemEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })

  it('행위자가 본인이어도 같은 문구다', () => {
    expect(describeEvent(observed({ action: 'drop' }), 'c2')).toBe(
      '무한도사이(가) 단검을(를) 버렸습니다.',
    )
  })

  it('itemNames가 비고 amount도 없으면 빈 목적어 문장 대신 원시 JSON으로 둔다', () => {
    const event = observed({ itemNames: [], amount: null })
    expect(describeItemEvent(event)).toBe(JSON.stringify(event))
  })

  it('넣기·꺼내기에 컨테이너 이름이 없으면 원시 JSON으로 둔다', () => {
    const put = observed({ action: 'put', containerName: null })
    const take = observed({ action: 'take', containerName: null })
    expect(describeItemEvent(put)).toBe(JSON.stringify(put))
    expect(describeItemEvent(take)).toBe(JSON.stringify(take))
  })
})

describe('describeItemEvent 그 밖의 이벤트', () => {
  it('inventory:removed는 로그 줄을 쓰지 않는다(null)', () => {
    const event: ServerEvent = { type: 'inventory:removed', ids: ['obj-1'] }
    expect(describeItemEvent(event)).toBeNull()
    expect(describeEvent(event)).toBeNull()
  })

  it('기존 줍기 이벤트(item:got·item:gotGold)도 그린다', () => {
    expect(describeItemEvent({ type: 'item:got', itemName: '단검' })).toBe(
      '당신은 단검을(를) 줍습니다.',
    )
    expect(describeItemEvent({ type: 'item:gotGold', name: '37냥', amount: 37, gold: 537 })).toBe(
      '당신은 37냥을(를) 줍습니다. 당신은 이제 537냥을 갖고 있습니다.',
    )
  })

  it('아이템 이벤트가 아니면 undefined를 돌려준다', () => {
    expect(describeItemEvent({ type: 'debug:echo:result', text: '퐁' })).toBeUndefined()
  })
})
