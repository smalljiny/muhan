// 글쓰기 칸의 글 규칙(web-client-compose-box 스펙 §3.2~§3.4) — 줄 나누기, 보낼 수 없는 까닭, 끝내는 줄.
import {
  BOARD_LINE_MAX_BYTES,
  BOARD_MAX_LINES,
  MAIL_LINE_MAX_BYTES,
  MAIL_MAX_LINES,
  boardTitleSchema,
  legacyByteWidth,
  mailLineSchema,
} from 'shared/protocol'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  draftLines,
  draftProblem,
  draftTitle,
  finishByNewline,
  withoutEndMark,
} from './composeDraft.js'

// 코드 포인트 7개(폭 14)가 한 글자로 묶이는 가족 이모지.
const FAMILY = '👨\u200D👩\u200D👧\u200D👦'
// 연결자로 이은 이모지 25개가 한 묶음 — 폭 98로 편지 상한(79)보다 길고 게시글 상한(255) 안이다.
const LONG_CLUSTER = Array.from({ length: 25 }, () => '👩').join('\u200D')

describe('draftLines', () => {
  it('줄바꿈으로 나누고 \\r\\n과 \\r도 줄바꿈으로 본다', () => {
    expect(draftLines('mail', '하나\n둘\r\n셋\r넷')).toEqual(['하나', '둘', '셋', '넷'])
  })

  it('끝의 빈 줄만 빼고 처음과 가운데의 빈 줄, 앞뒤 공백은 남긴다', () => {
    expect(draftLines('mail', '\n  가 \n\n나\n\n\n')).toEqual(['', '  가 ', '', '나'])
  })

  it('끝의 공백뿐인 줄은 빈 줄이 아니다', () => {
    expect(draftLines('board', '가\n  \n')).toEqual(['가', '  '])
  })

  it.each(['', '\n', '\n\n\n', '\u200B\n\u0007'])('남는 글자가 없으면 줄도 없다: %j', (text) => {
    expect(draftLines('mail', text)).toEqual([])
  })

  it('금지 문자를 지운 뒤에 폭을 잰다', () => {
    const text = 'a'.repeat(40) + '\u200B\t' + 'a'.repeat(39)
    expect(draftLines('mail', text)).toEqual(['a'.repeat(79)])
  })

  it('금지 문자를 사이에 둔 서로게이트 반쪽이 붙어도 스키마를 통과한다', () => {
    const lines = draftLines('mail', '\uDB40\u200B\uDC41')
    expect(lines).toEqual(['\u{E0041}'])
    expect(lines.every((line) => mailLineSchema.safeParse(line).success)).toBe(true)
  })

  it.each([
    ['mail', MAIL_LINE_MAX_BYTES],
    ['board', BOARD_LINE_MAX_BYTES],
  ] as const)('%s: 상한과 같은 줄은 그대로, 한 바이트 넘으면 다음 줄로 나눈다', (kind, max) => {
    const full = 'a'.repeat(max)
    expect(draftLines(kind, full)).toEqual([full])
    expect(draftLines(kind, `${full}b`)).toEqual([full, 'b'])
    expect(draftLines(kind, `${full}${full}b\n끝`)).toEqual([full, full, 'b', '끝'])
  })

  it('경계에 걸린 한글은 통째로 다음 줄로 간다', () => {
    expect(draftLines('mail', 'a'.repeat(78) + '가나')).toEqual(['a'.repeat(78), '가나'])
    expect(draftLines('mail', 'a'.repeat(77) + '가나')).toEqual(['a'.repeat(77) + '가', '나'])
  })

  it('경계에 걸린 묶인 이모지를 가르지 않는다', () => {
    expect(legacyByteWidth(FAMILY)).toBe(14)
    expect(draftLines('mail', 'a'.repeat(65) + FAMILY)).toEqual(['a'.repeat(65) + FAMILY])
    expect(draftLines('mail', 'a'.repeat(66) + FAMILY + 'b')).toEqual([
      'a'.repeat(66),
      `${FAMILY}b`,
    ])
  })

  it('상한보다 긴 묶음은 코드 포인트로 가르고 글자를 잃지 않는다', () => {
    const lines = draftLines('mail', `${LONG_CLUSTER}끝`)
    expect(lines).toHaveLength(2)
    expect(lines.join('')).toBe(`${LONG_CLUSTER}끝`)
    expect(lines.every((line) => mailLineSchema.safeParse(line).success)).toBe(true)
    // 게시글 상한 안의 묶음은 그대로다.
    expect(draftLines('board', LONG_CLUSTER)).toEqual([LONG_CLUSTER])
  })

  describe('Intl.Segmenter가 없는 브라우저', () => {
    afterEach(() => {
      vi.unstubAllGlobals()
      vi.resetModules()
    })

    it('코드 포인트로 나눈다', async () => {
      vi.stubGlobal('Intl', Object.create(Intl, { Segmenter: { value: undefined } }))
      vi.resetModules()
      const fallback = await import('./composeDraft.js')
      const text = 'a'.repeat(76) + FAMILY
      const lines = fallback.draftLines('mail', text)
      expect(lines).toEqual(['a'.repeat(76) + '👨', '\u200D👩\u200D👧\u200D👦'])
      expect(lines.join('')).toBe(text)
    })
  })
})

