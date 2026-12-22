import { describe, it, expect, vi } from 'vitest'
import type { Character, ObjectInstance } from 'shared'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import {
  commitQuestCompletion,
  prepareQuestCompletion,
  questCompletedEvents,
} from './questCommit.js'

/**
 * 임무 완료 공용 확정 단계(quest-completion-rewards 스펙 §3.3) — 준비는 상태를 바꾸지 않고, 확정은
 * 등록 → 새 물건 → 캐릭터(꼬리 이동) → 삭제 → 전투상태 재조립 순서다(D5·D6).
 */

const NOW = 100
const CHAR_ID = 'char-1'
/** 원본 `quest_exp`의 2·3번 값과 영역 몫(9로 나눈 몫). */
const EXP_2 = 500
const EXP_3 = 1000
const SHARE_2 = 55
const SHARE_3 = 111

const DOC = makeObjectInstance({ _id: 'obj-new', name: '편지' })
const OLD = makeObjectInstance({ _id: 'obj-old', name: '재료' })

function setup(options: { readonly inCombat?: boolean } = {}) {
  const character = makeCharacter({
    _id: CHAR_ID,
    hpCurrent: 50,
    mpCurrent: 40,
    experience: 10,
    realm: [1, 2, 3, 4],
  })
  const live: LiveCharacter = { character, inventory: [OLD] }
  const combat = createCombatRegistry()
  if (options.inCombat === true) {
    combat.register({ ...assemblePlayerCombatState(live, NO_FLAGS), hpCurrent: 12, mpCurrent: 7 })
  }
  const calls: string[] = []
  const deps = {
    liveRegistry: { register: vi.fn((_live: LiveCharacter) => void calls.push('register')) },
    combatRegistry: {
      get: combat.get,
      register: vi.fn((state: Parameters<typeof combat.register>[0]) => {
        calls.push('refresh')
        combat.register(state)
      }),
    },
    markObjectDirty: vi.fn((doc: ObjectInstance) => void calls.push(`dirty:${doc._id}`)),
    markCharacterDirtyRelocating: vi.fn(
      (id: string, _doc: Character) => void calls.push(`character:${id}`),
    ),
    markObjectDeleted: vi.fn((id: string) => void calls.push(`deleted:${id}`)),
  }
  return { deps, live, combat, calls }
}

describe('prepareQuestCompletion', () => {
  it('번호마다 경험치를 돌려주고 기록·경험치·영역을 모두 담은 새 문서와 그 문서의 스탯을 만든다', () => {
    const { deps, live, calls } = setup()
    const before = structuredClone(live.character)

    const prepared = prepareQuestCompletion(deps, live.character, [3, 2], NOW)

    const share = SHARE_2 + SHARE_3
    expect(prepared.experiences).toEqual([EXP_3, EXP_2])
    expect(prepared.character).toEqual({
      ...before,
      experience: 10 + EXP_2 + EXP_3,
      realm: [1 + share, 2 + share, 3 + share, 4 + share],
      weaponProficiency: [share, share, share, share, share],
      completedQuests: [2, 3],
    })
    expect(prepared.stats).toEqual(characterStatsEvent(prepared.character, NOW))
    expect(live.character).toEqual(before)
    expect(calls).toEqual([])
  })

  it('등록된 전투상태의 체력·도력을 문서와 스탯에 싣는다', () => {
    const { deps, live } = setup({ inCombat: true })

    const { character, stats } = prepareQuestCompletion(deps, live.character, [2], NOW)

    expect(character).toMatchObject({ hpCurrent: 12, mpCurrent: 7 })
    expect(stats).toMatchObject({ hpCurrent: 12, mpCurrent: 7, experience: 10 + EXP_2 })
  })

  it('전투상태가 없으면 문서의 체력·도력을 그대로 둔다', () => {
    const { deps, live } = setup()

    const { character } = prepareQuestCompletion(deps, live.character, [2], NOW)

    expect(character).toMatchObject({ hpCurrent: 50, mpCurrent: 40 })
  })

  it('같은 번호가 두 번 오면 상태를 바꾸지 않고 던진다', () => {
    const { deps, live, calls } = setup()

    expect(() => prepareQuestCompletion(deps, live.character, [2, 2], NOW)).toThrow()
    expect(calls).toEqual([])
  })
})

