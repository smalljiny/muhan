import { describe, it, expect } from 'vitest'
import { characterSchema, type Character } from './index.js'

/**
 * 캐릭터 문서 `title`·`description` 선택 필드(title-description-commands 스펙 §3.2·D2·D3).
 * 원본은 칭호를 `alias/<이름>` 파일의 칭호 구획에, 묘사를 `creature.description[80]`에 두었다.
 * 키 부재·`''` = 없음, backfill·schemaVersion 변경 없음. 저장 스키마는 길이만 본다.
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

const parse = (fields: Record<string, unknown>) =>
  characterSchema.safeParse({ ...validCharacter(), ...fields })

describe('characterSchema.title·description', () => {
  it('두 키가 없는 schemaVersion 8 문서를 그대로 통과시키고 키를 만들지 않는다', () => {
    expect(characterSchema.parse(validCharacter())).toStrictEqual(validCharacter())
  })

  it("빈 문자열('' — 지운 상태)을 그대로 보존한다", () => {
    expect(parse({ title: '', description: '' }).data).toMatchObject({ title: '', description: '' })
  })

  it.each([
    ['칭호 한글 39자(78바이트)', { title: '가'.repeat(39) }],
    ['칭호 ASCII 78자(78바이트)', { title: 'a'.repeat(78) }],
    ['묘사 한글 39자 + 끝 공백(79바이트)', { description: `${'가'.repeat(39)} ` }],
    ['묘사 ASCII 78자 + 끝 공백(79바이트)', { description: `${'a'.repeat(78)} ` }],
  ])('상한 경계를 원문 그대로 통과시킨다: %s', (_name, fields) => {
    expect(parse(fields).data).toMatchObject(fields)
  })

  it.each([
    ['칭호 한글 39자 + ASCII 1자(79바이트)', 'title', `${'가'.repeat(39)}a`],
    ['칭호 ASCII 79자', 'title', 'a'.repeat(79)],
    ['묘사 한글 40자(80바이트)', 'description', '가'.repeat(40)],
    ['묘사 ASCII 79자 + 끝 공백(80바이트)', 'description', `${'a'.repeat(79)} `],
    ['칭호 null', 'title', null],
    ['묘사 숫자', 'description', 1],
  ])('상한을 넘거나 문자열이 아니면 그 필드만 거부한다: %s', (_name, key, value) => {
    const result = parse({ [key]: value })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([[key]])
  })

  // 금지 집합을 넓혀도 기존 문서 로드가 깨지지 않아야 한다(#338).
  it.each([
    ['제어문자', '검\u0007객'],
    ['ZWJ', '검\u200d객'],
    ['한글 채움 문자', '검\u3164객'],
    ['공백만', '   '],
  ])('저장 스키마는 길이만 본다 — %s이(가) 든 값도 통과시킨다', (_name, text) => {
    expect(parse({ title: text, description: text }).data).toMatchObject({
      title: text,
      description: text,
    })
  })

  it('partial 파생은 두 키를 선택으로 받고 상한을 유지한다', () => {
    const patchSchema = characterSchema.partial()
    expect(patchSchema.safeParse({}).success).toBe(true)
    expect(patchSchema.parse({ title: '검객', description: '웃으며 ' })).toMatchObject({
      title: '검객',
      description: '웃으며 ',
    })
    expect(patchSchema.safeParse({ title: 'a'.repeat(79) }).success).toBe(false)
    expect(patchSchema.safeParse({ description: 'a'.repeat(80) }).success).toBe(false)
  })
})
