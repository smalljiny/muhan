import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeEvent } from './describeEvent'

// 물건 이름과 목록 뒤 조사를 받침으로 고르는지 본다(natural-name-particles 스펙 §3.2·§3.3). 모듈별 문구 표 테스트가
// 주로 한쪽 받침의 이름만 써서, 여기서 나머지 쪽 이름과 받침이 엇갈리는 목록을 모듈마다 더한다. 사람·몬스터
// 이름은 describeEvent.actorParticles.test.ts에 있다.

type Case = readonly [string, ServerEvent, string]

const GARAM = { characterId: 'c2', name: '가람' }

const ITEM_CASES: readonly Case[] = [
  ['줍기', { type: 'item:got', itemName: '사과' }, '당신은 사과를 줍습니다.'],
  [
    '버리기 목록 — 마지막 이름에 받침이 없다',
    { type: 'item:dropped', items: ['단검', '방패'], sacrificed: false, all: true },
    '당신은 단검, 방패를 버렸습니다.',
  ],
  [
    '버리기 목록 — 마지막 이름에 받침이 있다',
    { type: 'item:dropped', items: ['방패', '단검'], sacrificed: false, all: true },
    '당신은 방패, 단검을 버렸습니다.',
  ],
  [
    '넣기 소멸 — 물건 목록과 컨테이너가 따로 고른다',
    { type: 'item:put', items: [], containerName: '화로', destroyed: ['방패', '단검'] },
    '방패, 단검을 화로가 삼켜 버려 흔적도 없이 사라집니다!',
  ],
  [
    '관찰 목록',
    {
      type: 'item:observed',
      actor: GARAM,
      action: 'get',
      itemNames: ['단검', '방패'],
      containerName: null,
      amount: null,
      wearflag: null,
    },
    '가람이 단검, 방패를 줍습니다.',
  ],
  [
    '괄호가 붙은 이름은 괄호 앞 글자로 고른다',
    { type: 'item:got', itemName: '무적 칼(+15)' },
    '당신은 무적 칼(+15)을 줍습니다.',
  ],
  ['영문 이름은 받침이 없다', { type: 'item:got', itemName: 'club' }, '당신은 club를 줍습니다.'],
]

function equipObserved(
  action: 'wear' | 'remove' | 'wield' | 'hold' | 'bounce',
  itemNames: string[],
): ServerEvent {
  return {
    type: 'item:observed',
    actor: GARAM,
    action,
    itemNames,
    containerName: null,
    amount: null,
    wearflag: action === 'wear' ? 1 : null,
  }
}

const EQUIP_CASES: readonly Case[] = [
  [
    '착용 목록',
    { type: 'item:equipped', action: 'wear', items: ['투구', '갑옷'], wearflag: null },
    '당신은 투구, 갑옷을 입었습니다.',
  ],
  [
    '무장 — 받침이 없으면 로',
    { type: 'item:equipped', action: 'wield', items: ['도끼'], wearflag: null },
    '당신은 도끼로 전투태세를 취합니다.',
  ],
  [
    '무장 — ㄹ 받침도 로',
    { type: 'item:equipped', action: 'wield', items: ['활'], wearflag: null },
    '당신은 활로 전투태세를 취합니다.',
  ],
  [
    '쥐기',
    { type: 'item:equipped', action: 'hold', items: ['피리'], wearflag: null },
    '당신은 피리를 쥐었습니다.',
  ],
  ['벗기', { type: 'item:unequipped', items: ['갑옷', '투구'] }, '당신은 갑옷, 투구를 벗었습니다.'],
  ['관찰 착용', equipObserved('wear', ['갑옷', '투구']), '가람이 갑옷, 투구를 입었습니다.'],
  ['관찰 벗기', equipObserved('remove', ['투구']), '가람이 투구를 벗었습니다.'],
  ['관찰 무장', equipObserved('wield', ['도끼']), '가람이 도끼로 무장합니다.'],
  ['관찰 쥐기', equipObserved('hold', ['피리']), '가람이 피리를 쥐었습니다.'],
  ['관찰 튕김', equipObserved('bounce', ['투구']), '가람에게서 투구가 튕겨져 나갑니다.'],
]

const BOUNCE_CASES: readonly Case[] = [
  [
    '착용',
    { type: 'item:bounced', action: 'wear', itemName: '투구' },
    '투구가 당신 몸에서 튕겨져 나가 바닥에 떨어집니다.',
  ],
  [
    '무장',
    { type: 'item:bounced', action: 'wield', itemName: '도끼' },
    '도끼가 당신의 몸에서 튕겨져 나가 바닥에 떨어집니다.',
  ],
  [
    '쥐기',
    { type: 'item:bounced', action: 'hold', itemName: '피리' },
    '피리가 당신의 손에서 튕겨져 나가 땅에 떨어집니다.',
  ],
  [
    '마시기',
    { type: 'item:bounced', action: 'drink', itemName: '감로수' },
    '감로수가 당신의 손안에서 타버립니다.',
  ],
]

