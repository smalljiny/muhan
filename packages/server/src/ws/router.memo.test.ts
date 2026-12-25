import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import type { MemoStore } from '../memo/memoStore.js'
import type { ChannelPort } from './channelPort.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { actor, settle } from './handlers/mail.testutil.js'
import { fakeMemoStore, memoCommand, setupMemo } from './handlers/memo.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import type { PermissionPort } from './permissionPort.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 라우터 등록 — 메모 명령 묶음(`deps.memo`)이 있을 때만 `memo:write`가 등록되고, 묶음은 라이브 월드 묶음의
 * `memoStore`가 있을 때만 실린다(offline-memo-notes D14). 핸들러 동작은 `handlers/memo.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — memo:write', () => {
  it('memo deps가 없으면 unknown_type이다', () => {
    const registry = createCommandRegistry(channelPort)

    const result = dispatch(registry, memoCommand('kim', '안녕'), actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('memo deps가 있으면 메모 핸들러가 처리한다', async () => {
    const h = setupMemo()
    const registry = createCommandRegistry(channelPort, { memo: h.deps })

    const result = dispatch(registry, memoCommand('kim', '안녕'), actor, permission)
    await settle()

    expect(result).toMatchObject({ outcome: 'handled', events: [] })
    expect(h.sentTo()).toEqual([{ type: 'memo:written' }])
  })
})

describe('라이브 월드 묶음 → 명령 deps — memoStore', () => {
  function memoDepsOf(memoStore?: MemoStore) {
    const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
    const { bundle } = makeBundle(world, makeCharacter('char-1', 7), { memoStore })
    const wiring = createLiveWorldWiring(bundle)
    return { wiring, memo: buildGameCommandDeps(wiring, undefined)?.memo }
  }

  it('묶음에 memoStore가 없으면 memo가 undefined다', () => {
    expect(memoDepsOf().memo).toBeUndefined()
  })

  it('묶음의 memoStore와 시전 deps를 참조 그대로 memo에 싣는다', () => {
    const store = fakeMemoStore()

    const { wiring, memo } = memoDepsOf(store)

    expect(wiring.memoStore).toBe(store)
    expect(memo?.store).toBe(store)
    expect(memo?.liveRegistry).toBe(wiring.castDeps.liveRegistry)
  })
})
