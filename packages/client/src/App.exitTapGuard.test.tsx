import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { alignClocks } from './test/alignedClock.testutil'
import { emit } from './test/appHarness.testutil'
import { PHONE, renderRoom, SELF, tap } from './test/phoneKeyboard.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'

// 터치 화면에서 두드리던 자리로 다른 버튼이 온 때(exit-tap-guard 스펙 §3)에 나간 프레임을 본다. 출구 줄의 경계는
// ExitRow.test.tsx가 본다.

const move = (direction: string) => ({ type: 'world:move', direction })
const roomWith = (...exits: string[]) =>
  roomEvent(makeRoom({ roomId: 2, exits, occupants: [SELF] }))

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE, { coarse: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

alignClocks(1_000_000)

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)
/** 100ms마다 이어 누른다. tap은 늘 같은 자리를 누른다. */
const drum = (name: string, times: number) => {
  for (let i = 0; i < times; i += 1) {
    wait(100)
    tap(name)
  }
}

describe('App 터치 화면에서 두드리던 손가락과 출구 줄', () => {
  it('누르던 자리로 온 다른 출구는 이어 눌러도 나가지 않고, 700ms를 쉬면 나간다', () => {
    const { socket, frames } = renderRoom()
    tap('북')
    emit(socket, roomWith('동', '남'))

    drum('동', 10)
    expect(frames()).toEqual([move('북')])

    wait(700)
    tap('동')
    expect(frames()).toEqual([move('북'), move('동')])
  })

  it('옮긴 방에도 있는 같은 출구는 누른 만큼 나간다', () => {
    const { socket, frames } = renderRoom()
    tap('북')
    emit(socket, roomWith('북', '남'))

    drum('북', 3)
    expect(frames()).toEqual([move('북'), move('북'), move('북'), move('북')])
  })

  it('마우스로 쓰는 좁은 창에서는 누르던 자리로 온 다른 출구가 바로 나간다', () => {
    viewport.setCoarse(false)
    const { socket, frames } = renderRoom()
    tap('북')
    emit(socket, roomWith('동', '남'))

    tap('동')
    expect(frames()).toEqual([move('북'), move('동')])
  })
})
