// WsClient lastError 상태 — 지워지고 유지되는 조건과 dismissError.
import { describe, it, expect, vi, afterEach } from 'vitest'
import type { ServerEvent } from 'shared'
import { PROTOCOL_VERSION, serverEventSchema } from 'shared'
import type { WsClient } from './wsClient.js'
import { makeRoom, roomEvent } from '../test/roomFixtures.testutil.js'
import { SERVER_EVENT_SAMPLES, SERVER_EVENT_TYPES } from '../test/serverEventSamples.testutil.js'
import { makeHarness } from '../test/wsHarness.testutil.js'
import { clearsTransientErrorOn } from './errorLifetime.js'

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

type ErrorFrame = Extract<ServerEvent, { type: 'error' }>
type Code = ErrorFrame['code']

function errorEvent(code: Code, message = `${code} message`): ErrorFrame {
  return { type: 'error', code, message }
}

const SYSTEM_HELLO: ServerEvent = { type: 'system:hello', protocolVersion: PROTOCOL_VERSION }
const CHARACTER_LIST: ServerEvent = {
  type: 'session:characterList',
  characters: [{ characterId: 'c1', name: '타이', class: 1, race: 1, level: 1 }],
}

/** 일시 오류를 지우는 이벤트 전부. 어느 타입이 드는지는 errorLifetime.test.ts가 정한다. */
const TRANSIENT_CLEARING_TYPES = SERVER_EVENT_TYPES.filter((type) =>
  clearsTransientErrorOn(SERVER_EVENT_SAMPLES[type]),
)

