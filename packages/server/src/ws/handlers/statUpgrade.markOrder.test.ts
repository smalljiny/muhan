import { describe, it, expect } from 'vitest'
import type { Character } from 'shared'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import { ACTOR_ID, setup, upgradeCommand, type SetupOptions } from './statUpgrade.testutil.js'

/**
 * 향상 확정 순서(스펙 §3.10 "마킹 순서") — 실제 `DirtyTracker`로 본다.
 *
 * 전투상태 재조립 → 라이브 register → `markCharacterDirty` 1회 → 다른 접속자 공지. 재조립이 던지면 뒤 단계가
 * 하나도 일어나지 않는다.
 */

function tracked(options: Pick<SetupOptions, 'failCombatRegister'> = {}) {
  const tracker = new DirtyTracker()
  const h = setup({
    combat: { hpCurrent: 20, mpCurrent: 8 },
    markDirty: (collection, id, snapshot) => tracker.markDirty(collection, id, snapshot),
    ...options,
  })
  return { h, tracker }
}

describe('향상 마킹 순서 — 재조립 → register → 마킹 1회 → 공지', () => {
  it.each(['hp', 'strength'] as const)('%s — 네 단계를 순서대로 1회씩 부른다', (target) => {
    const { h } = tracked()

    h.run(upgradeCommand(target))

    const steps = [h.combatRegister, h.liveRegister, h.markCharacterDirty, h.announce]
    for (const step of steps) expect(step).toHaveBeenCalledTimes(1)
    const order = steps.map((step) => step.mock.invocationCallOrder[0] ?? NaN)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('실 DirtyTracker에 캐릭터 문서 1건만 남고 산 값이 스냅샷에 실린다', () => {
    const { h, tracker } = tracked()

    h.run(upgradeCommand('hp'))

    const entries = tracker.checkout()
    expect(entries.map((entry) => `${entry.collection}:${entry.id}`)).toEqual([
      `characters:${ACTOR_ID}`,
    ])
    expect(entries[0]?.snapshot as Partial<Character>).toMatchObject({
      experience: 100_000_000,
      gold: 7_000_000,
      hpMaxBonus: 8,
      hpCurrent: 808,
      mpCurrent: 8,
    })
  })

  it('재조립이 던지면 예외가 나가고 register·마킹·공지는 0회다', () => {
    const { h, tracker } = tracked({ failCombatRegister: true })
    const before = h.current()

    expect(() => h.run(upgradeCommand('hp'))).toThrow('재조립 실패 주입')
    expect(h.liveRegister).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.announce).not.toHaveBeenCalled()
    expect(h.current()).toBe(before)
    expect(tracker.size).toBe(0)
  })
})
