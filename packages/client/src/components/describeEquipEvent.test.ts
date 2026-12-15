import { describe, expect, it } from 'vitest'
import type { InventoryItemView, ServerEvent } from 'shared'

import { describeEquipEvent, describeEquipObserved, isEquipObserved } from './describeEquipEvent'
import { describeEvent } from './describeEvent'
import { describeItemEvent } from './describeItemEvent'

// 착용·벗기·무장·쥐기 결과와 관찰 통지의 로그 문구 표(스펙 §3.4 T-C3). 원본 문구는
// legacy/muhan/src/command3.c 줄 번호로 적는다. 조사는 기존 관례대로 `을(를)`·`이(가)`·`으로(로)`를 병기한다.

type ItemObservedEvent = Extract<ServerEvent, { type: 'item:observed' }>

function equipped(
  action: 'wear' | 'wield' | 'hold',
  items: [string, ...string[]],
  wearflag: number | null = null,
): ServerEvent {
  return { type: 'item:equipped', action, items, wearflag }
}

function observed(overrides: Partial<ItemObservedEvent> = {}): ItemObservedEvent {
  return {
    type: 'item:observed',
    actor: { characterId: 'c2', name: '무한도사' },
    action: 'wear',
    itemNames: ['갑옷'],
    containerName: null,
    amount: null,
    wearflag: null,
    ...overrides,
  }
}

function item(id: string, name: string, slot: number | null): InventoryItemView {
  return { id, name, equipped: slot !== null, slot }
}

// 문구는 전용 함수와 로그 진입점(describeEvent)이 같아야 한다 — 위임이 끊기면 원시 JSON이 나온다.
function expectBoth(event: ServerEvent, expected: string | null): void {
  expect(describeEquipEvent(event)).toBe(expected)
  expect(describeEvent(event)).toBe(expected)
}

describe('describeEquipEvent 단일 착용 wearflag별 동사구', () => {
  // command3.c 225-271 — wearflag로 본인 문구를 가른다. NECK2(5)·개별 손가락(11) 같은 번호는 기본 문구다.
  it.each([
    ['BODY', 1, '당신은 갑옷을(를) 입었습니다.'],
    ['FEET', 8, '당신은 갑옷을(를) 신었습니다.'],
    ['SHIELD', 18, '당신은 갑옷을(를) 방패로 삼습니다.'],
    ['ARMS', 2, '당신은 갑옷을(를) 팔에 장착합니다.'],
    ['HEAD', 7, '당신은 갑옷을(를) 머리에 씁니다.'],
    ['NECK', 4, '당신은 갑옷을(를) 목에 두릅니다.'],
    ['HANDS', 6, '당신은 갑옷을(를) 손에 끼웁니다.'],
    ['LEGS', 3, '당신은 갑옷을(를) 입습니다.'],
    ['FACE', 19, '당신은 갑옷을(를) 얼굴에 씁니다.'],
    ['FINGER', 9, '당신은 갑옷을(를) 손가락에 끼웁니다.'],
    ['그 밖(개별 손가락 11)', 11, '당신은 갑옷을(를) 입었습니다.'],
  ] as const)('%s(%i)', (_label, wearflag, expected) => {
    expectBoth(equipped('wear', ['갑옷'], wearflag), expected)
  })
})

describe('describeEquipEvent 본인 결과 이벤트', () => {
  it.each([
    // command3.c 470 — `모두` 착용은 wearflag가 null이고 목록 한 문장이다
    ['모두 착용 목록', equipped('wear', ['갑옷', '투구']), '당신은 갑옷, 투구을(를) 입었습니다.'],
    // 이웃한 같은 이름은 기존 목록 관례대로 묶는다
    [
      '모두 착용 이웃 묶음',
      equipped('wear', ['반지', '반지']),
      '당신은 반지 2개을(를) 입었습니다.',
    ],
    // command3.c 840
    ['무장', equipped('wield', ['장검']), '당신은 장검으로(로) 전투태세를 취합니다.'],
    // command3.c 938
    ['쥐기', equipped('hold', ['횃불']), '당신은 횃불을(를) 쥐었습니다.'],
    // command3.c 547
    ['벗기 단일', { type: 'item:unequipped', items: ['갑옷'] }, '당신은 갑옷을(를) 벗었습니다.'],
    // command3.c 595
    [
      '벗기 목록',
      { type: 'item:unequipped', items: ['투구', '갑옷'] },
      '당신은 투구, 갑옷을(를) 벗었습니다.',
    ],
    // command3.c 83·94
    [
      '착용 소각',
      { type: 'item:burned', action: 'wear', itemName: '갑옷' },
      '푸른 연기와 함께 사라졌습니다.',
    ],
    // command3.c 804·811·817
    [
      '무장 소각',
      { type: 'item:burned', action: 'wield', itemName: '장검' },
      '당신이 무기를 쥐자 푸른 빛을 내며 사라집니다.',
    ],
    // command3.c 144·153
    [
      '착용 튕김',
      { type: 'item:bounced', action: 'wear', itemName: '갑옷' },
      '갑옷이(가) 당신 몸에서 튕겨져 나가 바닥에 떨어집니다.',
    ],
    // command3.c 757·766
    [
      '무장 튕김',
      { type: 'item:bounced', action: 'wield', itemName: '장검' },
      '장검이(가) 당신의 몸에서 튕겨져 나가 바닥에 떨어집니다.',
    ],
    // command3.c 918·927
    [
      '쥐기 튕김',
      { type: 'item:bounced', action: 'hold', itemName: '횃불' },
      '횃불이(가) 당신의 손에서 튕겨져 나가 땅에 떨어집니다.',
    ],
  ] as const satisfies readonly (readonly [string, ServerEvent, string])[])(
    '%s',
    (_label, event, expected) => {
      expectBoth(event, expected)
    },
  )
})

