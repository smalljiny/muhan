import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { characterPatchSchema } from '../repo/characterSchemas.js'
import { createMarkCharacterDirty, type RawMarkDirty } from './markCharacterDirty.js'
import { makeCharacter } from './characterFixtures.testutil.js'

/**
 * markCharacterDirty — 완료한 임무 번호 `completedQuests` 복사(quest-completion-rewards 스펙 §3.2).
 * 값이 있으면 배열을 새 참조로 복사해 mark 이후 라이브 변이가 스냅샷에 새지 않게 한다.
 */

/** 캐릭터를 마킹하고 원시 seam에 넘어간 스냅샷을 돌려준다. */
function snapshotOf(character: Character): Character {
  const markDirty = vi.fn<RawMarkDirty>()
  createMarkCharacterDirty(markDirty)('char-1', character)
  return markDirty.mock.calls[0]?.[2] as Character
}

describe('createMarkCharacterDirty — completedQuests', () => {
  it('키가 없으면 스냅샷에도 키를 만들지 않는다', () => {
    expect('completedQuests' in snapshotOf(makeCharacter())).toBe(false)
  })

  it.each([[[]], [[1, 5, 128]]])('%j — 값은 같고 라이브 배열과 다른 참조다', (completedQuests) => {
    const character = makeCharacter({ completedQuests })

    const snapshot = snapshotOf(character)

    expect(snapshot.completedQuests).toEqual(completedQuests)
    expect(snapshot.completedQuests).not.toBe(character.completedQuests)
  })

  it('마킹 뒤 라이브 배열을 바꿔도 스냅샷에 새지 않는다', () => {
    const character = makeCharacter({ completedQuests: [1] })

    const snapshot = snapshotOf(character)
    character.completedQuests?.push(2)

    expect(snapshot.completedQuests).toEqual([1])
  })

  it('completedQuests를 실은 스냅샷이 characterPatchSchema를 통과한다', () => {
    const snapshot = snapshotOf(makeCharacter({ completedQuests: [1, 5] }))

    expect(characterPatchSchema.safeParse(snapshot).success).toBe(true)
  })
})
