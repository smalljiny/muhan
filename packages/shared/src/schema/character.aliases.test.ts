import { describe, it, expect } from 'vitest'
import { characterSchema, type Character } from './index.js'

/**
 * 캐릭터 문서 `aliases` 선택 필드(command-aliases 스펙 §3.7·D2·D14).
 * 원본은 `alias/<이름>` 별도 파일에 두었지만 포트는 캐릭터 문서의 순서 있는 선택 필드로 둔다.
 * 키 부재 = 빈 목록, backfill·schemaVersion 변경 없음.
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
    schemaVersion: 1,
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
  }
}

// 이름이 서로 다른 n개 엔트리(a0, a1, …).
function entries(n: number): { name: string; body: string }[] {
  return Array.from({ length: n }, (_, i) => ({ name: `a${i}`, body: `공 ${i}` }))
}

describe('characterSchema.aliases', () => {
  it('키가 없는 기존 문서를 통과시키고 파싱 결과에 키를 만들지 않는다', () => {
    const result = characterSchema.safeParse(validCharacter())
    expect(result.success).toBe(true)
    expect(result.success && 'aliases' in result.data).toBe(false)
  })

  it('빈 배열([] — 모두 지운 상태)을 통과시킨다', () => {
    const result = characterSchema.safeParse({ ...validCharacter(), aliases: [] })
    expect(result.success).toBe(true)
    expect(result.success && result.data.aliases).toEqual([])
  })

  it('50개는 통과하고 51개는 거부한다(alias.c:15 MAX_ALIAS)', () => {
    expect(characterSchema.safeParse({ ...validCharacter(), aliases: entries(50) }).success).toBe(
      true,
    )
    expect(characterSchema.safeParse({ ...validCharacter(), aliases: entries(51) }).success).toBe(
      false,
    )
  })

  it('엔트리에 모르는 키가 있으면 거부한다', () => {
    const aliases = [{ name: 'ㄱ', body: '공', extra: 1 }]
    expect(characterSchema.safeParse({ ...validCharacter(), aliases }).success).toBe(false)
  })

  it('엔트리 이름이 ASCII 15자(15바이트)면 거부하고 14자는 통과한다', () => {
    const ok = [{ name: 'a'.repeat(14), body: '공' }]
    const tooLong = [{ name: 'a'.repeat(15), body: '공' }]
    expect(characterSchema.safeParse({ ...validCharacter(), aliases: ok }).success).toBe(true)
    expect(characterSchema.safeParse({ ...validCharacter(), aliases: tooLong }).success).toBe(false)
  })

  it('엔트리 본문에 제어문자가 있어도 값 그대로 받는다', () => {
    const aliases = [{ name: 'ㄱ', body: '공\u0007격' }]
    const result = characterSchema.safeParse({ ...validCharacter(), aliases })
    expect(result.success && result.data.aliases).toEqual(aliases)
  })

  it('엔트리 순서를 그대로 보존한다', () => {
    const aliases = [
      { name: 'z', body: '북' },
      { name: 'a', body: '남' },
      { name: 'm', body: '동' },
    ]
    const result = characterSchema.safeParse({ ...validCharacter(), aliases })
    expect(result.success && result.data.aliases).toEqual(aliases)
  })
})
