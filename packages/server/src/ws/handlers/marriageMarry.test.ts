import { describe, expect, it } from 'vitest'
import { MARRIAGE_AGE, MARRIAGE_TEXT, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { FEMALE, MALE } from '../../items/flags.js'
import {
  AWAY,
  BRIDE,
  BRIDE_NAME,
  GROOM,
  GROOM_NAME,
  noticeTo,
  NOW,
  rejected,
  secondsForAge,
  setupMarriage,
  type MarriageSetupOptions,
  type Person,
} from './marriage.testutil.js'
import { DETECTS, INVISIBLE } from './follow.testutil.js'
import { createMarryHandler } from './marriageMarry.js'

/** marriage:marry 핸들러 — 스펙 §3.4 결혼 1~4단계와 §1.1.2 M1~M13(원본 command11.c:1112-1228). */

const TOO_YOUNG = { playedSeconds: secondsForAge(MARRIAGE_AGE) - 1 }
const OLD_ENOUGH = { playedSeconds: secondsForAge(MARRIAGE_AGE) }
const RIVAL: Person = { _id: 'rival', name: '연적', gender: FEMALE }
const GUEST: Person = { _id: 'guest', name: '하객' }
/** 신부가 신랑에게 이미 청혼해 두었다 — 신랑이 받으면 성혼이다. */
const BRIDE_PROPOSED = { proposals: [[BRIDE, GROOM]] } as const

/** 신랑이 결혼 명령을 보낸다. */
function run(options: MarriageSetupOptions = {}, target = BRIDE_NAME) {
  const h = setupMarriage(options)
  const events = h.fire(createMarryHandler, GROOM, { type: 'marriage:marry', target, id: 'm1' })
  return { ...h, events }
}

const result = (value: Extract<ServerEvent, { type: 'marriage:result' }>['result']) => ({
  type: 'marriage:result',
  result: value,
})
const MARRIED: ServerEvent = {
  type: 'chat:notice',
  notice: { kind: 'married', first: BRIDE_NAME, second: GROOM_NAME },
}

describe('createMarryHandler — 거부', () => {
  it.each<{ name: string; options: MarriageSetupOptions; target?: string; message: string }>([
    {
      name: 'M1 결혼식장이 아니면 나이보다 먼저 거부한다 // command11.c:1129',
      options: { groom: { currentRoom: AWAY, ...TOO_YOUNG } },
      message: MARRIAGE_TEXT.notWeddingHall,
    },
    {
      name: 'M2 본인이 24세면 빈 인자보다 먼저 거부한다 // command11.c:1134',
      options: { groom: TOO_YOUNG },
      target: '',
      message: MARRIAGE_TEXT.tooYoung,
    },
    {
      name: 'M4 기혼이면 빈 인자보다 먼저 거부한다 // command11.c:1143',
      options: { groom: { spouseName: '연적' } },
      target: '',
      message: MARRIAGE_TEXT.alreadyMarried,
    },
    {
      name: 'M5 인자가 없다 // command11.c:1148',
      options: {},
      target: '',
      message: MARRIAGE_TEXT.noTarget,
    },
    {
      name: 'M6 접속하지 않은 이름 // command11.c:1153',
      options: { bride: null },
      message: MARRIAGE_TEXT.notFound,
    },
    {
      name: 'M6 대상이 PDMINV // command11.c:1153',
      options: { bride: { dmInvisible: true } },
      message: MARRIAGE_TEXT.notFound,
    },
    {
      name: 'M6 본인이 실명 // command11.c:1153',
      options: { groom: { statusEffects: { blind: { until: NOW + 100 } } } },
      message: MARRIAGE_TEXT.notFound,
    },
    {
      name: 'M6 대상이 투명하고 본인이 감지하지 못한다 // command11.c:1153',
      options: { bride: INVISIBLE },
      message: MARRIAGE_TEXT.notFound,
    },
    {
      name: 'M7 둘 다 남자 // command11.c:1160',
      options: { bride: { gender: MALE } },
      message: MARRIAGE_TEXT.bothMale,
    },
    {
      name: 'M7 자기 자신 // command11.c:1160',
      options: {},
      target: GROOM_NAME,
      message: MARRIAGE_TEXT.bothMale,
    },
    {
      name: 'M8 둘 다 여자 // command11.c:1164',
      options: { groom: { gender: FEMALE } },
      message: MARRIAGE_TEXT.bothFemale,
    },
    {
      name: 'M8 성별이 없는 두 사람은 여성으로 본다 // command11.c:1164',
      options: { groom: { gender: undefined }, bride: { gender: undefined } },
      message: MARRIAGE_TEXT.bothFemale,
    },
    {
      name: 'M9 대상이 24세 // command11.c:1169',
      options: { bride: TOO_YOUNG },
      message: MARRIAGE_TEXT.targetTooYoung,
    },
    {
      name: 'M10 대상이 기혼 // command11.c:1173',
      options: { bride: { spouseName: '연적' } },
      message: MARRIAGE_TEXT.targetMarried,
    },
    {
      name: 'M13 대상이 다른 사람에게 청혼했다 // command11.c:1221',
      options: { others: [RIVAL], proposals: [[BRIDE, RIVAL._id]] },
      message: MARRIAGE_TEXT.targetEngaged,
    },
  ])('$name', ({ options, target, message }) => {
    const h = run(options, target)

    expect(h.events).toEqual(rejected(message))
    expect(h.sent).toEqual([])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.ledger.proposalOf(GROOM)).toBeUndefined()
  })

  it('라이브에 없는 행위자는 error{internal}이다', () => {
    const h = run({ groom: null })

    expect(h.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'm1' }),
    ])
  })

  it('다른 명령에는 응답하지 않는다', () => {
    const h = setupMarriage()

    expect(h.fire(createMarryHandler, GROOM, { type: 'marriage:divorce' })).toEqual([])
  })
})

