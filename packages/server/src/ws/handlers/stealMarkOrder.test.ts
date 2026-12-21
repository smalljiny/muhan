import { describe, it, expect, vi } from 'vitest'
import type { ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import { createMarkObjectDirty } from '../../save/markObjectDirty.js'
import {
  createMarkCharacterDirty,
  type MarkCharacterDirty,
} from '../../world/markCharacterDirty.js'
import { normalizeHandlerEvents } from '../router.js'
import {
  ACTOR_ID,
  NOW,
  VICTIM_ID,
  makeDrunk,
  setupPeekSteal,
  type PeekStealSetupOptions,
} from './peekSteal.testutil.js'
import { commitStealFromCreature, commitStealFromPlayer } from './stealCommit.js'

/**
 * 훔쳐 성공의 영속 — 두 갈래 모두 objects 문서 한 건의 마킹 1회(스펙 D9)를 실제 `DirtyTracker`로 본다
 * (`giveMarkOrder.test.ts` 모양). 라이브 엔트리 교체가 모두 마킹보다 먼저이고, 캐릭터 문서는 마킹하지 않는다.
 */

const NEW_DOC_ID = '650000000000000000000001'
const SWORD_ID = '650000000000000000000aaa'

function sword(): ObjectInstance {
  return makeObjectInstance({
    _id: SWORD_ID,
    name: '장검',
    keys: ['검'],
    owner: { type: 'character', id: VICTIM_ID },
  })
}

/** 실 tracker로 마킹하는 seam을 얹은 harness. 캐릭터 마킹 seam도 같은 tracker에 연결해 deps에 싣는다. */
function tracked(options: PeekStealSetupOptions = {}) {
  const h = setupPeekSteal(options)
  const tracker = new DirtyTracker()
  const markDirty = (c: string, i: string, s: unknown): void => tracker.markDirty(c, i, s)
  const trackedObjectDirty = createMarkObjectDirty(markDirty)
  const markObjectDirty = vi.fn((doc: ObjectInstance) => trackedObjectDirty(doc))
  const markCharacterDirty = vi.fn<MarkCharacterDirty>(
    createMarkCharacterDirty(markDirty, () => NOW),
  )
  // 캐릭터 마킹 seam이 손에 닿아도 부르지 않음을 보려고 deps에 함께 싣는다.
  const deps = { ...h.deps, markObjectDirty, markCharacterDirty, newObjectId: () => NEW_DOC_ID }
  const thief = h.liveOf(ACTOR_ID)
  if (thief === undefined) throw new Error('행위자 라이브 엔트리 없음')
  const base = { room: h.room, thief, lead: [], correlationId: 'c1' }
  return { h, tracker, deps, base, markObjectDirty, markCharacterDirty }
}

/** checkout 순서의 `컬렉션:id`. */
function checkoutKeys(tracker: DirtyTracker): string[] {
  return tracker.checkout().map((entry) => `${entry.collection}:${entry.id}`)
}

describe('훔쳐 성공 마킹 — 몬스터(M)', () => {
  function stealFromCreature() {
    const creature = makeDrunk()
    const t = tracked({ creatures: [creature] })
    const item = creature.inventory[0]
    if (item === undefined) throw new Error('몬스터 소지품 없음')
    const events = normalizeHandlerEvents(
      commitStealFromCreature(t.deps, { ...t.base, creature, item }),
    )
    return { ...t, creature, events }
  }

  it('register(행위자) → markObjectDirty(새 문서) 순서이고 마킹은 1회다', () => {
    const t = stealFromCreature()

    expect(t.events.map((event) => event.type)).toEqual(['world:stole', 'inventory:added'])
    expect(t.h.register).toHaveBeenCalledTimes(1)
    expect(t.h.register.mock.calls[0]?.[0].character._id).toBe(ACTOR_ID)
    expect(t.markObjectDirty).toHaveBeenCalledTimes(1)
    expect(t.markObjectDirty.mock.calls[0]?.[0]).toMatchObject({
      _id: NEW_DOC_ID,
      owner: { type: 'character', id: ACTOR_ID },
    })
    const [registerOrder] = t.h.register.mock.invocationCallOrder
    const [markOrder] = t.markObjectDirty.mock.invocationCallOrder
    expect(registerOrder).toBeLessThan(markOrder ?? 0)
    expect(t.markCharacterDirty).toHaveBeenCalledTimes(0)
  })

  it('tracker에 objects 키 1개(새 문서)·캐릭터 키 0개, flush 때 objects write 1회다', () => {
    const t = stealFromCreature()

    expect(t.tracker.peekCollection('objects').map((entry) => entry.id)).toEqual([NEW_DOC_ID])
    expect(t.tracker.peekCollection('characters')).toHaveLength(0)
    expect(checkoutKeys(t.tracker)).toEqual([`objects:${NEW_DOC_ID}`])
    expect(t.creature.inventory).toHaveLength(0)
  })
})

describe('훔쳐 성공 마킹 — 사람(P)', () => {
  function stealFromPlayer() {
    const object = sword()
    const t = tracked({ victimInventory: [object] })
    const victim = t.h.liveOf(VICTIM_ID)
    if (victim === undefined) throw new Error('대상 라이브 엔트리 없음')
    const events = normalizeHandlerEvents(
      commitStealFromPlayer(t.deps, { ...t.base, victim, object }),
    )
    return { ...t, events }
  }

  it('register(대상) → register(행위자) → markObjectDirty(교체 문서) 순서이고 마킹은 1회다', () => {
    const t = stealFromPlayer()

    expect(t.events.map((event) => event.type)).toEqual(['world:stole', 'inventory:added'])
    expect(t.h.register.mock.calls.map(([entry]) => entry.character._id)).toEqual([
      VICTIM_ID,
      ACTOR_ID,
    ])
    expect(t.markObjectDirty).toHaveBeenCalledTimes(1)
    expect(t.markObjectDirty.mock.calls[0]?.[0]).toMatchObject({
      _id: SWORD_ID,
      owner: { type: 'character', id: ACTOR_ID },
    })
    const [victimOrder, thiefOrder] = t.h.register.mock.invocationCallOrder
    const [markOrder] = t.markObjectDirty.mock.invocationCallOrder
    expect(victimOrder).toBeLessThan(thiefOrder ?? 0)
    expect(thiefOrder).toBeLessThan(markOrder ?? 0)
    expect(t.markCharacterDirty).toHaveBeenCalledTimes(0)
  })

  it('tracker에 objects 키 1개(교체 문서)·캐릭터 키 0개, flush 때 objects write 1회다', () => {
    const t = stealFromPlayer()

    expect(t.tracker.peekCollection('objects').map((entry) => entry.id)).toEqual([SWORD_ID])
    expect(t.tracker.peekCollection('characters')).toHaveLength(0)
    const entries = t.tracker.checkout()
    expect(entries.map((entry) => `${entry.collection}:${entry.id}`)).toEqual([
      `objects:${SWORD_ID}`,
    ])
    expect(entries[0]?.snapshot).toMatchObject({ owner: { type: 'character', id: ACTOR_ID } })
  })
})
