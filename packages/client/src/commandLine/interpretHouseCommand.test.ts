// 초대 입력란 해석(private-house-invite 스펙 §3.4) — 인자가 정확히 하나일 때만 이름을 싣는다(command12.c:357).
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import type { CommandLineInterpretation } from './types.js'

const invite = (target: string): CommandLineInterpretation => ({
  kind: 'command',
  command: { type: 'house:invite', target },
})
const BAD_NAME: CommandLineInterpretation = {
  kind: 'reject',
  message: '사람의 이름은 한글로 적어야 합니다.',
}

describe('초대', () => {
  it.each([
    ['인자가 없으면', '초대', ''],
    ['인자가 하나면', '가람 초대', '가람'],
    ['인자가 둘이면', '가람 나래 초대', ''],
    ['인자가 셋이면', '가람 나래 다솜 초대', ''],
    ['영문은 토크나이저가 소문자로 바꾸고', 'Bob 초대', 'bob'],
  ])('%s %j는 대상 %j로 보낸다', (_name, line, target) => {
    expect(interpretCommandLine(line)).toEqual(invite(target))
  })

  // 원본 parse(command1.c:555-567)는 서수를 val에 넣고 num에 세지 않는다. 서수 자리가 없는 숫자만 인자다.
  it.each([
    ['이름의 서수', '가람 2 초대', '가람'],
    ['이름의 서수(#)', '가람#2 초대', '가람'],
    ['이름의 음수 서수', '가람 -1 초대', '가람'],
    ['동사의 서수', '2 초대', ''],
    ['동사의 서수와 이름', '2 가람 초대', '가람'],
    ['동사의 서수 뒤 숫자는 인자', '2 3 초대', '3'],
    ['이름의 서수 뒤 숫자는 둘째 인자', '가람 2 3 초대', ''],
    ['이름 둘과 서수', '가람 2 나래 3 초대', ''],
  ])('%s: %j는 대상 %j로 보낸다', (_name, line, target) => {
    expect(interpretCommandLine(line)).toEqual(invite(target))
  })

  it('이름 상한(40자)까지 보내고 41자는 원문으로 거부한다', () => {
    expect(interpretCommandLine(`${'가'.repeat(40)} 초대`)).toEqual(invite('가'.repeat(40)))
    expect(interpretCommandLine(`${'가'.repeat(41)} 초대`)).toEqual(BAD_NAME)
  })

  it('코드 유닛이 둘인 이모지도 와이어 스키마처럼 한 글자로 센다', () => {
    expect(interpretCommandLine(`${'😀'.repeat(40)} 초대`)).toEqual(invite('😀'.repeat(40)))
    expect(interpretCommandLine(`${'😀'.repeat(41)} 초대`)).toEqual(BAD_NAME)
  })

  it('인자가 둘이면 긴 이름이 있어도 명단 보기다', () => {
    expect(interpretCommandLine(`${'가'.repeat(41)} 나래 초대`)).toEqual(invite(''))
  })

  it('이름이 될 수 없는 글도 보내 서버가 판정하게 한다', () => {
    expect(interpretCommandLine('가\u202e람 초대')).toEqual(invite('가\u202e람'))
  })

  it('접두 `초`도 초대로 풀린다', () => {
    expect(interpretCommandLine('가람 초')).toEqual(invite('가람'))
    expect(interpretCommandLine('초')).toEqual(invite(''))
  })
})
