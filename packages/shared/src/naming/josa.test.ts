import { describe, it, expect } from 'vitest'
import * as naming from './index.js'
import { josaFor, withJosa, type JosaPair } from '../index.js'

describe('withJosa 조사 쌍', () => {
  it.each<[string, JosaPair, string]>([
    ['단검', '은/는', '단검은'],
    ['나래', '은/는', '나래는'],
    ['칼', '은/는', '칼은'],
    ['단검', '이/가', '단검이'],
    ['나래', '이/가', '나래가'],
    ['칼', '이/가', '칼이'],
    ['단검', '을/를', '단검을'],
    ['나래', '을/를', '나래를'],
    ['칼', '을/를', '칼을'],
    ['단검', '과/와', '단검과'],
    ['나래', '과/와', '나래와'],
    ['칼', '과/와', '칼과'],
    ['단검', '으로/로', '단검으로'],
    ['나래', '으로/로', '나래로'],
    ['칼', '으로/로', '칼로'],
    ['단검', '이라면/라면', '단검이라면'],
    ['나래', '이라면/라면', '나래라면'],
    ['칼', '이라면/라면', '칼이라면'],
  ])('%s + %s → %s', (word, pair, expected) => {
    expect(withJosa(word, pair)).toBe(expected)
  })
})

describe('withJosa 끝 다듬기', () => {
  it.each<[string, JosaPair, string]>([
    ['무적 칼(+15)', '이/가', '무적 칼(+15)이'],
    ['무적 칼(+15)', '으로/로', '무적 칼(+15)로'],
    ['나래(*)', '이/가', '나래(*)가'],
    ['기쁨 -초류향-', '을/를', '기쁨 -초류향-을'],
    ['눈덩이~!', '을/를', '눈덩이~!를'],
    ['수리점 ', '은/는', '수리점 은'],
    ['<<기진이보창>>', '이/가', '<<기진이보창>>이'],
    ['검😀', '이/가', '검😀이'],
    ['단검, 방패', '을/를', '단검, 방패를'],
    ['방패, 단검', '을/를', '방패, 단검을'],
    ['누군가', '이/가', '누군가가'],
  ])('%s + %s → %s', (word, pair, expected) => {
    expect(withJosa(word, pair)).toBe(expected)
  })
})

describe('withJosa 괄호', () => {
  it.each<[string, string]>([
    ['검 (강화)', '검 (강화)이'],
    ['나래 (강)', '나래 (강)가'],
    ['검(나)(다)', '검(나)(다)이'],
    ['가(나)(다)', '가(나)(다)가'],
    ['검((나)다)', '검((나)다)이'],
    ['검(나(다)라)', '검(나(다)라)이'],
    ['검((나)', '검((나)이'],
    ['검(나) !', '검(나) !이'],
    // 앞에 글자가 없거나 짝이 없으면 `)`만 떼고 안쪽 글자를 본다
    ['가)', '가)가'],
    ['검)', '검)이'],
    ['(가)', '(가)가'],
    ['(검)', '(검)이'],
    ['<(검)>', '<(검)>이'],
    ['가(검))', '가(검))가'],
  ])('%s → %s', (word, expected) => {
    expect(withJosa(word, '이/가')).toBe(expected)
  })
})

describe('withJosa 한글 음절로 끝나지 않는 앞말', () => {
  it.each<[string, string, string]>([
    ['hill giant', 'hill giant가', 'hill giant로'],
    ['제2', '제2가', '제2로'],
    ['ㄱ', 'ㄱ가', 'ㄱ로'],
    ['劍', '劍가', '劍로'],
    // 앞 글자의 받침으로 돌아가지 않는다
    ['검a', '검a가', '검a로'],
    ['검2', '검2가', '검2로'],
    ['검ㄱ', '검ㄱ가', '검ㄱ로'],
    ['검劍', '검劍가', '검劍로'],
    ['***', '***가', '***로'],
    ['()', '()가', '()로'],
    ['', '가', '로'],
  ])('%j은 받침 없음이다', (word, subject, direction) => {
    expect(withJosa(word, '이/가')).toBe(subject)
    expect(withJosa(word, '으로/로')).toBe(direction)
  })
})

describe('josaFor', () => {
  it('앞말 없이 조사만 준다', () => {
    expect(josaFor('무적 칼(+15)', '으로/로')).toBe('로')
    expect(josaFor('단검', '으로/로')).toBe('으로')
    expect(josaFor('나래', '과/와')).toBe('와')
  })
})

describe('shared/naming 배럴', () => {
  it('루트와 같은 함수를 내보낸다', () => {
    expect(naming.josaFor).toBe(josaFor)
    expect(naming.withJosa).toBe(withJosa)
    expect(naming.withJosa('나래', '이/가')).toBe('나래가')
  })
})
