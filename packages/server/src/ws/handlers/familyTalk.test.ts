import { describe, expect, it } from 'vitest'
import { FAMILY_TEXT, type Character, type ServerEvent } from 'shared'
import { BANK_LANE_MAX_QUEUED, BankLaneFullError } from '../../bank/bankLane.js'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import {
  BLINDED,
  failFirstSend,
  membershipOf,
  SELF_NAME,
  setupFamily,
  type FamilySetupOptions,
} from './family.testutil.js'
import { INVISIBLE, NOW, SELF, type Person } from './follow.testutil.js'
import { ruleError } from './mail.testutil.js'

/** family:say 핸들러 — 패거리말 W1~W4(command11.c:729-771), family-talk-news 스펙 §3.2·D2·D3. */

const IN_FAMILY = { family: { id: 1 } }
const SILENCED: Partial<Character> = { statusEffects: { silence: { until: NOW + 100 } } }
const A: Person = { _id: 'a', name: '검객', ...IN_FAMILY }
const B: Person = { _id: 'b', name: '도사', ...IN_FAMILY }

const said = (text = '안녕'): ServerEvent => ({
  type: 'family:said',
  speakerCharacterId: SELF,
  speakerName: SELF_NAME,
  text,
})

/** 말을 한 번 하고 동기 반환을 `reply`에 담는다. 기다리지 않으므로 `sent`도 동기로 보낸 것뿐이다. */
function say(options: FamilySetupOptions, text = '안녕') {
  const h = setupFamily({ families: [makeFamily()], ...options })
  return { ...h, reply: h.run({ type: 'family:say', id: 'm1', text }) }
}

describe('family:say — 거부', () => {
  it.each<{ name: string; options: FamilySetupOptions; text?: string; message: string }>([
    {
      name: 'W1 무소속은 침묵·빈 말보다 먼저 거부한다 // command11.c:743',
      options: { self: SILENCED, others: [A] },
      text: '',
      message: FAMILY_TEXT.sayNotMember,
    },
    {
      name: 'W1 신청자는 패거리원이 아니다 // command11.c:743',
      options: { others: [A], memberships: [membershipOf(SELF, 'applicant')] },
      message: FAMILY_TEXT.sayNotMember,
    },
    {
      name: 'W2 침묵한 패거리원은 빈 말보다 먼저 거부한다 // command11.c:747',
      options: { self: { ...IN_FAMILY, ...SILENCED }, others: [A] },
      text: '',
      message: FAMILY_TEXT.saySilenced,
    },
    {
      name: 'W3 정규화하면 비는 본문 // command11.c:752',
      options: { self: IN_FAMILY, others: [A] },
      text: ' \n\u200B ',
      message: FAMILY_TEXT.sayEmpty,
    },
  ])('$name', ({ options, text, message }) => {
    const h = say(options, text)

    expect(h.reply).toEqual(ruleError(message))
    expect(h.sent).toEqual([])
    expect(h.calls).toEqual([])
  })

  it('라이브가 없으면 id를 돌려주는 internal이다', () => {
    const h = say({ self: null, others: [A] })

    expect(h.reply).toMatchObject({ type: 'error', code: 'internal', correlationId: 'm1' })
    expect(h.sent).toEqual([])
  })
})

describe('family:say — 전달(W4 command11.c:760-767)', () => {
  it('같은 패거리원만 받고 화자는 응답으로 한 번만 받는다', () => {
    const h = say({
      self: IN_FAMILY,
      others: [
        A,
        { _id: 'applicant', name: '신청자' },
        { _id: 'enemy', name: '사악', family: { id: 2 } },
        { _id: 'none', name: '무소속' },
        B,
      ],
      memberships: [membershipOf('applicant', 'applicant')],
    })

    expect(h.sent).toEqual([
      { to: 'a', event: said() },
      { to: 'b', event: said() },
    ])
    expect(h.reply).toEqual([said()])
  })

  it('이야기 듣기를 거부했거나 실명이거나 다른 방에 있어도 받는다', () => {
    const others = [
      { ...A, noTells: true },
      { ...B, ...BLINDED, currentRoom: 999 },
    ]

    expect(say({ self: IN_FAMILY, others }).sent.map(({ to }) => to)).toEqual(['a', 'b'])
  })

  it('투명한 화자의 이름을 가리지 않는다', () => {
    const h = say({ self: { ...IN_FAMILY, ...INVISIBLE }, others: [A] })

    expect(h.eventsTo('a')).toEqual([said()])
    expect(h.reply).toEqual([said()])
  })

  it('혼자 있어도 자기 말을 응답으로 받는다', () => {
    const h = say({ self: IN_FAMILY })

    expect(h.sent).toEqual([])
    expect(h.reply).toEqual([said()])
  })

  it('정규화한 본문을 모두에게 보낸다', () => {
    const h = say({ self: IN_FAMILY, others: [A] }, ' 안\r\n녕\u202E하세요 ')

    expect(h.eventsTo('a')).toEqual([said('안 녕하세요')])
    expect(h.reply).toEqual([said('안 녕하세요')])
  })

  it('한 명의 송신이 던져도 기록하고 다음 사람에게 보낸다', () => {
    const h = setupFamily({ self: IN_FAMILY, others: [A, B] })
    failFirstSend(h)

    expect(h.run({ type: 'family:say', text: '안녕' })).toEqual([said()])
    expect(h.sent).toEqual([{ to: 'b', event: said() }])
    expect(h.logError).toHaveBeenCalledTimes(1)
    expect(h.logError.mock.calls[0]?.[0]).toMatchObject({ characterId: 'a' })
  })
})

describe('family:say — 저장소와 레인을 쓰지 않는다(D3)', () => {
  it('저장소를 부르지 않는다', () => {
    const h = say({ self: IN_FAMILY, others: [A], memberships: [membershipOf(SELF)] })

    expect(h.eventsTo('a')).toEqual([said()])
    expect(h.calls).toEqual([])
  })

  it('패거리 레인이 가득 차도 바로 전한다', () => {
    const h = setupFamily({ self: IN_FAMILY, others: [A] })
    const never = () => new Promise<void>(() => {})
    for (let i = 0; i <= BANK_LANE_MAX_QUEUED; i += 1) h.deps.lane.submit('1', never)
    expect(() => h.deps.lane.submit('1', never)).toThrow(BankLaneFullError)

    expect(h.run({ type: 'family:say', text: '안녕' })).toEqual([said()])
    expect(h.eventsTo('a')).toEqual([said()])
  })
})
