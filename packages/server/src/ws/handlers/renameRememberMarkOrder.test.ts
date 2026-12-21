import { describe, it, expect, vi } from 'vitest'
import type { ClientCommand, ObjectInstance, ServerEvent } from 'shared'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import { createMarkObjectDirty } from '../../save/markObjectDirty.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { normalizeHandlerEvents } from '../router.js'
import { createRenameRememberHandler } from './renameRemember.js'
import { ACTOR, ACTOR_ID } from './itemHandler.testutil.js'
import {
  CROSSROAD,
  REMEMBER,
  RENAME,
  setupRenameRemember,
  STONE_ID,
  SWORD_ID,
} from './renameRemember.testutil.js'

/**
 * 명명·기억의 영속 순서(스펙 §3.5, D8) — 실제 `DirtyTracker`로 본다(`incinerateMarkOrder.test.ts` 모양).
 *
 * 두 명령 모두 한 동기 블록에서 라이브 교체(register) 다음 바뀐 물건 문서 한 건을 일반 seam으로 마킹한다.
 * 캐릭터 문서는 바뀌지 않아 마킹하지 않고, 툼스톤도 없다.
 */

const CHARACTER_KEY = `characters:${ACTOR_ID}`

/** 실 tracker로 마킹하는 seam으로 명명·기억 harness를 다시 조립한다. */
function tracked(command: ClientCommand) {
  const h = setupRenameRemember({ room: CROSSROAD })
  const tracker = new DirtyTracker()
  const objectDirty = createMarkObjectDirty((c, i, s) => tracker.markDirty(c, i, s))
  const markObjectDirty = vi.fn((doc: ObjectInstance) => objectDirty(doc))
  const register = vi.fn<LiveCharacterRegistry['register']>((entry) => h.registry.register(entry))
  const handler = createRenameRememberHandler({
    ...h.deps,
    liveRegistry: { get: (id) => h.registry.get(id), register },
    markObjectDirty,
  })
  const events: readonly ServerEvent[] = normalizeHandlerEvents(handler(command, ACTOR))
  return { h, tracker, register, markObjectDirty, events }
}

describe.each([
  ['명명', RENAME, SWORD_ID],
  ['기억', REMEMBER, STONE_ID],
] as const)('%s 마킹 순서 — register 다음 물건 문서 1회', (_label, command, objectId) => {
  it('markObjectDirty를 1회, register 다음에 부른다(invocationCallOrder)', () => {
    const { register, markObjectDirty, events } = tracked(command)

    expect(events[0]?.type).toBe('inventory:updated')
    expect(register).toHaveBeenCalledTimes(1)
    expect(markObjectDirty).toHaveBeenCalledTimes(1)
    const [registerOrder] = register.mock.invocationCallOrder
    const [markOrder] = markObjectDirty.mock.invocationCallOrder
    expect(registerOrder).toBeDefined()
    expect(markOrder).toBeDefined()
    expect(registerOrder ?? 0).toBeLessThan(markOrder ?? 0)
  })

  it('마킹한 문서는 등록된 라이브 소지품의 바뀐 문서다', () => {
    const { h, markObjectDirty } = tracked(command)

    const live = h.registry.get(ACTOR_ID)?.inventory.find((doc) => doc._id === objectId)
    expect(markObjectDirty.mock.calls).toEqual([[live]])
  })

  it('실 DirtyTracker에 objects 키가 정확히 1개(문서 _id)이고 캐릭터 키는 0개다', () => {
    const { tracker } = tracked(command)

    const keys = tracker.checkout().map((entry) => `${entry.collection}:${entry.id}`)
    expect(keys).toEqual([`objects:${objectId}`])
    expect(keys.filter((key) => key.startsWith('characters:'))).toHaveLength(0)
    expect(keys).not.toContain(CHARACTER_KEY)
  })

  it('tracker 스냅샷은 바뀐 값을 담는다', () => {
    const { tracker } = tracked(command)

    const [entry] = tracker.checkout()
    const expected =
      command.type === 'item:rename' ? { name: '용검' } : { value: 3630, keys: ['초인', '갈림길'] }
    expect(entry?.snapshot).toMatchObject({ _id: objectId, ...expected })
  })
})
