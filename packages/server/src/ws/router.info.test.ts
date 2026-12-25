import { describe, it, expect, vi } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { actor, setupInfo, DEFAULT_HOUR, DEFAULT_WALL_MS } from './handlers/infoCommand.testutil.js'

/**
 * 라우터 등록 — 정보 명령 묶음(`deps.info`)이 주입되면 `info:query`가 정보 명령 핸들러로 디스패치된다.
 * 묶음이 없으면 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/infoCommand.*.test.ts`가 고정한다.
 */

vi.mock('../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — info:query', () => {
  it('info deps가 있으면 info:query를 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { info: setupInfo().infoDeps })

    const result = dispatch(
      registry,
      { type: 'info:query', action: 'time', id: 'q1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      {
        type: 'info:result',
        action: 'time',
        gameHour: DEFAULT_HOUR,
        realTimeMs: DEFAULT_WALL_MS,
      },
    ])
  })

  it('없으면 unknown_type이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'info:query', action: 'time', id: 'q1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('time에 target이 있으면 bad_payload이고 상관 키를 반향한다', () => {
    const registry = createCommandRegistry(channelPort, { info: setupInfo().infoDeps })

    const result = dispatch(
      registry,
      { type: 'info:query', action: 'time', target: '장검', id: 'q1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({
      type: 'error',
      code: 'bad_payload',
      correlationId: 'q1',
    })
  })
})
