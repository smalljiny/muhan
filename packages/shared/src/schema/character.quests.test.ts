import { describe, it, expect } from 'vitest'
import { characterSchema, type Character } from './index.js'

/**
 * 캐릭터 문서 `completedQuests` 선택 필드(quest-completion-rewards 스펙 §3.2·D1).
 * 완료한 임무 번호 목록이다. 키 부재 = 완료한 임무 없음, backfill·schemaVersion 변경 없음.
 */
function validCharacter(): Character {
  return {
    _id: 'char-1',
    accountId: 'acc-1',
    name: '타이',
    class: 3,
    race: 1,
    stats: [10, 12, 14, 8, 16],
    gold: 500,
    currentRoom: 1,
    hpCurrent: 54,
    mpCurrent: 50,
    level: 1,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 8,
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
  }
}

function parseQuests(completedQuests: unknown) {
  return characterSchema.safeParse({ ...validCharacter(), completedQuests })
}

describe('characterSchema.completedQuests', () => {
  it('키가 없는 기존 문서를 통과시키고 파싱 결과에 키를 만들지 않는다', () => {
    const parsed = characterSchema.parse(validCharacter())

    expect(parsed).toStrictEqual(validCharacter())
    expect(Object.hasOwn(parsed, 'completedQuests')).toBe(false)
  })

  it.each([[[]], [[1]], [[128]], [Array.from({ length: 128 }, (_, i) => i + 1)]])(
    '%j를 그대로 통과시킨다',
    (completedQuests) => {
      const result = parseQuests(completedQuests)

      expect(result.success && result.data.completedQuests).toEqual(completedQuests)
    },
  )

  it('순서가 어긋난 배열도 통과시키고 순서를 바꾸지 않는다(D1)', () => {
    const result = parseQuests([11, 2, 5])

    expect(result.success && result.data.completedQuests).toEqual([11, 2, 5])
  })

  it.each([
    ['0번', [0]],
    ['129번', [129]],
    ['소수', [1.5]],
    ['129개', new Array<number>(129).fill(1)],
    ['null', null],
  ])('%s 입력은 거부한다', (_label, completedQuests) => {
    const result = parseQuests(completedQuests)

    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(['completedQuests'])
  })
})