describe('WsClient lastError lifetime', () => {
  const COMBAT_ATTACKED: Extract<ServerEvent, { type: 'combat:attacked' }> = {
    type: 'combat:attacked',
    targetInstanceId: 'm1',
    targetName: '들쥐',
    hit: true,
    damage: 5,
    critical: false,
    fumble: false,
    died: false,
    attacks: [],
    targetHealth: { cells: 8, tier: 'yellow' },
  }

  // sticky 오류가 남는지 볼 해제 이벤트 6종 — 전부 serverEventSchema를 통과해야 한다(통과하지 않으면
  // receive-validation으로 빠져 해제가 아닌 이유로 남는다). 아래 'payload fixtures' 케이스가 이를 단정한다.
  const CLEARING_EVENTS: readonly [string, ServerEvent][] = [
    ['world:room', roomEvent(makeRoom())],
    ['session:entered', { type: 'session:entered', characterId: 'c1' }],
    ['session:resumed', { type: 'session:resumed', characterId: 'c1' }],
    [
      'progress:trained',
      {
        type: 'progress:trained',
        level: 2,
        levelsGained: 1,
        experience: 100,
        gold: 50,
        hpCurrent: 30,
        mpCurrent: 10,
        stats: [10, 11, 12, 13, 14],
        prestige: 'none',
      },
    ],
    [
      'progress:studied',
      {
        type: 'progress:studied',
        spellNo: 3,
        spellName: '화염',
        spells: Array.from({ length: 16 }, () => 0),
        consumedObjectId: 'o1',
      },
    ],
    ['combat:attacked', COMBAT_ATTACKED],
  ]

  const WORLD_PRESENCE: ServerEvent = {
    type: 'world:presence',
    roomId: makeRoom().roomId,
    subject: { kind: 'player', characterId: 'c2', name: '개발전사' },
    change: { change: 'moved-in', announce: true },
  }

  // 공격 관찰자 통지 — 같은 방 다른 플레이어가 기본 방(makeRoom)의 들쥐(m1)를 처치했다.
  const COMBAT_OBSERVED: Extract<ServerEvent, { type: 'combat:observed' }> = {
    type: 'combat:observed',
    attacker: { characterId: 'c2', name: '개발전사' },
    targetInstanceId: 'm1',
    targetName: '들쥐',
    hit: true,
    damage: 5,
    critical: false,
    died: true,
    attacks: [
      {
        hit: true,
        damage: 5,
        critical: false,
        fumble: false,
        durabilityHit: false,
        weaponDropped: false,
      },
    ],
  }

  // 선공 시작 통지 — 기본 방(makeRoom)의 들쥐(m1)가 이 클라이언트 캐릭터(c1)에게 적대를 걸었다.
  const COMBAT_AGGRO: Extract<ServerEvent, { type: 'combat:aggro' }> = {
    type: 'combat:aggro',
    creature: { instanceId: 'm1', name: '들쥐' },
    target: { characterId: 'c1', name: '개발전사' },
  }

  // 해제 집합에서 제외된 비오류 이벤트 10종.
  const NON_CLEARING_EVENTS: readonly [string, ServerEvent][] = [
    ['world:presence', WORLD_PRESENCE],
    [
      'chat:said',
      {
        type: 'chat:said',
        channel: 'say',
        speakerCharacterId: 'c2',
        speakerName: '가람',
        text: '안녕',
      },
    ],
    [
      'character:stats',
      {
        type: 'character:stats',
        hpCurrent: 20,
        hpMax: 30,
        mpCurrent: 5,
        mpMax: 10,
        experience: 100,
        level: 2,
        stats: [10, 11, 12, 13, 14],
        gold: 50,
        class: 4,
        name: '나래',
        title: null,
      },
    ],
    ['system:hello', SYSTEM_HELLO],
    ['system:reload', { type: 'system:reload', reason: '월드 리로드' }],
    ['debug:echo:result', { type: 'debug:echo:result', text: 'pong' }],
    ['session:characterList', CHARACTER_LIST],
    ['combat:observed', COMBAT_OBSERVED],
    ['combat:aggro', COMBAT_AGGRO],
    ['world:wandered', SERVER_EVENT_SAMPLES['world:wandered']],
  ]

  // 연결·open을 마치고, world:room으로 방을 세운 뒤 선행 오류를 받은 하네스.
  function harnessWithError(code: Code | null) {
    const h = makeHarness()
    h.client.connect()
    h.last().fireOpen()
    h.last().emit(roomEvent(makeRoom()))
    if (code !== null) h.last().emit(errorEvent(code))
    return h
  }

  function lastErrorCode(client: WsClient): Code | null {
    return client.getSnapshot().session.lastError?.code ?? null
  }

  // 유지 사례 — 오류 유지와 함께 정상 수신(새 errors 없음, events 마지막 type 일치)을 단정한다.
  function expectRetainedWithNormalReceive(
    h: ReturnType<typeof makeHarness>,
    event: ServerEvent,
    code: Code,
  ): void {
    const errorsBefore = h.client.getSnapshot().errors.length
    h.last().emit(event)
    const after = h.client.getSnapshot()
    expect(after.errors).toHaveLength(errorsBefore)
    expect(after.events[after.events.length - 1]?.event.type).toBe(event.type)
    expect(after.session.lastError?.code).toBe(code)
  }

  it.each([...CLEARING_EVENTS, ...NON_CLEARING_EVENTS])(
    'payload fixture %s passes serverEventSchema',
    (_type, event) => {
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    },
  )

  it.each(TRANSIENT_CLEARING_TYPES)('A clears a transient rule_rejected on %s', (type) => {
    const { client, last } = harnessWithError('rule_rejected')
    expect(lastErrorCode(client)).toBe('rule_rejected')
    last().emit(SERVER_EVENT_SAMPLES[type])
    expect(client.getSnapshot().session.lastError).toBeNull()
  })

  it.each(CLEARING_EVENTS.map(([t, e], i) => [`B${i + 1}`, t, e] as const))(
    '%s keeps a sticky unauthorized on %s',
    (_id, _type, event) => {
      const h = harnessWithError('unauthorized')
      expectRetainedWithNormalReceive(h, event, 'unauthorized')
    },
  )

  it('B8 keeps a sticky forbidden on world:room', () => {
    const h = harnessWithError('forbidden')
    expectRetainedWithNormalReceive(h, roomEvent(makeRoom()), 'forbidden')
  })

  it.each(NON_CLEARING_EVENTS.map(([t, e], i) => [`C${i + 1}`, t, e] as const))(
    '%s keeps a transient rule_rejected on non-clearing %s',
    (_id, _type, event) => {
      const h = harnessWithError('rule_rejected')
      expectRetainedWithNormalReceive(h, event, 'rule_rejected')
    },
  )

  it('C1b world:presence actually applies to the current room while keeping rule_rejected', () => {
    const { client, last } = harnessWithError('rule_rejected')
    last().emit(WORLD_PRESENCE)
    expect(client.getSnapshot().room?.occupants).toContainEqual({
      characterId: 'c2',
      name: '개발전사',
    })
    expect(lastErrorCode(client)).toBe('rule_rejected')
  })

  // D9 — combat:observed는 lastError를 지우지 않고 방 상태도 고치지 않는다(D12). 처치 뒤 같은 방
  // world:room이 와야 lastError가 지워지고 몬스터 목록이 새 스냅샷으로 바뀐다.
  it('C8b keeps rule_rejected and creatures on combat:observed, then world:room clears and replaces', () => {
    const h = harnessWithError('rule_rejected')
    const creaturesBefore = h.client.getSnapshot().room?.creatures
    expect(creaturesBefore).toHaveLength(1)
    expectRetainedWithNormalReceive(h, COMBAT_OBSERVED, 'rule_rejected')
    expect(h.client.getSnapshot().room?.creatures).toEqual(creaturesBefore)
    h.last().emit(roomEvent(makeRoom({ creatures: [] })))
    const after = h.client.getSnapshot()
    expect(after.session.lastError).toBeNull()
    expect(after.room?.roomId).toBe(makeRoom().roomId)
    expect(after.room?.creatures).toEqual([])
  })

  // 틱 경로 방 갱신(refresh: true) — 이동이 거부된 직후 배회 몬스터가 스폰·퇴장해도 몬스터 목록만 바꾸고
  // 이동 실패의 lastError는 남긴다. 표지는 전송 메타라 방 상태에 저장하지 않는다.
  it('C9 world:room refresh replaces creatures but keeps a transient rule_rejected', () => {
    const h = harnessWithError('rule_rejected')
    const refreshed = roomEvent(makeRoom({ creatures: [] }))
    expectRetainedWithNormalReceive(h, { ...refreshed, refresh: true }, 'rule_rejected')
    const room = h.client.getSnapshot().room
    expect(room?.roomId).toBe(makeRoom().roomId)
    expect(room?.creatures).toEqual([])
    expect(room).not.toHaveProperty('refresh')
  })

  it('C9b world:room refresh replaces occupants changed by a presence', () => {
    const h = harnessWithError('rule_rejected')
    h.last().emit(WORLD_PRESENCE)
    expect(h.client.getSnapshot().room?.occupants).not.toEqual(makeRoom().occupants)
    h.last().emit({ ...roomEvent(makeRoom({ creatures: [] })), refresh: true })
    expect(h.client.getSnapshot().room?.creatures).toEqual([])
    expect(h.client.getSnapshot().room?.occupants).toEqual(makeRoom().occupants)
  })

  it('D1 replaces a transient rule_rejected with a newer transient session_state', () => {
    const { client, last } = harnessWithError('rule_rejected')
    last().emit(errorEvent('session_state', 'bad state'))
    expect(client.getSnapshot().session.lastError).toEqual({
      code: 'session_state',
      message: 'bad state',
    })
  })

  it('D1b replaces a transient server error with a newer local rejection', () => {
    const { client } = harnessWithError('internal')
    client.rejectLocally('새 거절')
    expect(client.getSnapshot().session.lastError).toEqual({
      code: 'rule_rejected',
      message: '새 거절',
    })
  })

  it('D2 does not overwrite a sticky unauthorized with a transient rule_rejected', () => {
    const { client, last } = harnessWithError('unauthorized')
    last().emit(errorEvent('rule_rejected'))
    expect(client.getSnapshot().session.lastError).toEqual({
      code: 'unauthorized',
      message: 'unauthorized message',
    })
  })

  it('D3 replaces a sticky unauthorized with a newer sticky forbidden', () => {
    const { client, last } = harnessWithError('unauthorized')
    last().emit(errorEvent('forbidden', 'no rights'))
    expect(client.getSnapshot().session.lastError).toEqual({
      code: 'forbidden',
      message: 'no rights',
    })
  })

  it('D4 replaces a transient rule_rejected with a sticky forbidden', () => {
    const { client, last } = harnessWithError('rule_rejected')
    last().emit(errorEvent('forbidden'))
    expect(lastErrorCode(client)).toBe('forbidden')
  })

  it('D5 sets unauthorized when there is no previous lastError', () => {
    const { client, last } = harnessWithError(null)
    expect(client.getSnapshot().session.lastError).toBeNull()
    last().emit(errorEvent('unauthorized'))
    expect(lastErrorCode(client)).toBe('unauthorized')
  })

  // E2·E3 — 재연결 시퀀스를 단계별로 진행하며 각 단계의 lastError를 단정한다.
  function runReconnectSequence(code: Code, expectedAfterList: Code | null): void {
    const { client, created, last } = harnessWithError(code)
    client.reconnect()
    expect(created).toHaveLength(2)
    last().fireOpen()
    expect(lastErrorCode(client)).toBe(code)
    last().emit(SYSTEM_HELLO)
    expect(lastErrorCode(client)).toBe(code)
    last().emit(CHARACTER_LIST)
    expect(lastErrorCode(client)).toBe(expectedAfterList)
  }

  it('E2 keeps rule_rejected received before entering the game through reconnect until the character list opens the select screen', () => {
    runReconnectSequence('rule_rejected', null)
  })

  it('E3 keeps unauthorized through the whole reconnect sequence including the list', () => {
    runReconnectSequence('unauthorized', 'unauthorized')
  })

  it('E4 clears rule_rejected after combat:attacked followed by world:room (kill success)', () => {
    const { client, last } = harnessWithError('rule_rejected')
    last().emit({ ...COMBAT_ATTACKED, died: true })
    last().emit(roomEvent(makeRoom({ creatures: [] })))
    expect(client.getSnapshot().session.lastError).toBeNull()
  })

  describe.each(['session:entered', 'session:resumed'] as const)(
    '%s 뒤에 끊겼다가 이을 때',
    (type) => {
      /** 게임 중에 오류를 받고 다시 붙어 hello까지 받는다. */
      function reconnectInGame(code: Code) {
        const h = harnessWithError(null)
        h.last().emit({ type, characterId: 'c1' })
        h.last().emit(errorEvent(code))
        h.client.reconnect()
        h.last().fireOpen()
        expect(lastErrorCode(h.client)).toBe(code)
        const seen: (Code | null)[] = []
        h.client.subscribe(() => {
          if (h.client.getSnapshot().session.phase === 'negotiating')
            seen.push(lastErrorCode(h.client))
        })
        h.last().emit(SYSTEM_HELLO)
        return { ...h, seen }
      }

      it('E5 게임 중의 거절은 협상을 시작하는 그때 지우고 로그의 줄은 남긴다', () => {
        const { client, seen } = reconnectInGame('rule_rejected')
        expect(seen).toEqual([null])
        expect(client.getSnapshot().events.map(({ event }) => event)).toContainEqual(
          errorEvent('rule_rejected'),
        )
      })

      it('E6 다른 일시 오류와 권한 오류는 협상하는 동안 남기고, 이으면 일시 오류만 지운다', () => {
        for (const [code, after] of [
          ['internal', null],
          ['forbidden', 'forbidden'],
        ] as const) {
          const { client, last } = reconnectInGame(code)
          expect(lastErrorCode(client)).toBe(code)
          last().emit({ type: 'session:resumed', characterId: 'c1' })
          expect(lastErrorCode(client)).toBe(after)
        }
      })
    },
  )

  it('E7 선택 화면에서 받은 거절은 다시 협상하는 동안에도 남긴다', () => {
    const { client, last } = harnessWithError(null)
    last().emit(CHARACTER_LIST)
    last().emit(errorEvent('rule_rejected'))
    client.reconnect()
    last().fireOpen()
    last().emit(SYSTEM_HELLO)
    expect(lastErrorCode(client)).toBe('rule_rejected')
  })

  it('F1 does not replace the session object on combat:attacked when lastError is null', () => {
    const { client, last } = harnessWithError(null)
    const before = client.getSnapshot().session
    last().emit(COMBAT_ATTACKED)
    expect(client.getSnapshot().session).toBe(before)
  })

  it('F2 does not replace the session object on combat:attacked when lastError is sticky', () => {
    const { client, last } = harnessWithError('unauthorized')
    const before = client.getSnapshot().session
    last().emit(COMBAT_ATTACKED)
    expect(client.getSnapshot().session).toBe(before)
  })
})

