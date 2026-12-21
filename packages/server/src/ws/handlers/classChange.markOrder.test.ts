import { describe, it, expect } from 'vitest'
import type { Character } from 'shared'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import {
  ACTOR_ID,
  CONFIRM,
  NOW,
  makeActor,
  setup,
  type SetupOptions,
} from './classChange.testutil.js'

/**
 * 직업전환 확정의 확정 순서(스펙 §3.5 4단계) — 실제 `DirtyTracker`로 본다(`forgeMarkOrder.test.ts` 모양).
 *
 * 전투상태 재조립 → 라이브 register → `markCharacterDirty` 1회. 재조립이 던지면 register·마킹 없이 예외가
 * 핸들러 밖으로 나가 라이브 문서·저장 대기열이 그대로다.
 */

const CHARACTER_KEY = `characters:${ACTOR_ID}`

function trackedConfirm(options: Pick<SetupOptions, 'failCombatRegister'> = {}) {
  const tracker = new DirtyTracker()
  const h = setup({
    character: makeActor({ hpCurrent: 30, mpCurrent: 10 }),
    combat: { hpCurrent: 20, mpCurrent: 8 },
    markDirty: (collection, id, snapshot) => tracker.markDirty(collection, id, snapshot),
    ...options,
  })
  return { h, tracker }
}

describe('직업전환 확정 마킹 순서 — 재조립 → register → 마킹 1회', () => {
  it('재조립 → register → markCharacterDirty 순서로 부르고 마킹은 1회다', () => {
    const { h } = trackedConfirm()

    h.run(CONFIRM)

    expect(h.combatRegister).toHaveBeenCalledTimes(1)
    expect(h.liveRegister).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    const [combatOrder] = h.combatRegister.mock.invocationCallOrder
    const [registerOrder] = h.liveRegister.mock.invocationCallOrder
    const [markOrder] = h.markCharacterDirty.mock.invocationCallOrder
    expect(combatOrder).toBeLessThan(registerOrder ?? 0)
    expect(registerOrder).toBeLessThan(markOrder ?? 0)
  })

  it('실 DirtyTracker에 캐릭터 키 1개만 남고 objects 키는 없다', () => {
    const { h, tracker } = trackedConfirm()

    h.run(CONFIRM)

    const entries = tracker.checkout()
    expect(entries.map((entry) => `${entry.collection}:${entry.id}`)).toEqual([CHARACTER_KEY])
    expect(tracker.peekCollection('objects')).toEqual([])
    expect(entries[0]?.snapshot as Partial<Character>).toMatchObject({
      class: 2,
      level: 1,
      experience: 0,
    })
  })

  it('마킹된 문서가 라이브 문서이자 응답 character:stats의 원천이다', () => {
    const { h } = trackedConfirm()

    const events = h.run(CONFIRM)

    const marked = h.markCharacterDirty.mock.calls[0]?.[1]
    expect(marked).toBeDefined()
    expect(marked).toBe(h.current())
    expect(events[1]).toEqual(characterStatsEvent(marked!, NOW))
  })

  it('재조립이 던지면 예외가 핸들러 밖으로 나가고 register·마킹은 0회다', () => {
    const { h, tracker } = trackedConfirm({ failCombatRegister: true })
    const before = h.current()

    expect(() => h.run(CONFIRM)).toThrow('재조립 실패 주입')
    expect(h.liveRegister).toHaveBeenCalledTimes(0)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(0)
    expect(h.current()).toBe(before)
    expect(tracker.size).toBe(0)
  })
})
