import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema } from 'shared'
import { loadHelpCorpus } from '../../help/helpCorpus.js'
import { HELP_MESSAGES } from '../../help/helpLookup.js'
import { actor, ruleError, setupInfo } from './infoCommand.testutil.js'
import { runHelp, runWelcome } from './infoHelp.js'

/**
 * info:query 도움말(help, command4.c:118-203)·환영(welcome, command4.c:212-225) — help-welcome-commands
 * 스펙 §3.3·§3.4.
 *
 * 성공은 본인에게 `info:result{action, lines}` 1건(상관 키 없음), 거부는 `error{rule_rejected, 원문}`이 명령
 * `id`를 반향한다. 라이브 해석 실패와 자원 로드 실패는 `error{internal}`이다. 상태를 바꾸지 않는다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const corpus = loadHelpCorpus()

describe('도움말 help — 결과', () => {
  it('빈 주제는 목차 줄 배열 1건이고 상관 키가 없다', () => {
    const h = setupInfo()

    expect(h.run({ action: 'help', topic: '', handler: null })).toEqual([
      { type: 'info:result', action: 'help', lines: corpus.index },
    ])
  })

  it('명령 handler는 그 명령 문서다(말 → help.4)', () => {
    const h = setupInfo()

    expect(h.run({ action: 'help', topic: '말', handler: 'say' })).toEqual([
      { type: 'info:result', action: 'help', lines: corpus.commands['4'] },
    ])
  })
})

describe('도움말 help — 거부', () => {
  it('없는 주제는 원문 거부이고 명령 id를 반향한다', () => {
    const h = setupInfo()

    expect(h.run({ action: 'help', topic: '없는주제', handler: null })).toEqual([
      ruleError(HELP_MESSAGES.noTopic),
    ])
    expect(HELP_MESSAGES.noTopic).toBe('그 명령어에 대한 도움말은 없습니다.')
  })

  it('id h1을 실은 거부는 correlationId h1이다', () => {
    const result = runHelp(setupInfo().infoDeps, {
      type: 'info:query',
      action: 'help',
      topic: '없는주제',
      handler: null,
      id: 'h1',
    })

    expect(result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '그 명령어에 대한 도움말은 없습니다.',
      correlationId: 'h1',
    })
  })

  it('문서 없는 handler(ready, cmdno 13)는 "화일을 읽을 수 없습니다."다', () => {
    const h = setupInfo()

    expect(h.run({ action: 'help', topic: '준비', handler: 'ready' })).toEqual([
      ruleError('화일을 읽을 수 없습니다.'),
    ])
  })

  it('라이브 상태를 해석하지 못하면 error{internal}이다', () => {
    const h = setupInfo({ roomless: true })

    const [event] = h.run({ action: 'help', topic: '', handler: null })
    expect(event).toMatchObject({ type: 'error', code: 'internal', correlationId: 'q1' })
  })
})

describe('환영 welcome', () => {
  it('환영 문서 121줄 1건이고 상관 키가 없다', () => {
    const h = setupInfo()

    const events = h.run({ action: 'welcome' })
    expect(events).toEqual([{ type: 'info:result', action: 'welcome', lines: corpus.welcome }])
    expect(corpus.welcome).toHaveLength(121)
  })

  it('라이브 상태를 해석하지 못하면 error{internal}이다', () => {
    const h = setupInfo({ roomless: true })

    const [event] = h.run({ action: 'welcome' })
    expect(event).toMatchObject({ type: 'error', code: 'internal', correlationId: 'q1' })
  })
})

describe('자원 로드 실패', () => {
  const failing = (): never => {
    throw new Error('자원 없음')
  }

  it('help 로더가 throw하면 error{internal, correlationId: id}이고 로그 1건이다', () => {
    const h = setupInfo()
    const command = {
      type: 'info:query',
      action: 'help',
      topic: '',
      handler: null,
      id: 'h2',
    } as const

    const result = runHelp(h.infoDeps, command, failing)

    expect(result).toMatchObject({ type: 'error', code: 'internal', correlationId: 'h2' })
    expect(serverEventSchema.safeParse(result).success).toBe(true)
    expect(h.infoDeps.logger.error).toHaveBeenCalledTimes(1)
  })

  it('welcome 로더가 throw하면 error{internal, correlationId: id}이고 로그 1건이다', () => {
    const h = setupInfo()
    const command = { type: 'info:query', action: 'welcome', id: 'w1' } as const

    const result = runWelcome(h.infoDeps, command, failing)

    expect(result).toMatchObject({ type: 'error', code: 'internal', correlationId: 'w1' })
    expect(serverEventSchema.safeParse(result).success).toBe(true)
    expect(h.infoDeps.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('상태 불변', () => {
  it('help·welcome 전후 라이브 캐릭터가 같은 값이고 마킹·송신이 없다', () => {
    const h = setupInfo()
    const live = h.liveRegistry.get(actor.characterId)
    if (live === undefined) throw new Error('행위자 라이브 엔트리가 없다')
    const before = structuredClone(live.character)

    h.run({ action: 'help', topic: '', handler: null })
    h.run({ action: 'help', topic: '없는주제', handler: null })
    h.run({ action: 'welcome' })

    expect(live.character).toEqual(before)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })
})
