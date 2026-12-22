// 대화 입력란 해석 표 테스트(monster-keyword-talk 스펙 §3.8·D16) — 원본 command8.c talk(:798-869)의
// 로컬 거부 문구와 와이어 명령 형태를 행마다 고정한다.
import { describe, expect, it } from 'vitest'
import { clientCommandSchema, TALK_TEXT, type ClientCommand } from 'shared/protocol'
import { interpretCommandLine } from './interpretCommandLine.js'
import { interpretTalkCommand, TALK_LOCAL_REJECT } from './interpretTalkCommand.js'
import { resolveVerb } from './resolveVerb.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const ESC = '\u001B'
const ZERO_WIDTH_SPACE = '\u200B'

/** 진입점(interpretCommandLine)으로 command 결과를 정확히 단언하고 와이어 스키마 통과도 확인한다. */
function expectCommand(line: string, expected: ClientCommand): void {
  expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
  expect(clientCommandSchema.safeParse(expected).success).toBe(true)
}

describe('TALK_LOCAL_REJECT — 원본 문구', () => {
  it('문구가 TALK_TEXT 값과 같다', () => {
    expect(TALK_LOCAL_REJECT).toStrictEqual({
      noArgs: TALK_TEXT.noArgs,
      notHere: TALK_TEXT.notHere,
    })
  })
})

describe('interpretCommandLine — 대화 로컬 거부', () => {
  it.each<[string, string]>([
    // command8.c:812 — 인자 0개
    ['대화', '누구에게 이야기하시려구요?'],
    // 첫 숫자는 동사 값이라 인자가 아니다.
    ['2 대화', '누구에게 이야기하시려구요?'],
    // command8.c:820 — 몬스터 서수 범위 밖
    ['포졸 0 대화', '그런 것은 여기 없습니다.'],
    ['포졸 -1 대화', '그런 것은 여기 없습니다.'],
    ['포졸 100 대화', '그런 것은 여기 없습니다.'],
    ['포졸 100 도둑 대화', '그런 것은 여기 없습니다.'],
  ])('%s → %s', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })
})

describe('interpretCommandLine — 대화 와이어 명령', () => {
  it.each<[string, ClientCommand]>([
    ['포졸 대화', { type: 'talk:ask', target: '포졸' }],
    // 서수 1은 생략 기본값과 같아 싣지 않는다.
    ['포졸 1 대화', { type: 'talk:ask', target: '포졸' }],
    // 숫자 단어는 앞 인자의 서수라 키워드가 아니다.
    ['포졸 2 대화', { type: 'talk:ask', target: '포졸', ordinal: 2 }],
    ['포졸 99 대화', { type: 'talk:ask', target: '포졸', ordinal: 99 }],
    ['포졸 도둑 대화', { type: 'talk:ask', target: '포졸', keyword: '도둑' }],
    ['포졸 2 도둑 대화', { type: 'talk:ask', target: '포졸', ordinal: 2, keyword: '도둑' }],
    // 둘째 인자의 서수는 범위 밖이어도 버린다(원본 val[2] 미사용).
    ['포졸 도둑 3 대화', { type: 'talk:ask', target: '포졸', keyword: '도둑' }],
    ['포졸 도둑 0 대화', { type: 'talk:ask', target: '포졸', keyword: '도둑' }],
    ['포졸 도둑 100 대화', { type: 'talk:ask', target: '포졸', keyword: '도둑' }],
    // 셋째 이후 인자는 버린다.
    ['포졸 도둑 소굴 0 대화', { type: 'talk:ask', target: '포졸', keyword: '도둑' }],
    // 동사 값은 버린다.
    ['0 포졸 대화', { type: 'talk:ask', target: '포졸' }],
  ])('%s', (line, expected) => {
    expectCommand(line, expected)
  })

  it('이름과 키워드를 각각 32자로 자른다', () => {
    expectCommand(`${'ㄱ'.repeat(33)} ${'ㄴ'.repeat(33)} 대화`, {
      type: 'talk:ask',
      target: 'ㄱ'.repeat(32),
      keyword: 'ㄴ'.repeat(32),
    })
  })

  it('32자 경계에 걸친 서로게이트 쌍은 쪼개지 않고 통째로 버린다', () => {
    expectCommand(`포졸 ${'가'.repeat(31)}😀 대화`, {
      type: 'talk:ask',
      target: '포졸',
      keyword: '가'.repeat(31),
    })
  })
})

describe('interpretCommandLine — 키워드 금지 문자', () => {
  it('금지 문자를 지우고 보낸다', () => {
    expectCommand(`포졸 도${ZERO_WIDTH_SPACE}둑${ESC} 대화`, {
      type: 'talk:ask',
      target: '포졸',
      keyword: '도둑',
    })
  })

  it('지운 뒤에 자르므로 금지 문자가 32자에 들지 않는다', () => {
    expectCommand(`포졸 ${ZERO_WIDTH_SPACE.repeat(32)}도둑 대화`, {
      type: 'talk:ask',
      target: '포졸',
      keyword: '도둑',
    })
  })

  it('지운 결과가 비면 keyword 없이 기본 대화로 보낸다', () => {
    expectCommand(`포졸 2 ${ZERO_WIDTH_SPACE}${ESC} 대화`, {
      type: 'talk:ask',
      target: '포졸',
      ordinal: 2,
    })
  })
})

describe('대 한 글자 동사', () => {
  it('첫 접두 항목 대화로 풀린다', () => {
    expect(resolveVerb('대')).toBe('talk')
    expectCommand('포졸 도둑 대', { type: 'talk:ask', target: '포졸', keyword: '도둑' })
  })
})

describe('interpretTalkCommand — 직접 호출', () => {
  it('토크나이즈 결과의 앞 두 인자를 접는다', () => {
    expect(interpretTalkCommand(tokenizeCommandLine('포졸 2 도둑 3 대화'))).toStrictEqual({
      kind: 'command',
      command: { type: 'talk:ask', target: '포졸', ordinal: 2, keyword: '도둑' },
    })
  })
})
