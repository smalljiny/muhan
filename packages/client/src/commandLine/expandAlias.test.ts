// 줄임말 치환·분할 표 테스트(command-aliases 계획 Story 7, 스펙 §3.4·D9·D10) — 원본 alias.c의
// alias_cmd(:97-131)·command_separate(:269-320)와 command1.c cut_command(:670-685) 규칙을 행마다
// 원본 위치(line)와 함께 리터럴 기대값으로 고정한다.
import type { AliasEntry } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { aliasArgHead, expandAlias, substituteAliasBody } from './expandAlias.js'

type Row = {
  readonly line: string
  readonly name: string
  readonly table: readonly AliasEntry[]
  readonly input: string
  readonly expected: readonly string[] | null
}

const entry = (name: string, body: string): AliasEntry => ({ name, body })

const SIXTEEN_WORDS = Array.from({ length: 16 }, (_, i) => `w${i + 1}`).join(' ')
const HANGUL_130 = '가'.repeat(130)
const ASCII_300 = 'a'.repeat(300)
const ONE_TO_70 = Array.from({ length: 70 }, (_, i) => String(i + 1)).join(';')
const ONE_TO_60 = Array.from({ length: 60 }, (_, i) => String(i + 1)).join(';')
const ONE_TO_64 = Array.from({ length: 64 }, (_, i) => String(i + 1))
const ONE_TO_54 = Array.from({ length: 54 }, (_, i) => String(i + 1))

const MATCH_ROWS: readonly Row[] = [
  { line: ':106-107', name: '표가 비면 null', table: [], input: '공', expected: null },
  {
    line: ':106-107',
    name: '이름 불일치면 null',
    table: [entry('공', '$1 때려')],
    input: '고블린 때려',
    expected: null,
  },
  {
    line: ':106-107',
    name: '`!`로 시작하는 줄은 이름 `!abc`가 있어도 null(D9)',
    table: [entry('!abc', '북')],
    input: '!abc',
    expected: null,
  },
  {
    line: ':106-107',
    name: '`!` 줄은 말하기 동사 `말` 이름이 있어도 null(D9)',
    table: [entry('말', '북'), entry('!', '남')],
    input: '!',
    expected: null,
  },
  {
    line: ':106-107',
    name: '대문자 줄 `X`가 이름 `x`와 일치한다(OQ4)',
    table: [entry('x', '북')],
    input: 'X',
    expected: ['북'],
  },
  {
    line: ':106-107',
    name: '말하기 줄 `안녕 하세요 `는 이름 `말`과 일치한다',
    table: [entry('말', '북')],
    input: '안녕 하세요 ',
    expected: ['북'],
  },
  {
    line: ':106-107',
    name: '이름 `줄`도 내장 동사보다 먼저 일치한다(OQ3)',
    table: [entry('줄', '북;남')],
    input: '줄',
    expected: ['북', '남'],
  },
  {
    line: ':106-107',
    name: '일치하지 않는 앞 항목을 건너뛰고 첫 일치 항목 하나만 쓴다',
    table: [entry('동', '동'), entry('공', '첫째'), entry('공', '둘째')],
    input: '공',
    expected: ['첫째'],
  },
]

const HEAD_ROWS: readonly Row[] = [
  {
    line: ':279',
    name: '`Hello World ㅈ`의 `$*`는 `Hello World`',
    table: [entry('ㅈ', '$* 잡담')],
    input: 'Hello World ㅈ',
    expected: ['Hello World 잡담'],
  },
  {
    line: 'command1.c:670-685',
    name: '`ㅈ` 단독이면 `$*`는 빈 문자열',
    table: [entry('ㅈ', '$* 잡담')],
    input: 'ㅈ',
    expected: [' 잡담'],
  },
  {
    line: 'command1.c:670-685',
    name: '말하기 `안녕 하세요 `의 `$*`는 끝 공백 앞 `안녕 하세요`',
    table: [entry('말', '$* 잡담')],
    input: '안녕 하세요 ',
    expected: ['안녕 하세요 잡담'],
  },
  {
    line: 'command1.c:670-685',
    name: '말하기 `안녕.`은 공백이 없어 `$*`가 빈 문자열',
    table: [entry('말', '$* 잡담')],
    input: '안녕.',
    expected: [' 잡담'],
  },
]

