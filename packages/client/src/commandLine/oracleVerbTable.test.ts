import { describe, it, expect } from 'vitest'
import { ORACLE_VERB_TABLE } from './oracleVerbTable.js'

// 원본 global.c:203-557 cmdlist[]의 활성 항목을 그대로 옮겼는지 확인한다.
describe('ORACLE_VERB_TABLE', () => {
  it('활성 항목은 345개다', () => {
    expect(ORACLE_VERB_TABLE.length).toBe(345)
  })

  it('get·drop으로 가는 항목은 정확히 여섯이고 원본과 같은 상대 순서다', () => {
    const itemEntries = ORACLE_VERB_TABLE.filter(
      (e) => e.handler === 'get' || e.handler === 'drop',
    ).map((e) => [e.verb, e.handler])
    expect(itemEntries).toEqual([
      ['주워', 'get'],
      ['주', 'get'],
      ['가져', 'get'],
      ['꺼내', 'get'],
      ['버려', 'drop'],
      ['넣어', 'drop'],
    ])
  })

  it('중복 문자열 북동·남서는 원본 위치대로 두 번씩 있다', () => {
    const count = (verb: string) => ORACLE_VERB_TABLE.filter((e) => e.verb === verb).length
    expect(count('북동')).toBe(2)
    expect(count('남서')).toBe(2)
  })

  it('＂ 계열 항목 여섯은 모두 move이고 서로 다른 문자열이다', () => {
    const quoteEntries = ORACLE_VERB_TABLE.filter((e) => e.verb.endsWith('＂'))
    expect(quoteEntries).toHaveLength(6)
    expect(quoteEntries.every((e) => e.handler === 'move')).toBe(true)
    expect(new Set(quoteEntries.map((e) => e.verb)).size).toBe(6)
  })

  it('첫 항목은 나가는길, 마지막 항목은 밀어(special)이고 종단 @는 없다', () => {
    expect(ORACLE_VERB_TABLE[0]).toEqual({ verb: '나가는길', handler: 'move' })
    expect(ORACLE_VERB_TABLE.at(-1)).toEqual({ verb: '밀어', handler: 'special' })
    expect(ORACLE_VERB_TABLE.some((e) => e.verb === '@')).toBe(false)
  })

  it('주석 처리된 은신술·가입·탈퇴·전수는 빠져 있다', () => {
    const verbs = new Set(ORACLE_VERB_TABLE.map((e) => e.verb))
    for (const v of ['은신술', '가입', '탈퇴', '전수']) {
      expect(verbs.has(v)).toBe(false)
    }
  })
})
