import { describe, it, expect } from 'vitest'
import type { ClientCommand } from 'shared'
import { createCommandRegistry, dispatch } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { makeItem } from '../world/roomFixtures.testutil.js'
import { ACTOR, makeHideItemHarness } from './handlers/hideItem.testutil.js'

/**
 * 라우터 등록 — 물건 숨기기 deps(`deps.hideItem`)가 있을 때만 `world:hideItem`이 핸들러로 간다.
 * 핸들러 동작은 `handlers/hideItem.test.ts`·`handlers/hideItem.effects.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor = { accountId: 'a-1', characterId: ACTOR }
const command: ClientCommand = { type: 'world:hideItem', target: '사과', id: 'x1' }

describe('createCommandRegistry — world:hideItem', () => {
  it('hideItem deps가 없으면 unknown_type이다', () => {
    const result = dispatch(createCommandRegistry(channelPort), command, actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('hideItem deps가 있으면 물건 숨기기 핸들러로 디스패치한다', () => {
    const h = makeHideItemHarness({ items: [makeItem('i-1', '사과')], rolls: [1] })

    const result = dispatch(
      createCommandRegistry(channelPort, { hideItem: h.deps }),
      command,
      actor,
      permission,
    )

    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toEqual(['world:itemHid', 'world:room'])
  })
})
