import { describe, it, expect } from 'vitest'
import { characterSchema, type Character } from './index.js'

/**
 * 캐릭터 문서 `playedSeconds` 선택 필드(vote-booth-ballot 스펙 §3.2.1·D3).
 * 누적 접속 시간(초)이다. 키 부재 = 0, backfill·schemaVersion 변경 없음.
 */
const MAX = 2_147_483_647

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

describe('characterSchema.playedSeconds', () => {
  it('키가 없는 schemaVersion 8 문서를 그대로 통과시키고 키를 만들지 않는다', () => {
    expect(characterSchema.parse(validCharacter())).toStrictEqual(validCharacter())
  })

  it.each([0, 259_200, MAX])('범위 안 정수 %d을 그대로 보존한다', (value) => {
    const doc = { ...validCharacter(), playedSeconds: value }
    expect(characterSchema.parse(doc)).toStrictEqual(doc)
  })

  it.each([
    ['음수', -1],
    ['상한 초과', MAX + 1],
    ['소수', 1.5],
    ['문자열', '86400'],
    ['null', null],
  ])('%s 값을 그 필드 오류로 거부한다', (_label, value) => {
    const result = characterSchema.safeParse({ ...validCharacter(), playedSeconds: value })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['playedSeconds']])
  })
})
