import { describe, expect, it } from 'vitest'
import type { ClientCommand } from 'shared'
import type { FamilyStore } from '../family/familyStore.js'
import { createFakeFamilyStore } from '../family/fakeFamilyStore.testutil.js'
import type { ChannelPort } from './channelPort.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { setupFamily } from './handlers/family.testutil.js'
import { connectionOf, SELF } from './handlers/follow.testutil.js'
import { settle } from './handlers/mail.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import type { PermissionPort } from './permissionPort.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 라우터 등록 — 패거리 묶음(`deps.family`)이 있을 때만 `family:*`가 등록되고, 묶음은 라이브 월드 묶음에
 * `familyStore`가 있을 때만 실린다. 핸들러 동작은 `handlers/familyInfo.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor = { accountId: 'acct-1', characterId: SELF }

const COMMANDS: readonly ClientCommand[] = [
  { type: 'family:joinOpen' },
  { type: 'family:apply', name: '낭인' },
  { type: 'family:approve', target: 'A' },
  { type: 'family:leaveOpen' },
  { type: 'family:leave' },
  { type: 'family:expel', target: 'A' },
  { type: 'family:who' },
  { type: 'family:members' },
  { type: 'family:list' },
  { type: 'family:say', text: '안녕' },
  { type: 'family:news', action: 'read' },
  { type: 'family:newsWrite', lines: ['공지'] },
  { type: 'family:war', target: '사악' },
]

describe('createCommandRegistry — family:*', () => {
  it.each(COMMANDS)('패거리 묶음이 없으면 $type은 unknown_type이다', (command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('패거리 묶음이 있으면 조회 명령 셋이 그 묶음으로 처리된다', async () => {
    const h = setupFamily()
    const registry = createCommandRegistry(channelPort, { family: h.deps })
    for (const command of COMMANDS.slice(6, 9)) {
      expect(dispatch(registry, command, actor, permission)).toMatchObject({
        outcome: 'handled',
        events: [],
      })
    }
    await settle()

    expect(h.eventsTo().map((event) => event.type)).toEqual(['error', 'error', 'family:listing'])
  })
})

describe('라이브 월드 묶음 → 명령 deps — familyStore', () => {
  function familyDepsOf(familyStore?: FamilyStore) {
    const { bundle } = makeBundle(new Map([[7, makeRoom(7)]]), makeCharacter('char-1', 7), {
      familyStore,
    })
    const wiring = createLiveWorldWiring(bundle)
    return buildGameCommandDeps(wiring, undefined, undefined, connectionOf)?.family
  }

  it('묶음에 familyStore가 없으면 family가 없다', () => {
    expect(familyDepsOf()).toBeUndefined()
  })

  it('묶음의 familyStore와 연결 리졸버를 참조 그대로 싣는다', () => {
    const { store } = createFakeFamilyStore()

    const family = familyDepsOf(store)

    expect(family?.store).toBe(store)
    expect(family?.resolveConnection).toBe(connectionOf)
  })
})