const NUMBER_ROWS: readonly Row[] = [
  {
    line: ':282-290',
    name: '`고블린 공`의 `$1`은 `고블린`',
    table: [entry('공', '$1 때려')],
    input: '고블린 공',
    expected: ['고블린 때려'],
  },
  {
    line: ':282-290',
    name: '`공` 단독이면 `$1`은 빈 문자열',
    table: [entry('공', '$1 때려')],
    input: '공',
    expected: [' 때려'],
  },
  {
    line: ':282-290',
    name: '단어 16개에서 `$16`은 16번째 단어',
    table: [entry('ㅈ', '[$16]')],
    input: `${SIXTEEN_WORDS} ㅈ`,
    expected: ['[w16]'],
  },
  {
    line: ':310',
    name: '`$17`은 버린다',
    table: [entry('ㅈ', '[$17]')],
    input: `${SIXTEEN_WORDS} w17 ㅈ`,
    expected: ['[]'],
  },
  {
    line: ':310',
    name: '`$0`은 버린다',
    table: [entry('ㅈ', '[$0]')],
    input: 'a b ㅈ',
    expected: ['[]'],
  },
  {
    line: ':304-307',
    name: '`$007`은 값 7로 읽어 7번째 단어',
    table: [entry('ㅈ', '[$007]')],
    input: `${SIXTEEN_WORDS} ㅈ`,
    expected: ['[w7]'],
  },
  {
    line: ':304-310',
    name: '`$99999999999999999999`는 16을 넘어 버린다',
    table: [entry('ㅈ', '[$99999999999999999999]')],
    input: `${SIXTEEN_WORDS} ㅈ`,
    expected: ['[]'],
  },
  {
    line: ':288-290',
    name: '`a  b ㅈ`의 `$2`는 연속 공백을 건너뛴 `b`',
    table: [entry('ㅈ', '[$2]')],
    input: 'a  b ㅈ',
    expected: ['[b]'],
  },
  {
    line: ':311',
    name: '단어가 모자라면 빈 문자열',
    table: [entry('ㅈ', '[$3]')],
    input: 'a b ㅈ',
    expected: ['[]'],
  },
]

const DOLLAR_ROWS: readonly Row[] = [
  {
    line: ':303-309',
    name: '`$a`는 `$`만 버려 `a`',
    table: [entry('ㅈ', '$a')],
    input: 'x ㅈ',
    expected: ['a'],
  },
  {
    line: ':303-309',
    name: '끝 `$`는 버린다',
    table: [entry('ㅈ', 'a$')],
    input: 'x ㅈ',
    expected: ['a'],
  },
  {
    line: ':303-311',
    name: '`$$1`은 앞 `$`를 버리고 첫 단어',
    table: [entry('ㅈ', '$$1')],
    input: '고블린 ㅈ',
    expected: ['고블린'],
  },
  {
    line: ':311',
    name: '치환 값은 다시 읽지 않는다',
    table: [entry('공', '$1 x')],
    input: '$2 공',
    expected: ['$2 x'],
  },
]

