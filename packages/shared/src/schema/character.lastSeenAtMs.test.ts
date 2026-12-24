import { describe, it, expect } from 'vitest'
import { characterSchema } from './index.js'
import { validCharacter } from './character.testutil.js'

/**
 * 캐릭터 문서 `lastSeenAtMs` 선택 필드(user-finger-lookup 스펙 §3.2·D2).
 * 마지막 스냅샷의 벽시계 epoch ms다. 키 부재 = 기록 없음, backfill·schemaVersion 변경 없음.
 */
// 이 파일의 바탕 문서는 class 10이다.
const CLASS_10 = { class: 10 }

describe('characterSchema.lastSeenAtMs', () => {
  it('키가 없는 schemaVersion 8 문서를 그대로 통과시키고 키를 만들지 않는다', () => {
    expect(characterSchema.parse(validCharacter(CLASS_10))).toStrictEqual(validCharacter(CLASS_10))
  })

  it.each([0, 1, 1_797_811_200_000])('0 이상 정수 %d을 그대로 보존한다', (value) => {
    const doc = { ...validCharacter(CLASS_10), lastSeenAtMs: value }
    expect(characterSchema.parse(doc)).toStrictEqual(doc)
  })

  it.each([
    ['음수', -1],
    ['소수', 1.5],
    ['문자열', '1797811200000'],
    ['NaN', Number.NaN],
    ['null', null],
  ])('%s 값을 그 필드 오류로 거부한다', (_label, value) => {
    const result = characterSchema.safeParse({ ...validCharacter(CLASS_10), lastSeenAtMs: value })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['lastSeenAtMs']])
  })
})
