import { describe, it, expect, vi } from 'vitest'
import type { Character, ObjectInstance, ServerEvent } from 'shared'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import { createMarkObjectDeleted } from '../../save/markObjectDeleted.js'
import { createMarkObjectDirty } from '../../save/markObjectDirty.js'
import { createMarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { forgeCost } from '../../items/forge.js'
import { actorEntry, makeCommand, NEW_OBJECT_ID, runForge, setupForge } from './forge.testutil.js'
import { ACTOR_ID, NOW } from './itemHandler.testutil.js'

/**
 * 대장간 생성·차감의 write 시도 순서(스펙 D7, save-policy D8 "더하는 쪽 먼저, 빠지는 쪽 나중") — 실제
 * `DirtyTracker`로 본다(`shopMarkOrder.test.ts` 모양).
 *
 * `applyBuy`를 forge 출처로 재사용한다 — register → `markObjectDirty(새 문서)` → `markCharacterDirtyRelocating`
 * (금화 차감 꼬리). 앞 명령(이동·health-pulse 등)이 캐릭터 키를 먼저 대기시켜도 캐릭터가 꼬리로 가서 새 무기
 * write가 금화가 빠진 캐릭터 write보다 먼저 시도된다.
 */

const CHARACTER_KEY = `characters:${ACTOR_ID}`
const GOLD = 10_000_000

/** 실제 tracker로 마킹하는 seam으로 대장간 harness를 다시 조립한다 — 호출 순서는 spy로도 남긴다. */
function trackedForge() {
  const h = setupForge({ character: { gold: GOLD } })
  const tracker = new DirtyTracker()
  const now = (): number => NOW
  const markDirty = (c: string, i: string, s: unknown): void => tracker.markDirty(c, i, s)
  const markDirtyRelocating = (c: string, i: string, s: unknown): void =>
    tracker.markDirtyRelocating(c, i, s)
  const markCharacterDirty = createMarkCharacterDirty(markDirty, now)
  const markObjectDirty = vi.fn(createMarkObjectDirty(markDirty))
  const markCharacterDirtyRelocating = vi.fn(createMarkCharacterDirty(markDirtyRelocating, now))
  const deps = {
    ...h.deps,
    markCharacterDirty,
    markCharacterDirtyRelocating,
    markObjectDirty,
    markObjectDeleted: createMarkObjectDeleted(markDirtyRelocating),
  }
  const run = (): readonly ServerEvent[] => runForge(deps, makeCommand())
  return { h, tracker, markCharacterDirty, markObjectDirty, markCharacterDirtyRelocating, run }
}

/** checkout 순서의 `종류:id`와 characters snapshot 금화. */
function checkout(tracker: DirtyTracker): { order: string[]; gold: number | undefined } {
  let gold: number | undefined
  const order = tracker.checkout().map((entry) => {
    if (entry.collection === 'objects') {
      const doc = entry.snapshot as Partial<ObjectInstance> & { deleted?: boolean }
      return `${doc.deleted === true ? 'delete' : 'upsert'}:${entry.id}`
    }
    gold = (entry.snapshot as Partial<Character>).gold
    return `${entry.collection}:${entry.id}`
  })
  return { order, gold }
}

describe('대장간 마킹 순서 — 새 문서 먼저, 금화 차감 캐릭터 꼬리', () => {
  it('register → markObjectDirty(새 문서) → markCharacterDirtyRelocating 순서로 부른다', () => {
    const { h, markObjectDirty, markCharacterDirtyRelocating, run } = trackedForge()

    run()

    expect(h.register).toHaveBeenCalledTimes(1)
    expect(markObjectDirty).toHaveBeenCalledTimes(1)
    expect(markObjectDirty.mock.calls[0]?.[0]._id).toBe(NEW_OBJECT_ID)
    expect(markCharacterDirtyRelocating).toHaveBeenCalledTimes(1)
    const [registerOrder] = h.register.mock.invocationCallOrder
    const [objectOrder] = markObjectDirty.mock.invocationCallOrder
    const [characterOrder] = markCharacterDirtyRelocating.mock.invocationCallOrder
    expect(registerOrder).toBeLessThan(objectOrder ?? 0)
    expect(objectOrder).toBeLessThan(characterOrder ?? 0)
  })

  it('앞 명령이 캐릭터 키를 대기시켜도 캐릭터가 새 문서 뒤로 가고 snapshot 금화는 차감 뒤 값이다', () => {
    const { h, tracker, markCharacterDirty, run } = trackedForge()
    markCharacterDirty(ACTOR_ID, actorEntry(h).character)

    run()

    expect(checkout(tracker)).toEqual({
      order: [`upsert:${NEW_OBJECT_ID}`, CHARACTER_KEY],
      gold: GOLD - forgeCost('forge', 1, 1),
    })
  })
})