const ITEM_USE_CASES: readonly Case[] = [
  [
    '마시기',
    { type: 'item:consumed', action: 'drink', itemName: '감로수' },
    '당신은 감로수를 먹었습니다.',
  ],
  [
    '마시기 관찰',
    {
      type: 'item:observed',
      actor: GARAM,
      action: 'drink',
      itemNames: ['감로수'],
      containerName: null,
      amount: null,
      wearflag: null,
    },
    '가람이 감로수를 먹었습니다.',
  ],
  [
    '부양술 물건을 남에게',
    {
      type: 'magic:cast',
      outcome: 'buffed',
      spellName: '부양술',
      target: { kind: 'player', name: '나래' },
      effect: 'levitate',
      extended: false,
      delivery: 'wand',
      notice: 'itemAnnounced',
    },
    '나래가 떠다니기 시작합니다.',
  ],
  [
    '선악감지 물건을 남에게',
    {
      type: 'magic:cast',
      outcome: 'buffed',
      spellName: '선악감지',
      target: { kind: 'player', name: '나래' },
      effect: 'knowAlignment',
      extended: false,
      delivery: 'wand',
      notice: 'itemAnnounced',
    },
    '나래가 선악을 감지할 수 있는 식별력이 높아졌습니다.',
  ],
]

const TRADE_CASES: readonly Case[] = [
  [
    '가게 구입',
    { type: 'shop:result', action: 'buy', item: '사과', amount: 3 },
    '당신은 사과를 샀습니다',
  ],
  [
    '가게 판매',
    { type: 'shop:result', action: 'sell', item: '사과', amount: 3 },
    '제가 사과를 사죠. 전당포주인이 당신에게 3냥을 줍니다.',
  ],
  [
    '가게 관찰',
    { type: 'shop:observed', actor: GARAM, action: 'buy', item: '사과' },
    '가람이 사과를 샀습니다.',
  ],
  [
    '몬스터 상점 구입',
    { type: 'merchant:result', merchant: '행상', item: '사과', amount: 3 },
    '당신은 행상에게 3냥을 줍니다. 행상이 "고맙습니다. 여기 사과가 있습니다."라고 말합니다.',
  ],
  [
    '몬스터 상점 관찰',
    { type: 'merchant:observed', actor: GARAM, merchant: '행상', item: '사과', amount: 3 },
    '가람이 행상에게 사과를 구입할 돈 3냥을 줍니다.',
  ],
  [
    '보관 목록',
    { type: 'bank:result', action: 'store', items: ['방패', '칼'] },
    '당신은 방패, 칼을 보관시켰습니다.',
  ],
  [
    '보관 관찰',
    { type: 'bank:observed', actor: GARAM, action: 'store', items: ['방패', '칼'] },
    '가람이 방패, 칼을 보관시켰습니다.',
  ],
  [
    '받아 관찰',
    { type: 'bank:observed', actor: GARAM, action: 'retrieve', items: ['칼', '방패'] },
    '가람이 칼, 방패를 받았습니다.',
  ],
  [
    '받자마자 사라진 물건',
    { type: 'bank:result', action: 'retrieve', items: ['부적'], vanished: ['부적'] },
    '당신은 부적을 받았습니다.\n부적이 사라졌습니다.',
  ],
  [
    '건네기',
    {
      type: 'item:given',
      recipientName: '나래',
      recipientKind: 'player',
      itemName: '사과',
      amount: null,
    },
    '당신은 나래님에게 사과를 줍니다.',
  ],
  [
    '태우기',
    { type: 'item:incinerated', itemName: '단검', jackpot: false },
    '당신은 단검을 태웠습니다. 당신은 약간의 상금과 경험을 받았습니다.',
  ],
]

describe('물건 이름 뒤 조사', () => {
  it.each(ITEM_CASES)('물건: %s', (_label, event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it.each(EQUIP_CASES)('착용: %s', (_label, event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it.each(BOUNCE_CASES)('튕김: %s', (_label, event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it.each(ITEM_USE_CASES)('물건 사용: %s', (_label, event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it.each(TRADE_CASES)('거래·은행·건네기: %s', (_label, event, expected) => {
    expect(describeEvent(event)).toBe(expected)
  })
})
