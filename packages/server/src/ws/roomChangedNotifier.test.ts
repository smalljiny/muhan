import { describe, it, expect, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import { makeCreature, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { projectRoomView } from '../world/roomView.js'
import { createRoomChangedNotifier } from './roomChangedNotifier.js'
import type { SendToRoom } from './roomBroadcast.js'

/**
 * roomChangedNotifier — 틱 처리(wander-out·scavenge·random 스폰)로 방 표시 내용이 바뀌면 그 방 점유자 전원에게
 * 새 `world:room` 뷰를 보낸다. 뷰 생성 실패는 로그 1건으로 삼키고, 어떤 경우에도 던지지 않는다
 * (라운드 통지기 `sendRoomViews` 관례).
 */

function fixture() {
  const sendToRoom = vi.fn<SendToRoom>()
  const error = vi.fn()
  const names = new Map([['p1', '갑돌']])
  const resolveCharacterName = vi.fn((id: string) => names.get(id))
  const notify = createRoomChangedNotifier({ sendToRoom, resolveCharacterName, logger: { error } })
  return { sendToRoom, error, resolveCharacterName, notify }
}

describe('createRoomChangedNotifier', () => {
  it('방의 현재 뷰를 refresh 표지를 단 world:room으로 그 방 점유자 전원에게(exclude 없이) 보낸다', () => {
    const { sendToRoom, error, resolveCharacterName, notify } = fixture()
    const room = makeRoom({
      roomId: 100,
      occupants: new Set(['p1']),
      creatures: [makeCreature('100:c0', '들쥐', { flags: NO_FLAGS })],
    })

    notify(room)

    expect(sendToRoom).toHaveBeenCalledTimes(1)
    const [target, event, exclude] = sendToRoom.mock.calls[0] ?? []
    expect(target).toBe(room)
    expect(exclude).toBeUndefined()
    const expected: ServerEvent = {
      type: 'world:room',
      ...projectRoomView(room, resolveCharacterName),
      refresh: true,
    }
    expect(event).toEqual(expected)
    expect(error).not.toHaveBeenCalled()
  })

  it('뷰 생성이 던지면 전송하지 않고 { err, roomId, step } 로그 1건을 남기며 던지지 않는다', () => {
    const { sendToRoom, error, resolveCharacterName, notify } = fixture()
    resolveCharacterName.mockImplementation(() => {
      throw new Error('이름 해석 실패')
    })
    const room = makeRoom({ roomId: 100, occupants: new Set(['p1']) })

    expect(() => notify(room)).not.toThrow()

    expect(sendToRoom).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0]?.[0]).toMatchObject({ roomId: 100, step: 'onRoomChanged' })
    expect(error.mock.calls[0]?.[0]).toHaveProperty('err', expect.any(Error))
  })

  it('송신기가 던져도 던지지 않고 로그를 남긴다', () => {
    const { sendToRoom, error, notify } = fixture()
    sendToRoom.mockImplementation(() => {
      throw new Error('송신 실패')
    })
    const room = makeRoom({ roomId: 100, occupants: new Set(['p1']) })

    expect(() => notify(room)).not.toThrow()
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('로거 자체가 던져도 던지지 않는다', () => {
    const { error, resolveCharacterName, notify } = fixture()
    resolveCharacterName.mockImplementation(() => {
      throw new Error('이름 해석 실패')
    })
    error.mockImplementation(() => {
      throw new Error('로거 실패')
    })

    expect(() => notify(makeRoom({ occupants: new Set(['p1']) }))).not.toThrow()
  })

  it('roomId 읽기마저 던져도 던지지 않는다', () => {
    const { error, notify } = fixture()
    const room = Object.defineProperty({ ...makeRoom() }, 'roomId', {
      get(): number {
        throw new Error('roomId 읽기 실패')
      },
    })

    expect(() => notify(room)).not.toThrow()
    expect(error).toHaveBeenCalledTimes(1)
  })
})
