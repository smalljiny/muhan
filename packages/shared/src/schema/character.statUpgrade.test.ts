import { describe, it, expect } from 'vitest'
import { characterSchema, type Character } from './index.js'

/**
 * 캐릭터 문서 `hpMaxBonus`·`mpMaxBonus` 선택 필드(stat-upgrade-purchase 스펙 §3.2·D2).
 * 원본 향상(buy_states)이 저장 hpmax·mpmax에 더한 영구 가산분이다. 키 부재 = 0,
 * backfill·schemaVersion 변경 없음. 저장 스키마는 정수·하한만 보고 상한을 두지 않는다.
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

const parse = (fields: Record<string, unknown>) =>
  characterSchema.safeParse({ ...validCharacter(), ...fields })

describe('characterSchema.hpMaxBonus·mpMaxBonus', () => {
  it('두 키가 없는 schemaVersion 8 문서를 그대로 통과시키고 키를 만들지 않는다', () => {
    expect(characterSchema.parse(validCharacter())).toStrictEqual(validCharacter())
  })

  describe.each(['hpMaxBonus', 'mpMaxBonus'])('%s', (key) => {
    it.each([0, 1, 1200, 1_000_000])('0 이상 정수 %d을 그대로 보존한다', (value) => {
      const result = parse({ [key]: value })
      expect(result.success).toBe(true)
      expect(result.data).toStrictEqual({ ...validCharacter(), [key]: value })
    })

    it.each([
      ['음수', -1],
      ['소수', 1.5],
      ['문자열', '100'],
      ['null', null],
    ])('%s 값을 그 필드 오류로 거부한다', (_label, value) => {
      const result = parse({ [key]: value })
      expect(result.success).toBe(false)
      expect(result.error?.issues.map((issue) => issue.path)).toEqual([[key]])
    })
  })
})
