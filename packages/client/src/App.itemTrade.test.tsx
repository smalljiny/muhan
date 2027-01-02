import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { alignClocks } from './test/alignedClock.testutil'
import { carriedRow, emit, hello } from './test/appHarness.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import { commandTexts, disconnect, renderWith } from './test/optionsTable.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { RoomState } from './transport/roomState'

// 전당포와 수리점의 소지품 패널에서 가치, 팔아, 수리를 누를 때 나가는 프레임과 로그의 글(pawn-repair-buttons 스펙 §3.4).
// 묻는 줄의 여닫기는 InventoryPanel.trade.test.tsx가, 실제 배치는 e2e/itemTrade.spec.ts가 본다.

const DESKTOP = 1440
const WAITING = '값을 묻는 중…'

const dagger = (id: string) => makeItemView({ id, name: '단검', equipVerb: 'wield' })
const ITEMS = [dagger('d1'), dagger('d2'), makeItemView({ id: 's1', name: '횃불' })]
const INVENTORY = inventorySnapshotEvent('entry', ITEMS)

const roomWith = (...services: RoomState['services']) => roomEvent(makeRoom({ services }))
const shop = (action: string, objectId: string) => ({ type: 'item:shop', action, objectId })
const valued = (objectId: string, valueKind: 'pawn' | 'repair', amount = 50) => ({
  type: 'shop:result',
  action: 'value',
  item: '단검',
  amount,
  valueKind,
  objectId,
})

const rowButton = (item: string, name: string) =>
  within(carriedRow(item)).getByRole('button', { name })
const queryLine = () => screen.queryByRole('group', { name: '단검' })
const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)
/** 마우스로 누른다. 늘 같은 자리다. */
const click = (item: string, name: string) => fireEvent.click(rowButton(item, name), { detail: 1 })
/** 바뀐 것을 읽고 나서 누른다. */
const clickAfterRest = (item: string, name: string) => {
  wait(1000)
  click(item, name)
}

beforeEach(() => {
  stubViewport(DESKTOP)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

alignClocks(1_000_000)

describe('App 전당포와 수리점의 소지품', () => {
  it.each([
    ['전당포', 'pawn', '팔아', 'sell', '하나를 50냥에 팔까요?'],
    ['수리점', 'repair', '수리', 'repair', '수리비는 50냥입니다. 고치다 부서질 수 있습니다.'],
  ] as const)(
    '%s: 가치를 묻고 값을 본 뒤 묶음의 첫 물건을 보내며, 로그에 같은 일을 하는 글이 남는다',
    (_name, facility, label, action, text) => {
      const { socket, frames } = renderWith(roomWith(facility), INVENTORY)

      click('단검', '가치')
      expect(frames()).toEqual([shop('value', 'd1')])
      expect(queryLine()).toHaveTextContent(WAITING)
      emit(socket, valued('d1', facility))
      expect(queryLine()).toHaveTextContent(text)
      clickAfterRest('단검', label)

      expect(frames()).toEqual([shop('value', 'd1'), shop(action, 'd1')])
      expect(commandTexts()).toEqual(['단검 가치', `단검 ${label}`])
      expect(queryLine()).toBeNull()
    },
  )

  it('마우스로 팔아를 이어 눌러 그 자리로 다음 행의 버려가 와도 나가지 않는다', () => {
    const { socket, frames } = renderWith(
      roomWith('pawn'),
      inventorySnapshotEvent('entry', ITEMS.slice(1)),
    )
    click('단검', '가치')
    emit(socket, valued('d2', 'pawn'))
    clickAfterRest('단검', '팔아')
    const sold = [shop('value', 'd2'), shop('sell', 'd2')]
    expect(frames()).toEqual(sold)
    emit(socket, { type: 'inventory:removed', ids: ['d2'] })

    wait(100)
    click('횃불', '버려')
    expect(frames()).toEqual(sold)

    clickAfterRest('횃불', '버려')
    expect(frames()).toEqual([...sold, { type: 'item:drop', objectId: 's1' }])
  })

  it('끊긴 동안 줄과 값이 남되 팔 수 없고, 재개하면 줄은 닫혀 있고 다시 물으면 값이 바로 보인다', () => {
    const { socket, frames } = renderWith(roomWith('pawn'), INVENTORY)
    click('단검', '가치')
    emit(socket, valued('d1', 'pawn'))

    disconnect(socket)
    expect(queryLine()).toHaveTextContent('하나를 50냥에 팔까요?')
    expect(rowButton('단검', '팔아')).toBeDisabled()

    act(() => screen.getByRole('button', { name: '재연결' }).click())
    hello(socket)
    emit(socket, { type: 'session:resumed', characterId: 'c1' })
    emit(socket, roomWith('pawn'))
    emit(socket, INVENTORY)
    // 협상하는 동안 게임 화면이 없어져 연 줄도 없어진다.
    expect(queryLine()).toBeNull()

    clickAfterRest('단검', '가치')
    expect(queryLine()).toHaveTextContent('하나를 50냥에 팔까요?')
    expect(frames().filter((it) => JSON.stringify(it).includes('sell'))).toEqual([])
  })

  it('방이 가려지면 가치와 줄이 없어지고, 다시 보여도 줄은 나오지 않는다', () => {
    const { socket } = renderWith(roomWith('pawn'), INVENTORY)
    click('단검', '가치')
    emit(socket, valued('d1', 'pawn'))
    expect(queryLine()).toBeInTheDocument()

    emit(socket, roomWith())
    expect(queryLine()).toBeNull()
    expect(screen.queryByRole('button', { name: '가치' })).toBeNull()

    emit(socket, roomWith('pawn'))
    expect(rowButton('단검', '가치')).toHaveAttribute('aria-expanded', 'false')
    expect(queryLine()).toBeNull()
  })

  it('전당포이면서 수리점인 방에서는 전당포로 본다', () => {
    const { socket } = renderWith(roomWith('pawn', 'repair'), INVENTORY)
    click('횃불', '가치')
    emit(socket, { ...valued('s1', 'pawn'), item: '횃불' })

    expect(screen.getByRole('group', { name: '횃불' })).toHaveTextContent('50냥에 팔까요?')
  })
})
