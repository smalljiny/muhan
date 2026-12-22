import { characterSchema } from 'shared'
import { describe, expect, it } from 'vitest'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { completeQuest } from './quests.js'

/** 임무 완료의 무기 숙련 몫 — 무기 다섯에도 `floor(경험치/9)`를 더한다(command10.c:376-398 `add_prof`). */

/** 2·3번 임무 경험치 500·1000의 몫. */
const SHARE_2 = 55
const SHARE_3 = 111

describe('completeQuest — 무기 숙련 몫', () => {
  it('필드 없는 문서는 고른 무기 칸의 시작값에 더하고 나머지는 몫만 갖는다', () => {
    const { character } = completeQuest(makeCharacter({ weapon: 3 }), 2)

    expect(character.weaponProficiency).toEqual([
      SHARE_2,
      SHARE_2,
      1024 + SHARE_2,
      SHARE_2,
      SHARE_2,
    ])
    expect(characterSchema.safeParse(character).success).toBe(true)
  })

  it('필드가 있으면 고른 무기와 무관하게 그 값에 더한다', () => {
    const input = makeCharacter({ weapon: 3, weaponProficiency: [1, 20, 300, 4000, 50000] })

    const { character } = completeQuest(input, 2)

    expect(character.weaponProficiency).toEqual([56, 75, 355, 4055, 50055])
  })

  it('두 임무를 이어 완료하면 두 몫이 쌓이고 시작값은 한 번만 더한다', () => {
    const first = completeQuest(makeCharacter({ weapon: 1 }), 2).character
    const { character } = completeQuest(first, 3)

    const both = SHARE_2 + SHARE_3
    expect(character.weaponProficiency).toEqual([1024 + both, both, both, both, both])
  })

  it('몫이 0인 임무는 값을 올리지 않는다', () => {
    const input = makeCharacter({ weaponProficiency: [1, 2, 3, 4, 5] })

    expect(completeQuest(input, 18).character.weaponProficiency).toEqual([1, 2, 3, 4, 5])
  })

  it('입력을 바꾸지 않는다', () => {
    const input = makeCharacter({ weaponProficiency: [1, 2, 3, 4, 5] })
    const before = structuredClone(input)

    const { character } = completeQuest(input, 2)

    expect(input).toEqual(before)
    expect(character.weaponProficiency).not.toBe(input.weaponProficiency)
  })
})