describe('createMarryHandler — 청혼 취소(M3)', () => {
  it.each(['', BRIDE_NAME, '없는이름'])(
    '인자가 "%s"여도 앞선 청혼을 취소한다 // command11.c:1138',
    (target) => {
      const h = run({ proposals: [[GROOM, BRIDE]] }, target)

      expect(h.events).toEqual([result({ kind: 'proposalCancelled' })])
      expect(h.ledger.proposalOf(GROOM)).toBeUndefined()
      expect(h.sent).toEqual([])
    },
  )
})

describe('createMarryHandler — 청혼(M11)', () => {
  it('원장에 적고 상대에게 알린 뒤 본인이 결과를 받는다 // command11.c:1178-1192', () => {
    const h = run()

    expect(h.ledger.proposalOf(GROOM)).toBe(BRIDE)
    expect(h.sent).toEqual([noticeTo(BRIDE, { kind: 'proposalReceived', name: GROOM_NAME })])
    expect(h.events).toEqual([result({ kind: 'proposed', name: BRIDE_NAME })])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('상대에게 알릴 때는 원장에 이미 적혀 있다', () => {
    const h = setupMarriage()
    const seen: unknown[] = []
    const sendToCharacter = () => {
      seen.push(h.ledger.proposalOf(GROOM))
    }

    h.fire((deps) => createMarryHandler({ ...deps, sendToCharacter }), GROOM, {
      type: 'marriage:marry',
      target: BRIDE_NAME,
    })

    expect(seen).toEqual([BRIDE])
  })

  it('두 사람 모두 25세면 청혼할 수 있다 // command11.c:1134·1169', () => {
    const h = run({ groom: OLD_ENOUGH, bride: OLD_ENOUGH })

    expect(h.events).toEqual([result({ kind: 'proposed', name: BRIDE_NAME })])
  })

  it('남성은 성별이 없는 상대에게 청혼할 수 있다 // command11.c:1160-1167', () => {
    const h = run({ bride: { gender: undefined } })

    expect(h.events).toEqual([result({ kind: 'proposed', name: BRIDE_NAME })])
  })

  it('투명을 감지하면 투명한 상대를 찾는다 // command11.c:1153', () => {
    const h = run({ groom: DETECTS, bride: INVISIBLE })

    expect(h.events).toEqual([result({ kind: 'proposed', name: BRIDE_NAME })])
  })

  it('다른 방에 있는 상대에게도 청혼하고 이름은 영문 대소문자를 무시한다', () => {
    const h = run({ bride: { currentRoom: AWAY, name: 'Juno' } }, 'jUNO')

    expect(h.events).toEqual([result({ kind: 'proposed', name: 'Juno' })])
  })

  it('은신과 투명을 풀지 않고 이름을 가리지 않으며 시계를 한 번만 읽는다', () => {
    const concealed = { ...INVISIBLE, hidden: { until: NOW + 100 } }
    const h = run({ groom: concealed })

    expect(h.sent).toEqual([noticeTo(BRIDE, { kind: 'proposalReceived', name: GROOM_NAME })])
    expect(h.liveRegistry.get(GROOM)?.character).toMatchObject(concealed)
    expect(h.now).toHaveBeenCalledTimes(1)
  })

  it('상대에게 보내지 못해도 청혼은 남고 본인은 결과를 받는다', () => {
    const h = run({ throwsFor: [BRIDE] })

    expect(h.ledger.proposalOf(GROOM)).toBe(BRIDE)
    expect(h.events).toEqual([result({ kind: 'proposed', name: BRIDE_NAME })])
    expect(h.logError).toHaveBeenCalledTimes(1)
  })
})

describe('createMarryHandler — 성혼(M12)', () => {
  const ACCEPTED = [result({ kind: 'accepted', name: BRIDE_NAME }), MARRIED]
  const TO_BRIDE = noticeTo(BRIDE, { kind: 'proposalAccepted', name: GROOM_NAME })

  it('상대 통지가 전체 공지보다 먼저이고 본인은 결과 뒤 공지를 받는다 // command11.c:1204-1214', () => {
    const h = run({ ...BRIDE_PROPOSED, others: [{ ...GUEST, noBroadcast: true }] })

    expect(h.events).toEqual(ACCEPTED)
    // 행위자에게 따로 보내지 않는다 — 공지는 응답으로 한 번만 받는다.
    expect(h.sent).toEqual([
      TO_BRIDE,
      { to: BRIDE, event: MARRIED },
      { to: GUEST._id, event: MARRIED },
    ])
  })

  it('두 사람의 배우자를 서로 맞추고 원장을 지우며 한 번씩 마킹한다', () => {
    const h = setupMarriage(BRIDE_PROPOSED)
    h.ledger.requestDivorce(GROOM)

    h.fire(createMarryHandler, GROOM, { type: 'marriage:marry', target: BRIDE_NAME })

    expect(h.spouseOf(GROOM)).toBe(BRIDE_NAME)
    expect(h.spouseOf(BRIDE)).toBe(GROOM_NAME)
    expect(h.ledger.proposalOf(BRIDE)).toBeUndefined()
    expect(h.ledger.hasDivorceRequest(GROOM)).toBe(false)
    expect(h.markCharacterDirty.mock.calls.map(([id]) => id).sort()).toEqual([BRIDE, GROOM])
  })

  it('배우자 이름은 입력이 아니라 캐릭터의 이름이다', () => {
    const h = run({ ...BRIDE_PROPOSED, bride: { name: 'Juno' } }, 'jUNO')

    expect(h.spouseOf(GROOM)).toBe('Juno')
  })

  it('전투 중인 두 사람의 현재 hp를 문서에 되쓴다', () => {
    const h = setupMarriage(BRIDE_PROPOSED)
    for (const [id, hpCurrent] of [
      [GROOM, 5],
      [BRIDE, 6],
    ] as const) {
      const live = h.liveRegistry.get(id)
      if (live === undefined) throw new Error('라이브 엔트리가 없다')
      const flags = composeCharacterFlags(live.character, NOW)
      h.combatRegistry.register({ ...assemblePlayerCombatState(live, flags), hpCurrent })
    }

    h.fire(createMarryHandler, GROOM, { type: 'marriage:marry', target: BRIDE_NAME })

    expect(h.liveRegistry.get(GROOM)?.character.hpCurrent).toBe(5)
    expect(h.liveRegistry.get(BRIDE)?.character.hpCurrent).toBe(6)
  })

  it('청혼자가 결혼식장 밖에 있어도 성혼한다', () => {
    const h = run({ ...BRIDE_PROPOSED, bride: { currentRoom: AWAY } })

    expect(h.events).toEqual(ACCEPTED)
  })

  it('송신이 모두 실패해도 성혼하고 본인은 결과를 받는다', () => {
    const h = run({ ...BRIDE_PROPOSED, others: [GUEST], throwsFor: [BRIDE, GUEST._id] })

    expect(h.events).toEqual(ACCEPTED)
    expect(h.spouseOf(GROOM)).toBe(BRIDE_NAME)
    expect(h.spouseOf(BRIDE)).toBe(GROOM_NAME)
  })

  it('송신을 시작할 때는 상태가 이미 확정돼 있다', () => {
    const h = setupMarriage(BRIDE_PROPOSED)
    const seen: unknown[] = []
    const sendToCharacter = () => {
      seen.push([h.spouseOf(GROOM), h.spouseOf(BRIDE), h.ledger.proposalOf(BRIDE)])
    }
    const create: typeof createMarryHandler = (deps) =>
      createMarryHandler({ ...deps, sendToCharacter })

    h.fire(create, GROOM, { type: 'marriage:marry', target: BRIDE_NAME })

    expect(seen).toEqual([[BRIDE_NAME, GROOM_NAME, undefined]])
  })
})

describe('createMarryHandler — 공지의 대기시간', () => {
  type Setup = ReturnType<typeof setupMarriage>
  const marry = (h: Setup, target = BRIDE_NAME) =>
    h.fire(createMarryHandler, GROOM, { type: 'marriage:marry', target, id: 'm1' })

  /** 신랑이 `NOW`에 공지를 냈고 그 뒤 `seconds`초가 지났다. */
  function noticed(seconds: number, options: MarriageSetupOptions = {}): Setup {
    const h = setupMarriage(options)
    h.deps.noticeCooldown.record(GROOM, NOW)
    h.now.mockReturnValue(NOW + seconds)
    return h
  }

  it.each([
    [0, '60초동안 기다리세요.'],
    [59, '1초만 기다리세요.'],
  ])('공지를 내고 %i초 뒤의 성혼은 아무것도 바꾸지 않고 거부한다', (seconds, message) => {
    const h = noticed(seconds, BRIDE_PROPOSED)

    expect(marry(h)).toEqual(rejected(message))

    expect([h.spouseOf(GROOM), h.spouseOf(BRIDE)]).toEqual([undefined, undefined])
    expect(h.ledger.proposalOf(BRIDE)).toBe(GROOM)
    expect(h.sent).toEqual([])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('거부된 시도는 대기시간을 늘리지 않아 60초에는 성혼한다', () => {
    const h = noticed(30, BRIDE_PROPOSED)
    expect(marry(h)).toEqual(rejected('30초동안 기다리세요.'))

    h.now.mockReturnValue(NOW + 60)

    expect(marry(h)).toEqual([result({ kind: 'accepted', name: BRIDE_NAME }), MARRIED])
    expect([h.spouseOf(GROOM), h.spouseOf(BRIDE)]).toEqual([BRIDE_NAME, GROOM_NAME])
  })

  it('성혼은 받은 사람의 대기시간만 시작하고 시계를 한 번만 읽는다', () => {
    const h = setupMarriage(BRIDE_PROPOSED)

    marry(h)

    expect(h.now).toHaveBeenCalledTimes(1)
    expect(h.deps.noticeCooldown.remaining(GROOM, NOW)).toBe(60)
    expect(h.deps.noticeCooldown.remaining(BRIDE, NOW)).toBe(0)
  })

  it('청혼한 사람이 대기 중이어도 받는 사람은 성혼한다', () => {
    const h = setupMarriage(BRIDE_PROPOSED)
    h.deps.noticeCooldown.record(BRIDE, NOW)

    expect(marry(h)).toEqual([result({ kind: 'accepted', name: BRIDE_NAME }), MARRIED])
  })

  describe.each<{
    name: string
    options?: MarriageSetupOptions
    target?: string
    events: readonly unknown[]
  }>([
    { name: '청혼', events: [result({ kind: 'proposed', name: BRIDE_NAME })] },
    {
      name: '청혼 취소',
      options: { proposals: [[GROOM, BRIDE]] },
      events: [result({ kind: 'proposalCancelled' })],
    },
    {
      name: '원래 판정의 거부',
      options: BRIDE_PROPOSED,
      target: '없는이름',
      events: rejected(MARRIAGE_TEXT.notFound),
    },
  ])('$name', ({ options, target, events }) => {
    it('대기 중에도 그대로 되고 남은 시간을 바꾸지 않는다', () => {
      const h = noticed(30, options)

      expect(marry(h, target)).toEqual(events)
      expect(h.deps.noticeCooldown.remaining(GROOM, NOW + 30)).toBe(30)
    })

    it('대기시간을 시작하지 않는다', () => {
      const h = setupMarriage(options)

      expect(marry(h, target)).toEqual(events)
      expect(h.deps.noticeCooldown.remaining(GROOM, NOW)).toBe(0)
    })
  })
})

describe('createMarryHandler — 대소문자만 다른 이름', () => {
  const LOWER: Person = { _id: 'lower', name: 'kim', gender: FEMALE }
  const UPPER: Person = { _id: 'upper', name: 'Kim', gender: FEMALE }

  // 입력란은 이름을 소문자로 바꿔 보내므로 어느 쪽을 가리켰는지 서버가 알 수 없다.
  it.each(['kim', 'Kim'])(
    '둘이 함께 접속해 있으면 청혼해 둔 쪽과도 성혼하지 않는다(%s)',
    (target) => {
      const h = run({ others: [LOWER, UPPER], proposals: [[LOWER._id, GROOM]] }, target)

      expect(h.events).toEqual(rejected(MARRIAGE_TEXT.notFound))
      expect(h.sent).toEqual([])
      for (const id of [GROOM, LOWER._id, UPPER._id]) expect(h.spouseOf(id)).toBeUndefined()
      expect(h.markCharacterDirty).not.toHaveBeenCalled()
      expect(h.ledger.proposalOf(LOWER._id)).toBe(GROOM)
    },
  )

  it('본인과 대소문자만 다른 상대와는 성혼할 수 있다', () => {
    const h = run(
      { groom: { name: 'Kim' }, others: [LOWER], proposals: [[LOWER._id, GROOM]] },
      'kim',
    )

    expect(h.spouseOf(GROOM)).toBe('kim')
    expect(h.spouseOf(LOWER._id)).toBe('Kim')
  })

  it('본인만 일치하면 본인을 대상으로 판정한다', () => {
    const h = run({ groom: { name: 'Kim' } }, 'kim')

    expect(h.events).toEqual(rejected(MARRIAGE_TEXT.bothMale))
  })

  it('한 사람만 접속해 있으면 대소문자를 가리지 않고 찾는다', () => {
    const h = run({ others: [UPPER] }, 'kim')

    expect(h.events).toEqual([result({ kind: 'proposed', name: 'Kim' })])
  })
})
