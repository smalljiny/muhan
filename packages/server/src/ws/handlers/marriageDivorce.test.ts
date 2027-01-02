import { describe, expect, it, vi } from 'vitest'
import { MARRIAGE_TEXT, type ServerEvent } from 'shared'
import { BANK_LANE_MAX_QUEUED } from '../../bank/bankLane.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { settle } from './mail.testutil.js'
import {
  AWAY,
  BRIDE,
  BRIDE_NAME,
  GROOM,
  GROOM_NAME,
  noticeTo,
  NOW,
  rejected,
  setupMarriage,
  type MarriageSetupOptions,
  type Person,
} from './marriage.testutil.js'
import { createDivorceHandler } from './marriageDivorce.js'
import { createMarryHandler } from './marriageMarry.js'

/** marriage:divorce 핸들러 — 스펙 §3.4 이혼 1~5단계와 §1.1.4 V1~V7(원본 command11.c:1279-1339). */

const DIVORCE = { type: 'marriage:divorce', id: 'm1' } as const
const GUEST: Person = { _id: 'guest', name: '하객' }
const DEAF: Person = { _id: 'deaf', name: '귀머거리', noBroadcast: true }
const COUPLE = { groom: { spouseName: BRIDE_NAME }, bride: { spouseName: GROOM_NAME } }
/** 신랑만 접속해 있다. */
const ALONE = { groom: { spouseName: BRIDE_NAME }, bride: null }

type Setup = ReturnType<typeof setupMarriage>

const divorce = (h: Setup) => h.fire(createDivorceHandler, GROOM, DIVORCE)

function run(options: MarriageSetupOptions = {}) {
  const h = setupMarriage(options)
  return { ...h, events: divorce(h) }
}

/** 신부가 이혼을 신청해 둔 부부 — 신랑이 받으면 이혼이다. */
function requested(options: MarriageSetupOptions = {}) {
  const h = setupMarriage({ ...COUPLE, ...options })
  h.ledger.requestDivorce(BRIDE)
  return h
}

const result = (value: Extract<ServerEvent, { type: 'marriage:result' }>['result']) => ({
  type: 'marriage:result',
  result: value,
})
const toGroom = (...events: readonly unknown[]) => events.map((event) => ({ to: GROOM, event }))
const DIVORCED: ServerEvent = {
  type: 'chat:notice',
  notice: { kind: 'divorced', first: GROOM_NAME, second: BRIDE_NAME },
}
const INTERNAL: unknown = expect.objectContaining({
  type: 'error',
  code: 'internal',
  correlationId: 'm1',
})

describe('createDivorceHandler — 본인만 보는 판정(V1~V3)', () => {
  it('V1 미혼의 청혼 대기를 취소한다. 방과 나이는 보지 않는다 // command11.c:1289', () => {
    const h = run({
      groom: { currentRoom: AWAY, playedSeconds: 0 },
      proposals: [[GROOM, BRIDE]],
    })

    expect(h.events).toEqual([result({ kind: 'proposalCancelled' })])
    expect(h.ledger.proposalOf(GROOM)).toBeUndefined()
    expect(h.sent).toEqual([])
  })

  it.each([{}, { groom: { spouseName: null } }])(
    'V2 미혼이면 거부한다 // command11.c:1294',
    (o) => {
      expect(run(o).events).toEqual(rejected(MARRIAGE_TEXT.notMarried))
    },
  )

  it.each([
    ['배우자가 접속해 있어도', COUPLE],
    ['배우자가 없어도', ALONE],
  ])('V3 %s 앞선 신청을 취소한다 // command11.c:1298', (_, options) => {
    const h = setupMarriage(options)
    h.ledger.requestDivorce(GROOM)
    h.ledger.requestDivorce(BRIDE)

    expect(divorce(h)).toEqual([result({ kind: 'divorceCancelled' })])
    expect(h.ledger.hasDivorceRequest(GROOM)).toBe(false)
    expect(h.spouseOf(GROOM)).toBe(BRIDE_NAME)
    expect(h.findActiveByName).not.toHaveBeenCalled()
    expect(h.sent).toEqual([])
  })

  it('라이브에 없는 행위자는 error{internal}이다', () => {
    expect(run({ groom: null }).events).toEqual([INTERNAL])
  })

  it('다른 명령에는 응답하지 않는다', () => {
    const h = setupMarriage()

    expect(h.fire(createDivorceHandler, GROOM, { type: 'marriage:say', text: '' })).toEqual([])
  })
})

