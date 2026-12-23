import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeWhois } from './describeWhoEvent'

/** 사용자검색의 나이 열(play-time-display 스펙 §3.3, command5.c:527-536). */

type WhoisResult = Extract<ServerEvent, { type: 'info:result'; action: 'whois' }>

const WHOIS: WhoisResult = {
  type: 'info:result',
  action: 'whois',
  name: '홍길동',
  gender: 'male',
  level: 5,
  class: 2,
  race: 5,
  age: 18,
}

describe('describeWhois 나이 열', () => {
  it('머리줄과 행의 칭호와 종족 사이에 그리고 구분선은 76칸이다', () => {
    expect(describeWhois({ ...WHOIS, age: 21 }).split('\n')).toEqual([
      '사용자              성별 [레벨] 직업 칭호                  나이  종족      ', // command5.c:527
      '----------------------------------------------------------------------------', // command5.c:528
      '홍길동               남  [ 05 ] 권법 초보                  21    인간족    ', // command5.c:529-536
    ])
  })

  it.each([
    ['두 자리', 18, '홍길동               남  [ 05 ] 권법 초보                  18    인간족    '],
    ['세 자리', 118, '홍길동               남  [ 05 ] 권법 초보                  118   인간족    '],
    [
      '네 자리',
      1018,
      '홍길동               남  [ 05 ] 권법 초보                  1018  인간족    ',
    ],
    // `%-4d`는 최소 폭이라 자르지 않는다.
    [
      '다섯 자리',
      24_873,
      '홍길동               남  [ 05 ] 권법 초보                  24873  인간족    ',
    ],
  ])('%s 나이', (_label, age, row) => {
    expect(describeWhois({ ...WHOIS, age }).split('\n')[2]).toBe(row)
  })
})
