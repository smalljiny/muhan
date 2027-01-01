import { describe, expect, it, vi } from 'vitest'
import type { WebSocket } from '@fastify/websocket'
import { DELETE_CONFIRM_VALUE } from 'shared'
import { createConnectionContext } from './connection.js'
import { ConnectionState } from './fsm/sessionFsm.js'
import { createFrameProcessor, type FrameProcessorDeps } from './gameFrame.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry } from './router.js'
import { createSessionRegistry } from './sessionRegistry.js'

/**
 * 닫기로 한 연결에 이미 줄 서 있던 프레임(essential-admin-commands 리뷰). 소켓의 검사는 새로 온 프레임만 막으므로,
 * 계정을 막기 전에 줄 선 캐릭터 만들기와 지우기는 여기서 막아야 한다.
 */

const CREATE = {
  type: 'session:createCharacter',
  name: '새사람',
  gender: 1,
  class: 4,
  race: 5,
  stats: [10, 10, 10, 10, 10],
  weapon: 1,
  alignment: 1,
}
const DELETE = {
  type: 'session:deleteCharacter',
  characterId: 'char-1',
  confirm: DELETE_CONFIRM_VALUE,
}

function setup(closed: boolean) {
  const ctx = createConnectionContext()
  ctx.ready = true
  ctx.state = ConnectionState.characterSelect
  ctx.account = { accountId: 'acc-1' }
  ctx.closed = closed
  const sessionAuth = {
    listCharacters: vi.fn().mockResolvedValue([]),
    createCharacter: vi.fn().mockRejectedValue(new Error('여기까지만 본다')),
    deleteCharacter: vi.fn().mockResolvedValue(undefined),
  }
  const processFrame = createFrameProcessor({
    sessionAuth: sessionAuth as unknown as FrameProcessorDeps['sessionAuth'],
    registry: createSessionRegistry(),
    lifecycle: { enterWorld: vi.fn() },
    resolveDisconnect: vi.fn(),
    commandRegistry: createCommandRegistry({ deliver: () => {} }),
    permissionPort: createPermissivePermissionAdapter(),
    liveWorld: undefined,
    safeSend: vi.fn(),
    now: () => 0,
    log: { error: vi.fn() },
  })
  const connection = {
    ctx,
    socket: {} as WebSocket,
    deadline: { rearm: vi.fn(), clear: vi.fn() },
  }
  return {
    sessionAuth,
    send: (frame: unknown) => processFrame(connection, Buffer.from(JSON.stringify(frame))),
  }
}

describe('프레임 처리 — 캐릭터 고르기 단계에서 닫기로 한 연결', () => {
  it.each([
    ['만들기', CREATE, 'createCharacter'],
    ['지우기', DELETE, 'deleteCharacter'],
  ] as const)('줄 서 있던 캐릭터 %s를 하지 않는다', async (_name, frame, method) => {
    const open = setup(false)
    await open.send(frame)
    expect(open.sessionAuth[method]).toHaveBeenCalledTimes(1)

    const closed = setup(true)
    await closed.send(frame)
    expect(closed.sessionAuth[method]).not.toHaveBeenCalled()
  })
})
