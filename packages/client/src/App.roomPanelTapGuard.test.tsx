import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { alignClocks } from './test/alignedClock.testutil'
import { emit } from './test/appHarness.testutil'
import { pickMenu } from './test/gameMenu.testutil'
import { PHONE, renderRoom, roomPanel, SELF, tapPanel } from './test/phoneKeyboard.testutil'
import { makeCreatures, makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'

// 방 패널에서 두드리던 자리로 다른 몬스터의 `공격`이 온 때(room-panel-tap-guard 스펙 §3)에 나간 프레임을 본다. 막는
// 규칙의 경계는 RoomPanel.tapGuard.test.tsx가 본다.

const attack = (instanceId: string) => ({ type: 'combat:attack', instanceId })
const CREATURES = makeCreatures(['해적', '상인'])
const roomWith = (creatures: typeof CREATURES) =>
  roomEvent(makeRoom({ occupants: [SELF], creatures }))

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE, { coarse: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

alignClocks(1_000_000)

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)

/** 방 패널을 열어 `해적`을 공격하고, `해적`이 사라져 `상인`이 첫 행이 된 화면. */
const renderKilled = () => {
  const view = renderRoom(roomWith(CREATURES))
  pickMenu('방')
  tapPanel('공격')
  expect(view.frames()).toEqual([attack('m0')])
  emit(view.socket, roomWith(CREATURES.slice(1)))
  return view
}

describe('App 방 패널에서 두드리던 손가락', () => {
  it('누르던 자리로 온 다른 몬스터의 공격은 이어 눌러도 나가지 않고, 700ms를 쉬면 나간다', () => {
    const { frames } = renderKilled()

    // tapPanel은 늘 같은 자리를 누른다.
    for (let i = 0; i < 10; i += 1) {
      wait(100)
      tapPanel('공격')
    }
    expect(frames()).toEqual([attack('m0')])

    wait(700)
    tapPanel('공격')
    expect(frames()).toEqual([attack('m0'), attack('m1')])
  })

  it('패널을 닫고 700ms 안에 메뉴로 다시 열어도 막는다', () => {
    const { frames } = renderKilled()
    wait(100)
    tapPanel('닫기')
    expect(roomPanel()).not.toBeVisible()
    wait(100)
    pickMenu('방')
    expect(roomPanel()).toBeVisible()

    wait(100)
    tapPanel('공격')

    expect(frames()).toEqual([attack('m0')])
  })

  it('마우스로 쓰는 좁은 창에서는 다른 몬스터의 공격이 바로 나간다', () => {
    viewport.setCoarse(false)
    const { frames } = renderKilled()

    tapPanel('공격')

    expect(frames()).toEqual([attack('m0'), attack('m1')])
  })
})
