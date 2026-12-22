import { describe, it, expect } from 'vitest'
import { characterSchema, type Character } from './index.js'

/**
 * 캐릭터 문서 `lastSeenAtMs` 선택 필드(user-finger-lookup 스펙 §3.2·D2).
 * 마지막 스냅샷의 벽시계 epoch ms다. 키 부재 = 기록 없음, backfill·schemaVersion 변경 없음.
 */
function validCharacter(): Character {
  return {
    _id: 'char-1',
    accountId: 'acc-1',
    name: '타이',
    class: 10,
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

describe('characterSchema.lastSeenAtMs', () => {
  it('키가 없는 schemaVersion 8 문서를 그대로 통과시키고 키를 만들지 않는다', () => {
    expect(characterSchema.parse(validCharacter())).toStrictEqual(validCharacter())
  })

  it.each([0, 1, 1_797_811_200_000])('0 이상 정수 %d을 그대로 보존한다', (value) => {
    const doc = { ...validCharacter(), lastSeenAtMs: value }
    expect(characterSchema.parse(doc)).toStrictEqual(doc)
  })

  it.each([
    ['음수', -1],
    ['소수', 1.5],
    ['문자열', '1797811200000'],
    ['NaN', Number.NaN],
    ['null', null],
  ])('%s 값을 그 필드 오류로 거부한다', (_label, value) => {
    const result = characterSchema.safeParse({ ...validCharacter(), lastSeenAtMs: value })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['lastSeenAtMs']])
  })
})
