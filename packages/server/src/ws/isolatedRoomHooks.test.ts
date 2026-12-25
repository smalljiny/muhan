import { describe, expect, it, vi } from 'vitest'
import type { MoveActor } from '../world/moveTypes.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { isolateRoomHooks, type RoomHooks } from './isolatedRoomHooks.js'

const ROOM = makeRoom({ roomId: 300 })
const ACTOR: MoveActor = { characterId: 'char-1', currentRoomId: 100 }
const HOOKS = ['onRoomEntered', 'onRoomLeft'] as const

function setup() {
  const hooks = {
    onRoomEntered: vi.fn<RoomHooks['onRoomEntered']>(),
    onRoomLeft: vi.fn<RoomHooks['onRoomLeft']>(),
  }
  const logger = { error: vi.fn() }
  return { hooks, logger, isolated: isolateRoomHooks(hooks, logger) }
}

describe.each(HOOKS)('isolateRoomHooks — %s', (hook) => {
  const other = hook === 'onRoomEntered' ? 'onRoomLeft' : 'onRoomEntered'

  it('던지지 않으면 같은 인자로 그 훅만 한 번 부르고 로그가 없다', () => {
    const { hooks, logger, isolated } = setup()

    isolated[hook](ROOM, ACTOR)

    expect(hooks[hook]).toHaveBeenCalledExactlyOnceWith(ROOM, ACTOR)
    expect(hooks[other]).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('던지면 삼키고 훅 이름·방 번호·캐릭터 id가 든 오류 로그를 한 건 남긴다', () => {
    const { hooks, logger, isolated } = setup()
    const err = new Error('방 활성화 실패')
    hooks[hook].mockImplementation(() => {
      throw err
    })

    expect(() => isolated[hook](ROOM, ACTOR)).not.toThrow()

    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      { err, hook, roomId: 300, characterId: 'char-1' },
      expect.any(String),
    )
  })

  it('로그가 던져도 던지지 않는다', () => {
    const { hooks, logger, isolated } = setup()
    hooks[hook].mockImplementation(() => {
      throw new Error('방 활성화 실패')
    })
    logger.error.mockImplementation(() => {
      throw new Error('로그 실패')
    })

    expect(() => isolated[hook](ROOM, ACTOR)).not.toThrow()
    expect(logger.error).toHaveBeenCalledTimes(1)
  })
})
