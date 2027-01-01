import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared'
import { createCommandRegistry, dispatch } from './router.js'
import type { HandlerRegistry } from './commandHandler.js'
import type { ActorContext } from './actorContext.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { TitleDescriptionHandlerDeps } from './handlers/titleDescription.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'

/**
 * 라우터가 되돌려 싣는 값의 상한(command-id-length-cap 스펙 §3.2). 라우터는 스키마 검증 전에 `id`와 `type`을
 * 꺼내므로, 스키마가 거부한 긴 값이 거부 응답으로 되돌아가지 않는지 따로 본다.
 */

const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }
const channelPort: ChannelPort = { deliver: () => {} }
const allow: PermissionPort = { check: () => true }

const AT_MAX = 'x'.repeat(64)
const OVER_MAX = 'x'.repeat(65)

/** debug:echo 자리에 스파이를 둔 레지스트리로 디스패치한다. */
function dispatchEcho(frame: Record<string, unknown>) {
  const handler = vi.fn((): ServerEvent | undefined => undefined)
  const registry: HandlerRegistry = new Map([['debug:echo', handler]])
  const result = dispatch(registry, { type: 'debug:echo', ...frame }, actor, allow)
  return { handler, result }
}

/** 거부 하나를 확인하고 그 error 이벤트를 돌려준다. 와이어 스키마도 통과해야 한다. */
function rejectedEvent(result: ReturnType<typeof dispatch>): ServerEvent {
  expect(result.outcome).toBe('rejected')
  expect(result.events).toHaveLength(1)
  const [event] = result.events
  if (event === undefined) throw new Error('거부 이벤트가 없다')
  expect(serverEventSchema.parse(event)).toEqual(event)
  return event
}

describe('상한을 넘는 id', () => {
  it('65자 id는 correlationId 없는 bad_payload 하나로 거부하고 핸들러를 부르지 않는다', () => {
    const { handler, result } = dispatchEcho({ text: '핑', id: OVER_MAX })

    const event = rejectedEvent(result)
    expect(event).toMatchObject({ type: 'error', code: 'bad_payload' })
    expect(event).not.toHaveProperty('correlationId')
    expect(handler).not.toHaveBeenCalled()
  })

  it('다른 필드도 틀린 명령의 65자 id도 싣지 않는다', () => {
    const { handler, result } = dispatchEcho({ text: '', id: OVER_MAX })

    const event = rejectedEvent(result)
    expect(event).toMatchObject({ type: 'error', code: 'bad_payload' })
    expect(event).not.toHaveProperty('correlationId')
    expect(handler).not.toHaveBeenCalled()
  })
})

describe('상한 안의 id', () => {
  it.each([
    ['64자', AT_MAX],
    ['빈 문자열', ''],
  ])('%s id는 bad_payload 응답에 그대로 싣는다', (_label, id) => {
    const event = rejectedEvent(dispatchEcho({ text: '', id }).result)

    expect(event).toMatchObject({ type: 'error', code: 'bad_payload', correlationId: id })
  })

  it.each([
    ['64자', AT_MAX],
    ['빈 문자열', ''],
  ])('%s id를 실은 옳은 명령은 핸들러에 그대로 넘긴다', (_label, id) => {
    const { handler, result } = dispatchEcho({ text: '핑', id })

    expect(result).toEqual({ outcome: 'handled', events: [] })
    expect(handler).toHaveBeenCalledExactlyOnceWith({ type: 'debug:echo', text: '핑', id }, actor)
  })

  it('칭호 설정이 거부될 때 빈 문자열 id를 correlationId로 그대로 싣는다', () => {
    const titleDescription: TitleDescriptionHandlerDeps = {
      liveRegistry: createLiveCharacterRegistry(),
      markCharacterDirty: vi.fn(),
      now: () => 1000,
      combatRegistry: { get: () => undefined },
    }
    const registry = createCommandRegistry(channelPort, { titleDescription })
    // 권한 거부를 쓴다 — payload는 옳아야 스키마가 빈 문자열을 받는다는 것까지 드러난다.
    const deny: PermissionPort = { check: () => false }
    const frame = { type: 'character:setTitle', title: '도사', id: '' }

    const event = rejectedEvent(dispatch(registry, frame, actor, deny))

    expect(event).toMatchObject({ type: 'error', code: 'forbidden', correlationId: '' })
    expect(titleDescription.markCharacterDirty).not.toHaveBeenCalled()
  })
})

describe('미등록 type', () => {
  it('64자 type은 문구에 싣는다', () => {
    const event = rejectedEvent(dispatch(new Map(), { type: AT_MAX }, actor, allow))

    expect(event).toEqual({
      type: 'error',
      code: 'unknown_type',
      message: `등록되지 않은 명령 type이다: ${AT_MAX}`,
    })
  })

  it('65자 type은 이름을 뺀 문구로 거부한다', () => {
    const event = rejectedEvent(dispatch(new Map(), { type: OVER_MAX }, actor, allow))

    expect(event).toEqual({
      type: 'error',
      code: 'unknown_type',
      message: '등록되지 않은 명령 type이다',
    })
  })
})
