import { describe, expect, it } from 'vitest'

import { cleanLegacyText } from './legacyText'

// 원본 글의 터미널 제어 문자 풀기(monster-keyword-talk 스펙 §3.8). 백스페이스 행은 월드 데이터의 실제 문구다.

describe('cleanLegacyText — 백스페이스', () => {
  it.each([
    [
      "ㅏㄴ\b\b\b\b나는 한때는 '용'들의 왕이었던 천룡이라네.",
      "나는 한때는 '용'들의 왕이었던 천룡이라네.",
    ],
    ['어떤 무기든 말만 하게..\b', '어떤 무기든 말만 하게..'],
    ['팔 하나만 주면 안잡아먹지.\b~~', '팔 하나만 주면 안잡아먹지~~'],
    ['이 유리구두의 주인은 누굴까>\b?', '이 유리구두의 주인은 누굴까?'],
    ['인\b\b회전목마가 이야기하는거 봤어요?', '회전목마가 이야기하는거 봤어요?'],
    ['안개유련\b\b령', '안개유령'],
    ['안개속에선 날 찾을수 있는 사람이 엇\b\b없지.', '안개속에선 날 찾을수 있는 사람이 없지.'],
    [
      '나무를 훼손하는 자는 내가 용서하지 한\b\b\b 않스\b\b는다.',
      '나무를 훼손하는 자는 내가 용서하지 않는다.',
    ],
    [
      '이곳은 신성한곳. 악한 자는 들어올수 이\b\b업쇼\b\b\b\b없다.',
      '이곳은 신성한곳. 악한 자는 들어올수 없다.',
    ],
    ['이 신전에는 위대한 태양신 \b도 계신다네.', '이 신전에는 위대한 태양신도 계신다네.'],
    [
      '더러운 녀석 내옷을 버리니까 가까이 오지\b마\b\b\b지마라.',
      '더러운 녀석 내옷을 버리니까 가까이 오지마라.',
    ],
    ['울 움마 \b\b\b\b\b엄마 못봤어요?', '울 엄마 못봤어요?'],
  ])('%j', (text, expected) => {
    expect(cleanLegacyText(text)).toBe(expected)
  })

  it('첫 칸보다 왼쪽으로 가지 않는다', () => {
    expect(cleanLegacyText('\b\b가')).toBe('가')
    expect(cleanLegacyText('\b')).toBe('')
  })

  it('2칸 글자를 반쪽만 덮으면 나머지 칸은 공백이다', () => {
    expect(cleanLegacyText('가\ba')).toBe(' a')
    expect(cleanLegacyText('가\b\ba')).toBe('a ')
    expect(cleanLegacyText('가나\b\b\b다')).toBe(' 다 ')
  })
})

describe('cleanLegacyText — 제어열과 제어 문자', () => {
  it('색이 아닌 제어열과 양방향 서식 문자도 찌꺼기 없이 지운다', () => {
    const text = '\u001B[s\u001B[1;33m노랑 사탕\u001B[m\u001B[u\u202E\u0007'
    expect(cleanLegacyText(text)).toBe('노랑 사탕')
  })

  it('지운 문자는 백스페이스가 되돌릴 칸으로 세지 않는다', () => {
    expect(cleanLegacyText('\u001B[31m엇\u0007\u001B[m\b\b없지')).toBe('없지')
  })

  it('제어 문자가 없는 글과 ESC 없는 대괄호 글은 그대로 둔다', () => {
    expect(cleanLegacyText('[31m] 보게, 😀')).toBe('[31m] 보게, 😀')
  })
})