describe('createDivorceHandler — 신청(V6)', () => {
  it('원장에 적고 배우자에게 알린 뒤 본인이 결과를 받는다. 조회하지 않는다 // command11.c:1318', () => {
    const h = run({ ...COUPLE, others: [GUEST] })

    expect(h.events).toEqual([result({ kind: 'divorceRequested' })])
    expect(h.sent).toEqual([noticeTo(BRIDE, { kind: 'divorceReceived', name: GROOM_NAME })])
    expect(h.ledger.hasDivorceRequest(GROOM)).toBe(true)
    expect(h.spouseOf(GROOM)).toBe(BRIDE_NAME)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.findActiveByName).not.toHaveBeenCalled()
  })

  it('배우자에게 알릴 때는 원장에 이미 적혀 있다', () => {
    const h = setupMarriage(COUPLE)
    const seen: unknown[] = []
    const sendToCharacter = () => {
      seen.push(h.ledger.hasDivorceRequest(GROOM))
    }

    h.fire((deps) => createDivorceHandler({ ...deps, sendToCharacter }), GROOM, DIVORCE)

    expect(seen).toEqual([true])
  })

  it('투명한 배우자도 찾는다 // command11.c:1304', () => {
    const h = run({ ...COUPLE, bride: { spouseName: GROOM_NAME, dmInvisible: true } })

    expect(h.events).toEqual([result({ kind: 'divorceRequested' })])
  })

  it('배우자에게 보내지 못해도 신청은 남는다', () => {
    const h = run({ ...COUPLE, throwsFor: [BRIDE] })

    expect(h.events).toEqual([result({ kind: 'divorceRequested' })])
    expect(h.ledger.hasDivorceRequest(GROOM)).toBe(true)
    expect(h.logError).toHaveBeenCalledTimes(1)
  })
})

describe('createDivorceHandler — 수락(V7)', () => {
  const TO_BRIDE = noticeTo(BRIDE, { kind: 'divorceAccepted', name: GROOM_NAME })
  const ACCEPTED = [result({ kind: 'divorced', name: BRIDE_NAME }), DIVORCED]

  it('배우자 통지 → 공지 → 본인 응답 순이고 잡담 듣기 거부자는 뺀다 // command11.c:1325-1336', () => {
    const h = requested({ others: [DEAF, GUEST] })

    expect(divorce(h)).toEqual(ACCEPTED)
    expect(h.sent).toEqual([
      TO_BRIDE,
      { to: BRIDE, event: DIVORCED },
      { to: GUEST._id, event: DIVORCED },
    ])
  })

  it('본인이 잡담 듣기 거부면 응답에 공지를 싣지 않는다', () => {
    const h = requested({ groom: { spouseName: BRIDE_NAME, noBroadcast: true } })

    expect(divorce(h)).toEqual([ACCEPTED[0]])
    expect(h.sent).toEqual([TO_BRIDE, { to: BRIDE, event: DIVORCED }])
  })

  it('두 사람의 배우자와 원장을 비우고 한 번씩 마킹한다', () => {
    const h = requested()

    divorce(h)

    expect([h.spouseOf(GROOM), h.spouseOf(BRIDE)]).toEqual([null, null])
    expect(h.ledger.hasDivorceRequest(BRIDE)).toBe(false)
    expect(h.markCharacterDirty.mock.calls.map(([id]) => id).sort()).toEqual([BRIDE, GROOM])
  })

  it('송신을 시작할 때는 상태가 이미 확정돼 있다', () => {
    const h = requested()
    const seen: unknown[] = []
    const sendToCharacter = (_: string, event: ServerEvent) => {
      const requestLeft = h.ledger.hasDivorceRequest(BRIDE)
      seen.push([event.type, h.spouseOf(GROOM), h.spouseOf(BRIDE), requestLeft])
    }

    h.fire((deps) => createDivorceHandler({ ...deps, sendToCharacter }), GROOM, DIVORCE)

    expect(seen).toEqual([
      ['marriage:notice', null, null, false],
      ['chat:notice', null, null, false],
    ])
  })

  it('송신이 모두 실패해도 이혼하고 본인은 결과를 받는다', () => {
    const h = requested({ throwsFor: [BRIDE] })

    expect(divorce(h)).toEqual(ACCEPTED)
    expect([h.spouseOf(GROOM), h.spouseOf(BRIDE)]).toEqual([null, null])
  })

  it('공지 순회가 던져도 이혼하고 본인은 결과를 받는다', () => {
    const h = requested()
    // 첫 목록은 배우자를 찾을 때, 둘째는 공지 순회 때 읽는다.
    const entries = h.liveRegistry.list()
    const list = vi
      .spyOn(h.liveRegistry, 'list')
      .mockReturnValueOnce(entries)
      .mockImplementationOnce(() => {
        throw new Error('list boom')
      })

    expect(divorce(h)).toEqual(ACCEPTED)
    expect(list).toHaveBeenCalledTimes(2)
    expect([h.spouseOf(GROOM), h.spouseOf(BRIDE)]).toEqual([null, null])
    expect(h.logError).toHaveBeenCalledTimes(1)
  })
})

