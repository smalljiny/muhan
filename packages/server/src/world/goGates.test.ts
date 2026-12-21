import { describe, expect, it } from 'vitest'
import { GO_TEXT } from './goGates.js'

/**
 * `go` 거부 문구 표 — 원본 `go`(command6.c:76-356)의 문구를 행마다 원본 줄과 함께 리터럴로 고정한다.
 * 기대값은 구현 상수에서 만들지 않는다. 문구는 끝 마침표를 보존하고(D6), `%M%j`는 `이(가)`로 병기하며,
 * 레벨 상한 문구는 원문대로 `hilevel + 1`을 표시한다.
 */

describe('GO_TEXT 고정 문구', () => {
  const rows: ReadonlyArray<readonly [keyof typeof GO_TEXT, string]> = [
    // command6.c:95
    ['noArgument', '어디로 가고 싶으세요?'],
    // command6.c:103
    ['exitNotFound', '그런 출구는 없습니다.'],
    // command6.c:108
    ['silenced', '당신은 움직일 수가 없습니다.'],
    // command6.c:113
    ['fighting', '싸우는 중에는 이동할 수 없습니다.'],
    // command6.c:118
    ['locked', '그 출구는 잠겨 있습니다.'],
    // command6.c:122
    ['closed', '그 출구는 닫혀 있습니다.'],
    // command6.c:127
    ['flyOnly', '그곳에는 날아서만 갈 수 있습니다.'],
    // command6.c:133
    ['nightOnly', '그 출구는 밤에만 갈 수 있습니다.'],
    // command6.c:138
    ['dayOnly', '그 출구로는 낮에만 갈 수 있습니다.'],
    // command6.c:160
    ['naked', '뭘 가지고는 들어갈 수 없습니다.'],
    // command6.c:165
    ['femaleOnly', '여성만 들어갈 수 있습니다. 여탕인가~~'],
    // command6.c:170
    ['maleOnly', '남성만 들어갈 수 있습니다.'],
    // command6.c:247
    ['dangling', '그 방향의 지도가 없습니다.'],
    // command6.c:267
    ['capacity', '그 방에 있는 사용자가 너무 많습니다.'],
    // command6.c:271
    ['family', '그곳에는 패거리 가입자만 갈 수 있습니다.'],
    // command6.c:275
    ['familyOnly', '그곳은 당신이 갈 수 없는 곳입니다.'],
    // command6.c:289
    ['marriage', '그곳은 사유지입니다.'],
  ]

  it.each(rows)('%s 문구가 원문과 같다', (key, expected) => {
    expect(GO_TEXT[key]).toBe(expected)
  })
})

describe('GO_TEXT 함수 문구', () => {
  it('경비 문구는 몬스터 이름에 이(가)를 병기하고 마침표를 보존한다', () => {
    // command6.c:147
    expect(GO_TEXT.guard('문지기')).toBe('문지기이(가) 당신의 길을 막습니다.')
    // command6.c:151 (MDINVI 갈래도 같은 문구)
    expect(GO_TEXT.guard('경비병')).toBe('경비병이(가) 당신의 길을 막습니다.')
  })

  it('레벨 하한 문구는 lolevel을 그대로 표시한다', () => {
    // command6.c:254
    expect(GO_TEXT.levelMin(20)).toBe('레벨 20 이상이어야 그 곳으로 갈 수 있습니다.')
  })

  it('레벨 상한 문구는 hilevel + 1을 표시한다', () => {
    // command6.c:260
    expect(GO_TEXT.levelMax(10)).toBe('그곳으로 갈려면 레벨 11이하여야만 합니다.')
    // command6.c:261 (rom_ptr->hilevel+1)
    expect(GO_TEXT.levelMax(1)).toBe('그곳으로 갈려면 레벨 2이하여야만 합니다.')
  })
})

describe('GO_TEXT 항목 수', () => {
  it('§1.1.2의 1~13·18~24행에 대응하는 20개 항목이다', () => {
    expect(Object.keys(GO_TEXT)).toHaveLength(20)
  })
})
