import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import type { OptionsDisplay } from '../transport/optionsState'
import type { LoggedCommand, LoggedEvent } from '../transport/wsClient'
import { gameLogItems, lastVisibleSeq, type GameLogView } from './gameLogRows'
import type { CharacterOptionsEvent, ShopListEvent } from './logTable'
import type { ChatStreamChannel } from './streamChannel'

// 설정 목록의 항목(web-client-options-table 스펙 §3.2·§3.3) — 받을 때 적어 둔 대로 표, 한 줄, 없음으로 그린다.

const OPTIONS: CharacterOptionsEvent = {
  type: 'character:options',
  tells: false,
  broadcast: true,
  cheer: true,
  wimpy: 50,
  familyRecall: false,
}
const SHOP: ShopListEvent = { type: 'shop:list', items: [{ name: '단검', price: 30, kind: null }] }
const room = (roomId: number) => roomEvent(makeRoom({ roomId }))

const HIDDEN: OptionsDisplay = { kind: 'hidden' }
const TABLE: OptionsDisplay = { kind: 'table' }
const CHANGED: OptionsDisplay = { kind: 'changed', keys: ['tells', 'wimpy'] }

const at = (seq: number, event: ServerEvent, optionsDisplay?: OptionsDisplay): LoggedEvent =>
  optionsDisplay === undefined ? { seq, event } : { seq, event, optionsDisplay }

function itemsOf(
  events: readonly LoggedEvent[],
  tab: GameLogView['tab'] = 'all',
  commands?: readonly LoggedCommand[],
) {
  const view = { tab, hidden: new Set<ChatStreamChannel>(), selfCharacterId: 'c1' }
  return gameLogItems(events, view, commands)
}
const tablesOf = (events: readonly LoggedEvent[]) =>
  itemsOf(events).flatMap((item) =>
    item.kind === 'table' ? [[item.seq, item.here, item.latest]] : [],
  )

describe('gameLogItems 설정 목록', () => {
  it('적어 둔 것이 표이거나 없으면 받은 이벤트를 지닌 표다', () => {
    const table = { kind: 'table', event: OPTIONS, nextNumber: null, here: true }
    expect(itemsOf([at(0, OPTIONS, TABLE), at(1, OPTIONS)])).toEqual([
      { ...table, seq: 0, latest: false },
      { ...table, seq: 1, latest: true },
    ])
  })

  it('바뀐 것이면 그것만 적은 줄이다', () => {
    expect(itemsOf([at(3, OPTIONS, CHANGED)])).toEqual([
      { kind: 'line', seq: 3, event: OPTIONS, text: '이야기듣기: 미설정 · 도망수치: 50' },
    ])
  })

  it('숨긴 것이면 항목이 없다', () => {
    expect(itemsOf([at(0, OPTIONS, HIDDEN)])).toEqual([])
  })

  it('전투와 대화 탭에는 표도 줄도 없다', () => {
    const events = [at(0, OPTIONS, TABLE), at(1, OPTIONS, CHANGED)]
    expect(itemsOf(events, 'combat')).toEqual([])
    expect(itemsOf(events, 'chat')).toEqual([])
  })
})

describe('gameLogItems 설정 표와 방', () => {
  it('다른 방에서 받았어도 듣고, 방과 상관없이 가장 최근 것이 하나다', () => {
    const events = [at(0, room(1)), at(1, OPTIONS), at(2, room(2)), at(3, OPTIONS), at(4, room(1))]
    expect(tablesOf(events)).toEqual([
      [1, true, false],
      [3, true, true],
    ])
  })

  it('뒤에 숨긴 목록이나 바뀐 줄이 와도 가장 최근 표가 그대로다', () => {
    const events = [at(0, OPTIONS), at(1, OPTIONS, HIDDEN), at(2, OPTIONS, CHANGED)]
    expect(tablesOf(events)).toEqual([[0, true, true]])
  })

  it('다른 종류의 표는 전과 같이 방을 본다', () => {
    const events = [at(0, room(1)), at(1, SHOP), at(2, OPTIONS), at(3, room(2))]
    expect(tablesOf(events)).toEqual([
      [1, false, false],
      [2, true, true],
    ])
  })
})

describe('lastVisibleSeq 설정 목록', () => {
  const lastOf = (events: readonly LoggedEvent[]) => lastVisibleSeq(itemsOf(events), 'c1')

  it('표와 바뀐 줄은 세고 숨긴 것은 세지 않는다', () => {
    expect(lastOf([at(0, SHOP), at(1, OPTIONS)])).toBe(1)
    expect(lastOf([at(0, SHOP), at(1, OPTIONS, CHANGED)])).toBe(1)
    expect(lastOf([at(0, SHOP), at(1, OPTIONS, HIDDEN)])).toBe(0)
  })
})
