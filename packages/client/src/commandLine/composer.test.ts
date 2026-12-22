// composer 순수 상태기계 갈래 표 테스트(post-office-mail 계획 Story 8 T8.1, 스펙 §3.6·D6·D7, OQ4·OQ5).
// 기대 문자열은 리터럴로 적는다 — 구현 상수(MAIL_TEXT)를 import해 기대값을 만들지 않는다.
import fc from 'fast-check'
import { clientCommandSchema, legacyByteWidth, type ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import {
  COMPOSER_BRANCHES,
  COMPOSER_START_TABLE,
  composerHint,
  composerPrompt,
  feedLine,
  resetComposer,
  startComposer,
  type ComposerEffect,
  type ComposerState,
} from './composer.js'

type Input =
  { kind: 'event'; event: ServerEvent } | { kind: 'line'; line: string } | { kind: 'reset' }

interface Row {
  name: string
  from: ComposerState
  input: Input
  to: ComposerState
  effects: readonly ComposerEffect[]
  prompt: string
}

const IDLE: ComposerState = { kind: 'idle' }
const TOO_LONG = '편지가 너무 깁니다. 줄 처음에 [.]을 치면 보냅니다.'

function mail(recipient: string, lines: readonly string[]): ComposerState {
  return { kind: 'mail', recipient, lines }
}
function line(text: string): Input {
  return { kind: 'line', line: text }
}
function event(e: ServerEvent): Input {
  return { kind: 'event', event: e }
}
function send(recipient: string, lines: readonly string[]): ComposerEffect {
  return { kind: 'send', command: { type: 'mail:send', recipient, lines: [...lines] } }
}

const HANGUL_39 = '가'.repeat(39)
const LINES_39 = Array.from({ length: 39 }, (_, i) => `줄${i}`)
const LINES_40 = [...LINES_39, '줄39']

const ROWS: Row[] = [
  {
    name: 'idle + mail:composing → 우편 갈래 시작',
    from: IDLE,
    input: event({ type: 'mail:composing', recipient: '철수' }),
    to: mail('철수', []),
    effects: [],
    prompt: '-: ',
  },
  {
    name: 'idle + mail:sent → idle 그대로',
    from: IDLE,
    input: event({ type: 'mail:sent' }),
    to: IDLE,
    effects: [],
    prompt: '',
  },
  {
    name: 'idle + mail:deleted → idle 그대로',
    from: IDLE,
    input: event({ type: 'mail:deleted' }),
    to: IDLE,
    effects: [],
    prompt: '',
  },
  {
    name: 'idle + 줄 → 받지 않음',
    from: IDLE,
    input: line('안녕'),
    to: IDLE,
    effects: [],
    prompt: '',
  },
  {
    name: 'mail + . → 송신 후 idle (post.c:91-95)',
    from: mail('철수', ['안녕']),
    input: line('.'),
    to: IDLE,
    effects: [send('철수', ['안녕'])],
    prompt: '',
  },
  {
    name: 'mail + .나머지 → 나머지 버리고 송신 (post.c:91-95)',
    from: mail('철수', ['안녕']),
    input: line('.나머지'),
    to: IDLE,
    effects: [send('철수', ['안녕'])],
    prompt: '',
  },
  {
    name: '줄 0개 + . → 빈 줄 목록 송신',
    from: mail('철수', []),
    input: line('.'),
    to: IDLE,
    effects: [send('철수', [])],
    prompt: '',
  },
  {
    name: 'mail + 안녕 → 줄 추가',
    from: mail('철수', []),
    input: line('안녕'),
    to: mail('철수', ['안녕']),
    effects: [],
    prompt: ': ',
  },
  {
    name: "mail + '' → 빈 줄 추가",
    from: mail('철수', ['안녕']),
    input: line(''),
    to: mail('철수', ['안녕', '']),
    effects: [],
    prompt: ': ',
  },
  {
    name: 'mail + 들여쓰기 → 앞뒤 공백 보존',
    from: mail('철수', []),
    input: line('  들여쓰기  '),
    to: mail('철수', ['  들여쓰기  ']),
    effects: [],
    prompt: ': ',
  },
  {
    name: "mail + ' .' → 첫 글자만 보므로 줄 추가",
    from: mail('철수', []),
    input: line(' .'),
    to: mail('철수', [' .']),
    effects: [],
    prompt: ': ',
  },
  {
    name: '정규화 — 제어문자 BEL 제거',
    from: mail('철수', []),
    input: line('a\u0007b'),
    to: mail('철수', ['ab']),
    effects: [],
    prompt: ': ',
  },
  {
    name: '정규화 — ZWSP 제거 뒤 빈 줄',
    from: mail('철수', []),
    input: line('\u200B'),
    to: mail('철수', ['']),
    effects: [],
    prompt: ': ',
  },
  {
    name: '정규화 — ZWJ 보존',
    from: mail('철수', []),
    input: line('a\u200Db'),
    to: mail('철수', ['a\u200Db']),
    effects: [],
    prompt: ': ',
  },
  {
    name: '정규화 — ASCII 80자 → 79자',
    from: mail('철수', []),
    input: line('x'.repeat(80)),
    to: mail('철수', ['x'.repeat(79)]),
    effects: [],
    prompt: ': ',
  },
  {
    name: '정규화 — 한글 40자 → 39자',
    from: mail('철수', []),
    input: line('가'.repeat(40)),
    to: mail('철수', [HANGUL_39]),
    effects: [],
    prompt: ': ',
  },
  {
    name: '정규화 — a + 한글 39자(79바이트) 그대로',
    from: mail('철수', []),
    input: line(`a${HANGUL_39}`),
    to: mail('철수', [`a${HANGUL_39}`]),
    effects: [],
    prompt: ': ',
  },
  {
    name: '상한 — 39줄 + 줄 → 40줄',
    from: mail('철수', LINES_39),
    input: line('줄39'),
    to: mail('철수', LINES_40),
    effects: [],
    prompt: ': ',
  },
  {
    name: '상한 — 40줄 + 줄 → 그대로, 너무 깁니다 안내',
    from: mail('철수', LINES_40),
    input: line('넘침'),
    to: mail('철수', LINES_40),
    effects: [{ kind: 'notice', message: TOO_LONG }],
    prompt: ': ',
  },
  {
    name: '상한 — 40줄 + . → 40줄 송신',
    from: mail('철수', LINES_40),
    input: line('.'),
    to: IDLE,
    effects: [send('철수', LINES_40)],
    prompt: '',
  },
  {
    name: 'mail + mail:composing → 새 시작이 덮는다',
    from: mail('철수', ['안녕']),
    input: event({ type: 'mail:composing', recipient: '영희' }),
    to: mail('영희', []),
    effects: [],
    prompt: '-: ',
  },
  {
    name: 'mail + mail:sent → 시작 이벤트가 아니면 그대로',
    from: mail('철수', ['안녕']),
    input: event({ type: 'mail:sent' }),
    to: mail('철수', ['안녕']),
    effects: [],
    prompt: ': ',
  },
  {
    name: 'mail + resetComposer → idle(모은 줄 버림)',
    from: mail('철수', ['안녕', '둘째']),
    input: { kind: 'reset' },
    to: IDLE,
    effects: [],
    prompt: '',
  },
  {
    name: 'idle + resetComposer → idle',
    from: IDLE,
    input: { kind: 'reset' },
    to: IDLE,
    effects: [],
    prompt: '',
  },
  {
    name: '취소 줄 없음(OQ5) — mail + !! → 줄 추가',
    from: mail('철수', ['안녕']),
    input: line('!!'),
    to: mail('철수', ['안녕', '!!']),
    effects: [],
    prompt: ': ',
  },
]

function apply(from: ComposerState, input: Input) {
  switch (input.kind) {
    case 'event':
      return { state: startComposer(from, input.event), effects: [], consumed: undefined }
    case 'line':
      return feedLine(from, input.line)
    case 'reset':
      return { state: resetComposer(), effects: [], consumed: undefined }
  }
}

describe('composer 갈래 표', () => {
  it('표 행은 20개 이상이고 키 집합이 고정이다', () => {
    expect(ROWS.length).toBeGreaterThanOrEqual(20)
    for (const row of ROWS) {
      expect(Object.keys(row).sort()).toEqual(['effects', 'from', 'input', 'name', 'prompt', 'to'])
    }
  })

  it.each(ROWS)('$name', ({ from, input, to, effects, prompt }) => {
    const step = apply(from, input)
    expect(step.state).toEqual(to)
    expect(step.effects).toEqual(effects)
    expect(composerPrompt(step.state)).toBe(prompt)
    if (input.kind === 'line') expect(step.consumed).toBe(from.kind !== 'idle')
    if (input.kind === 'event' && !(input.event.type in COMPOSER_START_TABLE)) {
      expect(step.state).toBe(from)
    }
  })
})

describe('composer 표 구조', () => {
  it('시작 표와 갈래 표의 키 집합을 고정한다(3b가 행을 더할 때 함께 고친다)', () => {
    expect(Object.keys(COMPOSER_START_TABLE).sort()).toEqual(['board:composing', 'family:composing', 'forge:composing', 'mail:composing', 'progress:classChangeComposing', 'vote:composing'])
    expect(Object.keys(COMPOSER_BRANCHES).sort()).toEqual(['board', 'classChange', 'family', 'forge', 'mail', 'vote'])
  })
})

describe('composerHint', () => {
  it('idle은 빈 힌트', () => {
    expect(composerHint(IDLE)).toBe('')
  })
  it('우편 갈래는 받는 사람과 줄 수를 보인다', () => {
    expect(composerHint(mail('철수', []))).toBe('철수에게 편지를 쓰는 중 (0/40줄)')
    expect(composerHint(mail('영희', LINES_40))).toBe('영희에게 편지를 쓰는 중 (40/40줄)')
  })
})

describe('composer 속성', () => {
  const lineArb = fc.oneof(
    fc.string({ maxLength: 120 }),
    fc.string({ unit: 'grapheme', maxLength: 60 }),
    fc.constantFrom('', ' ', '가'.repeat(50), '\u0007\u200B\u200D', '!!', ' .'),
  )

  it('임의 줄을 넣고 .로 끝내면 송신 명령이 스키마를 통과하고 상한을 지킨다', () => {
    fc.assert(
      fc.property(fc.array(lineArb, { maxLength: 60 }), (inputs) => {
        let state = startComposer(resetComposer(), { type: 'mail:composing', recipient: '철수' })
        for (const text of inputs) {
          // 이 속성은 '.'으로 시작하는 줄을 본문으로 넣지 않는다 — 확정 줄은 마지막에만 친다.
          if (text.startsWith('.')) continue
          state = feedLine(state, text).state
        }
        const step = feedLine(state, '.')
        expect(step.state).toEqual(IDLE)
        expect(step.effects).toHaveLength(1)
        const effect = step.effects[0]
        if (effect?.kind !== 'send') throw new Error('send effect expected')
        expect(clientCommandSchema.safeParse(effect.command).success).toBe(true)
        if (effect.command.type !== 'mail:send') throw new Error('mail:send expected')
        expect(effect.command.lines.length).toBeLessThanOrEqual(40)
        for (const l of effect.command.lines) expect(legacyByteWidth(l)).toBeLessThanOrEqual(79)
      }),
    )
  })
})
