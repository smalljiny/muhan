// composer 게시판 갈래 전이 표 테스트(room-bulletin-boards 계획 Story 9 T9.1, 스펙 §3.6·D10, OQ5(1)).
// 원본은 write_board(board.c:248-319). 기대 문자열은 리터럴로 적는다 — 구현 상수(BOARD_TEXT)를 import해
// 기대값을 만들지 않는다.
import fc from 'fast-check'
import { clientCommandSchema, legacyByteWidth, type ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import {
  composerHint,
  composerPrompt,
  feedLine,
  resetComposer,
  startComposer,
  type ComposerEffect,
  type ComposerState,
} from './composer.js'

type Input = { kind: 'event'; event: ServerEvent } | { kind: 'line'; line: string }

interface Row {
  name: string
  from: ComposerState
  input: Input
  to: ComposerState
  effects: readonly ComposerEffect[]
  prompt: string
}

const IDLE: ComposerState = { kind: 'idle' }
// board.c:258·281
const CANCELLED = '게시물 작성을 취소합니다.'
// board.c:266-267 — 두 print 문을 notice 하나로 잇는다(계획 결정 12).
const GUIDE =
  '게시물을 작성합니다. 끝내시려면 행의 처음에 [.]을 입력하십시요.\n' +
  '중간에 취소하시려면 행의 처음에 [!!]를 입력하십시요.'
// 포트 문구(D10)
const TOO_LONG = '게시물이 너무 깁니다. 줄 처음에 [.]을 치면 등록합니다.'

const TITLE: ComposerState = { kind: 'board', stage: 'title' }
function body(title: string, lines: readonly string[]): ComposerState {
  return { kind: 'board', stage: 'body', title, lines }
}
function line(text: string): Input {
  return { kind: 'line', line: text }
}
function event(e: ServerEvent): Input {
  return { kind: 'event', event: e }
}
function post(title: string, lines: readonly string[]): ComposerEffect {
  return { kind: 'send', command: { type: 'board:post', title, lines: [...lines] } }
}
function notice(message: string): ComposerEffect {
  return { kind: 'notice', message }
}

const HANGUL_20 = '가'.repeat(20)
const LINES = (n: number) => Array.from({ length: n }, (_, i) => `줄${i}`)

const ROWS: Row[] = [
  {
    name: 'idle + board:composing → 제목 단계 (board.c:248-252)',
    from: IDLE,
    input: event({ type: 'board:composing' }),
    to: TITLE,
    effects: [],
    prompt: '제목: ',
  },
  {
    name: 'idle + board:posted → idle 그대로',
    from: IDLE,
    input: event({ type: 'board:posted' }),
    to: IDLE,
    effects: [],
    prompt: '',
  },
  {
    name: 'title + 빈 줄 → 취소, idle (board.c:255-260)',
    from: TITLE,
    input: line(''),
    to: IDLE,
    effects: [notice(CANCELLED)],
    prompt: '',
  },
  {
    name: 'title + 금지 문자만 → 빈 제목과 같이 취소 (OQ5(1))',
    from: TITLE,
    input: line('\u0007\u200B'),
    to: IDLE,
    effects: [notice(CANCELLED)],
    prompt: '',
  },
  {
    name: 'title + 앞뒤 공백 제목 → 보존, 안내, 본문 단계 (board.c:262-272)',
    from: TITLE,
    input: line('  공지  '),
    to: body('  공지  ', []),
    effects: [notice(GUIDE)],
    prompt: '  1: ',
  },
  {
    name: 'title + 금지 문자 섞인 제목 → 지운 제목',
    from: TITLE,
    input: line('공\u0007지'),
    to: body('공지', []),
    effects: [notice(GUIDE)],
    prompt: '  1: ',
  },
  {
    name: 'title + 41바이트 → 40바이트(글자 경계)로 자름 (board.c:262)',
    from: TITLE,
    input: line(`a${HANGUL_20}`),
    to: body(`a${'가'.repeat(19)}`, []),
    effects: [notice(GUIDE)],
    prompt: '  1: ',
  },
  {
    name: 'title + ASCII 41자 → 40자',
    from: TITLE,
    input: line('x'.repeat(41)),
    to: body('x'.repeat(40), []),
    effects: [notice(GUIDE)],
    prompt: '  1: ',
  },
  {
    name: 'body + !! → 취소, idle, 송신 없음 (board.c:276-283)',
    from: body('공지', ['안녕']),
    input: line('!!'),
    to: IDLE,
    effects: [notice(CANCELLED)],
    prompt: '',
  },
  {
    name: 'body + !!무엇 → 취소',
    from: body('공지', ['안녕']),
    input: line('!!무엇'),
    to: IDLE,
    effects: [notice(CANCELLED)],
    prompt: '',
  },
  {
    name: 'body + . → board:post 송신, idle (board.c:284-310)',
    from: body('공지', ['안녕', '']),
    input: line('.'),
    to: IDLE,
    effects: [post('공지', ['안녕', ''])],
    prompt: '',
  },
  {
    name: 'body + .나머지 → 나머지 버리고 송신',
    from: body('공지', ['안녕']),
    input: line('.나머지'),
    to: IDLE,
    effects: [post('공지', ['안녕'])],
    prompt: '',
  },
  {
    name: '줄 0개 + . → 빈 본문 송신',
    from: body('공지', []),
    input: line('.'),
    to: IDLE,
    effects: [post('공지', [])],
    prompt: '',
  },
  {
    name: 'body + 일반 줄 → 추가, 다음 자리표시 (board.c:312-319)',
    from: body('공지', []),
    input: line('안녕'),
    to: body('공지', ['안녕']),
    effects: [],
    prompt: '  2: ',
  },
  {
    name: 'body + 빈 줄 → 빈 줄 보존',
    from: body('공지', ['안녕']),
    input: line(''),
    to: body('공지', ['안녕', '']),
    effects: [],
    prompt: '  3: ',
  },
  {
    name: 'body + 들여쓰기 → 앞뒤 공백 보존',
    from: body('공지', []),
    input: line('  들여쓰기  '),
    to: body('공지', ['  들여쓰기  ']),
    effects: [],
    prompt: '  2: ',
  },
  {
    name: "body + ' !!' → 첫 글자만 보므로 줄 추가",
    from: body('공지', []),
    input: line(' !!'),
    to: body('공지', [' !!']),
    effects: [],
    prompt: '  2: ',
  },
  {
    name: '정규화 — 금지 문자 제거',
    from: body('공지', []),
    input: line('a\u0007b\u200B'),
    to: body('공지', ['ab']),
    effects: [],
    prompt: '  2: ',
  },
  {
    name: '정규화 — ASCII 256자 → 255자',
    from: body('공지', []),
    input: line('x'.repeat(256)),
    to: body('공지', ['x'.repeat(255)]),
    effects: [],
    prompt: '  2: ',
  },
  {
    name: '정규화 — 한글 128자 → 127자',
    from: body('공지', []),
    input: line('가'.repeat(128)),
    to: body('공지', ['가'.repeat(127)]),
    effects: [],
    prompt: '  2: ',
  },
  {
    name: '자리표시 %3d — 9줄 뒤 10번째',
    from: body('공지', LINES(8)),
    input: line('줄8'),
    to: body('공지', LINES(9)),
    effects: [],
    prompt: ' 10: ',
  },
  {
    name: '자리표시 %3d — 99줄 뒤 100번째',
    from: body('공지', LINES(98)),
    input: line('줄98'),
    to: body('공지', LINES(99)),
    effects: [],
    prompt: '100: ',
  },
  {
    name: '상한 — 100줄 + 일반 줄 → 그대로, 너무 깁니다 안내',
    from: body('공지', LINES(100)),
    input: line('넘침'),
    to: body('공지', LINES(100)),
    effects: [notice(TOO_LONG)],
    prompt: '101: ',
  },
  {
    name: '상한 — 100줄 + . → 100줄 등록',
    from: body('공지', LINES(100)),
    input: line('.'),
    to: IDLE,
    effects: [post('공지', LINES(100))],
    prompt: '',
  },
  {
    name: 'body + board:composing → 새 시작이 덮는다',
    from: body('공지', ['안녕']),
    input: event({ type: 'board:composing' }),
    to: TITLE,
    effects: [],
    prompt: '제목: ',
  },
  {
    name: 'title + mail:composing → 우편 갈래가 덮는다',
    from: TITLE,
    input: event({ type: 'mail:composing', recipient: '철수' }),
    to: { kind: 'mail', recipient: '철수', lines: [] },
    effects: [],
    prompt: '-: ',
  },
  {
    name: 'mail + board:composing → 게시판 갈래가 덮는다',
    from: { kind: 'mail', recipient: '철수', lines: ['안녕'] },
    input: event({ type: 'board:composing' }),
    to: TITLE,
    effects: [],
    prompt: '제목: ',
  },
  {
    name: 'body + board:posted → 시작 이벤트가 아니면 그대로',
    from: body('공지', ['안녕']),
    input: event({ type: 'board:posted' }),
    to: body('공지', ['안녕']),
    effects: [],
    prompt: '  2: ',
  },
]

function apply(from: ComposerState, input: Input) {
  if (input.kind === 'event') {
    return { state: startComposer(from, input.event), effects: [], consumed: undefined }
  }
  return feedLine(from, input.line)
}

describe('composer 게시판 갈래 표', () => {
  it.each(ROWS)('$name', ({ from, input, to, effects, prompt }) => {
    const step = apply(from, input)
    expect(step.state).toEqual(to)
    expect(step.effects).toEqual(effects)
    expect(composerPrompt(step.state)).toBe(prompt)
    if (input.kind === 'line') expect(step.consumed).toBe(from.kind !== 'idle')
  })

  it('resetComposer는 진행 중 게시판 갈래를 버린다', () => {
    expect(resetComposer()).toEqual(IDLE)
  })
})

describe('composerHint — 게시판 갈래', () => {
  it('제목 단계와 본문 단계(n/100줄)를 보인다', () => {
    expect(composerHint(TITLE)).toBe('게시물 제목을 쓰는 중')
    expect(composerHint(body('공지', []))).toBe('게시물을 쓰는 중 (0/100줄)')
    expect(composerHint(body('공지', LINES(100)))).toBe('게시물을 쓰는 중 (100/100줄)')
  })
})

describe('composer 게시판 속성', () => {
  const lineArb = fc.oneof(
    fc.string({ maxLength: 300 }),
    fc.string({ unit: 'grapheme', maxLength: 150 }),
    fc.constantFrom('', ' ', '가'.repeat(130), '\u0007\u200B\u200D', ' .', ' !!'),
  )

  it('임의 제목·줄을 넣고 .로 끝내면 board:post가 스키마를 통과하고 상한을 지킨다', () => {
    fc.assert(
      fc.property(lineArb, fc.array(lineArb, { maxLength: 120 }), (title, inputs) => {
        let state = startComposer(resetComposer(), { type: 'board:composing' })
        state = feedLine(state, title).state
        // 금지 문자만 든 제목·빈 제목은 취소된다 — 이 속성은 열린 경우만 본다.
        if (state.kind !== 'board') return
        for (const text of inputs) {
          if (text.startsWith('.') || text.startsWith('!!')) continue
          state = feedLine(state, text).state
        }
        const step = feedLine(state, '.')
        expect(step.state).toEqual(IDLE)
        const effect = step.effects[0]
        if (effect?.kind !== 'send' || effect.command.type !== 'board:post') {
          throw new Error('board:post expected')
        }
        expect(clientCommandSchema.safeParse(effect.command).success).toBe(true)
        expect(legacyByteWidth(effect.command.title)).toBeLessThanOrEqual(40)
        expect(effect.command.lines.length).toBeLessThanOrEqual(100)
        for (const l of effect.command.lines) expect(legacyByteWidth(l)).toBeLessThanOrEqual(255)
      }),
    )
  })
})
