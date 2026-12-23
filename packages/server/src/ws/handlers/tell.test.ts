import { describe, expect, it, vi } from 'vitest'
import type { Character } from 'shared'
import type { ActorContext } from '../actorContext.js'
import { DM } from '../../combat/constants.js'
import { TELL_MESSAGES } from '../../chat/chatMessages.js'
import { F_SET, PDINVI, PDMINV, PHIDDN, PINVIS, PSILNC } from '../../world/hexFlags.js'
import { normalizeHandlerEvents } from '../router.js'
import { ruleRejected, socialChatHarness } from '../socialChatDeps.testutil.js'
import { createReplyHandler, createTellHandler } from './tell.js'

/**
 * 이야기·대답 핸들러(스펙 §3.5, §1.1.1 이야기 1~9·대답 1~7) — 판정 순서별 원문(대상 없음 → 투명 → noTells → 거부
 * 목록 → 빈 본문 → 침묵), DM 발신자 예외, link-dead 후보 제외(OQ2), 대상 쪽 가림(OQ4), `replyTo` 기록과 대답 경로,
 * 대답의 PDMINV 미검사를 고정한다.
 */

const SENDER = 'char-sender'
const TARGET = 'char-target'
const ACTOR: ActorContext = { accountId: 'acct-sender', characterId: SENDER }
const EMPTY = '0000000000000000'
const flag = (...bits: number[]) => bits.reduce((hex, bit) => F_SET(hex, bit), EMPTY)

interface Options {
  readonly sender?: Partial<Character>
  readonly target?: Partial<Character>
  readonly flags?: Readonly<Record<string, string>>
  readonly offline?: readonly string[]
}

function harness(opts: Options = {}) {
  const h = socialChatHarness({
    characters: [
      { _id: SENDER, name: '철수', class: 4, ...opts.sender },
      { _id: TARGET, name: '영희', class: 4, ...opts.target },
    ],
    flags: opts.flags,
    offline: opts.offline,
  })
  const tell = createTellHandler(h.deps)
  const reply = createReplyHandler(h.deps)
  const runTell = (target: string, text = '안녕', id = 't1') =>
    normalizeHandlerEvents(tell({ type: 'chat:tell', target, text, id }, ACTOR))
  const runReply = (text = '고마워', id = 'r1') =>
    normalizeHandlerEvents(reply({ type: 'chat:reply', text, id }, ACTOR))
  const ignoreBy = (id: string, names: string[]) =>
    h.deps.chatSessions.update(h.connectionOf(id), { ignored: names })
  const setReplyTo = (name: string | null) =>
    h.deps.chatSessions.update(h.connectionOf(SENDER), { replyTo: name })
  return { ...h, runTell, runReply, ignoreBy, setReplyTo }
}

