import { describe, it, expect } from 'vitest'
import { COMMAND_MAX, tokenizeCommandLine, type ParsedCommandLine } from './tokenizeCommandLine.js'

// 기대값은 오라클 parse(command1.c:505-580)를 손으로 따라가 얻은 슬롯 결과다.
// verbValue는 원본 val[0], 각 인자 ordinal은 val[1..]이다. 숫자가 붙지 않은 슬롯은 원본처럼 1이다.
type Row = readonly [label: string, line: string, expected: ParsedCommandLine]

const arg = (word: string, ordinal = 1) => ({ word, ordinal })

const rows: readonly Row[] = [
  [
    '인자 뒤 숫자는 그 인자의 서수',
    '사과 2 버려',
    { verb: '버려', args: [arg('사과', 2)], verbValue: 1 },
  ],
  [
    '동사 바로 뒤(맨 앞) 숫자는 동사 값이고 인자 서수는 1',
    '2 사과 버려',
    { verb: '버려', args: [arg('사과')], verbValue: 2 },
  ],
  ['맨 앞 숫자만 있으면 인자 0개, 동사 값', '3 버려', { verb: '버려', args: [], verbValue: 3 }],
  [
    '서수가 붙은 뒤 숫자 조각은 새 인자 문자열',
    '사과 2 3 넣어',
    { verb: '넣어', args: [arg('사과', 2), arg('3')], verbValue: 1 },
  ],
  ['#도 인자 구분자', '사과#2 버려', { verb: '버려', args: [arg('사과', 2)], verbValue: 1 }],
  ['- 단독은 서수 0', '사과 - 버려', { verb: '버려', args: [arg('사과', 0)], verbValue: 1 }],
  ['음수 서수', '사과 -1 버려', { verb: '버려', args: [arg('사과', -1)], verbValue: 1 }],
  ['동사 값 뒤 숫자 조각은 새 인자', '2 3 버려', { verb: '버려', args: [arg('3')], verbValue: 2 }],
  [
    '연속 공백은 빈 조각으로 버린다',
    '사과   2  버려',
    { verb: '버려', args: [arg('사과', 2)], verbValue: 1 },
  ],
  [
    '앞 공백은 빈 조각으로 버린다',
    '  사과 버려',
    { verb: '버려', args: [arg('사과')], verbValue: 1 },
  ],
  ['ASCII 대문자는 소문자로', 'ABC 버려', { verb: '버려', args: [arg('abc')], verbValue: 1 }],
  [
    'ASCII 대문자 동사도 소문자로',
    '사과 DROP',
    { verb: 'drop', args: [arg('사과')], verbValue: 1 },
  ],
  ['공백이 없으면 줄 전체가 동사', '버려', { verb: '버려', args: [], verbValue: 1 }],
  ['동사 분리는 #을 보지 않는다', '사과#2', { verb: '사과#2', args: [], verbValue: 1 }],
  ['빈 문자열은 동사도 인자도 없다', '', { verb: '', args: [], verbValue: 0 }],
  [
    '숫자 없는 인자 6개는 COMMAND_MAX에 닿지 않아 모두 남는다',
    'a b c d e f 버려',
    {
      verb: '버려',
      args: [arg('a'), arg('b'), arg('c'), arg('d'), arg('e'), arg('f')],
      verbValue: 1,
    },
  ],
  [
    '숫자 없는 인자 7개 이상은 동사 + 앞 인자 4개와 각 서수 1',
    'a b c d e f g h 버려',
    { verb: '버려', args: [arg('a'), arg('b'), arg('c'), arg('d')], verbValue: 1 },
  ],
  [
    '숫자 인자가 섞여 COMMAND_MAX에 닿으면 앞 인자 4개와 그 서수만 남는다',
    'a 1 b 2 c 3 d 4 e 5 f 6 g 버려',
    { verb: '버려', args: [arg('a', 1), arg('b', 2), arg('c', 3), arg('d', 4)], verbValue: 1 },
  ],
  [
    '동사 값과 인자 7개면 COMMAND_MAX에 닿는다',
    '2 a b c d e f g 버려',
    { verb: '버려', args: [arg('a'), arg('b'), arg('c'), arg('d')], verbValue: 2 },
  ],
  [
    '안전 정수를 넘는 서수는 Infinity',
    '사과 99999999999999999999 버려',
    { verb: '버려', args: [arg('사과', Infinity)], verbValue: 1 },
  ],
  [
    '안전 정수를 넘는 음수 서수는 -Infinity',
    '사과 -99999999999999999999 버려',
    { verb: '버려', args: [arg('사과', -Infinity)], verbValue: 1 },
  ],
  [
    '안전 정수를 넘는 동사 값도 Infinity',
    '99999999999999999999 버려',
    { verb: '버려', args: [], verbValue: Infinity },
  ],
  ['-0은 0', '사과 -0 버려', { verb: '버려', args: [arg('사과', 0)], verbValue: 1 }],
  [
    'ASCII 숫자가 아니면 숫자 조각이 아니다',
    '사과 ２ 버려',
    { verb: '버려', args: [arg('사과'), arg('２')], verbValue: 1 },
  ],
]

const speechRows: readonly Row[] = [
  ['끝이 마침표면 말하기', '사과 버려.', { verb: '말', args: [arg('사과 버려.')], verbValue: 1 }],
  ['끝이 공백이면 말하기', '사과 버려 ', { verb: '말', args: [arg('사과 버려 ')], verbValue: 1 }],
  ['끝이 느낌표면 말하기', '안녕!', { verb: '말', args: [arg('안녕!')], verbValue: 1 }],
  ['끝이 물음표면 말하기', '뭐해?', { verb: '말', args: [arg('뭐해?')], verbValue: 1 }],
  ['말하기 인자도 ASCII 소문자화', 'HELLO.', { verb: '말', args: [arg('hello.')], verbValue: 1 }],
]

describe('tokenizeCommandLine', () => {
  it('COMMAND_MAX는 원본 mtype.h의 7이다', () => {
    expect(COMMAND_MAX).toBe(7)
  })

  it.each(rows)('%s: %j', (_label, line, expected) => {
    expect(tokenizeCommandLine(line)).toEqual(expected)
  })

  it.each(speechRows)('%s: %j', (_label, line, expected) => {
    expect(tokenizeCommandLine(line)).toEqual(expected)
  })

  it('-0 서수는 음의 0이 아니라 0이다', () => {
    expect(Object.is(tokenizeCommandLine('사과 -0 버려').args[0]?.ordinal, 0)).toBe(true)
  })
})