describe('commitQuestCompletion', () => {
  it('등록 → 새 물건 → 캐릭터 꼬리 이동 → 삭제 → 전투상태 재조립 순서다', () => {
    const { deps, live, calls } = setup({ inCombat: true })
    const { character } = prepareQuestCompletion(deps, live.character, [2], NOW)

    commitQuestCompletion(
      deps,
      { live, character, inventory: [DOC], addedDocs: [DOC], deletedIds: [OLD._id] },
      NOW,
    )

    expect(calls).toEqual([
      'register',
      'dirty:obj-new',
      `character:${CHAR_ID}`,
      'deleted:obj-old',
      'refresh',
    ])
    expect(deps.liveRegistry.register).toHaveBeenCalledWith({
      ...live,
      character,
      inventory: [DOC],
    })
    expect(deps.markCharacterDirtyRelocating).toHaveBeenCalledWith(CHAR_ID, character)
  })

  it('지울 물건이 없으면 삭제 의존 없이도 확정한다', () => {
    const { deps, live, calls } = setup()
    const { markObjectDeleted: _unused, ...withoutDelete } = deps
    const { character } = prepareQuestCompletion(deps, live.character, [2], NOW)

    commitQuestCompletion(
      withoutDelete,
      { live, character, inventory: [OLD, DOC], addedDocs: [DOC], deletedIds: [] },
      NOW,
    )

    expect(calls).toEqual(['register', 'dirty:obj-new', `character:${CHAR_ID}`])
  })

  it('지울 물건이 있는데 삭제 의존이 없으면 아무것도 바꾸기 전에 던진다', () => {
    const { deps, live, calls } = setup()
    const { markObjectDeleted: _unused, ...withoutDelete } = deps

    expect(() =>
      commitQuestCompletion(
        withoutDelete,
        {
          live,
          character: live.character,
          inventory: [DOC],
          addedDocs: [DOC],
          deletedIds: [OLD._id],
        },
        NOW,
      ),
    ).toThrow()
    expect(calls).toEqual([])
  })

  it('재조립한 전투상태는 오른 영역과 전투 중 체력·도력을 가진다', () => {
    const { deps, live, combat } = setup({ inCombat: true })
    const { character } = prepareQuestCompletion(deps, live.character, [2], NOW)

    commitQuestCompletion(
      deps,
      { live, character, inventory: [OLD, DOC], addedDocs: [DOC], deletedIds: [] },
      NOW,
    )

    const state = combat.get(CHAR_ID)
    expect(state?.realm).toEqual([1 + SHARE_2, 2 + SHARE_2, 3 + SHARE_2, 4 + SHARE_2])
    expect(state).toMatchObject({ hpCurrent: 12, mpCurrent: 7 })
  })

  it('재조립이 던져도 라이브 등록과 저장 표시는 끝나 있다(D6)', () => {
    const { deps, live, calls } = setup({ inCombat: true })
    const { character } = prepareQuestCompletion(deps, live.character, [2], NOW)
    deps.combatRegistry.register.mockImplementationOnce(() => {
      throw new Error('재조립 실패')
    })

    expect(() =>
      commitQuestCompletion(
        deps,
        { live, character, inventory: [DOC], addedDocs: [DOC], deletedIds: [OLD._id] },
        NOW,
      ),
    ).toThrow('재조립 실패')
    expect(calls).toEqual(['register', 'dirty:obj-new', `character:${CHAR_ID}`, 'deleted:obj-old'])
  })
})

describe('questCompletedEvents', () => {
  it('완료마다 갈래와 경험치를 실은 이벤트 하나를 순서대로 만든다', () => {
    expect(questCompletedEvents('getAll', [EXP_3, EXP_2])).toEqual([
      { type: 'quest:completed', source: 'getAll', experience: EXP_3 },
      { type: 'quest:completed', source: 'getAll', experience: EXP_2 },
    ])
  })
})
