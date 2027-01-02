import { fireEvent, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { alignClocks } from './test/alignedClock.testutil'
import { emit } from './test/appHarness.testutil'
import { pickMenu } from './test/gameMenu.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import { PHONE, renderRoom, SELF, tapPanel } from './test/phoneKeyboard.testutil'
import { makeCreatures, makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'

// 소지품 패널에서 두드리던 자리로 다른 물약의 `마셔`가 온 때(self-panel-tap-guard 스펙 §3)에 나간 프레임을 본다. 막는
// 규칙의 경계는 InventoryPanel.tapGuard.test.tsx가 본다.

const drink = (objectId: string) => ({ type: 'item:drink', objectId })
const potion = (id: string, name: string) => makeItemView({ id, name, useVerb: 'drink' })
const POTIONS = inventorySnapshotEvent('entry', [
  potion('p1', '빨간 물약'),
  potion('p2', '파란 물약'),
])
const removed = (id: string) => ({ type: 'inventory:removed', ids: [id] })

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE, { coarse: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

alignClocks(1_000_000)

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)

const selfPanel = () => {
  const panel = document.getElementById('self-panel')
  if (panel === null) throw new Error('소지품 패널이 없다')
  return panel
}
/** 소지품 패널의 버튼을 누른다. 같은 이름이 여럿이면 첫째고, 늘 같은 자리다. */
const tapSelf = (name: string) => {
  const [first] = within(selfPanel()).getAllByRole('button', { name })
  if (first === undefined) throw new Error('소지품 패널에 버튼이 없다')
  fireEvent.click(first, { detail: 1 })
}

/** 소지품 패널을 열어 `빨간 물약`을 마시고, 그것이 없어져 `파란 물약`이 첫 행이 된 화면. */
const renderDrunk = () => {
  const view = renderRoom(POTIONS)
  pickMenu('소지품')
  tapSelf('마셔')
  expect(view.frames()).toEqual([drink('p1')])
  emit(view.socket, removed('p1'))
  return view
}

describe('App 소지품 패널에서 두드리던 손가락', () => {
  it('누르던 자리로 온 다른 물약의 마셔는 이어 눌러도 나가지 않고, 700ms를 쉬면 나간다', () => {
    const { frames } = renderDrunk()

    for (let i = 0; i < 10; i += 1) {
      wait(100)
      tapSelf('마셔')
    }
    expect(frames()).toEqual([drink('p1')])

    wait(700)
    tapSelf('마셔')
    expect(frames()).toEqual([drink('p1'), drink('p2')])
  })

  it('패널을 닫고 700ms 안에 메뉴로 다시 열어도 막는다', () => {
    const { frames } = renderDrunk()
    wait(100)
    tapSelf('닫기')
    expect(selfPanel()).not.toBeVisible()
    wait(100)
    pickMenu('소지품')
    expect(selfPanel()).toBeVisible()

    wait(100)
    tapSelf('마셔')

    expect(frames()).toEqual([drink('p1')])
  })

  it('이름이 같은 물약은 이어 마시는 대로 모두 나간다', () => {
    const ids = ['p1', 'p2', 'p3']
    const { frames, socket } = renderRoom(
      inventorySnapshotEvent(
        'entry',
        ids.map((id) => potion(id, '빨간 물약')),
      ),
    )
    pickMenu('소지품')

    for (const id of ids) {
      tapSelf('마셔')
      emit(socket, removed(id))
      wait(100)
    }

    expect(frames()).toEqual(ids.map(drink))
  })

  it('방 패널에서 공격한 뒤 700ms 안에 소지품 패널을 열어 누른 마셔는 바로 나간다', () => {
    const room = makeRoom({ occupants: [SELF], creatures: makeCreatures(['해적']) })
    const { frames } = renderRoom(roomEvent(room), POTIONS)
    pickMenu('방')
    tapPanel('공격')
    wait(100)
    tapPanel('닫기')
    wait(100)
    pickMenu('소지품')

    wait(100)
    tapSelf('마셔')

    expect(frames()).toEqual([{ type: 'combat:attack', instanceId: 'm0' }, drink('p1')])
  })

  it('마우스로 쓰는 좁은 창에서는 다른 물약의 마셔가 바로 나간다', () => {
    viewport.setCoarse(false)
    const { frames } = renderDrunk()

    tapSelf('마셔')

    expect(frames()).toEqual([drink('p1'), drink('p2')])
  })
})