describe('createDivorceHandler — 공지의 대기시간', () => {
  /** 신랑이 `NOW`에 신부의 청혼을 받아 방금 공지를 냈다. 그때의 송신과 마킹은 비운다. */
  function newlyweds(): Setup {
    const h = setupMarriage({ proposals: [[BRIDE, GROOM]] })
    h.fire(createMarryHandler, GROOM, { type: 'marriage:marry', target: BRIDE_NAME })
    expect([h.spouseOf(GROOM), h.spouseOf(BRIDE)]).toEqual([BRIDE_NAME, GROOM_NAME])
    h.sent.length = 0
    h.markCharacterDirty.mockClear()
    return h
  }

  it('성혼을 받고 59초 뒤의 이혼 수락은 아무것도 바꾸지 않고 거부한다', () => {
    const h = newlyweds()
    h.ledger.requestDivorce(BRIDE)
    h.now.mockReturnValue(NOW + 59)

    expect(divorce(h)).toEqual(rejected('1초만 기다리세요.'))

    expect([h.spouseOf(GROOM), h.spouseOf(BRIDE)]).toEqual([BRIDE_NAME, GROOM_NAME])
    expect(h.ledger.hasDivorceRequest(BRIDE)).toBe(true)
    expect(h.sent).toEqual([])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('거부된 시도는 대기시간을 늘리지 않아 60초에는 이혼한다', () => {
    const h = newlyweds()
    h.ledger.requestDivorce(BRIDE)
    h.now.mockReturnValue(NOW + 30)
    expect(divorce(h)).toEqual(rejected('30초동안 기다리세요.'))

    h.now.mockReturnValue(NOW + 60)

    expect(divorce(h)).toEqual([result({ kind: 'divorced', name: BRIDE_NAME }), DIVORCED])
    expect([h.spouseOf(GROOM), h.spouseOf(BRIDE)]).toEqual([null, null])
  })

  it('대기 중인 신랑이 신청해도 신부는 바로 수락하고, 수락한 사람의 시각만 바뀐다', () => {
    const h = newlyweds()
    const at = NOW + 30
    h.now.mockReturnValue(at)
    expect(divorce(h)).toEqual([result({ kind: 'divorceRequested' })])

    expect(h.fire(createDivorceHandler, BRIDE, DIVORCE)).toContainEqual(
      result({ kind: 'divorced', name: GROOM_NAME }),
    )

    expect(h.deps.noticeCooldown.remaining(GROOM, at)).toBe(30)
    expect(h.deps.noticeCooldown.remaining(BRIDE, at)).toBe(60)
  })

  describe.each<{
    name: string
    options: MarriageSetupOptions
    requestedBefore?: boolean
    events: readonly unknown[]
  }>([
    { name: '신청', options: COUPLE, events: [result({ kind: 'divorceRequested' })] },
    {
      name: '신청 취소',
      options: COUPLE,
      requestedBefore: true,
      events: [result({ kind: 'divorceCancelled' })],
    },
    {
      name: '청혼 취소',
      options: { proposals: [[GROOM, BRIDE]] },
      events: [result({ kind: 'proposalCancelled' })],
    },
    {
      name: '어긋난 배우자의 해제',
      options: { ...COUPLE, bride: { spouseName: null } },
      events: [result({ kind: 'spouseGone' })],
    },
    // 이름 조회의 답은 픽스처 기본값(없음)이다.
    { name: '삭제된 배우자의 해제', options: ALONE, events: [result({ kind: 'spouseGone' })] },
    { name: '원래 판정의 거부', options: {}, events: rejected(MARRIAGE_TEXT.notMarried) },
  ])('$name', ({ options, requestedBefore, events }) => {
    /** 이혼 명령을 내고 신랑이 받은 것을 모은다. 조회를 거친 결과는 송신으로 온다. */
    async function received(h: Setup): Promise<readonly unknown[]> {
      if (requestedBefore === true) h.ledger.requestDivorce(GROOM)
      const returned = divorce(h)
      await settle()
      return [...returned, ...h.sent.filter(({ to }) => to === GROOM).map(({ event }) => event)]
    }

    it('대기 중에도 그대로 되고 남은 시간을 바꾸지 않는다', async () => {
      const h = setupMarriage(options)
      h.deps.noticeCooldown.record(GROOM, NOW)
      h.now.mockReturnValue(NOW + 30)

      expect(await received(h)).toEqual(events)
      expect(h.deps.noticeCooldown.remaining(GROOM, NOW + 30)).toBe(30)
    })

    it('대기시간을 시작하지 않는다', async () => {
      const h = setupMarriage(options)

      expect(await received(h)).toEqual(events)
      expect(h.deps.noticeCooldown.remaining(GROOM, NOW)).toBe(0)
    })
  })
})

describe('createDivorceHandler — 불일치 복구(D6)', () => {
  it.each([null, '연적'])('배우자의 배우자가 %s이면 본인만 해제한다', (spouseName) => {
    const h = run({ ...COUPLE, bride: { spouseName } })

    expect(h.events).toEqual([result({ kind: 'spouseGone' })])
    expect(h.spouseOf(GROOM)).toBeNull()
    expect(h.spouseOf(BRIDE)).toBe(spouseName)
    expect(h.markCharacterDirty.mock.calls.map(([id]) => id)).toEqual([GROOM])
    expect(h.findActiveByName).not.toHaveBeenCalled()
    expect(h.sent).toEqual([])
  })
})

describe('createDivorceHandler — 접속하지 않은 배우자(V4·V5)', () => {
  const FOUND = { _id: BRIDE, name: BRIDE_NAME }

  /** 조회가 걸린 채로 멈춘다. `answer`·`fail`로 끝낸다. */
  function pending(options: MarriageSetupOptions = ALONE) {
    const h = setupMarriage(options)
    let resolve: (found: typeof FOUND | null) => void = () => {}
    let reject: (err: Error) => void = () => {}
    h.findActiveByName.mockReturnValueOnce(
      new Promise((onFound, onError) => {
        resolve = onFound
        reject = onError
      }),
    )
    expect(divorce(h)).toEqual([])
    expect(h.sent).toEqual([])
    return {
      ...h,
      answer: (found: typeof FOUND | null) => {
        resolve(found)
        return settle()
      },
      fail: () => {
        reject(new Error('db boom'))
        return settle()
      },
      /** 조회 중에 한 사람의 라이브 문서를 바꾼다. */
      enter: (person: Person) => {
        h.liveRegistry.register({
          character: makeCharacter({ currentRoom: AWAY, ...person }),
          inventory: [],
        })
      },
    }
  }

  it('V4 배우자가 없으면 본인만 해제한다 // command11.c:1304', async () => {
    const h = pending()
    await h.answer(null)

    expect(h.findActiveByName.mock.calls).toEqual([[BRIDE_NAME]])
    expect(h.sent).toEqual(toGroom(result({ kind: 'spouseGone' })))
    expect(h.spouseOf(GROOM)).toBeNull()
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('V5 배우자가 접속하지 않았으면 거부한다 // command11.c:1313', async () => {
    const h = pending()
    await h.answer(FOUND)

    expect(h.sent).toEqual(toGroom(...rejected(MARRIAGE_TEXT.spouseOffline)))
    expect(h.spouseOf(GROOM)).toBe(BRIDE_NAME)
    expect(h.ledger.hasDivorceRequest(GROOM)).toBe(false)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it.each([null, FOUND])('조회 중 배우자가 접속하면 신청이 된다(V6)', async (found) => {
    const h = pending()
    h.enter({ _id: BRIDE, name: BRIDE_NAME, spouseName: GROOM_NAME })
    await h.answer(found)

    expect(h.sent).toEqual([
      noticeTo(BRIDE, { kind: 'divorceReceived', name: GROOM_NAME }),
      ...toGroom(result({ kind: 'divorceRequested' })),
    ])
    expect(h.ledger.hasDivorceRequest(GROOM)).toBe(true)
  })

  it('조회 중 신청해 둔 배우자가 접속하면 이혼하고 통지 → 공지 → 결과 순이다(V7)', async () => {
    const h = pending()
    h.ledger.requestDivorce(BRIDE)
    h.enter({ _id: BRIDE, name: BRIDE_NAME, spouseName: GROOM_NAME })
    await h.answer(null)

    expect(h.sent).toEqual([
      noticeTo(BRIDE, { kind: 'divorceAccepted', name: GROOM_NAME }),
      { to: BRIDE, event: DIVORCED },
      ...toGroom(result({ kind: 'divorced', name: BRIDE_NAME }), DIVORCED),
    ])
  })

  it('조회 중 신청해 둔 배우자가 접속해도 본인이 대기 중이면 거부만 받는다', async () => {
    const h = pending()
    h.deps.noticeCooldown.record(GROOM, NOW)
    h.ledger.requestDivorce(BRIDE)
    h.enter({ _id: BRIDE, name: BRIDE_NAME, spouseName: GROOM_NAME })
    await h.answer(null)

    expect(h.sent).toEqual(toGroom(...rejected('60초동안 기다리세요.')))
    expect([h.spouseOf(GROOM), h.spouseOf(BRIDE)]).toEqual([BRIDE_NAME, GROOM_NAME])
    expect(h.ledger.hasDivorceRequest(BRIDE)).toBe(true)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('조회 중 본인이 해제됐으면 미혼 거부다(V2)', async () => {
    const h = pending()
    h.enter({ _id: GROOM, name: GROOM_NAME, spouseName: null })
    await h.answer(null)

    expect(h.sent).toEqual(toGroom(...rejected(MARRIAGE_TEXT.notMarried)))
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('조회 중 배우자 이름이 바뀌면 앞선 조회로 해제하지 않는다(V5, C10)', async () => {
    const h = pending()
    h.enter({ _id: GROOM, name: GROOM_NAME, spouseName: '연적' })
    await h.answer(null)

    expect(h.sent).toEqual(toGroom(...rejected(MARRIAGE_TEXT.spouseOffline)))
    expect(h.spouseOf(GROOM)).toBe('연적')
    expect(h.findActiveByName).toHaveBeenCalledTimes(1)
  })

  it.each<['reject' | 'throw']>([['reject'], ['throw']])(
    '조회가 실패하면(%s) 기록하고 상태를 바꾸지 않는다',
    async (how) => {
      const h = setupMarriage(ALONE)
      h.findActiveByName.mockImplementation(() => {
        if (how === 'throw') throw new Error('db boom')
        return Promise.reject(new Error('db boom'))
      })

      expect(divorce(h)).toEqual([])
      await settle()

      expect(h.sent).toEqual(toGroom(INTERNAL))
      expect(h.spouseOf(GROOM)).toBe(BRIDE_NAME)
      expect(h.markCharacterDirty).not.toHaveBeenCalled()
      expect(h.logError).toHaveBeenCalledTimes(1)
      expect(JSON.stringify(h.logError.mock.calls)).not.toContain(BRIDE_NAME)
    },
  )

  it('조회 중 본인이 나가면 상태를 바꾸지 않고 error{internal}이다', async () => {
    const h = pending()
    h.liveRegistry.remove(GROOM)
    await h.answer(null)

    expect(h.sent).toEqual(toGroom(INTERNAL))
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('조회 중에 온 이혼은 앞 명령이 끝난 뒤 그때 상태로 판정한다', async () => {
    const h = pending()
    expect(divorce(h)).toEqual([])
    h.enter({ _id: BRIDE, name: BRIDE_NAME, spouseName: GROOM_NAME })
    await h.answer(null)

    expect(h.sent.slice(1)).toEqual(
      toGroom(result({ kind: 'divorceRequested' }), result({ kind: 'divorceCancelled' })),
    )
    expect(h.findActiveByName).toHaveBeenCalledTimes(1)
  })

  it('기다리던 이혼도 필요하면 다시 조회한다', async () => {
    const h = pending()
    divorce(h)
    await h.answer(FOUND)

    expect(h.findActiveByName).toHaveBeenCalledTimes(2)
    // 둘째 조회는 픽스처 기본값(없음)이라 해제된다.
    expect(h.sent).toEqual(
      toGroom(...rejected(MARRIAGE_TEXT.spouseOffline), result({ kind: 'spouseGone' })),
    )
  })

  it('대기열이 차면 조회를 더 쌓지 않고 바로 거부한다', async () => {
    const h = pending()
    for (let i = 0; i < BANK_LANE_MAX_QUEUED; i += 1) expect(divorce(h)).toEqual([])

    expect(divorce(h)).toEqual([
      expect.objectContaining({ type: 'error', code: 'rule_rejected', correlationId: 'm1' }),
    ])
    expect(h.findActiveByName).toHaveBeenCalledTimes(1)
    await h.fail()
  })
})
