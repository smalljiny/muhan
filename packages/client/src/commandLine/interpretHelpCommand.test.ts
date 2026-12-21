// 입력란 도움말·환영 해석 표 테스트(help-welcome-commands 스펙 §3.5). 입력은 SOV — 주제가 앞, 동사가 끝이다.
// interpretCommandLine을 거쳐 동사 표 등록까지 함께 단언한다.
import { describe, expect, it } from 'vitest'

import { interpretSayCommand } from './interpretChatCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'

function helpFrame(topic: string, handler: string | null) {
  return { kind: 'command', command: { type: 'info:query', action: 'help', topic, handler } }
}

const WELCOME = { kind: 'command', command: { type: 'info:query', action: 'welcome' } }

describe('interpretCommandLine — 도움말(help)', () => {
  it.each([
    ['도움말', '인자 없음'],
    ['3 도움말', '동사 값은 읽지 않는다(c4:129)'],
    ['  도움말', '앞 공백'],
  ])('%s → 빈 주제·null handler (%s)', (line) => {
    expect(interpretCommandLine(line)).toEqual(helpFrame('', null))
  })

  it.each([
    ['말 도움말', '말', 'say'],
    ['말 2 사과 도움말', '말', 'say'],
    ['수련 도움말', '수련', 'train'],
    ['수 도움말', '수', 'move'],
    ['? 도움말', '?', 'help'],
    ['*도움말 도움말', '*도움말', 'dm_help'],
    ['환영 도움말', '환영', 'welcome'],
  ])('%s → topic %s, handler %s', (line, topic, handler) => {
    expect(interpretCommandLine(line)).toEqual(helpFrame(topic, handler))
  })

  it('동사 표에 없는 주제(회복)는 handler null로 보낸다 — 서버가 주술로 고른다', () => {
    expect(interpretCommandLine('회복 도움말')).toEqual(helpFrame('회복', null))
  })

  it('동사 표에 없는 임의 단어도 로컬 거부 없이 보낸다', () => {
    expect(interpretCommandLine('없는주제 도움말')).toEqual(helpFrame('없는주제', null))
  })

  it('33자 이상 주제는 32자로 자른다', () => {
    const long = '가'.repeat(40)
    expect(interpretCommandLine(`${long} 도움말`)).toEqual(helpFrame('가'.repeat(32), null))
  })

  it('32자 주제는 그대로 둔다', () => {
    const exact = 'a'.repeat(32)
    expect(interpretCommandLine(`${exact} 도움말`)).toEqual(helpFrame(exact, null))
  })

  it('서로게이트 쌍 글자를 쪼개지 않고 자른다', () => {
    const emoji = '😀'.repeat(20)
    expect(interpretCommandLine(`${emoji} 도움말`)).toEqual(helpFrame('😀'.repeat(16), null))
  })

  it('동사 접두(도움)도 도움말로 해석한다', () => {
    expect(interpretCommandLine('말 도움')).toEqual(helpFrame('말', 'say'))
  })
})

describe('interpretCommandLine — 환영(welcome)', () => {
  it.each(['환영', '사과 환영', '3 환영', '사과 2 배 환영'])(
    '%s → 인자를 읽지 않는 welcome 프레임',
    (line) => {
      expect(interpretCommandLine(line)).toEqual(WELCOME)
    },
  )
})

describe('interpretCommandLine — ?는 도움말이 아니다(스펙 §3.5·Non-goals)', () => {
  it.each(['?', '사과 ?', '  ?  '])('%s → 말하기와 같은 결과', (line) => {
    const result = interpretCommandLine(line)
    expect(result).toEqual(interpretSayCommand(line.trim()))
    const isHelp =
      result.kind === 'command' &&
      result.command.type === 'info:query' &&
      result.command.action === 'help'
    expect(isHelp).toBe(false)
  })
})
