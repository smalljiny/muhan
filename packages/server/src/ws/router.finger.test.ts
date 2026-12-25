import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import type { FingerStore } from '../finger/fingerStore.js'
import type { ChannelPort } from './channelPort.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { fakeFingerStore, fingerCommand, setupFinger } from './handlers/finger.testutil.js'
import { actor, settle } from './handlers/mail.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import type { PermissionPort } from './permissionPort.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 라우터 등록 — 사용자정보 묶음(`deps.finger`)이 있을 때만 `finger:lookup`이 등록되고, 묶음은 라이브 월드
 * 묶음의 `fingerStore`가 있을 때만 실린다(user-finger-lookup 스펙 §3.5). 핸들러 동작은
 * `handlers/finger.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — finger:lookup', () => {
  it('finger deps가 없으면 unknown_type이다', () => {
    const registry = createCommandRegistry(channelPort)

    const result = dispatch(registry, fingerCommand('kim'), actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('finger deps가 있으면 사용자정보 핸들러가 처리한다', async () => {
    const h = setupFinger()
    const registry = createCommandRegistry(channelPort, { finger: h.deps })

    const result = dispatch(registry, fingerCommand('kim'), actor, permission)
    await settle()

    expect(result).toMatchObject({ outcome: 'handled', events: [] })
    expect(h.sent()).toMatchObject([{ type: 'finger:result', name: 'Kim' }])
  })
})

describe('라이브 월드 묶음 → 명령 deps — fingerStore', () => {
  function fingerDepsOf(fingerStore?: FingerStore) {
    const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
    const { bundle } = makeBundle(world, makeCharacter('char-1', 7), { fingerStore })
    const wiring = createLiveWorldWiring(bundle)
    return { wiring, finger: buildGameCommandDeps(wiring, undefined)?.finger }
  }

  it('묶음에 fingerStore가 없으면 finger가 undefined다', () => {
    expect(fingerDepsOf().finger).toBeUndefined()
  })

  it('묶음의 fingerStore와 시전 deps를 참조 그대로 finger에 싣는다', () => {
    const store = fakeFingerStore()

    const { wiring, finger } = fingerDepsOf(store)

    expect(wiring.fingerStore).toBe(store)
    expect(finger?.store).toBe(store)
    expect(finger?.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(finger?.sendToCharacter).toBe(wiring.castDeps.sendToCharacter)
    expect(finger?.logger).toBe(wiring.castDeps.logger)
  })
})
