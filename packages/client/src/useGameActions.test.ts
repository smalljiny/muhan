import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { connectedHarness, sentFrames } from './test/wsHarness.testutil'
import { useGameActions, type GameActions } from './useGameActions'

// 버튼 조작이 남기는 명령 줄(web-client-command-log 스펙 §3.2·§3.3). 프레임은 id로 보내고 글은 로그에만 쓴다.

const ROOM = makeRoom({
  exits: ['북', '낡은 다리'],
  creatures: [
    { instanceId: 'm1', name: '작은 거미', level: 1, unkillable: false },
    { instanceId: 'm2', name: '작은 쥐', level: 1, unkillable: false },
    { instanceId: 'm3', name: '계석치무', level: 125, unkillable: false },
    { instanceId: 'm4', name: '계석치무', level: 25, unkillable: true },
    { instanceId: 'm5', name: '대장장이', level: 25, unkillable: true },
  ],
  items: [
    { instanceId: 'i1', name: '낡은 방패' },
    { instanceId: 'i2', name: '낡은 갑옷' },
  ],
  // 본인(c1)의 이름도 `나래`로 시작한다. 서버는 본인도 번호에 센다.
  occupants: [
    { characterId: 'c1', name: '나래별' },
    { characterId: 'c2', name: '나래' },
  ],
})

// 착용한 것은 버리고 쓰고 입는 동사의 번호에 들지 않고, 벗어는 받은 순서가 아니라 슬롯 순서로 센다.
const INVENTORY = [
  makeItemView({ id: 'w19', name: '붉은 검', equipped: true, slot: 19 }),
  makeItemView({ id: 'w6', name: '붉은 투구', equipped: true, slot: 6 }),
  makeItemView({ id: 'o1', name: '붉은 물약' }),
  makeItemView({ id: 'o2', name: '붉은 두루마리' }),
  makeItemView({ id: 'o3', name: '붉은 막대' }),
]

function setup({ withWorld = true } = {}) {
  const { client, last } = connectedHarness()
  const socket = last()
  if (withWorld) {
    socket.emit({ type: 'session:entered', characterId: 'c1' })
    socket.emit(roomEvent(ROOM))
    socket.emit(inventorySnapshotEvent('entry', INVENTORY))
  }
  socket.sent = []
  const hook = renderHook((props) => useGameActions(props.client), { initialProps: { client } })
  const texts = () => client.getSnapshot().commands.map(({ text }) => text)
  return { client, socket, hook, actions: hook.result.current, texts }
}

interface Case {
  readonly press: (actions: GameActions) => boolean
  readonly frame: Readonly<Record<string, unknown>>
  readonly text: string
}