const TRUNCATE_ROWS: readonly Row[] = [
  {
    line: ':295',
    name: '한글 130자 머리는 127자(254바이트)로 자르고 반쪽 글자를 남기지 않는다',
    table: [entry('ㅈ', '$*')],
    input: `${HANGUL_130} ㅈ`,
    expected: ['가'.repeat(127)],
  },
  {
    line: ':299',
    name: 'ASCII 300자 머리는 255자로 자른다',
    table: [entry('ㅈ', '$*')],
    input: `${ASCII_300} ㅈ`,
    expected: ['a'.repeat(255)],
  },
  {
    line: ':295',
    name: '255바이트로 먼저 자른 뒤 나눈다 — 잘린 뒤쪽 조각은 생기지 않는다',
    table: [entry('ㅈ', '$*')],
    input: `${'a'.repeat(250)};b;cdefg ㅈ`,
    expected: ['a'.repeat(250), 'b', 'cd'],
  },
]

const SPLIT_ROWS: readonly Row[] = [
  {
    line: ':112-123',
    name: '`북;남`',
    table: [entry('ㅂ', '북;남')],
    input: 'ㅂ',
    expected: ['북', '남'],
  },
  {
    line: ':112-123',
    name: '`a;;b`는 빈 조각을 뺀다',
    table: [entry('ㅂ', 'a;;b')],
    input: 'ㅂ',
    expected: ['a', 'b'],
  },
  { line: ':112-123', name: '`;a`', table: [entry('ㅂ', ';a')], input: 'ㅂ', expected: ['a'] },
  { line: ':112-123', name: '`a;`', table: [entry('ㅂ', 'a;')], input: 'ㅂ', expected: ['a'] },
  {
    line: ':113,126',
    name: '`;`는 일치했지만 조각이 없다',
    table: [entry('ㅂ', ';')],
    input: 'ㅂ',
    expected: [],
  },
  {
    line: ':112-123',
    name: '`북 ;남`은 조각 공백을 보존한다',
    table: [entry('ㅂ', '북 ;남')],
    input: 'ㅂ',
    expected: ['북 ', '남'],
  },
  {
    line: ':121',
    name: '머리 `1;…;70`은 64조각까지만 남는다',
    table: [entry('ㅈ', '$*')],
    input: `${ONE_TO_70} ㅈ`,
    expected: ONE_TO_64,
  },
  {
    line: ':121',
    name: '머리 `;` 10개 + `1;…;60`은 빈 칸도 64칸에 세어 `1`~`54`',
    table: [entry('ㅈ', '$*')],
    input: `${';'.repeat(10)}${ONE_TO_60} ㅈ`,
    expected: ONE_TO_54,
  },
]

describe('expandAlias', () => {
  describe.each([
    ['이름 일치', MATCH_ROWS],
    ['인자 머리', HEAD_ROWS],
    ['$N 치환', NUMBER_ROWS],
    ['$ 버림', DOLLAR_ROWS],
    ['255바이트 절단', TRUNCATE_ROWS],
    ['; 분할', SPLIT_ROWS],
  ] as const)('%s', (_group, rows) => {
    it.each(rows)('$line $name', ({ table, input, expected }) => {
      expect(expandAlias(table, input)).toEqual(expected)
    })
  })
})

describe('aliasArgHead', () => {
  it.each([
    { line: 'command1.c:670-685', input: '공', expected: '' },
    { line: 'command1.c:670-685', input: '고블린 공', expected: '고블린' },
    { line: 'command1.c:670-685', input: '안녕 하세요 ', expected: '안녕 하세요' },
    { line: 'command1.c:670-685', input: '  a  b  ㅈ', expected: 'a  b' },
  ])('$line `$input` → `$expected`', ({ input, expected }) => {
    expect(aliasArgHead(input)).toBe(expected)
  })
})

describe('substituteAliasBody', () => {
  it.each([
    { line: ':282-290', body: '$* 와 $2', head: 'a b c', expected: 'a b c 와 b' },
    { line: ':303-309', body: '$x$', head: 'a', expected: 'x' },
    { line: ':311', body: '$1', head: '', expected: '' },
  ])('$line `$body` / `$head` → `$expected`', ({ body, head, expected }) => {
    expect(substituteAliasBody(body, head)).toBe(expected)
  })
})
