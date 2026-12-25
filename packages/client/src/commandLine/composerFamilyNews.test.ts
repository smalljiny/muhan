// composer 패거리 갈래의 공지 쓰기 단계(family-talk-news 스펙 §3.6·D9). 원본은 post.c newsedit(:353-393)이다.
// 기대 문자열은 구현이 쓰는 FAMILY_TEXT 대신 리터럴로 적는다.
import { clientCommandSchema, type ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { composerHint, composerPrompt, feedLine, startComposer } from './composer.js'
import type { ComposerEffect, ComposerState } from './composerState.js'

const IDLE: ComposerState = { kind: 'idle' }
const NEWS_START: ServerEvent = { type: 'family:composing', step: 'news' }

const startNews = (state: ComposerState = IDLE): ComposerState => startComposer(state, NEWS_START)
const newsWith = (lines: readonly string[]): ComposerState => ({
  kind: 'family',
  step: 'news',
  lines,
})
const write = (lines: string[]): ComposerEffect => ({
  kind: 'send',
  command: { type: 'family:newsWrite', lines },
})

/** 줄을 차례로 넣는다. 모으는 동안에는 effect가 없어야 한다. */
function collect(lines: readonly string[]): ComposerState {
  return lines.reduce<ComposerState>((state, line) => {
    const step = feedLine(state, line)
    expect(step.effects).toEqual([])
    expect(step.consumed).toBe(true)
    return step.state
  }, startNews())
}

describe('composer 공지 쓰기 — 시작과 표시', () => {
  it('줄 없이 시작하고 원문 자리표시와 줄 수를 보인다 (post.c:316)', () => {
    const state = startNews()
    expect(state).toEqual(newsWith([]))
    expect(composerPrompt(state)).toBe('->')
    expect(composerHint(state)).toBe('패거리 공지를 쓰는 중 (0/40줄)')
  })

  it('줄을 모으면 힌트의 줄 수가 는다', () => {
    const state = collect(['하나', '둘'])
    expect(composerPrompt(state)).toBe('->')
    expect(composerHint(state)).toBe('패거리 공지를 쓰는 중 (2/40줄)')
  })
})

describe('composer 공지 쓰기 — 줄 모으기', () => {
  it.each([
    ['빈 줄', '', ''],
    ['앞뒤 공백', '  가운데  ', '  가운데  '],
    ['금지 문자 제거', '가\u202e나\t다', '가나다'],
    ['79바이트는 그대로', `${'가'.repeat(39)}a`, `${'가'.repeat(39)}a`],
    ['80바이트는 글자 경계에서 자름', '가'.repeat(40), '가'.repeat(39)],
  ])('%s (post.c:380)', (_name, line, expected) => {
    expect(collect([line])).toEqual(newsWith([expected]))
  })

  it('40줄이 찬 뒤의 줄은 버리고 안내한다 (D6)', () => {
    const full = collect(Array.from({ length: 40 }, (_, i) => `${i + 1}`))
    expect(composerHint(full)).toBe('패거리 공지를 쓰는 중 (40/40줄)')
    expect(feedLine(full, '넘침')).toEqual({
      state: full,
      effects: [{ kind: 'notice', message: '공지가 너무 깁니다. 줄 처음에 [.]을 치면 남깁니다.' }],
      consumed: true,
    })
  })

  it('가득 찬 뒤에도 마침 줄은 40줄을 보낸다', () => {
    const lines = Array.from({ length: 40 }, () => '가')
    expect(feedLine(collect(lines), '.').effects).toEqual([write(lines)])
  })
})

describe('composer 공지 쓰기 — 마침', () => {
  it.each(['.', '.끝'])('%j이면 모은 줄을 한 번에 보내고 끝난다 (post.c:362-366)', (line) => {
    const lines = ['모여라', '', '  끝']
    const step = feedLine(collect(lines), line)
    expect(step).toEqual({ state: IDLE, effects: [write(lines)], consumed: true })
  })

  it('줄이 없어도 보낸다', () => {
    expect(feedLine(startNews(), '.')).toEqual({
      state: IDLE,
      effects: [write([])],
      consumed: true,
    })
  })

  it('첫 글자가 아닌 점은 본문이다', () => {
    expect(collect([' .', '끝.'])).toEqual(newsWith([' .', '끝.']))
  })

  it('정규화한 줄은 명령 스키마를 통과한다', () => {
    const [effect] = feedLine(collect(['가\u202e나', '가'.repeat(60), '']), '.').effects
    if (effect?.kind !== 'send') throw new Error('명령을 보내야 한다')
    expect(clientCommandSchema.safeParse(effect.command).success).toBe(true)
  })
})

describe('composer 공지 쓰기 — 다른 단계와 섞이지 않음', () => {
  it('`예`는 본문 한 줄이고 family:leave를 보내지 않는다', () => {
    const step = feedLine(startNews(), '예')
    expect(step).toEqual({ state: newsWith(['예']), effects: [], consumed: true })
    expect(feedLine(step.state, '.').effects).toEqual([write(['예'])])
  })

  it.each<{ event: ServerEvent; expected: ComposerState }>([
    { event: NEWS_START, expected: newsWith([]) },
    {
      event: { type: 'family:composing', step: 'leave' },
      expected: { kind: 'family', step: 'leaveConfirm' },
    },
    {
      event: { type: 'mail:composing', recipient: '영희' },
      expected: { kind: 'mail', recipient: '영희' },
    },
  ])('$event.type 시작 이벤트가 쓰던 공지를 덮는다 %#', ({ event, expected }) => {
    expect(startComposer(collect(['쓰던 줄']), event)).toEqual(expected)
  })

  it('공지 시작이 탈퇴 확인을 덮으면 `예`가 탈퇴로 가지 않는다', () => {
    const leave = startComposer(IDLE, { type: 'family:composing', step: 'leave' })
    expect(feedLine(startNews(leave), '예').effects).toEqual([])
  })
})
