import { describe, it, expect, vi } from 'vitest'
import type { ClientCommand, ObjectInstance, ServerEvent } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import { createMarkObjectDirty } from '../../save/markObjectDirty.js'
import {
  createMarkCharacterDirty,
  type MarkCharacterDirty,
} from '../../world/markCharacterDirty.js'
import { normalizeHandlerEvents } from '../router.js'
import { createStealthRelease } from '../stealthRelease.js'
import { createGiveHandler } from './give.js'
import { RECIPIENT_ID, RECIPIENT_NAME, setupGive, type GiveSetupOptions } from './give.testutil.js'
import { ACTOR, ACTOR_ID, NOW } from './itemHandler.testutil.js'

/**
 * 물건 주기의 영속 — objects 문서 한 건의 owner 교체 마킹 1회(스펙 D7)를 실제 `DirtyTracker`로 본다
 * (`shopMarkOrder.test.ts` 모양).
 *
 * 캐릭터 문서는 소지품을 저장하지 않으므로(인벤은 `object.owner`에서 파생) 두 캐릭터를 마킹하지 않고, 물건이
 * 사라지지 않으니 툼스톤도 없다. 유일한 캐릭터 마킹은 은신 해제 헬퍼의 것(#247)이다. owner를 바꾼 문서는 두
 * 라이브 엔트리를 교체한 **뒤** 마킹한다.
 */

const SWORD_ID = '650000000000000000000aaa'

function sword(): ObjectInstance {
  return makeObjectInstance({ _id: SWORD_ID, name: '장검', keys: ['검'] })
}

const GIVE: ClientCommand = {
  type: 'item:give',
  target: '장검',
  recipient: RECIPIENT_NAME,
  id: 'g1',
}

/** 실제 tracker로 마킹하는 seam과 실 은신 해제 헬퍼로 줘 harness를 다시 조립한다. */
function trackedGive(options: GiveSetupOptions = {}) {
  const h = setupGive({ inventory: [sword()], ...options })
  const tracker = new DirtyTracker()
  const markDirty = (c: string, i: string, s: unknown): void => tracker.markDirty(c, i, s)
  const markDirtyRelocating = (c: string, i: string, s: unknown): void =>
    tracker.markDirtyRelocating(c, i, s)
  const now = (): number => NOW
  const trackedObjectDirty = createMarkObjectDirty(markDirty)
  const markObjectDirty = vi.fn((doc: ObjectInstance) => {
    h.calls.push(`objectDirty:${doc._id}`)
    trackedObjectDirty(doc)
  })
  const markCharacterDirty = vi.fn<MarkCharacterDirty>(createMarkCharacterDirty(markDirty, now))
  const markCharacterDirtyRelocating = vi.fn<MarkCharacterDirty>(
    createMarkCharacterDirty(markDirtyRelocating, now),
  )
  // 은신 해제는 같은 tracker로 캐릭터를 마킹한다 — 핸들러 마킹 spy와는 다른 seam 인스턴스다.
  const releaseStealth = createStealthRelease({
    liveRegistry: h.registry,
    markCharacterDirty: createMarkCharacterDirty(markDirty, now),
    resolveRoom: () => h.room,
    presence: { broadcastVisibility: vi.fn() },
  })
  const handler = createGiveHandler({
    ...h.deps,
    markObjectDirty,
    markCharacterDirty,
    markCharacterDirtyRelocating,
    releaseStealth,
  })
  const run = (): readonly ServerEvent[] => normalizeHandlerEvents(handler(GIVE, ACTOR) ?? [])
  return { h, tracker, markObjectDirty, markCharacterDirty, markCharacterDirtyRelocating, run }
}

/** checkout 순서의 `종류:id` — objects 툼스톤은 delete, 그 밖은 upsert(characters는 컬렉션 이름). */
function checkoutOrder(tracker: DirtyTracker): string[] {
  return tracker.checkout().map((entry) => {
    if (entry.collection !== 'objects') return `${entry.collection}:${entry.id}`
    const snapshot = entry.snapshot
    const deleted =
      typeof snapshot === 'object' &&
      snapshot !== null &&
      'deleted' in snapshot &&
      snapshot.deleted === true
    return `${deleted ? 'delete' : 'upsert'}:${entry.id}`
  })
}

describe('물건 주기 마킹 — objects 문서 1회', () => {
  it('markObjectDirty를 정확히 1회, owner = 받는 사람인 문서로 부른다', () => {
    const t = trackedGive()

    const events = t.run()

    expect(events.map((event) => event.type)).toEqual(['inventory:removed', 'item:given'])
    expect(t.markObjectDirty).toHaveBeenCalledTimes(1)
    expect(t.markObjectDirty.mock.calls[0]?.[0].owner).toEqual({
      type: 'character',
      id: RECIPIENT_ID,
    })
  })

  it('캐릭터 마킹·툼스톤 없이 owner 교체 문서 한 건만 대기한다', () => {
    const t = trackedGive()

    t.run()

    expect(t.markCharacterDirty).not.toHaveBeenCalled()
    expect(t.markCharacterDirtyRelocating).not.toHaveBeenCalled()
    expect(checkoutOrder(t.tracker)).toEqual([`upsert:${SWORD_ID}`])
  })

  it('숨은 주는 사람이면 은신 해제 캐릭터 마킹만 더해지고 핸들러 캐릭터 마킹은 없다', () => {
    const t = trackedGive({ character: { hidden: { until: NOW + 1000 } } })

    t.run()

    expect(t.markCharacterDirty).not.toHaveBeenCalled()
    expect(t.markCharacterDirtyRelocating).not.toHaveBeenCalled()
    expect(checkoutOrder(t.tracker)).toEqual([`characters:${ACTOR_ID}`, `upsert:${SWORD_ID}`])
  })

  it('두 register가 마킹보다 먼저다 — 주는 사람 → 받는 사람 → objects 마킹', () => {
    const t = trackedGive()

    t.run()

    expect(t.h.calls).toEqual([
      `register:${ACTOR_ID}`,
      `register:${RECIPIENT_ID}`,
      `objectDirty:${SWORD_ID}`,
    ])
  })

  it('저장 snapshot의 owner도 받는 사람이다', () => {
    const t = trackedGive()

    t.run()

    const [entry] = t.tracker.checkout()
    expect(entry?.snapshot).toMatchObject({
      _id: SWORD_ID,
      owner: { type: 'character', id: RECIPIENT_ID },
    })
  })
})