describe('WsClient dismissError', () => {
  function connectedWithError(code: 'rule_rejected' | 'unauthorized' | null) {
    const h = makeHarness()
    h.client.connect()
    h.last().fireOpen()
    if (code !== null) h.last().emit(errorEvent(code))
    return h
  }

  it.each(['rule_rejected', 'unauthorized'] as const)(
    'clears a %s lastError regardless of lifetime',
    (code) => {
      const { client } = connectedWithError(code)
      client.dismissError()
      expect(client.getSnapshot().session.lastError).toBeNull()
    },
  )

  it('does not notify listeners or replace the snapshot when lastError is null', () => {
    const { client } = connectedWithError(null)
    const listener = vi.fn()
    client.subscribe(listener)
    const before = client.getSnapshot()
    client.dismissError()
    expect(listener).toHaveBeenCalledTimes(0)
    expect(client.getSnapshot()).toBe(before)
  })

  it('leaves a previously held snapshot untouched and hands out a new session object', () => {
    const { client } = connectedWithError('rule_rejected')
    const before = client.getSnapshot()
    client.dismissError()
    const after = client.getSnapshot()
    expect(before.session.lastError).toEqual({
      code: 'rule_rejected',
      message: 'rule_rejected message',
    })
    expect(after.session).not.toBe(before.session)
    expect(after.session.lastError).toBeNull()
  })
})
