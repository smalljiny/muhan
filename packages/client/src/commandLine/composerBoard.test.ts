// composer 게시글 초안 테스트(room-bulletin-boards 스펙 §3.6·D10, web-client-compose-box 스펙 §3.1·§3.3·§3.5).
// 기대 문자열은 리터럴로 적는다 — 구현 상수(BOARD_TEXT)를 import해 기대값을 만들지 않는다.
import fc from 'fast-check'
import { clientCommandSchema, legacyByteWidth, type ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { draftLines, draftProblem, type Draft } from './composeDraft.js'
import {
  cancelDraft,
  composerHint,
  composerPrompt,
  feedLine,
  sendDraft,
  startComposer,
} from './composer.js'
import type { ComposerState } from './composerState.js'

const IDLE: ComposerState = { kind: 'idle' }
const BOARD: ComposerState = { kind: 'board' }
const MAIL: ComposerState = { kind: 'mail', recipient: '철수' }

function boardDraft(title: string, ...lines: string[]): Draft {
  return { kind: 'board', title, lines }
}

describe('composer 게시글 시작', () => {
  it.each<{ name: string; from: ComposerState; event: ServerEvent; to: ComposerState }>([
    {
      name: 'idle + board:composing → 게시글 초안',
      from: IDLE,
      event: { type: 'board:composing' },
      to: BOARD,
    },
    { name: 'idle + board:posted → 그대로', from: IDLE, event: { type: 'board:posted' }, to: IDLE },
    {
      name: 'board + mail:composing → 편지가 덮는다',
      from: BOARD,
      event: { type: 'mail:composing', recipient: '철수' },
      to: MAIL,
    },
    {
      name: 'board + family:composing → 한 줄 대화가 덮는다',
      from: BOARD,
      event: { type: 'family:composing', step: 'leave' },
      to: { kind: 'family', step: 'leaveConfirm' },
    },
    {
      name: 'mail + board:composing → 게시글이 덮는다',
      from: MAIL,
      event: { type: 'board:composing' },
      to: BOARD,
    },
    {
      name: 'board + board:posted → 시작 이벤트가 아니면 그대로',
      from: BOARD,
      event: { type: 'board:posted' },
      to: BOARD,
    },
  ])('$name', ({ from, event, to }) => {
    expect(startComposer(from, event)).toEqual(to)
  })

  it('쓰던 중에 다시 허락이 오면 쓰던 초안 그대로다', () => {
    const first = startComposer(IDLE, { type: 'board:composing' })
    expect(startComposer(first, { type: 'board:composing' })).toBe(first)
  })
})

describe('composer 게시글 초안', () => {
  it.each(['공지', '.', '!!', ''])('한 줄 입력은 받지 않는다: %j', (line) => {
    expect(feedLine(BOARD, line)).toEqual({ state: BOARD, effects: [], consumed: false })
  })

  it('자리표시와 힌트가 없다', () => {
    expect(composerPrompt(BOARD)).toBe('')
    expect(composerHint(BOARD)).toBe('')
  })

  it('올리면 금지 문자를 지운 제목과 줄을 board:post 하나로 내고 idle이 된다', () => {
    expect(sendDraft(BOARD, boardDraft(' 공\u0007지 ', '안녕', '', '둘째'))).toEqual({
      state: IDLE,
      effects: [
        {
          kind: 'send',
          command: { type: 'board:post', title: ' 공지 ', lines: ['안녕', '', '둘째'] },
        },
      ],
      consumed: true,
    })
  })

  it.each<[string, Draft]>([
    ['빈 제목', boardDraft(' ', '안녕')],
    ['긴 제목', boardDraft('가'.repeat(21), '안녕')],
    ['빈 글', boardDraft('공지')],
    ['100줄을 넘은 글', boardDraft('공지', ...Array.from({ length: 101 }, () => '줄'))],
    ['종류가 다른 글', { kind: 'mail', lines: ['안녕'] }],
  ])('보낼 수 없으면 그대로 둔다: %s', (_name, draft) => {
    const step = sendDraft(BOARD, draft)
    expect(step.state).toBe(BOARD)
    expect(step.effects).toEqual([])
  })

  it('그만두면 보내지 않고 로그에 남길 말만 낸다', () => {
    expect(cancelDraft(BOARD)).toEqual({
      state: IDLE,
      // board.c:258·281
      effects: [{ kind: 'log', message: '게시물 작성을 취소합니다.' }],
      consumed: true,
    })
  })

  it('임의의 제목과 글은 보낼 수 없거나, 스키마와 상한을 지키는 명령 하나가 된다', () => {
    const lineArb = fc.oneof(
      fc.string({ unit: 'grapheme', maxLength: 150 }),
      fc.constantFrom('', ' ', '가'.repeat(130), '\u0007\u200B\u200D', '!!', '.'),
    )
    const titleArb = fc.string({ unit: 'grapheme', maxLength: 30 })
    fc.assert(
      fc.property(titleArb, fc.array(lineArb, { maxLength: 105 }), (title, texts) => {
        const lines = draftLines('board', texts.join('\n'))
        const draft: Draft = { kind: 'board', title, lines }
        const [effect] = sendDraft(BOARD, draft).effects
        if (draftProblem(draft) !== null) {
          expect(effect).toBeUndefined()
          return
        }
        if (effect?.kind !== 'send' || effect.command.type !== 'board:post') {
          throw new Error('board:post expected')
        }
        expect(clientCommandSchema.safeParse(effect.command).success).toBe(true)
        expect(legacyByteWidth(effect.command.title)).toBeLessThanOrEqual(40)
        expect(effect.command.lines.length).toBeLessThanOrEqual(100)
      }),
    )
  })
})
