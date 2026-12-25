import { describe, it, expect, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import { exitFlags, makeExitTo, makeRoom } from '../world/roomFixtures.testutil.js'
import { XCLOSD, XLOCKD } from '../world/door.js'
import { F_SET, PDINVI, PINVIS } from '../world/hexFlags.js'
import type { ResolveActorFlags } from '../world/occupantVisibility.js'
import type { ChannelDeliveryContext } from './channelPort.js'
import { createConnectionContext, type ConnectionContext } from './connection.js'
import { createSessionRegistry } from './sessionRegistry.js'
import { assembleRoomChannelPort } from './roomChannelPortAssembly.js'

/*
 * 방 채팅 화자 가림(#259 G2) — 화자가 수신자에게 투명(isInvisibleTo)이면 say·yell의 chat:said를
 * 화자 신원 null 쌍으로 보낸다. 표현(pose)도 말과 같이 가린다. 화자 본인·감지(PDINVI) 수신자는 이름 그대로다.
 * 소켓은 characterId 문자열 fake, flags 리졸버는 spy로 주입한다.
 */

const SPEAKER = 'char-speaker'
const BLIND = 'char-blind'
const SEER = 'char-seer'
const INVISIBLE = F_SET('', PINVIS)
const DETECTS = F_SET('', PDINVI)

interface Harness {
  readonly deliver: (ctx: ChannelDeliveryContext) => void
  readonly received: (characterId: string) => ServerEvent[]
  readonly resolveActorFlags: ReturnType<typeof vi.fn<ResolveActorFlags>>
  readonly logError: ReturnType<
    typeof vi.fn<(fields: Record<string, unknown>, msg: string) => void>
  >
}

function makeHarness(speakerFlags: string): Harness {
  const ids = [SPEAKER, BLIND, SEER]
  const room = makeRoom({ roomId: 1, occupants: new Set(ids) })
  const flagsById = new Map<string, string>([
    [SPEAKER, speakerFlags],
    [BLIND, ''],
    [SEER, DETECTS],
  ])
  const resolveActorFlags = vi.fn<ResolveActorFlags>((id) => flagsById.get(id) ?? '')
  const registry = createSessionRegistry()
  const socketByCtx = new Map<ConnectionContext, string>()
  for (const id of ids) {
    const ctx = createConnectionContext()
    registry.register(id, `acct-${id}`, ctx, () => {})
    socketByCtx.set(ctx, id)
  }
  const sent: Array<readonly [string, ServerEvent]> = []
  const logError = vi.fn<(fields: Record<string, unknown>, msg: string) => void>()
  const port = assembleRoomChannelPort<string>({
    resolveRoom: () => room,
    resolveRoomById: () => undefined,
    registry,
    resolveSocket: (connection) => socketByCtx.get(connection),
    safeSend: (socket, event) => {
      sent.push([socket, event])
      return true
    },
    resolveActorFlags,
    logger: { error: logError },
  })
  return {
    deliver: (ctx) => port.deliver(ctx),
    received: (characterId) => sent.filter(([s]) => s === characterId).map(([, e]) => e),
    resolveActorFlags,
    logError,
  }
}

function utterance(
  channel: ChannelDeliveryContext['channel'],
  target?: string,
): ChannelDeliveryContext {
  return {
    speaker: { accountId: 'acct-speaker', characterId: SPEAKER },
    speakerName: '가람',
    channel,
    text: '안녕',
    ...(target !== undefined ? { target } : {}),
  }
}

function named(channel: ChannelDeliveryContext['channel']): ServerEvent {
  return {
    type: 'chat:said',
    channel,
    speakerCharacterId: SPEAKER,
    speakerName: '가람',
    text: '안녕',
  }
}

function masked(channel: ChannelDeliveryContext['channel']): ServerEvent {
  return {
    type: 'chat:said',
    channel,
    speakerCharacterId: null,
    speakerName: null,
    text: '안녕',
  }
}

describe('assembleRoomChannelPort 투명 화자 가림 (#259 G2)', () => {
  it.each(['say', 'yell', 'pose'] as const)(
    '%s: 투명 화자는 비감지 수신자에게 null 쌍, 감지 수신자·화자 본인에게 이름으로 보낸다',
    (channel) => {
      const h = makeHarness(INVISIBLE)

      h.deliver(utterance(channel))

      expect(h.received(BLIND)).toEqual([masked(channel)])
      expect(h.received(SEER)).toEqual([named(channel)])
      expect(h.received(SPEAKER)).toEqual([named(channel)])
    },
  )

  it('pose의 target·text·channel은 가림과 무관하게 그대로 싣는다', () => {
    const h = makeHarness(INVISIBLE)

    h.deliver(utterance('pose', BLIND))

    expect(h.received(BLIND)).toEqual([{ ...masked('pose'), target: BLIND }])
    expect(h.received(SEER)).toEqual([{ ...named('pose'), target: BLIND }])
  })

  it('투명하지 않은 화자는 모든 멤버에게 이름으로 보낸다(회귀)', () => {
    const h = makeHarness('')

    h.deliver(utterance('say'))

    for (const id of [SPEAKER, BLIND, SEER]) {
      expect(h.received(id)).toEqual([named('say')])
    }
  })

  it('멤버 3명에 발화 1건이면 화자 flags는 1회만 합성한다', () => {
    const h = makeHarness(INVISIBLE)

    h.deliver(utterance('say'))

    const speakerReads = h.resolveActorFlags.mock.calls.filter(([id]) => id === SPEAKER)
    expect(speakerReads).toHaveLength(1)
  })

  it('발화가 2건이면 화자 flags를 발화마다 새로 합성한다(송신 시점 라이브 값)', () => {
    const h = makeHarness(INVISIBLE)

    h.deliver(utterance('say'))
    h.deliver(utterance('say'))

    const speakerReads = h.resolveActorFlags.mock.calls.filter(([id]) => id === SPEAKER)
    expect(speakerReads).toHaveLength(2)
  })

  it('화자가 투명하지 않으면 멤버 flags를 읽지 않는다', () => {
    const h = makeHarness('')

    h.deliver(utterance('yell'))

    const readIds = h.resolveActorFlags.mock.calls.map(([id]) => id)
    expect(readIds).toEqual([SPEAKER])
  })
})

describe('assembleRoomChannelPort 가림 판정 실패 (fail-closed)', () => {
  /** 로거 호출마다 식별 필드와 err가 Error인지를 뽑는다(메시지 문구는 고정하지 않는다). */
  function loggedFailures(h: Harness) {
    return h.logError.mock.calls.map(([{ err, ...fields }, msg]) => {
      expect(msg).toEqual(expect.stringContaining('가림'))
      return { ...fields, errIsError: err instanceof Error }
    })
  }

  it('화자 flags 합성이 던지면 화자 본인 외 모든 수신자에게 null 쌍으로 보내고 fan-out을 끝까지 잇는다', () => {
    const h = makeHarness(INVISIBLE)
    h.resolveActorFlags.mockImplementation(() => {
      throw new Error('flags 합성 실패')
    })

    expect(() => h.deliver(utterance('say'))).not.toThrow()

    expect(h.received(SPEAKER)).toEqual([named('say')])
    expect(h.received(BLIND)).toEqual([masked('say')])
    expect(h.received(SEER)).toEqual([masked('say')])
    // 판정 예외는 삼키지 않고 수신자마다 흔적을 남긴다(화자 본인은 판정하지 않는다).
    expect(loggedFailures(h)).toEqual([
      { characterId: BLIND, speakerId: SPEAKER, channel: 'say', errIsError: true },
      { characterId: SEER, speakerId: SPEAKER, channel: 'say', errIsError: true },
    ])
  })

  it('수신자 한 명의 flags 합성만 던지면 그 수신자만 null 쌍이고 나머지 판정은 그대로다', () => {
    const h = makeHarness(INVISIBLE)
    const base = h.resolveActorFlags.getMockImplementation()
    h.resolveActorFlags.mockImplementation((id) => {
      if (id === BLIND) throw new Error('flags 합성 실패')
      return base === undefined ? '' : base(id)
    })

    h.deliver(utterance('yell'))

    expect(h.received(BLIND)).toEqual([masked('yell')])
    expect(h.received(SEER)).toEqual([named('yell')])
    expect(h.received(SPEAKER)).toEqual([named('yell')])
    expect(loggedFailures(h)).toEqual([
      { characterId: BLIND, speakerId: SPEAKER, channel: 'yell', errIsError: true },
    ])
  })

  it('판정이 정상이면 로거를 부르지 않는다', () => {
    const h = makeHarness(INVISIBLE)

    for (const channel of ['say', 'yell', 'pose'] as const) {
      h.deliver(utterance(channel))
    }

    expect(h.logError).not.toHaveBeenCalled()
  })
})

describe('assembleRoomChannelPort 외침 인접 방 1홉 전파 (D6, c6:56-63)', () => {
  const ROOM_A = 1
  const ROOM_B = 2
  const ROOM_C = 3
  const A_OTHER = 'char-a-other'
  const B1 = 'char-b1'
  const B2 = 'char-b2'
  const C1 = 'char-c1'
  const ECHO: ServerEvent = { type: 'chat:yellEchoed', text: '안녕' }

  interface EchoHarness {
    readonly deliver: (ctx: ChannelDeliveryContext) => void
    readonly received: (characterId: string) => ServerEvent[]
  }

  function makeEchoHarness(options: {
    readonly exits: ReturnType<typeof makeExitTo>[]
    readonly missingRooms?: readonly number[]
    readonly speakerRoomMissing?: boolean
    readonly speakerFlags?: string
  }): EchoHarness {
    const roomA = makeRoom({
      roomId: ROOM_A,
      exits: options.exits,
      occupants: new Set([SPEAKER, A_OTHER]),
    })
    const roomB = makeRoom({ roomId: ROOM_B, occupants: new Set([B1, B2]) })
    const roomC = makeRoom({ roomId: ROOM_C, occupants: new Set([C1]) })
    const rooms = new Map([
      [ROOM_A, roomA],
      [ROOM_B, roomB],
      [ROOM_C, roomC],
    ])
    for (const id of options.missingRooms ?? []) rooms.delete(id)
    const ids = [SPEAKER, A_OTHER, B1, B2, C1]
    const registry = createSessionRegistry()
    const socketByCtx = new Map<ConnectionContext, string>()
    for (const id of ids) {
      const ctx = createConnectionContext()
      registry.register(id, `acct-${id}`, ctx, () => {})
      socketByCtx.set(ctx, id)
    }
    const sent: Array<readonly [string, ServerEvent]> = []
    const speakerFlags = options.speakerFlags ?? ''
    const port = assembleRoomChannelPort<string>({
      resolveRoom: () => (options.speakerRoomMissing === true ? undefined : roomA),
      resolveRoomById: (roomId) => rooms.get(roomId),
      registry,
      resolveSocket: (connection) => socketByCtx.get(connection),
      safeSend: (socket, event) => {
        sent.push([socket, event])
        return true
      },
      resolveActorFlags: (id) => (id === SPEAKER ? speakerFlags : ''),
      logger: { error: () => {} },
    })
    return {
      deliver: (ctx) => port.deliver(ctx),
      received: (characterId) => sent.filter(([s]) => s === characterId).map(([, e]) => e),
    }
  }

  const echoesOf = (events: ServerEvent[]) => events.filter((e) => e.type === 'chat:yellEchoed')

  it('같은 방 B로 가는 출구 2개와 현재 방으로 돌아오는 출구 1개면 B 점유자 각자에게 정확히 1회 보낸다', () => {
    const h = makeEchoHarness({
      exits: [makeExitTo('동', ROOM_B), makeExitTo('문', ROOM_B), makeExitTo('위', ROOM_A)],
    })

    h.deliver(utterance('yell'))

    expect(h.received(B1)).toEqual([ECHO])
    expect(h.received(B2)).toEqual([ECHO])
  })

  it('현재 방 점유자는 chat:said만 받고 chat:yellEchoed는 받지 않는다', () => {
    const h = makeEchoHarness({ exits: [makeExitTo('동', ROOM_B), makeExitTo('위', ROOM_A)] })

    h.deliver(utterance('yell'))

    expect(h.received(A_OTHER)).toEqual([named('yell')])
    expect(h.received(SPEAKER)).toEqual([named('yell')])
  })

  it('닫힌 문 플래그가 있는 출구의 방도 받는다', () => {
    const h = makeEchoHarness({
      exits: [makeExitTo('문', ROOM_B, exitFlags(XCLOSD, XLOCKD))],
    })

    h.deliver(utterance('yell'))

    expect(h.received(B1)).toEqual([ECHO])
    expect(h.received(B2)).toEqual([ECHO])
  })

  it('resolveRoomById가 undefined인 방은 건너뛰고 나머지 방은 받는다', () => {
    const h = makeEchoHarness({
      exits: [makeExitTo('동', ROOM_B), makeExitTo('서', ROOM_C)],
      missingRooms: [ROOM_B],
    })

    expect(() => h.deliver(utterance('yell'))).not.toThrow()

    expect(h.received(B1)).toEqual([])
    expect(h.received(C1)).toEqual([ECHO])
  })

  it.each(['say', 'pose'] as const)('%s는 인접 방으로 전파하지 않는다', (channel) => {
    const h = makeEchoHarness({ exits: [makeExitTo('동', ROOM_B), makeExitTo('서', ROOM_C)] })

    h.deliver(utterance(channel))

    expect(h.received(B1)).toEqual([])
    expect(h.received(B2)).toEqual([])
    expect(h.received(C1)).toEqual([])
    expect(echoesOf(h.received(A_OTHER))).toEqual([])
  })

  it('발화자 방이 미해석이면 아무것도 보내지 않는다', () => {
    const h = makeEchoHarness({
      exits: [makeExitTo('동', ROOM_B)],
      speakerRoomMissing: true,
    })

    h.deliver(utterance('yell'))

    for (const id of [SPEAKER, A_OTHER, B1, B2, C1]) {
      expect(h.received(id)).toEqual([])
    }
  })

  it('투명 화자의 외침도 인접 방에는 화자 필드 없는 익명 이벤트 그대로다', () => {
    const h = makeEchoHarness({ exits: [makeExitTo('동', ROOM_B)], speakerFlags: INVISIBLE })

    h.deliver(utterance('yell'))

    expect(h.received(B1)).toEqual([ECHO])
    expect(h.received(B1)[0]).not.toHaveProperty('speakerName')
    expect(h.received(B1)[0]).not.toHaveProperty('speakerCharacterId')
  })
})
