import { describe, it, expect, vi } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { ActorContext } from './actorContext.js'
import type { MoveHandlerDeps } from './handlers/move.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'

/**
 * 라우터 등록 — 이동 묶음(`deps.move`)이 주입되면 `world:go`가 `world:move`와 같은 의존으로 등록된다(D10).
 * 묶음이 없으면 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/go*.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }

/** 라이브 미등록 actor로 핸들러 진입만 확인하는 최소 이동 묶음 — 핸들러는 레지스트리 조회에서 끝난다. */
function moveDeps(): MoveHandlerDeps {
  const logger = { error: vi.fn() }
  return {
    liveRegistry: createLiveCharacterRegistry(),
    tryMoveDeps: { resolveRoom: () => undefined },
    now: () => 1,
    fall: { logger },
  } as unknown as MoveHandlerDeps
}

describe('createCommandRegistry — world:go', () => {
  it('move deps가 있으면 world:go를 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { move: moveDeps() })

    const result = dispatch(registry, { type: 'world:go', exit: '문', id: 'g1' }, actor, permission)

    // 라이브 미등록 캐릭터라 핸들러가 internal로 답한다 — 라우터 거부(unknown_type)가 아니다.
    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'g1' }),
    ])
  })

  it('없으면 unknown_type이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'world:go', exit: '문', id: 'g1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
