import { describe, it, expect, vi } from 'vitest'
import type { RoomNode } from 'shared'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { ActorContext } from './actorContext.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'

/**
 * 라우터 등록 — 시전 deps(`deps.cast`)가 있으면 `chat:action`을 감정표현 핸들러로 디스패치한다(계획 "스펙과
 * 다르게 정한 점" 1). 없으면 미등록(unknown_type)이다. 핸들러 동작은 `handlers/socialAction.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }

/**
 * 감정표현 핸들러가 쓰는 필드만 채운 시전 deps. 시전 핸들러는 등록 시점에 deps를 읽지 않고 클로저로만 잡으므로
 * 나머지 필드는 비워 둔다.
 */
function fakeCastDeps(room: RoomNode) {
  const releaseStealth = vi.fn(() => undefined)
  const sendToRoom = vi.fn()
  const deps = {
    resolveRoom: () => room,
    resolveRoomCreature: () => undefined,
    resolveRoomPlayer: () => undefined,
    resolveActorFlags: () => '',
    resolveCharacterName: () => '영희',
    sendToRoom,
    releaseStealth,
    logger: { error: vi.fn() },
  } as unknown as CastHandlerDeps
  return { deps, releaseStealth, sendToRoom }
}

describe('createCommandRegistry — 감정표현(chat:action)', () => {
  const frame = { type: 'chat:action', action: '웃어', id: 'c1' }

  it('시전 deps가 없으면 chat:action은 unknown_type이다', () => {
    const result = dispatch(createCommandRegistry(channelPort), frame, actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('시전 deps가 있으면 chat:action을 감정표현 핸들러로 디스패치한다', () => {
    const room = makeRoom({ occupants: new Set(['char-1']) })
    const fake = fakeCastDeps(room)
    const registry = createCommandRegistry(channelPort, { cast: fake.deps })

    const result = dispatch(registry, frame, actor, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([])
    expect(fake.releaseStealth).toHaveBeenCalledWith('char-1')
    expect(fake.sendToRoom).toHaveBeenCalledTimes(1)
    expect(fake.sendToRoom).toHaveBeenCalledWith(room, expect.any(Function))
  })

  it('시전 deps가 있어도 스키마 위반 chat:action은 bad_payload로 거부한다', () => {
    const fake = fakeCastDeps(makeRoom())
    const registry = createCommandRegistry(channelPort, { cast: fake.deps })

    const result = dispatch(
      registry,
      { type: 'chat:action', action: '없는동사', id: 'c2' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({
      type: 'error',
      code: 'bad_payload',
      correlationId: 'c2',
    })
    expect(fake.releaseStealth).not.toHaveBeenCalled()
  })

  it('삭제된 chat:emote 프레임은 시전 deps가 있어도 레지스트리 조회 단계에서 unknown_type으로 거부한다', () => {
    const fake = fakeCastDeps(makeRoom())
    const registry = createCommandRegistry(channelPort, { cast: fake.deps })

    const result = dispatch(
      registry,
      { type: 'chat:emote', emote: '웃음', id: 'c3' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
    expect(fake.releaseStealth).not.toHaveBeenCalled()
    expect(fake.sendToRoom).not.toHaveBeenCalled()
  })
})