describe('withoutEndMark', () => {
  it.each([
    ['글 뒤의 .', '가\n\n나\n.', '가\n\n나'],
    ['빈 줄 뒤의 .', '가\n\n.', '가\n'],
    ['.뿐인 글', '.', ''],
    ['마지막 두 줄이 .이면 하나만', '가\n.\n.', '가\n.'],
    ['\\r\\n 뒤의 .', '가\r\n.', '가'],
    ['\\r 뒤의 .', '가\r.', '가'],
  ])('마지막 줄을 뺀다: %s', (_name, text, expected) => {
    expect(withoutEndMark(text)).toBe(expected)
  })

  it.each([
    ['빈 글', ''],
    ['..', '가\n..'],
    ['앞에 공백이 붙은 .', '가\n .'],
    ['뒤에 공백이 붙은 .', '가\n. '],
    ['뒤에 줄바꿈이 있는 .', '가\n.\n'],
    ['뒤에 글이 있는 .', '가\n.\n나'],
    ['.으로 끝나는 줄', '가.'],
    ['!!', '가\n!!'],
  ])('본문은 그대로 둔다: %s', (_name, text) => {
    expect(withoutEndMark(text)).toBe(text)
  })
})

describe('draftTitle', () => {
  it('금지 문자만 지우고 앞뒤 공백은 남긴다', () => {
    expect(draftTitle(' 제\u200B목\n ')).toBe(' 제목 ')
  })
})

