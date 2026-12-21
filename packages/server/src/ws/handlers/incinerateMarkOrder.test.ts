import { describe, it, expect, vi } from 'vitest'
import type { ClientCommand, ObjectInstance, ServerEvent } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import { createMarkObjectDeleted } from '../../save/markObjectDeleted.js'
import { createMarkObjectDirty } from '../../save/markObjectDirty.js'
import {
  createMarkCharacterDirty,
  type MarkCharacterDirty,
} from '../../world/markCharacterDirty.js'
import { normalizeHandlerEvents } from '../router.js'
import { createStealthRelease } from '../stealthRelease.js'
import { createIncinerateHandler } from './incinerate.js'
import { setupIncinerate, type IncinerateSetupOptions } from './incinerate.testutil.js'
import { ACTOR, ACTOR_ID, NOW } from './itemHandler.testutil.js'

/**
 * 태워의 영속 순서(스펙 D6, save-policy D8 "더하는 쪽 먼저, 지우는 쪽 나중") — 실제 `DirtyTracker`로 본다
 * (`shopMarkOrder.test.ts` 모양).
 *
 * 보상 받은 캐릭터 문서(더하는 쪽)를 일반 seam으로 먼저, 태운 물건 툼스톤(지우는 쪽)을 꼬리 이동 seam으로
 * 나중에 마킹한다. 내용물은 소유 문서에 내장돼 툼스톤 한 건으로 함께 지워진다.
 */

const APPLE_ID = '650000000000000000000aaa'
const CHARACTER_KEY = `characters:${ACTOR_ID}`
const BURN: ClientCommand = { type: 'item:incinerate', target: '사과', id: 'b1' }

function apple(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: APPLE_ID, name: '사과', keys: ['사과'], ...overrides })
}

/** 실제 tracker로 마킹하는 seam과 실 은신 해제 헬퍼로 태워 harness를 다시 조립한다. */
function trackedIncinerate(options: IncinerateSetupOptions = {}) {
  const h = setupIncinerate({ inventory: [apple()], ...options })
  const tracker = new DirtyTracker()
  const markDirty = (c: string, i: string, s: unknown): void => tracker.markDirty(c, i, s)
  const markDirtyRelocating = (c: string, i: string, s: unknown): void =>
    tracker.markDirtyRelocating(c, i, s)
  const now = (): number => NOW
  const log: string[] = []
  const trackedCharacter = createMarkCharacterDirty(markDirty, now)
  const markCharacterDirty = vi.fn<MarkCharacterDirty>((id, character) => {
    log.push(`markCharacterDirty:${id}`)
    trackedCharacter(id, character)
  })
  const trackedDeleted = createMarkObjectDeleted(markDirtyRelocating)
  const markObjectDeleted = vi.fn((id: string) => {
    log.push(`markObjectDeleted:${id}`)
    trackedDeleted(id)
  })
  const register = vi.fn((entry: Parameters<typeof h.registry.register>[0]) => {
    log.push(`register:${entry.character._id}`)
    h.registry.register(entry)
  })
  // 은신 해제는 같은 tracker로 캐릭터를 마킹한다 — 핸들러 마킹 spy와는 다른 seam 인스턴스다.
  const releaseStealth = createStealthRelease({
    liveRegistry: h.registry,
    markCharacterDirty: createMarkCharacterDirty(markDirty, now),
    resolveRoom: () => h.room,
    presence: { broadcastVisibility: vi.fn() },
  })
  const handler = createIncinerateHandler({
    ...h.deps,
    liveRegistry: { get: (id) => h.registry.get(id), register },
    markCharacterDirty,
    markObjectDeleted,
    releaseStealth,
  })
  const run = (): readonly ServerEvent[] => normalizeHandlerEvents(handler(BURN, ACTOR) ?? [])
  const objectDirty = createMarkObjectDirty(markDirty)
  return { h, tracker, log, markCharacterDirty, markObjectDeleted, objectDirty, run }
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

describe('태워 마킹 순서 — 캐릭터 먼저, 툼스톤 나중', () => {
  it('호출 기록이 register → markCharacterDirty → markObjectDeleted 순서다', () => {
    const { log, run } = trackedIncinerate()

    run()

    expect(log).toEqual([
      `register:${ACTOR_ID}`,
      `markCharacterDirty:${ACTOR_ID}`,
      `markObjectDeleted:${APPLE_ID}`,
    ])
  })

  it('markCharacterDirty는 보상을 더한 문서를 받는다', () => {
    const { markCharacterDirty, run } = trackedIncinerate()

    run()

    expect(markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(markCharacterDirty).toHaveBeenCalledWith(
      ACTOR_ID,
      expect.objectContaining({ gold: 104, experience: 51 }),
    )
  })

  it('checkout 순서가 캐릭터 → 툼스톤이고 툼스톤은 1회다', () => {
    const { tracker, markObjectDeleted, run } = trackedIncinerate()

    run()

    expect(markObjectDeleted.mock.calls).toEqual([[APPLE_ID]])
    expect(checkoutOrder(tracker)).toEqual([CHARACTER_KEY, `delete:${APPLE_ID}`])
  })

  it('컨테이너 내용물은 따로 마킹하지 않는다 — 최상위 툼스톤 한 건이다', () => {
    const { _id, owner, slot, equipped, schemaVersion, objnum, ...props } = apple()
    void [_id, owner, slot, equipped, schemaVersion, objnum]
    const bag = apple({ contains: [{ ...props, name: '열쇠', contains: [] }] })
    const { tracker, markObjectDeleted, run } = trackedIncinerate({ inventory: [bag] })

    run()

    expect(markObjectDeleted.mock.calls).toEqual([[APPLE_ID]])
    expect(checkoutOrder(tracker)).toEqual([CHARACTER_KEY, `delete:${APPLE_ID}`])
  })

  it('앞 명령이 같은 objects 키를 대기시켜도 툼스톤이 꼬리로 간다', () => {
    const { tracker, objectDirty, run } = trackedIncinerate()
    objectDirty(apple())

    run()

    expect(checkoutOrder(tracker)).toEqual([CHARACTER_KEY, `delete:${APPLE_ID}`])
  })

  it('숨은 캐릭터: 은신 해제가 캐릭터를 먼저 마킹해도 캐릭터 → 툼스톤이고 snapshot은 보상 뒤 값이다', () => {
    const { tracker, run } = trackedIncinerate({ character: { hidden: { until: NOW + 1000 } } })

    run()

    const entries = tracker.checkout()
    expect(entries.map((e) => `${e.collection}:${e.id}`)).toEqual([
      CHARACTER_KEY,
      `objects:${APPLE_ID}`,
    ])
    expect(entries[0]?.snapshot).toMatchObject({ gold: 104, experience: 51, hidden: null })
  })
})
