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
import { resolveRoomCreature } from '../../world/roomTargetResolvers.js'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import { createGiveHandler } from './give.js'
import { createGiveGoldHandler } from './giveGold.js'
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

/**
 * 금화 주기의 영속 — 사람에게는 "더하는 쪽 먼저, 빠지는 쪽 꼬리 이동"(스펙 D8, save-policy #224 D8), 몬스터에게는
 * 주는 사람 꼬리 이동 마킹 1회(D10 — 몬스터는 비영속)를 실제 `DirtyTracker`로 본다.
 */

const GIVE_GOLD: ClientCommand = {
  type: 'item:giveGold',
  amount: 30,
  recipient: RECIPIENT_NAME,
  id: 'gg1',
}

/** 핸들러 register·두 캐릭터 마킹을 한 배열(`h.calls`)에 시간순으로 남기는 금화 harness. */
function trackedGiveGold(options: GiveSetupOptions = {}) {
  const h = setupGive({ recipient: { gold: 10 }, ...options })
  const tracker = new DirtyTracker()
  const now = (): number => NOW
  const trackedDirty = createMarkCharacterDirty((c, i, s) => tracker.markDirty(c, i, s), now)
  const trackedRelocating = createMarkCharacterDirty(
    (c, i, s) => tracker.markDirtyRelocating(c, i, s),
    now,
  )
  const markCharacterDirty = vi.fn<MarkCharacterDirty>((id, character) => {
    h.calls.push(`dirty:${id}`)
    trackedDirty(id, character)
  })
  const markCharacterDirtyRelocating = vi.fn<MarkCharacterDirty>((id, character) => {
    h.calls.push(`relocating:${id}`)
    trackedRelocating(id, character)
  })
  const handler = createGiveGoldHandler({
    ...h.deps,
    markCharacterDirty,
    markCharacterDirtyRelocating,
    resolveRoomCreature,
  })
  const run = (command: ClientCommand = GIVE_GOLD): readonly ServerEvent[] =>
    normalizeHandlerEvents(handler(command, ACTOR) ?? [])
  return { h, tracker, markCharacterDirty, markCharacterDirtyRelocating, run }
}

describe('금화 주기 마킹 — 사람: 받는 쪽 dirty → 주는 쪽 relocating', () => {
  it('두 register 뒤 markCharacterDirty(받는 사람) → markCharacterDirtyRelocating(주는 사람) 순서다', () => {
    const t = trackedGiveGold()

    t.run()

    expect(t.h.calls).toEqual([
      `register:${ACTOR_ID}`,
      `register:${RECIPIENT_ID}`,
      `dirty:${RECIPIENT_ID}`,
      `relocating:${ACTOR_ID}`,
    ])
    expect(checkoutOrder(t.tracker)).toEqual([
      `characters:${RECIPIENT_ID}`,
      `characters:${ACTOR_ID}`,
    ])
  })

  it('앞 명령이 주는 쪽 → 받는 쪽 순으로 같은 키를 대기시켜도 받는 쪽이 먼저 checkout된다', () => {
    const t = trackedGiveGold()
    t.tracker.markDirty('characters', ACTOR_ID, { stale: true })
    t.tracker.markDirty('characters', RECIPIENT_ID, { stale: true })

    t.run()

    expect(t.h.calls.filter((call) => !call.startsWith('register:'))).toEqual([
      `dirty:${RECIPIENT_ID}`,
      `relocating:${ACTOR_ID}`,
    ])
    const entries = t.tracker.checkout()
    expect(entries.map((entry) => `${entry.collection}:${entry.id}`)).toEqual([
      `characters:${RECIPIENT_ID}`,
      `characters:${ACTOR_ID}`,
    ])
    expect(entries.map((entry) => (entry.snapshot as { gold: number }).gold)).toEqual([40, 70])
  })
})

describe('금화 주기 마킹 — 몬스터: 주는 사람 relocating 1회', () => {
  it('주는 사람 markCharacterDirtyRelocating 1회이고 다른 캐릭터 마킹은 없다', () => {
    const orc = makeCreature('mon-1', '오크', { gold: 5 })
    const t = trackedGiveGold()
    t.h.room.creatures.push(orc)

    t.run({ ...GIVE_GOLD, recipient: '오크' })

    expect(t.h.calls).toEqual([`register:${ACTOR_ID}`, `relocating:${ACTOR_ID}`])
    expect(t.markCharacterDirty).not.toHaveBeenCalled()
    expect(t.markCharacterDirtyRelocating).toHaveBeenCalledTimes(1)
    expect(checkoutOrder(t.tracker)).toEqual([`characters:${ACTOR_ID}`])
    expect(orc.gold).toBe(35)
  })
})
