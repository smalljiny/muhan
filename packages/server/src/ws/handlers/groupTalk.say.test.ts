import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { CHAT_TEXT_MAX, GROUP_TEXT, type Character, type ServerEvent } from 'shared'
import { CARETAKER } from '../../combat/constants.js'
import { makeErrorEvent } from '../serverEvent.js'
import {
  AWAY,
  DETECTS,
  FOLLOWING,
  INVISIBLE,
  LEADING,
  NOW,
  rejected,
  SELF,
  setupFollow,
  type FollowSetupOptions,
  type Person,
  type Sent,
} from './follow.testutil.js'
import { createGroupSayHandler } from './groupTalk.js'

/** group:say 핸들러 — 스펙 §3.5 say와 §1.1.5 G1~G6(원본 command10.c:244-318), D9·D10. */

const A: Person = { _id: 'a', name: '검객' }
const B: Person = { _id: 'b', name: '도사' }
const C: Person = { _id: 'c', name: '자객' }
const REFUSES = { noTells: true }
const DM_INVISIBLE = { dmInvisible: true }
const SILENCED: Partial<Character> = { statusEffects: { silence: { until: NOW + 100 } } }

function run(options: FollowSetupOptions, text = '안녕') {
  const h = setupFollow(options)
  const events = h.fire(createGroupSayHandler, { type: 'group:say', text, id: 'g1' })
  return { ...h, events }
}

const said = (text = '안녕'): ServerEvent => ({
  type: 'group:said',
  speakerCharacterId: SELF,
  speakerName: '무한도사',
  text,
})
const MASKED: ServerEvent = {
  type: 'group:said',
  speakerCharacterId: null,
  speakerName: null,
  text: '안녕',
}
const saidTo = (to: string, event = said()): Sent => ({ to, event })
const refusing = (name: string, leader: boolean): ServerEvent => ({
  type: 'group:notice',
  notice: { kind: 'refusing', name, leader },
})

describe('createGroupSayHandler — 거부 순서', () => {
  it.each<{ name: string; options: FollowSetupOptions; text?: string; message: string }>([
    {
      name: 'G1 그룹 없음이 빈 본문·침묵보다 먼저다 // command10.c:266',
      options: { self: SILENCED, others: [A] },
      text: '',
      message: GROUP_TEXT.gtalkNone,
    },
    {
      name: 'G2 빈 본문이 침묵보다 먼저다 // command10.c:273',
      options: { self: SILENCED, others: [A], follows: [['a', SELF]] },
      text: '',
      message: GROUP_TEXT.gtalkEmpty,
    },
    {
      name: 'G2 정규화하면 비는 본문 // command10.c:273',
      options: { others: [A], follows: [['a', SELF]] },
      text: ' \n\u200B\u200D ',
      message: GROUP_TEXT.gtalkEmpty,
    },
    {
      name: 'G3 침묵이 PDMINV 그룹원뿐인 그룹보다 먼저다 // command10.c:277',
      options: { self: SILENCED, others: [{ ...A, ...DM_INVISIBLE }], follows: [['a', SELF]] },
      message: GROUP_TEXT.gtalkSilenced,
    },
    {
      name: 'G5 PDMINV 그룹원뿐이면 전달 전에 거부한다 // command10.c:297',
      options: { others: [{ ...A, ...DM_INVISIBLE }], follows: [['a', SELF]] },
      message: GROUP_TEXT.gtalkNone,
    },
  ])('$name', ({ options, text, message }) => {
    const h = run(options, text)

    expect(h.events).toEqual(rejected(message))
    expect(h.sent).toEqual([])
  })
})

describe('createGroupSayHandler — 전달', () => {
  it('G4 대장의 말은 최근 순 그룹원에게 가고 본인은 응답으로 받는다 // command10.c:284-296', () => {
    const h = run({ others: [A, B, C], follows: LEADING })

    expect(h.sent).toEqual([saidTo('b'), saidTo('a')])
    expect(h.events).toEqual([said()])
  })

  it('G6 따르는 사람의 말은 다른 그룹원, 그다음 대장에게 간다 // command10.c:303-310', () => {
    const h = run({ others: [A, B, C], follows: FOLLOWING })

    expect(h.sent).toEqual([saidTo('b'), saidTo('a')])
    expect(h.events).toEqual([said()])
  })

  it('다른 방에 있어도 받는다', () => {
    const h = run({ others: [{ ...A, currentRoom: AWAY }], follows: [['a', SELF]] })

    expect(h.sent).toEqual([saidTo('a')])
  })

  it('PDMINV 그룹원도 다른 그룹원이 있으면 받는다 // command10.c:285-293', () => {
    const h = run({ others: [{ ...A, ...REFUSES, ...DM_INVISIBLE }, B], follows: LEADING })

    expect(h.sent).toEqual([saidTo('b'), saidTo('a')])
    expect(h.events).toEqual([said()])
  })

  it('투명한 화자는 수신자마다 따로 가리고 본인에게는 가리지 않는다', () => {
    const h = run({ self: INVISIBLE, others: [A, { ...B, ...DETECTS }], follows: LEADING })

    expect(h.sent).toEqual([saidTo('b'), saidTo('a', MASKED)])
    expect(h.events).toEqual([said()])
  })

  it('은신을 풀지 않고 방에 보내지 않으며 시계를 한 번만 읽는다', () => {
    const h = run({ others: [A], follows: [['a', SELF]] })

    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.now).toHaveBeenCalledTimes(1)
  })

  it('듣기거부 목록(ignore)을 읽지 않는다 — 연결을 조회하지 않고 전달한다', () => {
    const resolveConnection = () => {
      throw new Error('연결을 조회하면 안 된다')
    }
    const h = run({ others: [A], follows: [['a', SELF]], overrides: { resolveConnection } })

    expect(h.sent).toEqual([saidTo('a')])
  })
})

