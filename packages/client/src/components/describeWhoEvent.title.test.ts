import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeWho, describeWhois } from './describeWhoEvent'

// 누구·사용자검색의 고른 칭호 열(title-description-commands 스펙 §3.7). 상세 누구만 35바이트에서 자른다.

type InfoResultEvent = Extract<ServerEvent, { type: 'info:result' }>
type WhoResult = Extract<InfoResultEvent, { action: 'who' }>
type WhoisResult = Extract<InfoResultEvent, { action: 'whois' }>
type WhoPlayer = WhoResult['players'][number]

// 한글 20자(40바이트). 35바이트에서 자르면 17자다.
const LONG_TITLE = '가나다라마바사아자차카타파하거너더러머버'

// 권법가(2)·인간족(5)·레벨 5 → 직업·레벨 칭호 "초보"
const HONG: WhoPlayer = {
  name: '홍길동',
  marked: false,
  level: 5,
  class: 2,
  race: 5,
  familyId: null,
  familyName: null,
}
const WIDE_ROW_HEAD = '홍길동           [ 05 ] 권법 인간족   [중립] '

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
const WHOIS_ROW_HEAD = '홍길동               남  [ 05 ] 권법 '

function who(layout: WhoResult['layout'], player: WhoPlayer): string {
  return describeWho({ type: 'info:result', action: 'who', layout, players: [player] })
}

describe('describeWho 칭호 열', () => {
  it.each([
    ['칭호 없음', undefined, '초보'], // player.c:954-961
    ['40바이트 칭호', LONG_TITLE, '가나다라마바사아자차카타파하거너더'], // command5.c:479-481
    ['색 코드 칭호', '{빨무한}검객', '무한검객'], // command5.c:479-481
  ])('P1 command5.c:479-481 상세 행 끝 — %s', (_label, title, expected) => {
    const player = title === undefined ? HONG : { ...HONG, title }

    expect(who('wide', player).split('\n')[2]).toBe(`${WIDE_ROW_HEAD}${expected}`)
  })

  it('P1 command5.c:390-414 압축 누구는 칭호가 있어도 출력이 같다', () => {
    // command5.c:390-414
    expect(who('compact', { ...HONG, title: LONG_TITLE })).toBe(who('compact', HONG))
  })
})

describe('describeWhois 칭호 열', () => {
  it.each([
    ['칭호 없음', undefined, '초보                '], // player.c:954-961
    ['짧은 색 코드 칭호는 20바이트로 채운다', '{빨무한}검객', '무한검객            '], // command5.c:534
    ['40바이트 칭호는 자르지 않는다', LONG_TITLE, LONG_TITLE], // command5.c:534
  ])('P2 command5.c:534 %s', (_label, title, expected) => {
    const event = title === undefined ? WHOIS : { ...WHOIS, title }

    expect(describeWhois(event).split('\n')[2]).toBe(
      `${WHOIS_ROW_HEAD}${expected}  18    인간족    `,
    )
  })
})
