import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import type { AdminStore } from '../admin/adminStore.js'
import type { AdminSessions } from './adminSessions.js'
import type { ChannelPort } from './channelPort.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import {
  broadcastCommand,
  fakeAdminSessions,
  fakeAdminStore,
  setupAdmin,
} from './handlers/admin.testutil.js'
import { actor, settle } from './handlers/mail.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import type { PermissionPort } from './permissionPort.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 라우터 등록 — 관리 명령 묶음(`deps.admin`)이 있을 때만 `admin:run`이 등록되고, 묶음은 라이브 월드 묶음의
 * `adminStore`와 접속 목록이 모두 있을 때만 실린다(essential-admin-commands 스펙 §3.2). 핸들러 동작은
 * `handlers/admin.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — admin:run', () => {
  it('admin deps가 없으면 unknown_type이다', () => {
    const registry = createCommandRegistry(channelPort)

    const result = dispatch(registry, broadcastCommand('안녕'), actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('admin deps가 있으면 관리 명령 핸들러가 처리한다', async () => {
    const h = setupAdmin()
    const registry = createCommandRegistry(channelPort, { admin: h.deps })

    const result = dispatch(registry, broadcastCommand('안녕'), actor, permission)
    await settle()

    expect(result).toMatchObject({ outcome: 'handled', events: [] })
    expect(h.sent()).toMatchObject([{ event: { type: 'chat:notice' } }])
  })
})

describe('라이브 월드 묶음 → 명령 deps — adminStore', () => {
  const sessions = fakeAdminSessions()

  function adminDepsOf(adminStore?: AdminStore, adminSessions?: AdminSessions) {
    const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
    const { bundle } = makeBundle(world, makeCharacter('char-1', 7), { adminStore })
    const wiring = createLiveWorldWiring(bundle)
    const deps = buildGameCommandDeps(wiring, undefined, undefined, undefined, adminSessions)
    return { wiring, admin: deps?.admin }
  }

  it('adminStore나 접속 목록이 없으면 admin이 undefined다', () => {
    expect(adminDepsOf(undefined, sessions).admin).toBeUndefined()
    expect(adminDepsOf(fakeAdminStore()).admin).toBeUndefined()
  })

  it('묶음의 adminStore, 접속 목록, 시전 deps와 방 찾기를 참조 그대로 admin에 싣는다', () => {
    const store = fakeAdminStore()

    const { wiring, admin } = adminDepsOf(store, sessions)

    expect(wiring.adminStore).toBe(store)
    expect(admin?.store).toBe(store)
    expect(admin?.sessions).toBe(sessions)
    expect(admin?.resolveRoomById).toBe(wiring.resolveRoomById)
    expect(admin?.now).toBe(wiring.castDeps.now)
    expect(admin?.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(admin?.sendToCharacter).toBe(wiring.castDeps.sendToCharacter)
    expect(admin?.logger).toBe(wiring.castDeps.logger)
  })
})
