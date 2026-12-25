import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { characterPatchSchema } from '../repo/characterSchemas.js'
import { createMarkCharacterDirty, type RawMarkDirty } from './markCharacterDirty.js'
import { makeCharacter } from './characterFixtures.testutil.js'

/**
 * markCharacterDirty — 무기 숙련 `weaponProficiency` 복사(weapon-proficiency 스펙 §3.4).
 * 값이 있으면 배열을 새 참조로 복사해 mark 이후 라이브 변이가 스냅샷에 새지 않게 한다.
 */

/** 캐릭터를 마킹하고 원시 seam에 넘어간 스냅샷을 돌려준다. */
function snapshotOf(character: Character): Character {
  const markDirty = vi.fn<RawMarkDirty>()
  createMarkCharacterDirty(markDirty)('char-1', character)
  return markDirty.mock.calls[0]?.[2] as Character
}

describe('createMarkCharacterDirty — weaponProficiency', () => {
  it('키가 없으면 weapon이 있어도 스냅샷에 키를 만들지 않는다', () => {
    expect('weaponProficiency' in snapshotOf(makeCharacter({ weapon: 1 }))).toBe(false)
  })

  it('값은 같고 라이브 배열과 다른 참조다', () => {
    const character = makeCharacter({ weaponProficiency: [1024, 1, 2, 3, 4] })

    const snapshot = snapshotOf(character)

    expect(snapshot.weaponProficiency).toEqual([1024, 1, 2, 3, 4])
    expect(snapshot.weaponProficiency).not.toBe(character.weaponProficiency)
  })

  it('마킹 뒤 라이브 배열을 바꿔도 스냅샷에 새지 않는다', () => {
    const character = makeCharacter({ weaponProficiency: [1024, 0, 0, 0, 0] })

    const snapshot = snapshotOf(character)
    if (character.weaponProficiency !== undefined) character.weaponProficiency[0] = 9999

    expect(snapshot.weaponProficiency).toEqual([1024, 0, 0, 0, 0])
  })

  it('weaponProficiency를 실은 스냅샷이 characterPatchSchema를 통과한다', () => {
    const snapshot = snapshotOf(makeCharacter({ weaponProficiency: [0, 0, 0, 0, 1024] }))

    expect(characterPatchSchema.safeParse(snapshot).success).toBe(true)
  })
})