describe('createTellHandler — 판정 순서별 원문', () => {
  it('대상이 없으면 "누구에게 말을 전하시려구요?"', () => {
    const h = harness()
    expect(h.runTell('민수')).toEqual(ruleRejected('누구에게 말을 전하시려구요?', 't1'))
    expect(TELL_MESSAGES.noTarget).toBe('누구에게 말을 전하시려구요?')
  })

  it('공백뿐인 target도 "누구에게…"다', () => {
    expect(harness().runTell('  ')).toEqual(ruleRejected(TELL_MESSAGES.noTarget, 't1'))
  })

  it('투명 대상(class < DM, 발신자 PDINVI 없음)은 noTells보다 먼저 "누구에게…"', () => {
    const h = harness({ target: { noTells: true }, flags: { [TARGET]: flag(PINVIS) } })
    expect(h.runTell('영희')).toEqual(ruleRejected(TELL_MESSAGES.noTarget, 't1'))
    expect(h.sent).toEqual([])
  })

  it('발신자가 PDINVI면 투명 대상에게 전한다', () => {
    const h = harness({ flags: { [TARGET]: flag(PINVIS), [SENDER]: flag(PDINVI) } })
    expect(h.runTell('영희')).toEqual([{ type: 'chat:tellSent', targetName: '영희', text: '안녕' }])
  })

  it('대상 noTells(class < DM)는 거부 목록보다 먼저 "<대상>님은 이야기 듣기 거부 상태입니다."', () => {
    const h = harness({ target: { noTells: true } })
    h.ignoreBy(TARGET, ['철수'])
    expect(h.runTell('영희')).toEqual(ruleRejected('영희님은 이야기 듣기 거부 상태입니다.', 't1'))
  })

  it('대상의 거부 목록에 발신자가 있으면 빈 본문보다 먼저 "<대상>님은 이야기 거부중입니다."(D17)', () => {
    const h = harness({ flags: { [SENDER]: flag(PSILNC) } })
    h.ignoreBy(TARGET, ['철수'])
    expect(h.runTell('영희', '   ')).toEqual(ruleRejected('영희님은 이야기 거부중입니다.', 't1'))
  })

  it('빈 본문은 침묵보다 먼저 "무슨 말을 전하시려구요?"', () => {
    const h = harness({ flags: { [SENDER]: flag(PSILNC) } })
    expect(h.runTell('영희', ' \n ')).toEqual(ruleRejected('무슨 말을 전하시려구요?', 't1'))
  })

  it('침묵 발신자는 "당신은 말을 할 수 없습니다."', () => {
    const h = harness({ flags: { [SENDER]: flag(PSILNC) } })
    expect(h.runTell('영희')).toEqual(ruleRejected('당신은 말을 할 수 없습니다.', 't1'))
    expect(h.sent).toEqual([])
    expect(h.stateOf(TARGET).replyTo).toBeNull()
  })

  it('DM 발신자는 투명·noTells를 통과한다', () => {
    const h = harness({
      sender: { class: DM },
      target: { noTells: true },
      flags: { [TARGET]: flag(PINVIS) },
    })
    expect(h.runTell('영희')).toEqual([{ type: 'chat:tellSent', targetName: '영희', text: '안녕' }])
  })

  it('DM 발신자도 거부 목록은 통과하지 못한다', () => {
    const h = harness({ sender: { class: DM } })
    h.ignoreBy(TARGET, ['철수'])
    expect(h.runTell('영희')).toEqual(ruleRejected('영희님은 이야기 거부중입니다.', 't1'))
  })

  it('PDMINV 대상은 class < DM 발신자에게 "누구에게…"다', () => {
    const h = harness({ flags: { [TARGET]: flag(PDMINV) } })
    expect(h.runTell('영희')).toEqual(ruleRejected(TELL_MESSAGES.noTarget, 't1'))
  })

  it('link-dead 대상은 후보에서 빠져 "누구에게…"다(OQ2)', () => {
    const h = harness({ offline: [TARGET] })
    expect(h.runTell('영희')).toEqual(ruleRejected(TELL_MESSAGES.noTarget, 't1'))
  })

  it('라이브 미등록 발신자는 error{internal}이다', () => {
    const h = harness()
    h.liveRegistry.remove(SENDER)
    expect(h.runTell('영희')).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 't1' }),
    ])
  })
})