// 타입이 GameActions의 콜백을 빠짐없이 요구한다.
const CASES: Readonly<Record<keyof GameActions, readonly Case[]>> = {
  move: [
    { press: (a) => a.move('북'), frame: { type: 'world:move', direction: '북' }, text: '북' },
    {
      press: (a) => a.move('낡은 다리'),
      frame: { type: 'world:move', direction: '낡은 다리' },
      text: '낡은 가',
    },
  ],
  attack: [
    {
      press: (a) => a.attack('m1'),
      frame: { type: 'combat:attack', instanceId: 'm1' },
      text: '작은 공격',
    },
    {
      press: (a) => a.attack('m2'),
      frame: { type: 'combat:attack', instanceId: 'm2' },
      text: '작은 2 공격',
    },
  ],
  talk: [
    {
      press: (a) => a.talk('m5'),
      frame: { type: 'talk:ask', instanceId: 'm5' },
      text: '대장장이 대화',
    },
    // 서버는 해칠 수 있는 몬스터도 함께 센다.
    {
      press: (a) => a.talk('m4'),
      frame: { type: 'talk:ask', instanceId: 'm4' },
      text: '계석치무 2 대화',
    },
  ],
  getItem: [
    {
      press: (a) => a.getItem('i2'),
      frame: { type: 'item:get', instanceId: 'i2' },
      text: '낡은 2 주워',
    },
  ],
  dropItem: [
    {
      press: (a) => a.dropItem('o1'),
      frame: { type: 'item:drop', objectId: 'o1' },
      text: '붉은 버려',
    },
  ],
  removeItem: [
    {
      press: (a) => a.removeItem('w6'),
      frame: { type: 'item:remove', objectId: 'w6' },
      text: '붉은 벗어',
    },
    {
      press: (a) => a.removeItem('w19'),
      frame: { type: 'item:remove', objectId: 'w19' },
      text: '붉은 2 벗어',
    },
  ],
  activateItem: [
    {
      press: (a) => a.activateItem('drink', 'o1'),
      frame: { type: 'item:drink', objectId: 'o1' },
      text: '붉은 마셔',
    },
    {
      press: (a) => a.activateItem('read', 'o2'),
      frame: { type: 'item:read', objectId: 'o2' },
      text: '붉은 2 읽어',
    },
    {
      press: (a) => a.activateItem('zap', 'o3'),
      frame: { type: 'item:use', objectId: 'o3' },
      text: '붉은 3 사용',
    },
  ],
  equipItem: [
    {
      press: (a) => a.equipItem('wear', 'o1'),
      frame: { type: 'item:wear', objectId: 'o1' },
      text: '붉은 입어',
    },
    {
      press: (a) => a.equipItem('wield', 'o2'),
      frame: { type: 'item:wield', objectId: 'o2' },
      text: '붉은 2 무장',
    },
    {
      press: (a) => a.equipItem('hold', 'o3'),
      frame: { type: 'item:hold', objectId: 'o3' },
      text: '붉은 3 쥐어',
    },
  ],
  tradeItem: [
    {
      press: (a) => a.tradeItem('value', 'o1'),
      frame: { type: 'item:shop', action: 'value', objectId: 'o1' },
      text: '붉은 가치',
    },
    {
      press: (a) => a.tradeItem('sell', 'o2'),
      frame: { type: 'item:shop', action: 'sell', objectId: 'o2' },
      text: '붉은 2 팔아',
    },
    {
      press: (a) => a.tradeItem('repair', 'o3'),
      frame: { type: 'item:shop', action: 'repair', objectId: 'o3' },
      text: '붉은 3 수리',
    },
  ],
  // 로그의 글을 그대로 치면 모두 지우지만, 버튼은 고른 편지의 id를 늘 싣는다.
  deleteLetters: [
    {
      press: (a) => a.deleteLetters(['l1', 'l2']),
      frame: { type: 'mail:delete', letterIds: ['l1', 'l2'] },
      text: '편지삭제',
    },
  ],
  train: [{ press: (a) => a.train(), frame: { type: 'progress:train' }, text: '수련' }],
  flee: [{ press: (a) => a.flee(), frame: { type: 'combat:flee' }, text: '도망' }],
  hide: [{ press: (a) => a.hide(), frame: { type: 'world:hide' }, text: '숨어' }],
  upDmg: [{ press: (a) => a.upDmg(), frame: { type: 'combat:upDmg' }, text: '잠력격발' }],
  viewMap: [
    { press: (a) => a.viewMap(), frame: { type: 'map:view', id: 'map:view:1' }, text: '지도' },
  ],
  cast: [
    {
      press: (a) => a.cast('화염', { kind: 'self' }),
      frame: { type: 'progress:cast', spell: '화염' },
      text: '화염 주문',
    },
    {
      press: (a) => a.cast('화염', { kind: 'creature', instanceId: 'm2' }),
      frame: { type: 'progress:cast', spell: '화염', instanceId: 'm2' },
      text: '화염 작은 2 주문',
    },
    {
      press: (a) => a.cast('화염', { kind: 'player', characterId: 'c2' }),
      frame: { type: 'progress:cast', spell: '화염', characterId: 'c2' },
      text: '화염 나래 2 주문',
    },
  ],
}

const ALL_CASES = Object.values(CASES).flat()

