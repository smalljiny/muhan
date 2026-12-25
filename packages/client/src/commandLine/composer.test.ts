// composer 순수 상태기계 표 테스트(post-office-mail 계획 Story 8 T8.1, web-client-compose-box 스펙 §3.1·§3.5).
// 편지는 줄을 모으지 않고 받는 사람만 들고 있다가 칸의 글을 한 번에 보낸다.
// 기대 문자열은 리터럴로 적는다 — 구현 상수를 import해 기대값을 만들지 않는다.
import fc from 'fast-check'
import { clientCommandSchema, type ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { draftLines, draftProblem, type Draft } from './composeDraft.js'
import {
  COMPOSER_BRANCHES,
  COMPOSER_START_TABLE,
  cancelDraft,
  composerHint,
  composerPrompt,
  feedLine,
  resetComposer,
  sendDraft,
  startComposer,
} from './composer.js'
import type { ComposerState } from './composerState.js'

const IDLE: ComposerState = { kind: 'idle' }

function mail(recipient: string): ComposerState {
  return { kind: 'mail', recipient }
}

function mailDraft(...lines: string[]): Draft {
  return { kind: 'mail', lines }
}

const EVENT_ROWS: readonly {
  name: string
  from: ComposerState
  event: ServerEvent
  to: ComposerState
}[] = [
  {
    name: 'idle + mail:composing → 편지 초안',
    from: IDLE,
    event: { type: 'mail:composing', recipient: '철수' },
    to: mail('철수'),
  },
  { name: 'idle + mail:sent → 그대로', from: IDLE, event: { type: 'mail:sent' }, to: IDLE },
  { name: 'idle + mail:deleted → 그대로', from: IDLE, event: { type: 'mail:deleted' }, to: IDLE },
  {
    name: 'mail + mail:composing → 새 시작이 덮는다',
    from: mail('철수'),
    event: { type: 'mail:composing', recipient: '영희' },
    to: mail('영희'),
  },
  {
    name: 'mail + mail:sent → 시작 이벤트가 아니면 그대로',
    from: mail('철수'),
    event: { type: 'mail:sent' },
    to: mail('철수'),
  },
]

describe('composer 시작 이벤트', () => {
  it.each(EVENT_ROWS)('$name', ({ from, event, to }) => {
    const state = startComposer(from, event)
    expect(state).toEqual(to)
    if (!(event.type in COMPOSER_START_TABLE)) expect(state).toBe(from)
  })

  it('resetComposer는 idle로 돌아간다', () => {
    expect(resetComposer()).toEqual(IDLE)
  })
})

describe('composer 편지 초안', () => {
  it.each(['안녕', '.', '!!', ''])('한 줄 입력은 받지 않는다: %j', (line) => {
    const state = mail('철수')
    const step = feedLine(state, line)
    expect(step).toEqual({ state, effects: [], consumed: false })
    expect(step.state).toBe(state)
  })

  it('idle도 줄을 받지 않는다', () => {
    expect(feedLine(IDLE, '안녕')).toEqual({ state: IDLE, effects: [], consumed: false })
  })

  it('자리표시와 힌트가 없다', () => {
    for (const state of [IDLE, mail('철수')]) {
      expect(composerPrompt(state)).toBe('')
      expect(composerHint(state)).toBe('')
    }
  })

  it('보내면 받는 사람과 줄을 mail:send 하나로 내고 idle이 된다', () => {
    expect(sendDraft(mail('철수'), mailDraft('안녕', '', '  둘째 '))).toEqual({
      state: IDLE,
      effects: [
        {
          kind: 'send',
          command: { type: 'mail:send', recipient: '철수', lines: ['안녕', '', '  둘째 '] },
        },
      ],
      consumed: true,
    })
  })

  it.each<[string, Draft]>([
    ['빈 글', mailDraft()],
    ['40줄을 넘은 글', mailDraft(...Array.from({ length: 41 }, () => '줄'))],
    ['종류가 다른 글', { kind: 'board', title: '공지', lines: ['안녕'] }],
  ])('%s은 보내지 않고 초안을 둔다', (_name, draft) => {
    const state = mail('철수')
    const step = sendDraft(state, draft)
    expect(step.state).toBe(state)
    expect(step.effects).toEqual([])
  })

  it('그만두면 보내지 않고 로그에 남길 말만 내며 idle이 된다', () => {
    expect(cancelDraft(mail('철수'))).toEqual({
      state: IDLE,
      effects: [{ kind: 'log', message: '편지 쓰기를 그만두었습니다.' }],
      consumed: true,
    })
  })

  it.each<[string, ComposerState]>([
    ['idle', IDLE],
    ['한 줄씩 받는 갈래', startComposer(IDLE, { type: 'family:composing', step: 'leave' })],
  ])('%s에서는 보내기와 그만두기가 아무 일도 하지 않는다', (_name, state) => {
    for (const step of [sendDraft(state, mailDraft('안녕')), cancelDraft(state)]) {
      expect(step.state).toBe(state)
      expect(step.effects).toEqual([])
    }
  })
})

describe('composer 표 구조', () => {
  it('시작 표의 키와, 한 줄씩 받는 갈래의 키를 고정한다', () => {
    expect(Object.keys(COMPOSER_START_TABLE).sort()).toEqual([
      'board:composing',
      'family:composing',
      'forge:composing',
      'mail:composing',
      'progress:classChangeComposing',
      'vote:composing',
    ])
    expect(Object.keys(COMPOSER_BRANCHES).sort()).toEqual([
      'classChange',
      'family',
      'forge',
      'vote',
    ])
  })
})

describe('composer 편지 속성', () => {
  it('임의의 글은 보낼 수 없거나, 스키마를 통과하는 명령 하나가 된다', () => {
    const lineArb = fc.oneof(
      fc.string({ unit: 'grapheme', maxLength: 90 }),
      fc.constantFrom('', ' ', '가'.repeat(50), '\u0007\u200B\u200D', '!!', '.'),
    )
    fc.assert(
      fc.property(fc.array(lineArb, { maxLength: 45 }), (texts) => {
        const draft: Draft = { kind: 'mail', lines: draftLines('mail', texts.join('\n')) }
        const { effects } = sendDraft(mail('철수'), draft)
        if (draftProblem(draft) !== null) {
          expect(effects).toEqual([])
          return
        }
        expect(effects).toHaveLength(1)
        const effect = effects[0]
        if (effect?.kind !== 'send') throw new Error('send effect expected')
        expect(clientCommandSchema.safeParse(effect.command).success).toBe(true)
      }),
    )
  })
})