describe('describeEquipEvent 관찰 action', () => {
  it.each([
    // command3.c 228 — 단일 착용 관찰은 wearflag로 동사구를 고른다
    ['착용(BODY)', observed({ wearflag: 1 }), '무한도사이(가) 갑옷을(를) 입었습니다.'],
    // command3.c 248 — NECK 관찰은 본인("목에 두릅니다")과 다르다
    [
      '착용(NECK)',
      observed({ itemNames: ['목걸이'], wearflag: 4 }),
      '무한도사이(가) 목걸이을(를) 목에 겁니다.',
    ],
    [
      '착용(HEAD)',
      observed({ itemNames: ['투구'], wearflag: 7 }),
      '무한도사이(가) 투구을(를) 머리에 씁니다.',
    ],
    // command3.c 471 — `모두` 착용 관찰은 wearflag null
    [
      '모두 착용',
      observed({ itemNames: ['갑옷', '투구'] }),
      '무한도사이(가) 갑옷, 투구을(를) 입었습니다.',
    ],
    // command3.c 548·594
    ['벗기', observed({ action: 'remove' }), '무한도사이(가) 갑옷을(를) 벗었습니다.'],
    // command3.c 841
    [
      '무장',
      observed({ action: 'wield', itemNames: ['장검'] }),
      '무한도사이(가) 장검으로(로) 무장합니다.',
    ],
    // command3.c 939
    [
      '쥐기',
      observed({ action: 'hold', itemNames: ['횃불'] }),
      '무한도사이(가) 횃불을(를) 쥐었습니다.',
    ],
    // command3.c 145·758·919
    ['튕김', observed({ action: 'bounce' }), '무한도사에게서 갑옷이(가) 튕겨져 나갑니다.'],
  ] as const)('%s', (_label, event, expected) => {
    if (!isEquipObserved(event)) throw new Error('착용 계열 action이어야 한다')
    expect(describeEquipObserved(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
    expect(describeItemEvent(event)).toBe(expected)
  })

  it('itemNames가 비면 빈 목적어 문장 대신 원시 JSON으로 둔다', () => {
    const event = observed({ action: 'remove', itemNames: [], amount: 3 })
    expect(describeEvent(event)).toBe(JSON.stringify(event))
  })

  it('기존 action은 착용 모듈이 그리지 않는다(undefined)', () => {
    expect(describeEquipEvent(observed({ action: 'get' }))).toBeUndefined()
  })
})

describe('describeEquipEvent 장비 조회 스냅샷', () => {
  it('착용품을 오라클 표시 순서·라벨로 한 줄에 잇고 미착용품은 뺀다', () => {
    const event: ServerEvent = {
      type: 'inventory:snapshot',
      reason: 'equipment',
      items: [
        item('w', '장검', 19),
        item('a', '사과', null),
        item('b', '갑옷', 0),
        item('h', '투구', 6),
      ],
    }
    expectBoth(event, '착용 장비: 머리 투구, 몸 갑옷, 무기 장검.')
  })

  it('착용품이 없으면 없음으로 적는다', () => {
    const event: ServerEvent = {
      type: 'inventory:snapshot',
      reason: 'equipment',
      items: [item('a', '사과', null)],
    }
    expectBoth(event, '착용 장비: 없음.')
  })

  it('entry·list 스냅샷은 착용 모듈이 그리지 않는다(undefined)', () => {
    const event: ServerEvent = { type: 'inventory:snapshot', reason: 'list', items: [] }
    expect(describeEquipEvent(event)).toBeUndefined()
  })
})

describe('describeEquipEvent 그 밖의 이벤트', () => {
  it('inventory:updated는 로그 줄을 쓰지 않는다(null)', () => {
    expectBoth({ type: 'inventory:updated', items: [item('b', '갑옷', 0)] }, null)
  })

  it('착용 이벤트가 아니면 undefined를 돌려준다', () => {
    expect(describeEquipEvent({ type: 'item:got', itemName: '단검' })).toBeUndefined()
  })
})