const MISSING: readonly [string, (actions: GameActions) => boolean][] = [
  ['출구', (a) => a.move('없음')],
  ['공격', (a) => a.attack('없음')],
  ['대화', (a) => a.talk('없음')],
  ['주워', (a) => a.getItem('없음')],
  ['버려', (a) => a.dropItem('없음')],
  ['벗어', (a) => a.removeItem('없음')],
  ['마셔', (a) => a.activateItem('drink', '없음')],
  ['읽어', (a) => a.activateItem('read', '없음')],
  ['사용', (a) => a.activateItem('zap', '없음')],
  ['입어', (a) => a.equipItem('wear', '없음')],
  ['무장', (a) => a.equipItem('wield', '없음')],
  ['쥐어', (a) => a.equipItem('hold', '없음')],
  ['가치', (a) => a.tradeItem('value', '없음')],
  ['팔아', (a) => a.tradeItem('sell', '없음')],
  ['수리', (a) => a.tradeItem('repair', '없음')],
  ['몬스터에게 주문', (a) => a.cast('화염', { kind: 'creature', instanceId: '없음' })],
  ['사람에게 주문', (a) => a.cast('화염', { kind: 'player', characterId: '없음' })],
]

describe('useGameActions', () => {
  it.each(ALL_CASES)('$text: 프레임 하나를 보내고 한 줄 남긴다', ({ press, frame, text }) => {
    const { socket, actions, texts } = setup()

    expect(press(actions)).toBe(true)

    expect(sentFrames(socket)).toEqual([frame])
    expect(texts()).toEqual([text])
  })

  it.each(ALL_CASES)('$text: 보내지 못하면 남기지 않는다', ({ press, text }) => {
    const { socket, actions, texts } = setup()
    socket.sendError = new Error('보내기 실패')

    expect(press(actions)).toBe(false)
    expect(texts()).toEqual([])

    socket.sendError = null
    expect(press(actions)).toBe(true)
    expect(texts()).toEqual([text])
  })

  it.each(MISSING)('%s: 목록에서 찾지 못한 대상은 보내기만 한다', (_name, press) => {
    const { socket, actions, texts } = setup()

    expect(press(actions)).toBe(true)

    expect(sentFrames(socket)).toHaveLength(1)
    expect(texts()).toEqual([])
  })

  it.each(MISSING)('%s: 방과 소지품을 받기 전에도 보내기만 한다', (_name, press) => {
    const { socket, actions, texts } = setup({ withWorld: false })

    expect(press(actions)).toBe(true)

    expect(sentFrames(socket)).toHaveLength(1)
    expect(texts()).toEqual([])
  })

  it('지도의 답을 기다리는 동안에는 보내지도 남기지도 않는다', () => {
    const { socket, actions, texts } = setup()
    actions.viewMap()

    expect(actions.viewMap()).toBe(false)

    expect(sentFrames(socket)).toHaveLength(1)
    expect(texts()).toEqual(['지도'])
  })

  it('누른 순간의 목록으로 번호를 센다', () => {
    const { socket, actions, texts } = setup()

    socket.emit(roomEvent({ ...ROOM, creatures: ROOM.creatures.slice(1) }))
    actions.attack('m2')

    expect(texts()).toEqual(['작은 공격'])
  })

  // 서버(isSlotted)는 슬롯이 없거나 범위 밖인 장비를 번호에 세지 않는다.
  describe.each([
    ['슬롯이 없는', null],
    ['슬롯이 범위보다 작은', -1],
    ['슬롯이 범위보다 큰', 20],
  ])('%s 장비', (_name, slot) => {
    const broken = makeItemView({ id: 'w0', name: '붉은 고리', equipped: true, slot })
    const setupBroken = () => {
      const result = setup()
      result.socket.emit(inventorySnapshotEvent('list', [broken, ...INVENTORY]))
      return result
    }

    it('앞에 있어도 벗어의 번호가 밀리지 않는다', () => {
      const { actions, texts } = setupBroken()

      actions.removeItem('w6')
      actions.removeItem('w19')

      expect(texts()).toEqual(['붉은 벗어', '붉은 2 벗어'])
    })

    it('벗으면 보내기만 한다', () => {
      const { socket, actions, texts } = setupBroken()

      expect(actions.removeItem('w0')).toBe(true)

      expect(sentFrames(socket)).toEqual([{ type: 'item:remove', objectId: 'w0' }])
      expect(texts()).toEqual([])
    })
  })

  it('client가 같으면 같은 객체다', () => {
    const { client, hook } = setup()
    const first = hook.result.current

    hook.rerender({ client })
    expect(hook.result.current).toBe(first)

    hook.rerender({ client: connectedHarness().client })
    expect(hook.result.current).not.toBe(first)
  })
})