describe('draftProblem', () => {
  const lines = (count: number): string[] => Array.from({ length: count }, () => '가')
  const TITLE_TOO_LONG = '제목은 한글로 20자까지 쓸 수 있습니다.'
  const TITLE_BLANK = '제목을 써야 합니다.'
  const BODY_BLANK = '내용을 써야 합니다.'

  it('줄 수가 상한까지면 보낼 수 있고 넘으면 까닭을 준다', () => {
    expect(draftProblem({ kind: 'mail', lines: lines(MAIL_MAX_LINES) })).toBeNull()
    expect(draftProblem({ kind: 'mail', lines: lines(MAIL_MAX_LINES + 1) })).toBe(
      '40줄까지 쓸 수 있습니다.',
    )
    const title = '제목'
    expect(draftProblem({ kind: 'board', title, lines: lines(BOARD_MAX_LINES) })).toBeNull()
    expect(draftProblem({ kind: 'board', title, lines: lines(BOARD_MAX_LINES + 1) })).toBe(
      '100줄까지 쓸 수 있습니다.',
    )
  })

  it('제목은 금지 문자를 지운 폭이 40바이트까지다', () => {
    const full = '가'.repeat(20)
    expect(draftProblem({ kind: 'board', title: `${full}\u200B`, lines: ['가'] })).toBeNull()
    expect(boardTitleSchema.safeParse(draftTitle(`${full}\u200B`)).success).toBe(true)
    expect(draftProblem({ kind: 'board', title: `${full}a`, lines: ['가'] })).toBe(TITLE_TOO_LONG)
  })

  it.each(['', '   ', '\u200B\u0007', ' \u3164 ', '\u200D'])('빈 제목: %j', (title) => {
    expect(draftProblem({ kind: 'board', title, lines: ['가'] })).toBe(TITLE_BLANK)
  })

  it.each([[[]], [['  ', '', ' ']], [['\u200D', '\u2800']]])('빈 글: %j', (blank) => {
    expect(draftProblem({ kind: 'mail', lines: blank })).toBe(BODY_BLANK)
    expect(draftProblem({ kind: 'board', title: '제목', lines: blank })).toBe(BODY_BLANK)
  })

  it('빈 줄 사이에 글자가 하나라도 있으면 빈 글이 아니다', () => {
    expect(draftProblem({ kind: 'mail', lines: ['', ' ', '.'] })).toBeNull()
  })

  it('여럿이 겹치면 표의 위의 것을 준다', () => {
    const over = Array.from({ length: BOARD_MAX_LINES + 1 }, () => ' ')
    const longBlank = ' '.repeat(41)
    expect(draftProblem({ kind: 'mail', lines: over })).toBe('40줄까지 쓸 수 있습니다.')
    expect(draftProblem({ kind: 'board', title: longBlank, lines: over })).toBe(
      '100줄까지 쓸 수 있습니다.',
    )
    expect(draftProblem({ kind: 'board', title: '', lines: over })).toBe(
      '100줄까지 쓸 수 있습니다.',
    )
    expect(draftProblem({ kind: 'board', title: longBlank, lines: [] })).toBe(TITLE_TOO_LONG)
    expect(draftProblem({ kind: 'board', title: '', lines: [] })).toBe(TITLE_BLANK)
  })
})

describe('finishByNewline', () => {
  it.each(['mail', 'board'] as const)(
    '%s: 마지막 줄이 . 하나이고 줄바꿈이 붙으면 보낸다',
    (kind) => {
      expect(finishByNewline(kind, '가\n\n나\n.', '가\n\n나\n.\n')).toBe('send')
    },
  )

  it('글이 . 하나뿐이어도 마지막 줄이다', () => {
    expect(finishByNewline('mail', '.', '.\n')).toBe('send')
  })

  it('게시글은 !! 하나로 그만두고 편지의 !!은 본문이다', () => {
    expect(finishByNewline('board', '가\n!!', '가\n!!\n')).toBe('cancel')
    expect(finishByNewline('mail', '가\n!!', '가\n!!\n')).toBeNull()
  })

  it.each([
    ['붙여 넣은 글', '', '가\n.\n'],
    ['. 뒤에 줄바꿈이 붙은 채 붙여 넣은 글', '가\n', '가\n.\n'],
    ['줄바꿈 둘', '가\n.', '가\n.\n\n'],
    ['줄바꿈과 다른 글자', '가\n.', '가\n.\n나'],
    ['가운데 줄의 .', '.\n가', '.\n\n가'],
    ['가운데에 .이 있는 글의 끝', '.\n가', '.\n가\n'],
    ['.으로 시작하는 줄', '가\n...', '가\n...\n'],
    ['!!로 시작하는 줄', '가\n!!!', '가\n!!!\n'],
    ['공백이 붙은 .', '가\n. ', '가\n. \n'],
    ['.으로 끝나는 줄', '가.', '가.\n'],
    ['. 앞에서 나눈 줄', '가\n.', '가\n\n.'],
    ['지운 글', '가\n.\n', '가\n.'],
    ['바뀌지 않은 글', '.', '.'],
  ])('%s은 끝내지 않는다', (_name, before, after) => {
    expect(finishByNewline('board', before, after)).toBeNull()
  })
})
