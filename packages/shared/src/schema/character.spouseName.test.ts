import { describe, it, expect } from 'vitest'
import { characterSchema } from './index.js'
import { validCharacter } from './character.testutil.js'

/**
 * 캐릭터 문서 `spouseName` 선택 필드(marriage-commands 스펙 §3.2·D1).
 * 배우자 이름이다. 키 부재와 null은 미혼이고 길이 규칙은 캐릭터 이름과 같다.
 */
// 이 파일의 바탕 문서는 class 10이다.
const CLASS_10 = { class: 10 }

describe('characterSchema.spouseName', () => {
  it('키가 없는 문서를 그대로 통과시키고 키를 만들지 않는다', () => {
    const parsed = characterSchema.parse(validCharacter(CLASS_10))
    expect(parsed).toStrictEqual(validCharacter(CLASS_10))
    expect(Object.hasOwn(parsed, 'spouseName')).toBe(false)
  })

  it.each([
    ['null', null],
    ['1자', '가'],
    ['40자', '가'.repeat(40)],
  ])('%s 값을 그대로 보존한다', (_label, value) => {
    const doc = { ...validCharacter(CLASS_10), spouseName: value }
    expect(characterSchema.parse(doc)).toStrictEqual(doc)
  })

  it.each([
    ['빈 문자열', ''],
    ['41자', '가'.repeat(41)],
    ['숫자', 1],
  ])('%s 값을 그 필드 오류로 거부한다', (_label, value) => {
    const result = characterSchema.safeParse({ ...validCharacter(CLASS_10), spouseName: value })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['spouseName']])
  })
})