describe('createGroupSayHandler — 이야기 듣기 거부(D9)', () => {
  it('G4 거부한 그룹원은 받지 않고 화자만 refusing을 먼저 받는다 // command10.c:285-287', () => {
    const h = run({ others: [{ ...A, ...REFUSES }, B], follows: LEADING })

    expect(h.sent).toEqual([saidTo('b')])
    expect(h.events).toEqual([refusing('검객', false), said()])
  })

  it('G6 거부한 대장은 leader:true로 알린다. 그룹원 거부가 먼저다 // command10.c:303-305', () => {
    const h = run({
      others: [
        { ...A, ...REFUSES, ...INVISIBLE },
        { ...B, ...REFUSES },
      ],
      follows: FOLLOWING,
    })

    expect(h.sent).toEqual([])
    // 원본 %s라 투명한 대장의 이름도 가리지 않는다.
    expect(h.events).toEqual([refusing('도사', false), refusing('검객', true), said()])
  })

  it.each([
    { name: 'CARETAKER 미만이면 거부된다', speaker: CARETAKER - 1, delivered: false },
    { name: 'CARETAKER면 거부를 넘어 전달한다', speaker: CARETAKER, delivered: true },
  ])('화자 class가 $name // command10.c:285', ({ speaker, delivered }) => {
    const h = run({
      self: { class: speaker },
      others: [{ ...A, ...REFUSES }],
      follows: [['a', SELF]],
    })

    expect(h.sent).toEqual(delivered ? [saidTo('a')] : [])
    expect(h.events).toEqual(delivered ? [said()] : [refusing('검객', false), said()])
  })

  it('화자 자신의 듣기 거부는 보지 않는다', () => {
    const h = run({ self: REFUSES, others: [A], follows: [['a', SELF]] })

    expect(h.events).toEqual([said()])
  })
})

describe('createGroupSayHandler — 본문 정규화', () => {
  it('제어문자는 공백 하나로 접고 서식 문자는 지운다', () => {
    const h = run({ others: [A], follows: [['a', SELF]] }, ' 안\r\n녕\u202E하세요 ')

    expect(h.sent).toEqual([saidTo('a', said('안 녕하세요'))])
    expect(h.events).toEqual([said('안 녕하세요')])
  })

  it('와이어가 받는 임의 본문은 빈 본문 거부이거나 스키마에 맞는 group:said다', () => {
    const unit = fc.oneof(
      fc.string({ unit: 'binary', maxLength: 4 }),
      fc.constantFrom('\n', '\u200B', '\u200D', '\u2800', '\u202E', '\u3164', '\uD800', ' ', '가'),
    )
    const text = fc.oneof(
      fc.array(unit, { maxLength: 40 }).map((parts) => parts.join('')),
      fc.constantFrom('가', '\n', '\u200D').map((c) => c.repeat(CHAT_TEXT_MAX)),
    )
    fc.assert(
      fc.property(text, (body) => {
        // run의 fire가 응답과 송신을 모두 serverEventSchema로 검사한다.
        const { events, sent } = run({ others: [A], follows: [['a', SELF]] }, body)
        expect(events).toHaveLength(1)
        if (events[0]?.type === 'error') {
          expect(events).toEqual(rejected(GROUP_TEXT.gtalkEmpty))
          expect(sent).toEqual([])
        } else {
          expect(sent.map((s) => s.event)).toEqual(events)
        }
      }),
    )
  })
})

describe('createGroupSayHandler — 경계', () => {
  it('송신 하나가 던져도 기록하고 나머지에게 전달한다', () => {
    const h = run({ others: [A, B], follows: LEADING, throwsFor: 'b' })

    expect(h.sent).toEqual([saidTo('a')])
    expect(h.events).toEqual([said()])
    expect(h.logError).toHaveBeenCalledTimes(1)
    expect(h.logError.mock.calls[0]?.[0]).toMatchObject({ actorId: SELF, recipientId: 'b' })
  })

  it('라이브 엔트리가 없는 그룹원은 건너뛴다', () => {
    const h = run({
      others: [A],
      follows: [
        ['a', SELF],
        ['ghost', SELF],
      ],
    })

    expect(h.sent).toEqual([saidTo('a')])
  })

  it('대장의 라이브 엔트리가 없으면 아무에게도 보내지 않고 internal이다', () => {
    const h = run({
      others: [B],
      follows: [
        [SELF, 'ghost'],
        ['b', 'ghost'],
      ],
    })

    expect(h.events).toEqual([makeErrorEvent('internal', '대장을 찾을 수 없습니다', 'g1')])
    expect(h.sent).toEqual([])
  })

  it('본인의 라이브 엔트리가 없으면 internal이다', () => {
    expect(run({ self: null }).events).toMatchObject([
      { type: 'error', code: 'internal', correlationId: 'g1' },
    ])
  })
})
