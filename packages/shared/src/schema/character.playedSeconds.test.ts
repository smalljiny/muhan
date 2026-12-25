import { describe, it, expect } from 'vitest'
import { characterSchema } from './index.js'
import { validCharacter } from './character.testutil.js'

/**
 * 캐릭터 문서 `playedSeconds` 선택 필드(vote-booth-ballot 스펙 §3.2.1·D3).
 * 누적 접속 시간(초)이다. 키 부재 = 0, backfill·schemaVersion 변경 없음.
 */
const MAX = 2_147_483_647

// 이 파일의 바탕 문서는 class 10이다.
const CLASS_10 = { class: 10 }

describe('characterSchema.playedSeconds', () => {
  it('키가 없는 schemaVersion 8 문서를 그대로 통과시키고 키를 만들지 않는다', () => {
    expect(characterSchema.parse(validCharacter(CLASS_10))).toStrictEqual(validCharacter(CLASS_10))
  })

  it.each([0, 259_200, MAX])('범위 안 정수 %d을 그대로 보존한다', (value) => {
    const doc = { ...validCharacter(CLASS_10), playedSeconds: value }
    expect(characterSchema.parse(doc)).toStrictEqual(doc)
  })

  it.each([
    ['음수', -1],
    ['상한 초과', MAX + 1],
    ['소수', 1.5],
    ['문자열', '86400'],
    ['null', null],
  ])('%s 값을 그 필드 오류로 거부한다', (_label, value) => {
    const result = characterSchema.safeParse({ ...validCharacter(CLASS_10), playedSeconds: value })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['playedSeconds']])
  })
})
