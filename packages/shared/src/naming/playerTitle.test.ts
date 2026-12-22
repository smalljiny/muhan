import { describe, it, expect } from 'vitest'
import {
  TITLE_COLOR_MARKS,
  TITLE_CUT_BYTES,
  displayTitle,
  levelTitle,
  renderPlayerTitle,
} from '../index.js'

/**
 * 칭호 그리기(title-description-commands 스펙 §3.4) — 원본 `ansi_title`(alias.c:391-440, 색 설정 꺼짐)과
 * `title_ply`(player.c:947-962)의 대조 표다. 행 이름의 R1~R6은 스펙 §1.1.3의 행 ID다.
 */

const a = (count: number) => 'a'.repeat(count)

describe('상수', () => {
  it('원본의 잘라내기 바이트와 색 글자 일곱 개를 그대로 둔다', () => {
    expect(TITLE_CUT_BYTES).toBe(35) // alias.c:427
    expect([...TITLE_COLOR_MARKS].sort()).toEqual([...'빨노파하보녹흰'].sort()) // alias.c:377
  })
})

describe('renderPlayerTitle — 색 표지·괄호', () => {
  it.each([...'빨노파하보녹흰'])('R3 alias.c:406-412 {%s는 두 글자를 지운다', (mark) => {
    expect(renderPlayerTitle(`{${mark}무한`, false)).toBe('무한') // alias.c:406-412
    expect(renderPlayerTitle(`{${mark}무한`, true)).toBe('무한') // alias.c:406-412
  })

  it.each([
    ['R3 alias.c:406-412 도움말 예시', '{빨무한{파대전 {노만세~~}', '무한대전 만세~~'], // alias.c:406-412
    ['R3 alias.c:406-412 괄호 없는 색 글자', '빨간 노을', '빨간 노을'], // alias.c:406-412
    ['R4 alias.c:413-417 모르는 표지', '{x', '{x'], // alias.c:413-417
    ['R4 alias.c:413-417 표에 없는 한글', '{검객', '{검객'], // alias.c:413-417
    ['R4 alias.c:413-417 끝의 {', '{', '{'], // alias.c:413-417
    ['R4 alias.c:413-417 {{빨', '{{빨a', '{a'], // alias.c:413-417
    ['R4 alias.c:413-417 {}', '{}빨', '{빨'], // alias.c:413-417
    ['R5 alias.c:419-424 닫는 괄호', '검}객}', '검객'], // alias.c:419-424
    ['R5 alias.c:419-424 색 표지와 닫는 괄호만', '{빨}', ''], // alias.c:419-424
    ['빈 문자열', '', ''],
  ])('%s: %o → %o', (_row, raw, expected) => {
    expect(renderPlayerTitle(raw, false)).toBe(expected)
    expect(renderPlayerTitle(raw, true)).toBe(expected)
  })
})

describe('renderPlayerTitle — 잘라내기', () => {
  it.each([
    ['R6 alias.c:426-429 35바이트', a(35), a(35)], // alias.c:426-429
    ['R6 alias.c:426-429 36바이트', a(36), a(35)], // alias.c:426-429
    ['R6 alias.c:426-429 34 + 한글', a(34) + '한', a(34)], // alias.c:426-429
    ['R6 alias.c:426-429 34 + 한글 뒤 ASCII도 내지 않는다', a(34) + '한b', a(34)], // alias.c:426-429
    ['R6 alias.c:426-429 33 + 한글', a(33) + '한', a(33) + '한'], // alias.c:426-429
    ['R6 alias.c:426-429 35 뒤 {는 세지 않고 낸다', a(35) + '{b', a(35) + '{'], // alias.c:426-429
    ['R6 alias.c:426-429 {만 40개', '{'.repeat(40), '{'.repeat(40)], // alias.c:426-429
    ['R6 alias.c:426-429 지운 색 표지는 세지 않는다', '{빨' + a(35) + '}', a(35)], // alias.c:426-429
  ])('%s', (_row, raw, expected) => {
    expect(renderPlayerTitle(raw, true)).toBe(expected)
  })

  it.each([a(36), a(34) + '한', '가'.repeat(39)])('비 cut은 자르지 않는다: %s', (raw) => {
    expect(renderPlayerTitle(raw, false)).toBe(raw)
  })
})

describe('displayTitle', () => {
  it.each([
    ['무사', 4],
    ['운영자', 11],
    ['관리자', 12],
    ['범위 밖', 99],
  ])('R1 player.c:954-956 고른 칭호는 직업과 무관하게 덮어쓴다: %s(%i)', (_label, classCode) => {
    expect(displayTitle('{빨무한}검객', classCode, 1, false)).toBe('무한검객') // player.c:954-956
    expect(displayTitle(a(36), classCode, 1, true)).toBe(a(35)) // player.c:954-956
    expect(displayTitle(a(36), classCode, 1, false)).toBe(a(36)) // player.c:954-956
  })

  it('R1 player.c:954-956 그린 결과가 비어도 직업·레벨 칭호로 돌아가지 않는다', () => {
    expect(displayTitle('{빨}', 2, 1, false)).toBe('') // player.c:954-956
  })

  it.each([null, undefined, ''])(
    'R2 player.c:958-961 칭호가 %o이면 직업·레벨 칭호를 쓴다',
    (title) => {
      expect(displayTitle(title, 2, 13, true)).toBe('수련생') // player.c:958-961
      for (const classCode of [2, 11, 12, 99]) {
        for (const cut of [true, false]) {
          expect(displayTitle(title, classCode, 85, cut)).toBe(levelTitle(classCode, 85))
        }
      }
    },
  )
})
