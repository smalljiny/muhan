import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeWho, describeWhois } from './describeWhoEvent'

// 누구·사용자검색 결과 문구(info-who-list 스펙 §3.4). 원문은 legacy/muhan/src/command5.c(c5) who·whois의 printf다.
// 기대 문자열은 형식을 고정하려고 리터럴로 적는다(열 폭은 EUC-KR 바이트, 직업은 %-4.4s로 자른다).

type InfoResultEvent = Extract<ServerEvent, { type: 'info:result' }>
type WhoResult = Extract<InfoResultEvent, { action: 'who' }>
type WhoisResult = Extract<InfoResultEvent, { action: 'whois' }>
type WhoPlayer = WhoResult['players'][number]

// 권법가(2)·인간족(5)·레벨 5 → 칭호 "초보", 패거리 없음
const HONG: WhoPlayer = {
  name: '홍길동',
  marked: false,
  level: 5,
  class: 2,
  race: 5,
  familyId: null,
  familyName: null,
}
// 운영자(11)·용신족(2)·레벨 100 → 칭호 "도우미", 패거리 3, (*) 표시
const MERLIN: WhoPlayer = {
  name: 'Merlin',
  marked: true,
  level: 100,
  class: 11,
  race: 2,
  familyId: 3,
  familyName: '낭인',
}
// 검사(4)·난장이족(1)·레벨 30 → 칭호 "무인", 패거리 이름은 4바이트로 잘린다
const ABC: WhoPlayer = { name: 'abc', marked: false, level: 30, class: 4, race: 1, familyId: 12345, familyName: '회용사의회의실' }

function who(layout: WhoResult['layout'], players: WhoPlayer[]): WhoResult {
  return { type: 'info:result', action: 'who', layout, players }
}

const WIDE_HEADER = '사용자            레벨  직업 종족     패거리 칭호                            '
const WIDE_RULE = '----------------------------------------------------------------------'
const COMPACT_HEADER = '사용자            [레벨 직업]  사용자            [레벨 직업]'
const COMPACT_RULE = '------------------------------------------------------------'

describe('describeWho 상세(wide, c5:422-487)', () => {
  it('머리줄·구분선·행·빈 줄·꼬리말을 한 행으로 잇는다', () => {
    expect(describeWho(who('wide', [HONG, MERLIN, ABC]))).toBe(
      [
        WIDE_HEADER,
        WIDE_RULE,
        '홍길동           [ 05 ] 권법 인간족   [중립] 초보',
        'Merlin       (*) [100 ] 운영 용신족   [낭인] 도우미',
        'abc              [ 30 ] 검사 난장이족 [회용] 무인',
        '',
        '총 3명의 사용자가 무한대전을 이용하고 있습니다.',
      ].join('\n'),
    )
  })

  it('범위 밖 직업·종족 코드는 `?`, 칭호는 빈 문자열로 그린다', () => {
    const stranger: WhoPlayer = {
      name: 'x',
      marked: false,
      level: 1,
      class: 99,
      race: 99,
      familyId: null,
      familyName: null,
    }

    expect(describeWho(who('wide', [stranger, HONG]))).toBe(
      [
        WIDE_HEADER,
        WIDE_RULE,
        'x                [ 01 ] ?    ?        [중립] ',
        '홍길동           [ 05 ] 권법 인간족   [중립] 초보',
        '',
        '총 2명의 사용자가 무한대전을 이용하고 있습니다.',
      ].join('\n'),
    )
  })
})

describe('describeWho 압축(compact, c5:390-414)', () => {
  it('두 칸마다 한 줄로 묶는다', () => {
    expect(describeWho(who('compact', [HONG, MERLIN]))).toBe(
      [
        COMPACT_HEADER,
        COMPACT_RULE,
        '홍길동            [ 05  권법]  Merlin        (*) [100  운영]  ',
        '',
        '총 2명의 사용자가 무한대전을 이용하고 있습니다.',
      ].join('\n'),
    )
  })

  it('칸 수가 홀수면 마지막 줄에 한 칸만 둔다', () => {
    expect(describeWho(who('compact', [HONG, MERLIN, ABC]))).toBe(
      [
        COMPACT_HEADER,
        COMPACT_RULE,
        '홍길동            [ 05  권법]  Merlin        (*) [100  운영]  ',
        'abc               [ 30  검사]  ',
        '',
        '총 3명의 사용자가 무한대전을 이용하고 있습니다.',
      ].join('\n'),
    )
  })
})

describe('describeWho 꼬리말(c5:486-487)', () => {
  it('보이는 수가 2면 `총 2명의 …`', () => {
    expect(
      describeWho(who('wide', [HONG, ABC]))
        .split('\n')
        .slice(-2),
    ).toEqual(['', '총 2명의 사용자가 무한대전을 이용하고 있습니다.'])
  })

  it('보이는 수가 1이면 혼자 문구', () => {
    expect(describeWho(who('wide', [HONG]))).toBe(
      [
        WIDE_HEADER,
        WIDE_RULE,
        '홍길동           [ 05 ] 권법 인간족   [중립] 초보',
        '',
        '당신 혼자서 외로이 무한대전을 이용하고 있습니다.',
      ].join('\n'),
    )
  })

  it('빈 목록은 머리줄·구분선·빈 줄·`총 0명의 …`', () => {
    expect(describeWho(who('wide', []))).toBe(
      [WIDE_HEADER, WIDE_RULE, '', '총 0명의 사용자가 무한대전을 이용하고 있습니다.'].join('\n'),
    )
  })
})

describe('describeWhois(c5:527-536)', () => {
  const WHOIS_HEADER = '사용자              성별 [레벨] 직업 칭호                  나이  종족      '
  const WHOIS_RULE = '----------------------------------------------------------------------------'

  function whois(overrides: Partial<WhoisResult>): WhoisResult {
    return {
      type: 'info:result',
      action: 'whois',
      name: 'Merlin',
      gender: 'male',
      level: 7,
      class: 2,
      race: 5,
      age: 18,
      ...overrides,
    }
  }

  it('머리줄·구분선·행 한 줄을 그린다', () => {
    expect(describeWhois(whois({}))).toBe(
      [
        WHOIS_HEADER,
        WHOIS_RULE,
        'Merlin               남  [ 07 ] 권법 초보                  18    인간족    ',
      ].join('\n'),
    )
  })

  it('성별이 female이면 ` 여`', () => {
    expect(describeWhois(whois({ gender: 'female' })).split('\n')[2]).toBe(
      'Merlin               여  [ 07 ] 권법 초보                  18    인간족    ',
    )
  })

  it('범위 밖 직업·종족 코드는 `?`, 칭호는 빈 문자열로 그린다', () => {
    expect(
      describeWhois(whois({ name: 'x', gender: 'female', class: 99, race: 99 })).split('\n')[2],
    ).toBe('x                    여  [ 07 ] ?                          18    ?         ')
  })
})
