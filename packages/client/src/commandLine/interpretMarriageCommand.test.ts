// 결혼·이혼·사랑말 입력란 해석(marriage-commands 스펙 §3.7, D15) — 빈 인자도 보내고 상한 초과만 로컬에서 거부한다.
import { CHAT_TEXT_MAX } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import type { CommandLineInterpretation } from './types.js'

const NOT_FOUND = '그런 사람을 찾을 수가 없군요.'
const TOO_LONG = '너무 깁니다.'

const marry = (target: string): CommandLineInterpretation => ({
  kind: 'command',
  command: { type: 'marriage:marry', target },
})
const say = (text: string): CommandLineInterpretation => ({
  kind: 'command',
  command: { type: 'marriage:say', text },
})
const DIVORCE: CommandLineInterpretation = {
  kind: 'command',
  command: { type: 'marriage:divorce' },
}

describe('결혼', () => {
  it.each([
    ['가람 결혼', '가람'],
    ['결혼', ''],
    // 첫 인자만 읽고 서수는 보지 않는다.
    ['가람 2 결혼', '가람'],
    ['가람 0 결혼', '가람'],
    ['가람 100 결혼', '가람'],
    ['가람 나래 결혼', '가람'],
    // 숫자만 있으면 동사의 서수라 인자가 없다.
    ['3 결혼', ''],
  ])('%j는 대상 %j로 보낸다', (line, target) => {
    expect(interpretCommandLine(line)).toEqual(marry(target))
  })

  it('이름 상한(40자)까지 보내고 41자는 찾을 수 없다고 거부한다', () => {
    expect(interpretCommandLine(`${'가'.repeat(40)} 결혼`)).toEqual(marry('가'.repeat(40)))
    expect(interpretCommandLine(`${'가'.repeat(41)} 결혼`)).toEqual({
      kind: 'reject',
      message: NOT_FOUND,
    })
  })
})

describe('이혼', () => {
  it.each([
    ['인자 없음', '이혼'],
    ['이름', '가람 이혼'],
    ['서수와 여러 인자', '가람 2 나래 이혼'],
    ['긴 인자', `${'가'.repeat(600)} 이혼`],
  ])('인자를 보지 않고 보낸다: %s', (_name, line) => {
    expect(interpretCommandLine(line)).toEqual(DIVORCE)
  })
})

describe('사랑말', () => {
  it.each([
    ['안녕 사랑말', '안녕'],
    ['사랑말', ''],
    // 동사 앞 원문을 그대로 보낸다 — 안쪽 공백·대소문자·숫자·기호가 남는다.
    ['  Hello   World  2 #3 사랑말', 'Hello   World  2 #3'],
  ])('%j는 본문 %j로 보낸다', (line, text) => {
    expect(interpretCommandLine(line)).toEqual(say(text))
  })

  it('본문 상한까지 보내고 한 글자라도 넘으면 자르지 않고 거부한다', () => {
    const longest = '가'.repeat(CHAT_TEXT_MAX)
    expect(interpretCommandLine(`${longest} 사랑말`)).toEqual(say(longest))
    expect(interpretCommandLine(`${longest}가 사랑말`)).toEqual({
      kind: 'reject',
      message: TOO_LONG,
    })
  })
})
