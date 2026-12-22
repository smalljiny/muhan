import { describe, it, expect } from 'vitest'
import { TALK_TEXT } from 'shared'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { ACTOR } from './handlers/itemHandler.testutil.js'
import { ask, rejected, setupTalk } from './handlers/talk.testutil.js'

/**
 * 라우터 등록 — 대화 명령 묶음(`deps.talk`)이 주입되면 `talk:ask`가 대화 핸들러로 디스패치된다. 묶음이 없으면
 * 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/talk*.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — talk:ask', () => {
  it('talk deps가 있으면 talk:ask를 등록한다', () => {
    const registry = createCommandRegistry(channelPort, {
      talk: setupTalk({ creatures: [] }).deps,
    })

    const result = dispatch(registry, ask(), ACTOR, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual(rejected(TALK_TEXT.notHere))
  })

  it('없으면 talk:ask는 unknown_type이다', () => {
    const result = dispatch(createCommandRegistry(channelPort), ask(), ACTOR, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
