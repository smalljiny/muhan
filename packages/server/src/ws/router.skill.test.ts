import { describe, it, expect } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { ActorContext } from './actorContext.js'
import type { SelfBuffHandlerDeps } from './selfBuffDeps.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'

/**
 * 라우터 등록 — 자기 강화 기술 묶음(`deps.selfBuff`)이 주입되면 `skill:selfBuff`가 핸들러로 디스패치된다
 * (class-self-buff-skills Story 8). deps 없이 만든 레지스트리에서는 미등록(unknown_type)으로 남는다
 * (router.account.test.ts 선례). 핸들러 동작은 `handlers/selfBuff.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }

function selfBuffDeps(): SelfBuffHandlerDeps {
  return {
    liveRegistry: createLiveCharacterRegistry(),
    combatRegistry: createCombatRegistry(),
    resolveRoom: () => undefined,
    now: () => 1,
    markCharacterDirty: () => {},
    selfBuffRng: () => 1,
    upDmgExpiry: () => 'none',
    resolveCharacterName: () => undefined,
    resolveActorFlags: () => '',
    sendToRoom: () => {},
    logger: { error: () => {} },
  }
}

describe('createCommandRegistry — skill:selfBuff', () => {
  it.each(['haste', 'pray', 'power', 'accurate', 'meditate'] as const)(
    'selfBuff deps가 있으면 skill:selfBuff(%s)를 등록한다',
    (skill) => {
      const registry = createCommandRegistry(channelPort, { selfBuff: selfBuffDeps() })

      const result = dispatch(
        registry,
        { type: 'skill:selfBuff', skill, id: 's1' },
        actor,
        permission,
      )

      // 라이브 미등록 캐릭터라 핸들러가 internal로 답한다 — 라우터 거부(unknown_type)가 아니다.
      expect(result.outcome).toBe('handled')
      expect(result.events).toEqual([
        expect.objectContaining({ type: 'error', code: 'internal', correlationId: 's1' }),
      ])
    },
  )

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
