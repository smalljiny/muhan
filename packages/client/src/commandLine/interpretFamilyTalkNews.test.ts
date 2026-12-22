// 패거리말·패거리공지 입력란 해석(family-talk-news 스펙 §3.6·D8) — 빈 말과 잘못된 옵션도 보내고 상한 초과만
// 로컬에서 거부한다. 원본은 family_talk(command11.c:729-771)와 family_news(post.c:287-347)다.
import { CHAT_TEXT_MAX } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import type { CommandLineInterpretation } from './types.js'

const TOO_LONG = '너무 깁니다.'

type NewsAction = 'read' | 'write' | 'delete' | 'invalid'

const say = (text: string): CommandLineInterpretation => ({
  kind: 'command',
  command: { type: 'family:say', text },
})
const news = (action: NewsAction): CommandLineInterpretation => ({
  kind: 'command',
  command: { type: 'family:news', action },
})

describe.each(['패거리말', ']'])('패거리말: %s', (verb) => {
  it.each([
    [`안녕 하세요 ${verb}`, '안녕 하세요'],
    // 동사 앞 원문을 그대로 보낸다 — 안쪽 공백·대소문자·숫자·기호가 남는다.
    [`  Hello   World  2 #3 ${verb}`, 'Hello   World  2 #3'],
    // 소속(W1)·침묵(W2)이 빈 말(W3)보다 먼저라 빈 본문도 서버로 보낸다.
    [verb, ''],
    [`   ${verb}`, ''],
  ])('%j는 본문 %j로 보낸다', (line, text) => {
    expect(interpretCommandLine(line)).toEqual(say(text))
  })

  it('본문 상한까지 보내고 한 글자라도 넘으면 자르지 않고 거부한다', () => {
    const longest = '가'.repeat(CHAT_TEXT_MAX)
    expect(interpretCommandLine(`${longest} ${verb}`)).toEqual(say(longest))
    expect(interpretCommandLine(`${longest}가 ${verb}`)).toEqual({
      kind: 'reject',
      message: TOO_LONG,
    })
  })
})

describe('패거리공지', () => {
  it.each<[line: string, action: NewsAction]>([
    ['패거리공지', 'read'],
    ['a 패거리공지', 'write'],
    ['A 패거리공지', 'write'],
    ['abc 패거리공지', 'write'],
    ['d 패거리공지', 'delete'],
    ['D 패거리공지', 'delete'],
    ['delete 패거리공지', 'delete'],
    // 소속(N1)이 잘못된 옵션(N5)보다 먼저라 서버로 보낸다.
    ['x 패거리공지', 'invalid'],
    ['가 패거리공지', 'invalid'],
    // 인자가 정확히 하나일 때만 옵션을 본다(post.c:313).
    ['a b 패거리공지', 'read'],
    ['d x 패거리공지', 'read'],
    // 직전 항목에 붙은 숫자는 서수라 인자 수에 들지 않는다. 서수가 이미 있으면 새 인자다.
    ['3 패거리공지', 'read'],
    ['a 2 패거리공지', 'write'],
    ['3 4 패거리공지', 'invalid'],
    ['a 2 3 패거리공지', 'read'],
  ])('%j → %s', (line, action) => {
    expect(interpretCommandLine(line)).toEqual(news(action))
  })
})
