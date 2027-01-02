// 상한에 잘려 보이지 않는 이름이 더 있는지의 규칙(suggestion-button-cues 스펙 §3.2). 기대값은 리터럴로 적는다.
import { describe, expect, it } from 'vitest'

import { makeItemView } from '../test/inventoryFixtures.testutil.js'
import { makeCreatures, makeEmptyRoom } from '../test/roomFixtures.testutil.js'
import { makeSpell } from '../test/spellFixtures.testutil.js'
import type { RoomState } from '../transport/roomState.js'
import { moreFor } from './suggestions.js'

interface World {
  readonly creatures?: readonly string[]
  /** 본인 `나`는 늘 있다. */
  readonly people?: readonly string[]
  readonly carried?: readonly string[]
  readonly items?: readonly string[]
  readonly exits?: readonly string[]
  readonly spells?: readonly string[]
  readonly services?: RoomState['services']
  readonly obscured?: RoomState['obscured']
}

function more(text: string, world: World = {}) {
  const { creatures = [], people = [], carried = [], items = [], exits = [], spells = [] } = world
  return moreFor({
    text,
    room: makeEmptyRoom({
      exits: [...exits],
      creatures: makeCreatures(creatures),
      occupants: ['나', ...people].map((name) => ({ characterId: `c-${name}`, name })),
      items: items.map((name, i) => ({ instanceId: `i${String(i)}`, name })),
      services: world.services ?? [],
      ...(world.obscured === undefined ? {} : { obscured: world.obscured }),
    }),
    inventory: carried.map((name, i) => makeItemView({ id: `o${String(i)}`, name })),
    selfCharacterId: 'c-나',
    knownSpells: spells.map((name) => makeSpell({ name })),
  })
}

describe('빈 입력줄', () => {
  const four: World = { creatures: ['해적', '들쥐'], people: ['타이'], items: ['돌'] }

  it('방의 대상이 셋이면 null이다', () => {
    expect(more('', { ...four, items: [] })).toBeNull()
  })

  it.each(['', '   '])('%j: 방의 대상이 넷이면 room이다', (text) => {
    expect(more(text, four)).toBe('room')
  })

  it('상점에서도 셋이면 null, 넷이면 room이다', () => {
    expect(more('', { ...four, items: [], services: ['shop'] })).toBeNull()
    expect(more('', { ...four, services: ['shop'] })).toBe('room')
  })

  it('넷이어도 이름과 부름말이 같은 것이 겹쳐 셋이면 null이다', () => {
    const world = { creatures: ['타이', '해적'], people: ['타이'], items: ['돌'] }
    expect(more('', world)).toBeNull()
  })

  it('소지품은 세지 않는다', () => {
    const carried = ['단검', '장검', '방패', '투구', '갑옷']
    expect(more('', { carried })).toBeNull()
    expect(more('', { ...four, items: [], carried })).toBeNull()
  })

  it.each(['dark', 'blind'] as const)('%s: 가려진 방이면 null이다', (obscured) => {
    expect(more('', { ...four, obscured })).toBeNull()
  })

  it('방이 없으면 null이다', () => {
    const input = { room: null, inventory: null, selfCharacterId: null, knownSpells: null }
    expect(moreFor({ text: '', ...input })).toBeNull()
  })
})

describe('이름을 치는 중', () => {
  const five: World = {
    creatures: ['가재', '가물치'],
    people: ['가람'],
    carried: ['가죽 신'],
    items: ['가위'],
  }

  it('맞는 이름이 다섯이면 null이다', () => {
    expect(more('가', five)).toBeNull()
  })

  it('맞는 이름이 여섯이면 names다', () => {
    expect(more('가', { ...five, items: ['가위', '가지'] })).toBe('names')
  })

  it('이름과 부름말이 같은 것이 겹쳐 다섯이면 null이다', () => {
    expect(more('가', { ...five, carried: ['가죽 신', '가위'] })).toBeNull()
  })

  it('주문의 이름도 센다', () => {
    expect(more('가', { ...five, spells: ['회복'] })).toBeNull()
    expect(more('가', { ...five, spells: ['가호'] })).toBe('names')
  })

  it('출구의 가는 세지 않는다', () => {
    expect(more('가', { ...five, exits: ['가'] })).toBeNull()
  })
})

describe('이름 버튼이 없는 글', () => {
  // `가`로 시작하는 이름도, 방의 대상도 상한보다 많다.
  const many: World = { creatures: ['가', '가재', '가물치', '가오리', '가자미', '가마귀', '가시'] }

  it.each(['가', '가 ', '가 공', '가재'])('%j: 대상을 고른 뒤면 null이다', (text) => {
    expect(more(text, many)).toBeNull()
  })

  it.each(['!', '!가'])('%j: !로 시작하면 null이다', (text) => {
    expect(more(text, many)).toBeNull()
  })

  it.each(['안녕 여러분', '먹어'])('%j: 어디에도 맞지 않으면 null이다', (text) => {
    expect(more(text, many)).toBeNull()
  })
})
