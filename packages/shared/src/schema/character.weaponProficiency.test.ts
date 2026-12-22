import { describe, it, expect } from 'vitest'
import { characterSchema, type Character } from './index.js'

/**
 * 캐릭터 문서 `weaponProficiency` 선택 필드(weapon-proficiency 스펙 §3.2·D1).
 * 도·검·봉·창·궁 누적값 다섯 칸이다. 키 부재 = 아직 오른 적 없음, backfill·schemaVersion 변경 없음.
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

function parseProficiency(weaponProficiency: unknown) {
  return characterSchema.safeParse({ ...validCharacter(), weaponProficiency })
}

describe('characterSchema.weaponProficiency', () => {
  it('키가 없는 기존 문서를 통과시키고 파싱 결과에 키를 만들지 않는다', () => {
    const parsed = characterSchema.parse({ ...validCharacter(), weapon: 2 })

    expect(parsed).toStrictEqual({ ...validCharacter(), weapon: 2 })
    expect(Object.hasOwn(parsed, 'weaponProficiency')).toBe(false)
  })

  it.each([
    ['모두 0', [0, 0, 0, 0, 0]],
    ['서로 다른 값', [1024, 1, 2, 3, 500000000]],
    ['안전한 정수 상한', [Number.MAX_SAFE_INTEGER, 0, 0, 0, 0]],
  ])('다섯 칸(%s)을 그대로 통과시킨다', (_label, weaponProficiency) => {
    const result = parseProficiency(weaponProficiency)

    expect(result.success && result.data.weaponProficiency).toEqual(weaponProficiency)
  })

  it.each([
    ['네 칸', [0, 0, 0, 0]],
    ['여섯 칸', [0, 0, 0, 0, 0, 0]],
    ['음수', [0, 0, -1, 0, 0]],
    ['소수', [0, 0, 0, 1.5, 0]],
    ['null', null],
  ])('%s 입력은 거부한다', (_label, weaponProficiency) => {
    const result = parseProficiency(weaponProficiency)

    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(['weaponProficiency'])
  })
})
