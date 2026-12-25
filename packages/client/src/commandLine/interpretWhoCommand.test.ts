// 누구·사용자검색(info-who-list 스펙 §3.3·§3.4·계획 P5)의 입력란 해석 — who의 long 판정, whois의 첫 인자·서수 무시,
// 40/41자 경계와 와이어 상한 교차 단언을 단정한다. 입력은 tokenizeCommandLine으로 만든다.
import { CHARACTER_NAME_MAX, clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretWhoCommand, WHO_LOCAL_REJECT } from './interpretWhoCommand.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

describe('interpretWhoCommand — 누구(who)', () => {
  it.each<[string, boolean]>([
    ['누구', false],
    ['l 누구', true],
    ['L 누구', true],
    ['l 3 누구', true],
    ['l x 누구', false],
    ['ll 누구', false],
    ['x 누구', false],
  ])('%j → long:%s', (line, long) => {
    const expected: ClientCommand = { type: 'info:query', action: 'who', long }
    expect(interpretWhoCommand('who', tokenizeCommandLine(line))).toStrictEqual({
      kind: 'command',
      command: expected,
    })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })
})

describe('interpretWhoCommand — 사용자검색(whois)', () => {
  it.each<[string, string]>([
    ['사용자검색', ''],
    ['철수 사용자검색', '철수'],
    ['Alice 사용자검색', 'alice'],
    ['철수 2 사용자검색', '철수'],
    ['철수 영희 사용자검색', '철수'],
  ])('%j → target:%j', (line, target) => {
    const expected: ClientCommand = { type: 'info:query', action: 'whois', target }
    expect(interpretWhoCommand('whois', tokenizeCommandLine(line))).toStrictEqual({
      kind: 'command',
      command: expected,
    })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it('40자 이름은 명령으로 보내고 41자 이름은 원문으로 로컬 거부한다', () => {
    const name40 = 'ㄱ'.repeat(40)
    const name41 = 'ㄱ'.repeat(41)
    expect(interpretWhoCommand('whois', tokenizeCommandLine(`${name40} 사용자검색`))).toStrictEqual(
      {
        kind: 'command',
        command: { type: 'info:query', action: 'whois', target: name40 },
      },
    )
    expect(interpretWhoCommand('whois', tokenizeCommandLine(`${name41} 사용자검색`))).toStrictEqual(
      {
        kind: 'reject',
        message: '현재 이용중이 아닙니다.',
      },
    )
    expect(WHO_LOCAL_REJECT).toStrictEqual({ whoisNotFound: '현재 이용중이 아닙니다.' })
  })

  it('CHARACTER_NAME_MAX가 와이어 계약의 whois target 상한과 같다(P5)', () => {
    expect(CHARACTER_NAME_MAX).toBe(40)
    const accepts = (target: string): boolean =>
      clientCommandSchema.safeParse({ type: 'info:query', action: 'whois', target }).success
    expect(accepts('a'.repeat(CHARACTER_NAME_MAX))).toBe(true)
    expect(accepts('a'.repeat(CHARACTER_NAME_MAX + 1))).toBe(false)
  })
})