describe('createTellHandler — 전달', () => {
  it('대상에게 chat:told 1회, 발신자에게 chat:tellSent, 대상 연결의 replyTo = 발신자 이름', () => {
    const h = harness()
    expect(h.runTell('영', '  반가워  ')).toEqual([
      { type: 'chat:tellSent', targetName: '영희', text: '반가워' },
    ])
    expect(h.sent).toEqual([[TARGET, { type: 'chat:told', speakerName: '철수', text: '반가워' }]])
    expect(h.stateOf(TARGET).replyTo).toBe('철수')
    expect(h.stateOf(SENDER).replyTo).toBeNull()
  })

  it('자기 자신에게 이야기할 수 있다', () => {
    const h = harness()
    expect(h.runTell('철수')).toEqual([{ type: 'chat:tellSent', targetName: '철수', text: '안녕' }])
    expect(h.sent).toEqual([[SENDER, { type: 'chat:told', speakerName: '철수', text: '안녕' }]])
    expect(h.stateOf(SENDER).replyTo).toBe('철수')
  })

  it('투명 발신자이고 대상이 PDINVI 없으면 chat:told.speakerName은 null이다(OQ4)', () => {
    const h = harness({ flags: { [SENDER]: flag(PINVIS, PDINVI) } })
    h.runTell('영희')
    expect(h.sent).toEqual([[TARGET, { type: 'chat:told', speakerName: null, text: '안녕' }]])
  })

  it('대상이 PDINVI면 투명 발신자 이름이 보인다', () => {
    const h = harness({ flags: { [SENDER]: flag(PINVIS, PDINVI), [TARGET]: flag(PDINVI) } })
    h.runTell('영희')
    expect(h.sent).toEqual([[TARGET, { type: 'chat:told', speakerName: '철수', text: '안녕' }]])
  })

  it('은신을 풀지 않는다 — 은신 발신자도 전하고 문서를 건드리지 않는다', () => {
    const h = harness({ sender: { hidden: { until: 9999 } }, flags: { [SENDER]: flag(PHIDDN) } })
    h.runTell('영희')
    expect(h.sent).toHaveLength(1)
    expect(h.deps.liveRegistry.get(SENDER)?.character.hidden).toEqual({ until: 9999 })
    expect(h.deps.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('발신자 연결이 없어도 이야기는 전한다', () => {
    const h = harness({ offline: [SENDER] })
    expect(h.runTell('영희')).toEqual([{ type: 'chat:tellSent', targetName: '영희', text: '안녕' }])
  })
})

describe('createReplyHandler', () => {
  it('replyTo가 없으면 "누구에게…"다', () => {
    expect(harness().runReply()).toEqual(ruleRejected(TELL_MESSAGES.noTarget, 'r1'))
  })

  it('발신자 연결이 없으면 "누구에게…"다', () => {
    const h = harness()
    h.setReplyTo('영희')
    h.offline.add(SENDER)
    expect(h.runReply()).toEqual(ruleRejected(TELL_MESSAGES.noTarget, 'r1'))
  })

  it('replyTo 상대가 미접속이면 "누구에게…"다', () => {
    const h = harness({ offline: [TARGET] })
    h.setReplyTo('영희')
    expect(h.runReply()).toEqual(ruleRejected(TELL_MESSAGES.noTarget, 'r1'))
  })

  it('replyTo는 완전 일치로만 찾는다(find_who)', () => {
    const h = harness()
    h.setReplyTo('영')
    expect(h.runReply()).toEqual(ruleRejected(TELL_MESSAGES.noTarget, 'r1'))
  })

  it('투명 → noTells → 거부 목록 → 빈 본문 → 침묵 순서다', () => {
    const silenced = { [SENDER]: flag(PSILNC) }
    const invisible = harness({ target: { noTells: true }, flags: { [TARGET]: flag(PINVIS) } })
    invisible.setReplyTo('영희')
    expect(invisible.runReply()).toEqual(ruleRejected(TELL_MESSAGES.noTarget, 'r1'))

    const refusing = harness({ target: { noTells: true } })
    refusing.setReplyTo('영희')
    refusing.ignoreBy(TARGET, ['철수'])
    expect(refusing.runReply()).toEqual(ruleRejected('영희님은 이야기 듣기 거부 상태입니다.', 'r1'))

    const ignoring = harness({ flags: silenced })
    ignoring.setReplyTo('영희')
    ignoring.ignoreBy(TARGET, ['철수'])
    expect(ignoring.runReply('  ')).toEqual(ruleRejected('영희님은 이야기 거부중입니다.', 'r1'))

    const empty = harness({ flags: silenced })
    empty.setReplyTo('영희')
    expect(empty.runReply('  ')).toEqual(ruleRejected('무슨 말을 전하시려구요?', 'r1'))

    const mute = harness({ flags: silenced })
    mute.setReplyTo('영희')
    expect(mute.runReply()).toEqual(ruleRejected('당신은 말을 할 수 없습니다.', 'r1'))
  })

  it('PDMINV 대상에게도 대답이 간다(PDMINV 미검사)', () => {
    const h = harness({ flags: { [TARGET]: flag(PDMINV) } })
    h.setReplyTo('영희')
    expect(h.runReply()).toEqual([{ type: 'chat:tellSent', targetName: '영희', text: '고마워' }])
  })

  it('통과하면 대상에게 chat:told, 대상의 replyTo = 대답한 사람이다', () => {
    const h = harness()
    h.setReplyTo('영희')
    expect(h.runReply()).toEqual([{ type: 'chat:tellSent', targetName: '영희', text: '고마워' }])
    expect(h.sent).toEqual([[TARGET, { type: 'chat:told', speakerName: '철수', text: '고마워' }]])
    expect(h.stateOf(TARGET).replyTo).toBe('철수')
  })

  it('이야기를 받은 쪽이 대답하면 원래 발신자에게 간다', () => {
    const h = harness()
    const tellFromTarget = createTellHandler(h.deps)
    tellFromTarget(
      { type: 'chat:tell', target: '철수', text: '안녕' },
      { accountId: 'acct-target', characterId: TARGET },
    )
    expect(h.stateOf(SENDER).replyTo).toBe('영희')
    expect(h.runReply()).toEqual([{ type: 'chat:tellSent', targetName: '영희', text: '고마워' }])
  })
})

describe('이야기 — 상태를 읽는 후보', () => {
  const PREFIX = 'char-prefix'
  const OTHER = 'char-other'

  /** 발신자, 이름이 안 맞는 접속자, 접두만 맞는 접속자, 완전히 맞는 대상 순서로 등록하고 상태 조회를 센다. */
  function countReads(senderClass: number) {
    const h = socialChatHarness({
      characters: [
        { _id: SENDER, name: '철수', class: senderClass },
        { _id: OTHER, name: '민수', class: 4 },
        { _id: PREFIX, name: '영희야', class: 4 },
        { _id: TARGET, name: '영희', class: 4 },
      ],
    })
    const resolveActorFlags = vi.fn(h.deps.resolveActorFlags)
    const tell = createTellHandler({ ...h.deps, resolveActorFlags })
    const result = normalizeHandlerEvents(
      tell({ type: 'chat:tell', target: '영희', text: '안녕', id: 't1' }, ACTOR),
    )
    expect(result).toEqual([{ type: 'chat:tellSent', targetName: '영희', text: '안녕' }])
    return (id: string) => resolveActorFlags.mock.calls.filter(([read]) => read === id).length
  }

  it('이름이 맞지 않는 접속자의 상태는 읽지 않는다', () => {
    const readsOf = countReads(4)
    expect(readsOf(OTHER)).toBe(0)
    expect(readsOf(PREFIX)).toBe(1)
    // 대상 찾기에서 한 번, 전달 판정에서 한 번이다.
    expect(readsOf(TARGET)).toBe(2)
  })

  it('DM 발신자의 대상 찾기는 후보의 상태를 읽지 않는다', () => {
    const readsOf = countReads(DM)
    expect(readsOf(OTHER)).toBe(0)
    expect(readsOf(PREFIX)).toBe(0)
    // 고른 대상은 전달 판정에서만 한 번 읽는다.
    expect(readsOf(TARGET)).toBe(1)
  })
})

describe.each(['이야기', '대답'] as const)('%s — 송신 격리', (kind) => {
  const BODY = '비밀본문'

  function run(h: ReturnType<typeof harness>) {
    h.setReplyTo('영희')
    h.deps.chatSessions.update(h.connectionOf(TARGET), { replyTo: '민수' })
    return kind === '이야기' ? h.runTell('영희', BODY) : h.runReply(BODY)
  }

  function failingSend() {
    const h = harness()
    const failure = new Error('socket closed')
    vi.mocked(h.deps.sendToCharacter).mockImplementation(() => {
      throw failure
    })
    return { h, failure }
  }

  it('송신이 던져도 chat:tellSent를 돌려주고 상대의 replyTo는 그대로다', () => {
    const { h } = failingSend()
    expect(run(h)).toEqual([{ type: 'chat:tellSent', targetName: '영희', text: BODY }])
    expect(h.deps.sendToCharacter).toHaveBeenCalledTimes(1)
    expect(h.stateOf(TARGET).replyTo).toBe('민수')
  })

  it('송신 실패 로그는 한 번이고 두 캐릭터 id만 싣는다', () => {
    const { h, failure } = failingSend()
    run(h)
    const { calls } = vi.mocked(h.deps.logger.error).mock
    expect(calls).toHaveLength(1)
    expect(calls[0]?.[0]).toEqual({ err: failure, senderId: SENDER, targetId: TARGET })
    const logged = JSON.stringify(calls[0])
    for (const secret of ['철수', '영희', '민수', BODY]) expect(logged).not.toContain(secret)
  })

  it('판정에서 난 예외는 그대로 던지고 로그를 남기지 않는다', () => {
    // DM 발신자는 대상 찾기에서 상태를 읽지 않으므로 예외는 전달 판정에서 난다.
    const h = harness({ sender: { class: DM } })
    vi.spyOn(h.deps, 'resolveActorFlags').mockImplementation((id) => {
      if (id === TARGET) throw new Error('flags broken')
      return ''
    })
    expect(() => run(h)).toThrow('flags broken')
    expect(h.deps.logger.error).not.toHaveBeenCalled()
    expect(h.sent).toEqual([])
  })
})
