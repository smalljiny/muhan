import { describe, it, expect } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { ActorContext } from './actorContext.js'

/**
 * 라우터 등록 — `skill:selfBuff`는 와이어(class-self-buff-skills Story 7)만 열리고 핸들러 등록은 Story 8이
 * 한다. deps 없이 만든 레지스트리에서는 미등록(unknown_type)으로 남는다(router.account.test.ts 선례).
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }

describe('createCommandRegistry — skill:selfBuff', () => {
  it.each(['haste', 'pray', 'power', 'accurate', 'meditate'] as const)(
    'deps가 없으면 skill:selfBuff(%s)는 unknown_type이다',
    (skill) => {
      const result = dispatch(
        createCommandRegistry(channelPort),
        { type: 'skill:selfBuff', skill, id: 's1' },
        actor,
        permission,
      )

      expect(result.outcome).toBe('rejected')
      expect(result.events).toHaveLength(1)
      expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
    },
  )
})
