import { describe, it, expect, vi } from 'vitest'
import type { Character, RoomNode, ServerEvent } from 'shared'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import {
  makeExitTo,
  makeItem,
  makeCreature,
  makeRoom as makeRoomBase,
  flagsHex,
  NO_FLAGS,
} from '../world/roomFixtures.testutil.js'
import { F_ISSET, MINVIS, PDINVI, PHIDDN } from '../world/hexFlags.js'
import { resolveRoomCreature } from '../world/roomTargetResolvers.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { createConnectionContext, type ConnectionContext } from './connection.js'
import { createSessionRegistry } from './sessionRegistry.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createMoveHandler } from './handlers/move.js'
import { createHideHandler } from './handlers/hide.js'
import { buildSessionLiveWorld } from './liveWorldBinding.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import type { ChannelDeliveryContext, ChannelPort } from './channelPort.js'
import type { ActorContext } from './actorContext.js'
import {
  createLiveWorldWiring,
  assembleRoomChannelPort,
  createSendToCharacter,
  type LiveWorldWiringBundle,
} from './liveWorldWiring.js'
import type { UpDmgExpiryWiringDeps } from './upDmgExpiryWiring.js'

// 만료 슬롯 처리기 생성 pass-through spy — `.harness/rules/testing.md` "비즈니스 로직 mock 금지"의 문서화된
// 예외다(combatWiring.test.ts 관례). 처리기는 루틴을 클로저에 가둬 슬롯 쪽 참조를 관찰할 창구가 없으므로,
// 생성 인자만 잡아 두고 실제 구현에 위임한다(동작 불변). 잠력격발 명령 deps와의 참조 동일성(D21)에 쓴다.
const expiryHandlerSpy = vi.hoisted(() => ({ deps: [] as UpDmgExpiryWiringDeps[] }))
vi.mock('./upDmgExpiryWiring.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./upDmgExpiryWiring.js')>()
  return {
    ...actual,
    createUpDmgExpiryHandler: (deps: UpDmgExpiryWiringDeps) => {
      expiryHandlerSpy.deps.push(deps)
      return actual.createUpDmgExpiryHandler(deps)
    },
  }
})

/**
 * liveWorldWiring — 라이브 월드 의존 묶음을 진입 코어·이동·수명 어댑터·방 리졸버로 파생하는 순수 팩토리
 * (Story 7). 팩토리는 transport 없이 단위 테스트 가능해야 하며(#5), transport 결합은 assembleRoomChannelPort
 * 하나에 격리한다. 채팅 전파는 wiring 레벨(2세션 하네스 아님)로 검증한다(#6).
 */
function makeCharacter(id: string, currentRoom: number): Character {
  return {
    _id: id,
    name: '테스토스',
    class: 4,
    race: 1,
    stats: [16, 18, 12, 10, 14],
    gold: 100,
    currentRoom,
    hpCurrent: 42,
    mpCurrent: 15,
    level: 7,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 2,
    accountId: 'acct-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
  }
}

function makeRoom(
  roomId: number,
  occupantIds: readonly string[] = [],
  exits: readonly { name: string; targetRoomId: number }[] = [],
  overrides: Partial<RoomNode> = {},
): RoomNode {
  return makeRoomBase({
    roomId,
    name: `방-${roomId}`,
    shortDesc: '',
    longDesc: '',
    exits: exits.map(({ name, targetRoomId }) => makeExitTo(name, targetRoomId)),
    occupants: new Set<string>(occupantIds),
    ...overrides,
  })
}

/** 하네스가 고정으로 쓰는 현재 절대 틱 — P-flag 합성 시점 seam의 값이다. */
const NOW_TICK = 7

type BundleHarness = {
  bundle: LiveWorldWiringBundle
  worldGraph: Map<number, RoomNode>
  liveRegistry: ReturnType<typeof createLiveCharacterRegistry>
  markDirty: ReturnType<typeof vi.fn>
  markDirtyRelocating: ReturnType<typeof vi.fn>
  onRoomEntered: ReturnType<typeof vi.fn>
  onRoomLeft: ReturnType<typeof vi.fn>
  warn: ReturnType<typeof vi.fn>
  error: ReturnType<typeof vi.fn>
  findById: ReturnType<typeof vi.fn>
  peekPending: ReturnType<typeof vi.fn>
  peekPendingObjects: ReturnType<typeof vi.fn>
  now: ReturnType<typeof vi.fn>
}

function makeBundle(worldGraph: Map<number, RoomNode>, character?: Character): BundleHarness {
  const liveRegistry = createLiveCharacterRegistry()
  const markDirty = vi.fn()
  const markDirtyRelocating = vi.fn()
  const onRoomEntered = vi.fn()
  const onRoomLeft = vi.fn()
  const warn = vi.fn()
  const error = vi.fn()
  const findById = vi.fn((_id: string) => Promise.resolve(character ?? null))
  const peekPending = vi.fn((_collection: string, _id: string): unknown => undefined)
  const peekPendingObjects = vi.fn((): ReadonlyArray<unknown> => [])
  const hydrateInventory = vi.fn((_id: string) => Promise.resolve([]))
  const now = vi.fn(() => NOW_TICK)

  const bundle: LiveWorldWiringBundle = {
    worldGraph,
    liveRegistry,
    characterRepo: { findById, hydrateInventory },
    // 사망 seam 원재료 — 이 하네스는 소환·리스폰 경로를 검증하지 않아 빈 인덱스와 신규 발급기를 싣는다.
    spawnTemplates: new Map(),
    alloc: createInstanceIdAllocator(),
    markDirty,
    markDirtyRelocating,
    peekPending,
    peekPendingObjects,
    currentHour: () => 12,
    now,
    onRoomEntered,
    onRoomLeft,
    logger: { warn, error },
  }
  return {
    bundle,
    worldGraph,
    liveRegistry,
    markDirty,
    markDirtyRelocating,
    onRoomEntered,
    onRoomLeft,
    warn,
    error,
    findById,
    peekPending,
    peekPendingObjects,
    now,
  }
}

/**
 * presence 방송기 연결 — 팩토리가 방송기를 **한 번** 만들어 이동(tryMoveDeps)·진입(entry.place)·
 * 종료(entry.release) 세 경로에 같은 인스턴스를 넣는지를, 전송 인자로 준 하나의 `sendToCharacter`
 * 스파이에 세 종류 통지가 모두 도달하는 것으로 확인한다.
 */
describe('createLiveWorldWiring — presence 방송기 연결', () => {
  type SendSpy = ReturnType<typeof vi.fn<(characterId: string, event: ServerEvent) => void>>

  /** 수신자별 presence 이벤트만 골라 낸다. */
  function presenceTo(spy: SendSpy, characterId: string): ServerEvent[] {
    return spy.mock.calls
      .filter(([to, event]) => to === characterId && event.type === 'world:presence')
      .map(([, event]) => event)
  }

  /** 출발 방 100(char-1 이동자·char-2 관찰자) —'동'→ 도착 방 200(char-3 관찰자). */
  function makePresenceWorld(): {
    h: BundleHarness
    roomFrom: RoomNode
    roomTo: RoomNode
  } {
    const roomFrom = makeRoom(100, ['char-1', 'char-2'], [{ name: '동', targetRoomId: 200 }])
    const roomTo = makeRoom(200, ['char-3'], [{ name: '서', targetRoomId: 100 }])
    const h = makeBundle(
      new Map<number, RoomNode>([
        [100, roomFrom],
        [200, roomTo],
      ]),
    )
    h.liveRegistry.register({ character: makeCharacter('char-1', 100), inventory: [] })
    h.liveRegistry.register({ character: makeCharacter('char-2', 100), inventory: [] })
    h.liveRegistry.register({ character: makeCharacter('char-3', 200), inventory: [] })
    return { h, roomFrom, roomTo }
  }

  it('전송 인자를 주면 이동 시 출발 방 점유자에게 moved-out, 도착 방 점유자에게 moved-in을 보낸다', () => {
    const { h } = makePresenceWorld()
    const sendToCharacter: SendSpy = vi.fn()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter })
    createMoveHandler(wiring.moveDeps)(
      { type: 'world:move', direction: '동' },
      { accountId: 'acct-1', characterId: 'char-1' },
    )

    expect(presenceTo(sendToCharacter, 'char-2')).toEqual([
      {
        type: 'world:presence',
        roomId: 100,
        subject: { kind: 'player', characterId: 'char-1', name: '테스토스' },
        change: { change: 'moved-out', direction: '동', announce: true, fled: false },
      },
    ])
    expect(presenceTo(sendToCharacter, 'char-3')).toEqual([
      {
        type: 'world:presence',
        roomId: 200,
        subject: { kind: 'player', characterId: 'char-1', name: '테스토스' },
        change: { change: 'moved-in', announce: true },
      },
    ])
    // 이동자 자신은 자기 통지를 받지 않는다.
    expect(presenceTo(sendToCharacter, 'char-1')).toEqual([])
  })

  it('같은 sendToCharacter로 진입(entry.place)은 entered, 종료(lifecyclePort)는 exited를 보낸다', () => {
    const { h } = makePresenceWorld()
    const sendToCharacter: SendSpy = vi.fn()
    const newcomer = makeCharacter('char-9', 100)

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter })
    wiring.liveWorldBinding.entry.place({ character: newcomer, inventory: [] })

    const subject = { kind: 'player', characterId: 'char-9', name: '테스토스' }
    expect(presenceTo(sendToCharacter, 'char-2')).toEqual([
      {
        type: 'world:presence',
        roomId: 100,
        subject,
        change: { change: 'entered', announce: true },
      },
    ])

    sendToCharacter.mockClear()
    wiring.lifecyclePort.onSessionEnd({
      accountId: 'acct-1',
      characterId: 'char-9',
      reason: 'shutdown',
    })

    expect(presenceTo(sendToCharacter, 'char-2')).toEqual([
      {
        type: 'world:presence',
        roomId: 100,
        subject,
        change: { change: 'exited', announce: false },
      },
    ])
    // 다른 방(200) 점유자에게는 가지 않는다.
    expect(presenceTo(sendToCharacter, 'char-3')).toEqual([])
  })

  it('releaseStealth는 같은 레지스트리·마킹·presence 방송기로 활성 은신을 풀고 관찰자에게 revealed를 보낸다(#247)', () => {
    const { h } = makePresenceWorld()
    h.liveRegistry.register({
      character: { ...makeCharacter('char-1', 100), hidden: { until: NOW_TICK } },
      inventory: [],
    })
    const sendToCharacter: SendSpy = vi.fn()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter })
    const released = wiring.releaseStealth('char-1')

    expect(released?.character.hidden).toBeNull()
    expect(h.liveRegistry.get('char-1')).toBe(released)
    expect(h.markDirty).toHaveBeenCalledTimes(1)
    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ hidden: null }),
    )
    expect(presenceTo(sendToCharacter, 'char-2')).toEqual([
      {
        type: 'world:presence',
        roomId: 100,
        subject: { kind: 'player', characterId: 'char-1', name: '테스토스' },
        change: { change: 'revealed', announce: false },
      },
    ])
    expect(presenceTo(sendToCharacter, 'char-1')).toEqual([])
    expect(presenceTo(sendToCharacter, 'char-3')).toEqual([])
  })

  it('tryMoveDeps는 숨어와 같은 stealthRng를 싣고 releaseStealth가 같은 해제 헬퍼로 은신을 푼다(#247)', () => {
    const { h } = makePresenceWorld()
    h.liveRegistry.register({
      character: { ...makeCharacter('char-1', 100), hidden: { until: NOW_TICK } },
      inventory: [],
    })
    const sendToCharacter: SendSpy = vi.fn()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter })
    wiring.moveDeps.tryMoveDeps.releaseStealth({ characterId: 'char-1', currentRoomId: 100 })

    expect(wiring.moveDeps.tryMoveDeps.stealthRng).toBe(wiring.hideDeps.stealthRng)
    expect(h.liveRegistry.get('char-1')?.character.hidden).toBeNull()
    expect(presenceTo(sendToCharacter, 'char-2')).toEqual([
      expect.objectContaining({ change: { change: 'revealed', announce: false } }),
    ])
  })

  it('getDeps·studyDeps는 묶음의 releaseStealth와 같은 해제 헬퍼 참조를 싣는다(#247 #3)', () => {
    const { h } = makePresenceWorld()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(wiring.getDeps.releaseStealth).toBe(wiring.releaseStealth)
    expect(wiring.studyDeps.releaseStealth).toBe(wiring.releaseStealth)
  })

  it('attackDeps·castDeps·fleeDeps는 묶음의 releaseStealth와 같은 해제 헬퍼 참조를 싣는다(#247 #3)', () => {
    const { h } = makePresenceWorld()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(wiring.attackDeps.releaseStealth).toBe(wiring.releaseStealth)
    expect(wiring.castDeps.releaseStealth).toBe(wiring.releaseStealth)
    expect(wiring.fleeDeps.releaseStealth).toBe(wiring.releaseStealth)
  })

  it('hideDeps는 다른 명령 deps와 같은 레지스트리·마킹·방 리졸버·이름 리졸버·방 송신기를 싣는다(#247 #3)', () => {
    const { h } = makePresenceWorld()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(wiring.hideDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.hideDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    expect(wiring.hideDeps.resolveRoom).toBe(wiring.resolveRoom)
    expect(wiring.hideDeps.resolveCharacterName).toBe(wiring.getDeps.resolveCharacterName)
    expect(wiring.hideDeps.sendToRoom).toBe(wiring.getDeps.sendToRoom)
    expect(wiring.hideDeps.now).toBe(h.bundle.now)
  })

  it('숨어 성공은 같은 presence 방송기·전송 함수로 관찰자에게 hideObserved와 concealed를 보낸다(#247)', () => {
    const { h } = makePresenceWorld()
    const sendToCharacter: SendSpy = vi.fn()
    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter })

    const result = createHideHandler({ ...wiring.hideDeps, stealthRng: () => 1 })(
      { type: 'world:hide' },
      { accountId: 'acct-1', characterId: 'char-1' },
    )

    expect(result).toEqual([{ type: 'world:hid', succeeded: true }])
    expect(h.liveRegistry.get('char-1')?.character.hidden).toEqual({ until: NOW_TICK + 300 })
    const toObserver = sendToCharacter.mock.calls
      .filter(([to]) => to === 'char-2')
      .map(([, event]) => event)
    expect(toObserver).toEqual([
      {
        type: 'world:hideObserved',
        actor: { characterId: 'char-1', name: '테스토스' },
        succeeded: true,
      },
      {
        type: 'world:presence',
        roomId: 100,
        subject: { kind: 'player', characterId: 'char-1', name: '테스토스' },
        change: { change: 'concealed', announce: false },
      },
    ])
    expect(sendToCharacter.mock.calls.filter(([to]) => to === 'char-1')).toEqual([])
  })

  it('세션 종결(entry.release)은 숨어 대기를 지운다(#247 D4)', () => {
    const { h } = makePresenceWorld()
    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })
    createHideHandler({ ...wiring.hideDeps, stealthRng: () => 100 })(
      { type: 'world:hide' },
      { accountId: 'acct-1', characterId: 'char-1' },
    )
    expect(wiring.hideDeps.cooldowns.remaining('char-1', NOW_TICK)).toBe(15)

    wiring.liveWorldBinding.entry.release('char-1')

    expect(wiring.hideDeps.cooldowns.remaining('char-1', NOW_TICK)).toBe(0)
  })

  it('전송 인자가 없으면 이동·진입·종료가 예외 없이 끝나고 점유 상태가 갱신된다', () => {
    const { h, roomFrom, roomTo } = makePresenceWorld()

    const wiring = createLiveWorldWiring(h.bundle)

    expect(() =>
      createMoveHandler(wiring.moveDeps)(
        { type: 'world:move', direction: '동' },
        { accountId: 'acct-1', characterId: 'char-1' },
      ),
    ).not.toThrow()
    expect(roomTo.occupants.has('char-1')).toBe(true)
    expect(roomFrom.occupants.has('char-1')).toBe(false)

    expect(() =>
      wiring.liveWorldBinding.entry.place({
        character: makeCharacter('char-9', 100),
        inventory: [],
      }),
    ).not.toThrow()
    expect(roomFrom.occupants.has('char-9')).toBe(true)

    expect(() =>
      wiring.lifecyclePort.onSessionEnd({
        accountId: 'acct-1',
        characterId: 'char-9',
        reason: 'shutdown',
      }),
    ).not.toThrow()
    expect(roomFrom.occupants.has('char-9')).toBe(false)
  })
})

describe('createLiveWorldWiring — 잠력격발 명령 deps(#249)', () => {
  it('upDmgDeps.upDmgExpiry는 만료 슬롯 처리기가 받은 루틴·노출 루틴과 같은 참조다(D21)', () => {
    const h = makeBundle(new Map([[5, makeRoom(5)]]))
    expiryHandlerSpy.deps.length = 0

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(expiryHandlerSpy.deps).toHaveLength(1)
    expect(expiryHandlerSpy.deps[0]?.expire).toBe(wiring.upDmgExpiry)
    expect(wiring.upDmgDeps.upDmgExpiry).toBe(wiring.upDmgExpiry)
  })

  it('upDmgDeps는 다른 명령 deps와 같은 레지스트리·마킹·방 리졸버·이름 리졸버·방 송신기·시계를 싣는다(#3)', () => {
    const h = makeBundle(new Map([[5, makeRoom(5)]]))

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(wiring.upDmgDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.upDmgDeps.combatRegistry).toBe(wiring.combatRegistry)
    expect(wiring.upDmgDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    expect(wiring.upDmgDeps.resolveRoom).toBe(wiring.resolveRoom)
    expect(wiring.upDmgDeps.resolveCharacterName).toBe(wiring.getDeps.resolveCharacterName)
    expect(wiring.upDmgDeps.sendToRoom).toBe(wiring.getDeps.sendToRoom)
    expect(wiring.upDmgDeps.sendToRoom).toBe(wiring.hideDeps.sendToRoom)
    expect(wiring.upDmgDeps.now).toBe(h.bundle.now)
  })
})

describe('createSendToCharacter (characterId → 소켓 전송)', () => {
  type FakeSocket = { readonly id: string }
  const event: ServerEvent = {
    type: 'world:presence',
    roomId: 1,
    subject: { kind: 'player', characterId: 'char-x', name: '테스토스' },
    change: { change: 'entered', announce: true },
  }

  function makeLookup(): {
    sessionRegistry: ReturnType<typeof createSessionRegistry>
    socketByCtx: Map<ConnectionContext, FakeSocket>
    safeSend: ReturnType<typeof vi.fn<(socket: FakeSocket, event: ServerEvent) => void>>
  } {
    return {
      sessionRegistry: createSessionRegistry(),
      socketByCtx: new Map<ConnectionContext, FakeSocket>(),
      safeSend: vi.fn<(socket: FakeSocket, event: ServerEvent) => void>(),
    }
  }

  it('바인딩이 없는 characterId에는 safeSend를 부르지 않는다', () => {
    const { sessionRegistry, socketByCtx, safeSend } = makeLookup()
    const send = createSendToCharacter<FakeSocket>({
      registry: sessionRegistry,
      resolveSocket: (c) => socketByCtx.get(c),
      safeSend,
    })

    send('char-none', event)

    expect(safeSend).not.toHaveBeenCalled()
  })

  it('소켓 역참조가 undefined인 바인딩에는 safeSend를 부르지 않는다', () => {
    const { sessionRegistry, socketByCtx, safeSend } = makeLookup()
    sessionRegistry.register('char-dropped', 'acct-1', createConnectionContext(), () => {})
    const send = createSendToCharacter<FakeSocket>({
      registry: sessionRegistry,
      resolveSocket: (c) => socketByCtx.get(c),
      safeSend,
    })

    send('char-dropped', event)

    expect(safeSend).not.toHaveBeenCalled()
  })

  it('바인딩과 소켓이 모두 있으면 받은 이벤트를 그대로 1회 safeSend한다', () => {
    const { sessionRegistry, socketByCtx, safeSend } = makeLookup()
    const ctx = createConnectionContext()
    sessionRegistry.register('char-live', 'acct-1', ctx, () => {})
    const socket: FakeSocket = { id: 'sock-char-live' }
    socketByCtx.set(ctx, socket)
    const send = createSendToCharacter<FakeSocket>({
      registry: sessionRegistry,
      resolveSocket: (c) => socketByCtx.get(c),
      safeSend,
    })

    send('char-live', event)

    expect(safeSend).toHaveBeenCalledTimes(1)
    expect(safeSend).toHaveBeenCalledWith(socket, event)
  })
})

describe('createLiveWorldWiring (순수 팩토리)', () => {
  it('liveWorldBinding.resolveRoom은 roomId로 월드 그래프 방을 해석한다', () => {
    const worldGraph = new Map<number, RoomNode>([[5, makeRoom(5)]])
    const { bundle } = makeBundle(worldGraph)

    const wiring = createLiveWorldWiring(bundle)

    expect(wiring.liveWorldBinding.resolveRoom(5)).toBe(worldGraph.get(5))
    expect(wiring.liveWorldBinding.resolveRoom(9999)).toBeUndefined()
  })

  it('moveDeps는 묶음의 liveRegistry를 그대로 쓰고 tryMoveDeps를 파생한다', () => {
    const worldGraph = new Map<number, RoomNode>([[3, makeRoom(3)]])
    const h = makeBundle(worldGraph)

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.moveDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.moveDeps.tryMoveDeps.resolveRoom(3)).toBe(worldGraph.get(3))
    expect(wiring.moveDeps.tryMoveDeps.currentHour()).toBe(12)
    expect(wiring.moveDeps.now).toBe(h.bundle.now)
  })

  it('markCharacterDirty는 1회 생성돼 moveDeps와 같은 인스턴스이고 묶음 markDirty로 위임한다', () => {
    const worldGraph = new Map<number, RoomNode>([[3, makeRoom(3)]])
    const h = makeBundle(worldGraph)

    const wiring = createLiveWorldWiring(h.bundle)

    // 노출 필드와 moveDeps가 같은 인스턴스여야 한다(계약 단일화 — 호출처마다 재생성하지 않는다).
    expect(wiring.moveDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    // 위임 확인: 헬퍼 호출이 원시 seam에 'characters' + 전체 문서 스냅샷으로 도달한다.
    wiring.markCharacterDirty('char-1', makeCharacter('char-1', 3))
    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ _id: 'char-1', currentRoom: 3, level: 7 }),
    )
  })

  it('markCharacterDirty는 묶음 now로 스냅샷에 lastSeenTick을 찍는다(단일 now — #3, D4)', () => {
    const worldGraph = new Map<number, RoomNode>([[3, makeRoom(3)]])
    const h = makeBundle(worldGraph)

    const wiring = createLiveWorldWiring(h.bundle)
    wiring.markCharacterDirty('char-1', makeCharacter('char-1', 3))

    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ lastSeenTick: NOW_TICK }),
    )
  })

  it('세션 종료(lifecyclePort.onSessionEnd) 스냅샷도 묶음 now로 lastSeenTick을 찍는다(D4)', () => {
    const worldGraph = new Map<number, RoomNode>([[3, makeRoom(3)]])
    const h = makeBundle(worldGraph)
    // 라이브 값은 다른 틱을 든다 — 스냅샷이 라이브 값이 아니라 now를 싣는지 구분한다.
    const character: Character = { ...makeCharacter('char-1', 3), lastSeenTick: 1 }

    const wiring = createLiveWorldWiring(h.bundle)
    wiring.liveWorldBinding.entry.place({ character, inventory: [] })
    wiring.lifecyclePort.onSessionEnd({
      accountId: 'acct-1',
      characterId: 'char-1',
      reason: 'shutdown',
    })

    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ lastSeenTick: NOW_TICK }),
    )
  })

  it("hydrate는 묶음 peekPending을 'characters'로 1회 좁혀 호출한다(#124 연결)", async () => {
    const character = makeCharacter('char-1', 3)
    const worldGraph = new Map<number, RoomNode>([[3, makeRoom(3)]])
    const h = makeBundle(worldGraph, character)

    const wiring = createLiveWorldWiring(h.bundle)
    await wiring.liveWorldBinding.entry.hydrate('char-1')

    expect(h.peekPending).toHaveBeenCalledTimes(1)
    expect(h.peekPending).toHaveBeenCalledWith('characters', 'char-1')
  })

  it('hydrate는 묶음 peekPendingObjects를 1회 호출해 pending 문서를 인벤에 겹친다(D15 연결)', async () => {
    const character = makeCharacter('char-1', 3)
    const worldGraph = new Map<number, RoomNode>([[3, makeRoom(3)]])
    const h = makeBundle(worldGraph, character)
    const picked = makeObjectInstance({
      _id: 'obj-picked',
      owner: { type: 'character', id: 'char-1' },
    })
    h.peekPendingObjects.mockReturnValue([picked])

    const wiring = createLiveWorldWiring(h.bundle)
    const live = await wiring.liveWorldBinding.entry.hydrate('char-1')

    expect(h.peekPendingObjects).toHaveBeenCalledTimes(1)
    expect(live.inventory).toEqual([picked])
  })

  it('lifecyclePort·entry는 같은 레지스트리/방을 배후에 둔다(#3 — place 후 onSessionEnd가 정리)', () => {
    const room = makeRoom(4)
    const worldGraph = new Map<number, RoomNode>([
      [4, makeRoom(4)],
      [4, room],
    ])
    const character = makeCharacter('char-1', 4)
    const h = makeBundle(worldGraph, character)

    const wiring = createLiveWorldWiring(h.bundle)

    // entry로 배치 → 방 점유·레지스트리 등록(liveWorldBinding·lifecyclePort가 공유하는 단일 entry).
    wiring.liveWorldBinding.entry.place({ character, inventory: [] })
    expect(room.occupants.has('char-1')).toBe(true)
    expect(h.liveRegistry.has('char-1')).toBe(true)

    // lifecyclePort.onSessionEnd → 같은 방에서 점유 해제 + 레지스트리 제거 + 최종 방 markDirty.
    wiring.lifecyclePort.onSessionEnd({
      accountId: 'acct-1',
      characterId: 'char-1',
      reason: 'shutdown',
    })
    expect(room.occupants.has('char-1')).toBe(false)
    expect(h.liveRegistry.has('char-1')).toBe(false)
    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ currentRoom: 4 }),
    )
  })

  it('trainDeps는 기존 원재료(liveRegistry·by-character resolveRoom·markCharacterDirty)만으로 파생된다', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    // 묶음에 신규 원재료를 추가하지 않았음을 필드 동일성으로 고정한다 — 세 필드 모두 이미 존재하던
    // seam(레지스트리·발화자 방 리졸버·characters 스냅샷 헬퍼)의 재사용이다. resolveRoom은 by-roomId가
    // 아니라 by-character 리졸버와 **같은 인스턴스**여야 하며, 그 해석 동작 자체는 바로 아래
    // 'resolveRoom(by-character)…' 케이스가 담당한다(여기서 재단언하지 않는다).
    expect(wiring.trainDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.trainDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    expect(wiring.trainDeps.resolveRoom).toBe(wiring.resolveRoom)
    // 재조립(#249 D13)은 다른 명령과 같은 전투 레지스트리 인스턴스를 쓴다.
    expect(wiring.trainDeps.combatRegistry).toBe(wiring.combatRegistry)
  })

  it('studyDeps는 묶음 원재료(liveRegistry·now)와 공유 markCharacterDirty로 파생된다', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.studyDeps.liveRegistry).toBe(h.liveRegistry)
    // 템플릿 인덱스 의존은 없다 — 학습 판정은 인벤 인스턴스 속성을 읽는다(의존 키 전수 고정).
    expect(Object.keys(wiring.studyDeps).sort()).toEqual([
      'liveRegistry',
      'markCharacterDirty',
      'markObjectDeleted',
      'now',
      'releaseStealth',
    ])
    // characters 스냅샷 헬퍼는 moveDeps·trainDeps와 **같은 인스턴스**다(계약 단일화).
    expect(wiring.studyDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    // now는 묶음이 준 tick seam을 그대로 위임한다(별도 시계를 만들면 훅 now와 도메인이 갈린다).
    expect(wiring.studyDeps.now()).toBe(NOW_TICK)
    expect(h.now).toHaveBeenCalledTimes(1)
  })

  it('studyDeps.markObjectDeleted는 묶음 markDirtyRelocating에 objects 툼스톤으로 위임한다(markDirty 미사용)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))

    const wiring = createLiveWorldWiring(h.bundle)
    wiring.studyDeps.markObjectDeleted('obj-9')

    // 꼬리 이동 seam이어야 tracker 대기 중인 같은 키 upsert 뒤로 툼스톤이 옮겨진다(학습 저장 순서).
    expect(h.markDirtyRelocating).toHaveBeenCalledTimes(1)
    expect(h.markDirtyRelocating).toHaveBeenCalledWith('objects', 'obj-9', {
      _id: 'obj-9',
      deleted: true,
    })
    expect(h.markDirty).not.toHaveBeenCalled()
  })

  it('getDeps는 기존 인스턴스(liveRegistry·markCharacterDirty·resolveRoom·이름 리졸버·방 송신기·now·logger)를 재사용한다(#3)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.getDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.getDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    expect(wiring.getDeps.resolveRoom).toBe(wiring.resolveRoom)
    expect(wiring.getDeps.resolveCharacterName).toBe(wiring.liveWorldBinding.resolveCharacterName)
    expect(wiring.getDeps.sendToRoom).toBe(wiring.attackDeps.sendToRoom)
    expect(wiring.getDeps.now).toBe(h.bundle.now)
    expect(wiring.getDeps.logger).toBe(h.bundle.logger)
  })

  it('inventoryDeps는 묶음 원재료(liveRegistry·now)를 그대로 싣는다(의존 키 전수 고정)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    expect(Object.keys(wiring.inventoryDeps).sort()).toEqual(['liveRegistry', 'now'])
    expect(wiring.inventoryDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.inventoryDeps.now).toBe(h.bundle.now)
  })

  it('getDeps.markObjectDirty는 일반 markDirty seam으로 objects 문서 스냅샷을 1회 마킹한다(꼬리 이동 아님)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))
    const wiring = createLiveWorldWiring(h.bundle)
    const doc = makeObjectInstance({ _id: 'obj-picked' })

    wiring.getDeps.markObjectDirty(doc)

    expect(h.markDirty).toHaveBeenCalledTimes(1)
    expect(h.markDirty).toHaveBeenCalledWith('objects', 'obj-picked', doc)
    // 스냅샷은 라이브 참조가 아니라 검증 출력(새 객체)이다.
    expect(h.markDirty.mock.calls[0]?.[2]).not.toBe(doc)
    expect(h.markDirtyRelocating).not.toHaveBeenCalled()
  })

  it('getDeps.newObjectId는 호출마다 서로 다른 Mongo ObjectId 16진 문자열을 만든다', () => {
    const h = makeBundle(new Map<number, RoomNode>([[7, makeRoom(7)]]))
    const wiring = createLiveWorldWiring(h.bundle)

    const first = wiring.getDeps.newObjectId()
    const second = wiring.getDeps.newObjectId()

    expect(first).toMatch(/^[0-9a-f]{24}$/)
    expect(second).toMatch(/^[0-9a-f]{24}$/)
    expect(second).not.toBe(first)
  })

  it('resolveCharacterName은 1회 생성돼 liveWorldBinding·moveDeps가 같은 참조를 공유한다(#3)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[3, makeRoom(3)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    // 참조 동일성 — 클로저를 두 번 만들면 진입·이동 두 world:room 생산자가 서로 다른 리졸버를 쓰게 된다.
    expect(wiring.liveWorldBinding.resolveCharacterName).toBe(wiring.moveDeps.resolveCharacterName)
  })

  it('resolveCharacterName은 registry 등록 캐릭터 이름을 주고 미등록 id에는 undefined를 준다', () => {
    const h = makeBundle(new Map<number, RoomNode>([[3, makeRoom(3)]]))
    h.liveRegistry.register({ character: makeCharacter('char-1', 3), inventory: [] })

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.liveWorldBinding.resolveCharacterName('char-1')).toBe('테스토스')
    expect(wiring.liveWorldBinding.resolveCharacterName('unknown')).toBeUndefined()
  })

  it('resolveRoom(by-character)은 registry→currentRoom→worldGraph로 발화자 방을 해석한다', () => {
    const room = makeRoom(7, ['char-1'])
    const worldGraph = new Map<number, RoomNode>([[7, room]])
    const h = makeBundle(worldGraph)
    h.liveRegistry.register({ character: makeCharacter('char-1', 7), inventory: [] })

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.resolveRoom('char-1')).toBe(room)
    expect(wiring.resolveRoom('unknown')).toBeUndefined()
  })
})

/**
 * 방 스코프 대상 리졸버 2종 노출 — 규칙 본체(가시성 게이트·매칭)는 `world/roomTargetResolvers.ts`가
 * 담당하고 여기서는 **노출·공유**만 검증한다.
 *
 * 클로저가 포획한 바인딩의 참조 동일성은 밖에서 관측할 수 없다(플레이어 리졸버가 어떤 이름 리졸버를
 * 품었는지 `toBe`로 볼 방법이 없다). 그래서 세 갈래로 나눠 증명한다 — (1) 팩토리 단위 테스트가 주입
 * 리졸버에만 위임함을 spy로 고정하고(roomTargetResolvers.test.ts), (2) 두 world:room 생산자의 참조
 * 동일성은 위 '#3' 케이스가 고정하며, (3) 여기서는 플레이어 리졸버가 **같은 레지스트리 인스턴스**를
 * 배후에 둔다는 것(백킹 스토어 미분기)을 spy로 고정한다.
 */
describe('방 스코프 대상 리졸버 노출 (몬스터·플레이어)', () => {
  // 플레이어 리졸버 관찰자 — 방 밖 id, 은둔감지(PDINVI) 보유라 투명 게이트가 점유자 flags를 읽지 않는다
  // (레지스트리 조회 증분 단언이 이름 경로만 센다). 투명 게이트 연결은 liveWorldWiring.occupantHidden.test.ts가 본다.
  const VIEWER = { characterId: 'char-viewer', flags: flagsHex(PDINVI) }
  it('resolveRoomCreature은 모듈 순수 함수를 그대로 노출한다(재생성 없음)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[3, makeRoom(3)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.resolveRoomCreature).toBe(resolveRoomCreature)
  })

  it('노출된 크리처 리졸버가 방 몬스터를 가시성 게이트와 함께 해석한다', () => {
    const room = makeRoom(3, [], [], {
      creatures: [
        makeCreature('c-invis', '유령', { flags: flagsHex(MINVIS) }),
        makeCreature('c-plain', '유령'),
      ],
    })
    const h = makeBundle(new Map<number, RoomNode>([[3, room]]))

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.resolveRoomCreature(room, '유령', NO_FLAGS)?.instanceId).toBe('c-plain')
    expect(wiring.resolveRoomCreature(room, '유령', flagsHex(PDINVI))?.instanceId).toBe('c-invis')
  })

  it('노출된 플레이어 리졸버가 점유자 이름 접두·서수로 characterId를 해석한다', () => {
    const room = makeRoom(3, ['char-1', 'char-2'])
    const h = makeBundle(new Map<number, RoomNode>([[3, room]]))
    h.liveRegistry.register({ character: makeCharacter('char-1', 3), inventory: [] })
    h.liveRegistry.register({
      character: { ...makeCharacter('char-2', 3), name: '테이' },
      inventory: [],
    })

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.resolveRoomPlayer(room, '테스', VIEWER)).toBe('char-1')
    expect(wiring.resolveRoomPlayer(room, '테', VIEWER, 2)).toBe('char-2')
    expect(wiring.resolveRoomPlayer(room, '없는이름', VIEWER)).toBeUndefined()
  })

  it('플레이어 리졸버는 world:room 생산자와 같은 레지스트리 인스턴스를 배후에 둔다(#3)', () => {
    const room = makeRoom(3, ['char-1'])
    const h = makeBundle(new Map<number, RoomNode>([[3, room]]))
    h.liveRegistry.register({ character: makeCharacter('char-1', 3), inventory: [] })
    const getSpy = vi.spyOn(h.liveRegistry, 'get')

    const wiring = createLiveWorldWiring(h.bundle)

    // 두 경로 각각이 같은 spy에 도달한다 — 리졸버가 자체 레지스트리/캐시를 갖지 않는다. 전역 호출
    // 시퀀스를 통째로 단정하지 않는다(다른 소비자가 조회를 추가하면 무관한 이유로 깨진다) — 각 호출
    // 전후의 증분만 본다.
    const beforeName = getSpy.mock.calls.length
    wiring.liveWorldBinding.resolveCharacterName('char-1')
    expect(getSpy.mock.calls.length).toBe(beforeName + 1)

    const beforePlayer = getSpy.mock.calls.length
    expect(wiring.resolveRoomPlayer(room, '테', VIEWER)).toBe('char-1')
    expect(getSpy.mock.calls.length).toBe(beforePlayer + 1)
    expect(getSpy).toHaveBeenCalledWith('char-1')
    getSpy.mockRestore()
  })

  it('노출된 플레이어 id 리졸버가 이름이 해석되는 점유자 id만 돌려주고 attackDeps와 같은 인스턴스다(#3)', () => {
    const room = makeRoom(3, ['char-1', 'char-ghost'])
    const h = makeBundle(new Map<number, RoomNode>([[3, room]]))
    h.liveRegistry.register({ character: makeCharacter('char-1', 3), inventory: [] })

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.resolveRoomPlayerById(room, 'char-1', VIEWER)).toBe('char-1')
    // 점유자지만 라이브 이름이 없으면 후보가 아니다 — 이름 리졸버와 같은 후보 자격.
    expect(wiring.resolveRoomPlayerById(room, 'char-ghost', VIEWER)).toBeUndefined()
    expect(wiring.resolveRoomPlayerById(room, 'char-absent', VIEWER)).toBeUndefined()
    expect(wiring.attackDeps.resolveRoomPlayerById).toBe(wiring.resolveRoomPlayerById)
  })

  it('플레이어 id 리졸버는 world:room 생산자와 같은 레지스트리 인스턴스를 배후에 둔다(#3)', () => {
    const room = makeRoom(3, ['char-1'])
    const h = makeBundle(new Map<number, RoomNode>([[3, room]]))
    h.liveRegistry.register({ character: makeCharacter('char-1', 3), inventory: [] })
    const getSpy = vi.spyOn(h.liveRegistry, 'get')

    const wiring = createLiveWorldWiring(h.bundle)

    const before = getSpy.mock.calls.length
    expect(wiring.resolveRoomPlayerById(room, 'char-1', VIEWER)).toBe('char-1')
    expect(getSpy.mock.calls.length).toBe(before + 1)
    expect(getSpy).toHaveBeenCalledWith('char-1')
    getSpy.mockRestore()
  })
})

/**
 * 점유자 은신 판정(#247) — wiring이 **1회** 만든 flags 리졸버 `resolveActorFlags`(PHIDDN·PINVIS·PDINVI를
 * 합성한다)를 모든 world:room 생산자 deps에 같은 참조로 싣는다(#3). 노출되지 않는 통지기 deps(방 변화·라운드·health-pulse)는 동작으로 확인한다
 * (`liveWorldWiring.roomChanged.test.ts`).
 */
describe('createLiveWorldWiring — 점유자 은신 판정(resolveActorFlags)', () => {
  function hiddenCharacter(id: string, room: number, until: number | null): Character {
    return { ...makeCharacter(id, room), hidden: until === null ? null : { until } }
  }

  it('노출된 모든 world:room 생산자 deps가 같은 resolveActorFlags 참조를 싣는다(#3)', () => {
    const h = makeBundle(new Map<number, RoomNode>([[3, makeRoom(3)]]))

    const wiring = createLiveWorldWiring(h.bundle)

    const shared = wiring.liveWorldBinding.resolveActorFlags
    expect(typeof shared).toBe('function')
    expect(wiring.moveDeps.resolveActorFlags).toBe(shared)
    expect(wiring.fleeDeps.resolveActorFlags).toBe(shared)
    expect(wiring.attackDeps.resolveActorFlags).toBe(shared)
    expect(wiring.castDeps.resolveActorFlags).toBe(shared)
    expect(wiring.getDeps.resolveActorFlags).toBe(shared)
  })

  it('라이브 문서의 활성 은신(until >= now)만 true다 — 만료·null·미등록은 false', () => {
    const h = makeBundle(new Map<number, RoomNode>([[3, makeRoom(3)]]))
    h.liveRegistry.register({ character: hiddenCharacter('active', 3, NOW_TICK), inventory: [] })
    h.liveRegistry.register({
      character: hiddenCharacter('expired', 3, NOW_TICK - 1),
      inventory: [],
    })
    h.liveRegistry.register({ character: hiddenCharacter('plain', 3, null), inventory: [] })

    const flagsOf = createLiveWorldWiring(h.bundle).liveWorldBinding.resolveActorFlags
    const isHidden = (id: string): boolean => F_ISSET(flagsOf(id), PHIDDN)

    expect(isHidden('active')).toBe(true)
    expect(isHidden('expired')).toBe(false)
    expect(isHidden('plain')).toBe(false)
    expect(isHidden('unknown')).toBe(false)
  })

  it('진입·이동 world:room이 숨은 다른 점유자를 빼고 숨은 본인은 남긴다', () => {
    const roomA = makeRoom(100, ['mover'], [{ name: '동', targetRoomId: 200 }])
    const roomB = makeRoom(200, ['hider'], [{ name: '서', targetRoomId: 100 }])
    const h = makeBundle(
      new Map<number, RoomNode>([
        [100, roomA],
        [200, roomB],
      ]),
    )
    h.liveRegistry.register({ character: makeCharacter('mover', 100), inventory: [] })
    h.liveRegistry.register({
      character: hiddenCharacter('hider', 200, NOW_TICK + 10),
      inventory: [],
    })

    const wiring = createLiveWorldWiring(h.bundle)
    const moveEvent = createMoveHandler(wiring.moveDeps)(
      { type: 'world:move', direction: '동' },
      { accountId: 'acct-1', characterId: 'mover' },
    )
    const liveWorld = buildSessionLiveWorld(wiring.liveWorldBinding)

    expect(moveEvent).toMatchObject({
      type: 'world:room',
      occupants: [{ characterId: 'mover', name: '테스토스' }],
    })
    expect(liveWorld.roomSummary(200, 'hider')?.occupants.map((o) => o.characterId)).toEqual([
      'hider',
      'mover',
    ])
    expect(liveWorld.roomSummary(200, 'mover')?.occupants.map((o) => o.characterId)).toEqual([
      'mover',
    ])
  })
})

describe('world:room 두 생산자 페이로드 동일성 (진입 vs 이동)', () => {
  it('같은 방에 대해 enterCommand 경로(roomSummary)와 이동 경로(move 핸들러)가 같은 페이로드를 낸다', () => {
    // A=100 →'동'→ B=200. char-1이 A에 있다가 B로 이동한 뒤, 같은 B에 대한 두 경로의 페이로드를 비교한다.
    const roomA = makeRoom(100, ['char-1'], [{ name: '동', targetRoomId: 200 }])
    // 아이템·몬스터까지 non-vacuous하게 비교하려면 도착 방에 실물이 있어야 한다(빈 배열끼리 비교는
    // 두 생산자의 변환이 갈려도 통과한다).
    const roomB = makeRoom(200, [], [{ name: '서', targetRoomId: 100 }], {
      items: [makeItem('obj-1', '녹슨 검')],
      creatures: [makeCreature('crt-1', '박쥐', { level: 2 })],
    })
    const worldGraph = new Map<number, RoomNode>([
      [100, roomA],
      [200, roomB],
    ])
    const h = makeBundle(worldGraph)
    h.liveRegistry.register({ character: makeCharacter('char-1', 100), inventory: [] })

    const wiring = createLiveWorldWiring(h.bundle)
    const handler = createMoveHandler(wiring.moveDeps)

    const moveEvent = handler(
      { type: 'world:move', direction: '동' },
      { accountId: 'acct-1', characterId: 'char-1' },
    )

    // 이동이 끝난 뒤(점유자가 B에 있는 상태)의 같은 방을 진입 경로가 요약한다.
    const entrySummary = buildSessionLiveWorld(wiring.liveWorldBinding).roomSummary(200, 'char-1')

    expect(entrySummary).toBeDefined()
    // non-vacuous: 두 페이로드 모두 실제 점유자·아이템·몬스터·출구를 담는다(빈 값 비교가 아니다).
    expect(entrySummary?.occupants).toEqual([{ characterId: 'char-1', name: '테스토스' }])
    expect(entrySummary?.items).toEqual([{ instanceId: 'obj-1', name: '녹슨 검' }])
    expect(entrySummary?.creatures).toEqual([{ instanceId: 'crt-1', name: '박쥐', level: 2 }])
    expect(entrySummary?.exits).toEqual(['서'])
    expect(moveEvent).toEqual({ type: 'world:room', ...entrySummary })
  })
})

describe('createCommandRegistry with wiring.moveDeps (#4 world:move 등록)', () => {
  it('묶음 파생 moveDeps 주입 시 world:move가 등록된다', () => {
    const worldGraph = new Map<number, RoomNode>([[1, makeRoom(1)]])
    const { bundle } = makeBundle(worldGraph)
    const wiring = createLiveWorldWiring(bundle)
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop, { move: wiring.moveDeps })

    expect(registry.has('world:move')).toBe(true)
  })

  it('moveDeps 미주입 시 world:move는 미등록이다(거울 케이스)', () => {
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop)

    expect(registry.has('world:move')).toBe(false)
  })

  it('묶음 파생 trainDeps 주입 시 progress:train이 등록된다', () => {
    const worldGraph = new Map<number, RoomNode>([[1, makeRoom(1)]])
    const { bundle } = makeBundle(worldGraph)
    const wiring = createLiveWorldWiring(bundle)
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop, { train: wiring.trainDeps })

    expect(registry.has('progress:train')).toBe(true)
  })

  it('trainDeps 미주입 시 progress:train은 미등록이다(거울 케이스)', () => {
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop)

    expect(registry.has('progress:train')).toBe(false)
  })

  it('묶음 파생 studyDeps 주입 시 progress:study가 등록된다', () => {
    const worldGraph = new Map<number, RoomNode>([[1, makeRoom(1)]])
    const { bundle } = makeBundle(worldGraph)
    const wiring = createLiveWorldWiring(bundle)
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop, { study: wiring.studyDeps })

    expect(registry.has('progress:study')).toBe(true)
  })

  it('studyDeps 미주입 시 progress:study는 미등록이다(거울 케이스)', () => {
    const noop = createNoopChannelAdapter({ info: vi.fn() })

    const registry = createCommandRegistry(noop)

    expect(registry.has('progress:study')).toBe(false)
  })
})

describe('createCommandRegistry with wiring.getDeps (item:get 등록)', () => {
  it('묶음 파생 getDeps 주입 시 item:get 디스패치가 unknown_type이 아니다', () => {
    const { bundle } = makeBundle(new Map<number, RoomNode>([[1, makeRoom(1)]]))
    const wiring = createLiveWorldWiring(bundle)
    const noop = createNoopChannelAdapter({ info: vi.fn() })
    const registry = createCommandRegistry(noop, { get: wiring.getDeps })
    const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-x' }

    const result = dispatch(registry, { type: 'item:get', target: '동전' }, actor, {
      check: () => true,
    })

    expect(registry.has('item:get')).toBe(true)
    expect(result.events[0]).not.toMatchObject({ code: 'unknown_type' })
  })
})

describe('assembleRoomChannelPort (#6 채팅 전파 — wiring 레벨)', () => {
  type FakeSocket = { readonly id: string }

  type ChatHarness = {
    channelPort: ChannelPort
    safeSend: ReturnType<typeof vi.fn<(socket: FakeSocket, event: ServerEvent) => void>>
  }

  function makeChatHarness(): ChatHarness {
    // 방 1: char-a1·char-a2 점유. 방 2: char-b1 점유.
    const roomA = makeRoom(1, ['char-a1', 'char-a2'])
    const roomB = makeRoom(2, ['char-b1'])
    const worldGraph = new Map<number, RoomNode>([
      [1, roomA],
      [2, roomB],
    ])
    const h = makeBundle(worldGraph)
    h.liveRegistry.register({ character: makeCharacter('char-a1', 1), inventory: [] })
    h.liveRegistry.register({ character: makeCharacter('char-a2', 1), inventory: [] })
    h.liveRegistry.register({ character: makeCharacter('char-b1', 2), inventory: [] })
    const wiring = createLiveWorldWiring(h.bundle)

    const sessionRegistry = createSessionRegistry()
    const socketByCtx = new Map<ConnectionContext, FakeSocket>()
    for (const id of ['char-a1', 'char-a2', 'char-b1']) {
      const ctx = createConnectionContext()
      sessionRegistry.register(id, 'acct-1', ctx, () => {})
      socketByCtx.set(ctx, { id: `sock-${id}` })
    }

    const safeSend = vi.fn<(socket: FakeSocket, event: ServerEvent) => void>()
    const channelPort = assembleRoomChannelPort<FakeSocket>({
      resolveRoom: wiring.resolveRoom,
      registry: sessionRegistry,
      resolveSocket: (connection) => socketByCtx.get(connection),
      safeSend,
      resolveActorFlags: wiring.getDeps.resolveActorFlags,
      logger: { error: vi.fn() },
    })
    return { channelPort, safeSend }
  }

  const speaker: ActorContext = { accountId: 'acct-1', characterId: 'char-a1' }

  it('같은 방 점유자 소켓에는 chat:said가 전달되고 다른 방 점유자에는 전달되지 않는다', () => {
    const { channelPort, safeSend } = makeChatHarness()

    const ctx: ChannelDeliveryContext = {
      speaker,
      speakerName: '가람',
      channel: 'say',
      text: '안녕',
    }
    channelPort.deliver(ctx)

    // 소켓 id로 fan-out 대상을 확인한다(sock-<characterId> 규약). 같은 방(char-a2) 포함, 다른 방(char-b1) 배제.
    const targetedIds = new Set(safeSend.mock.calls.map((call) => call[0].id))
    expect(targetedIds.has('sock-char-a2')).toBe(true)
    expect(targetedIds.has('sock-char-b1')).toBe(false)
  })

  it('발화자 자신도 자기 chat:said를 받는다(#7 전 멤버 전달)', () => {
    const { channelPort, safeSend } = makeChatHarness()

    channelPort.deliver({ speaker, speakerName: '가람', channel: 'say', text: '안녕' })

    const targetedIds = new Set(safeSend.mock.calls.map((call) => call[0].id))
    expect(targetedIds.has('sock-char-a1')).toBe(true)
  })

  it('전달 이벤트는 chat:said로 channel·speakerCharacterId·speakerName·text를 담는다(target 없으면 키 생략)', () => {
    const { channelPort, safeSend } = makeChatHarness()

    channelPort.deliver({ speaker, speakerName: '가람', channel: 'say', text: '안녕' })

    const firstCall = safeSend.mock.calls[0]
    expect(firstCall).toBeDefined()
    expect(firstCall?.[1]).toEqual({
      type: 'chat:said',
      channel: 'say',
      speakerCharacterId: 'char-a1',
      speakerName: '가람',
      text: '안녕',
    })
  })

  it('target이 있으면 chat:said에 target 키를 싣는다', () => {
    const { channelPort, safeSend } = makeChatHarness()

    channelPort.deliver({
      speaker,
      speakerName: '가람',
      channel: 'emote',
      text: '인사',
      target: 'char-a2',
    })

    const firstCall = safeSend.mock.calls[0]
    expect(firstCall).toBeDefined()
    expect(firstCall?.[1]).toEqual({
      type: 'chat:said',
      channel: 'emote',
      speakerCharacterId: 'char-a1',
      speakerName: '가람',
      text: '인사',
      target: 'char-a2',
    })
  })

  // 방어 no-op 경로(#4) — 방 occupants에는 있으나 소켓 대상을 해석할 수 없는 멤버는 조용히 스킵한다.
  // 세션 색인·소켓은 별도 조립 지점(assembleRoomChannelPort)에서만 캡처되므로, 두 단계 각각의 미해석을 고정한다.
  it('occupants에 있으나 세션 색인에 없는 멤버(binding 없음)는 조용히 스킵한다', () => {
    // 방 1: 발화자 char-a1 + 색인에 등록되지 않은 char-ghost가 점유. 발화자만 세션 등록·소켓 보유.
    const roomA = makeRoom(1, ['char-a1', 'char-ghost'])
    const worldGraph = new Map<number, RoomNode>([[1, roomA]])
    const h = makeBundle(worldGraph)
    h.liveRegistry.register({ character: makeCharacter('char-a1', 1), inventory: [] })
    const wiring = createLiveWorldWiring(h.bundle)

    const sessionRegistry = createSessionRegistry()
    const socketByCtx = new Map<ConnectionContext, FakeSocket>()
    const ctx = createConnectionContext()
    sessionRegistry.register('char-a1', 'acct-1', ctx, () => {})
    socketByCtx.set(ctx, { id: 'sock-char-a1' })
    // char-ghost는 세션 색인에 없다 → registry.get이 undefined → sendTo가 소켓 해석 전에 bail.

    const safeSend = vi.fn<(socket: FakeSocket, event: ServerEvent) => void>()
    const channelPort = assembleRoomChannelPort<FakeSocket>({
      resolveRoom: wiring.resolveRoom,
      registry: sessionRegistry,
      resolveSocket: (connection) => socketByCtx.get(connection),
      safeSend,
      resolveActorFlags: wiring.getDeps.resolveActorFlags,
      logger: { error: vi.fn() },
    })

    channelPort.deliver({ speaker, speakerName: '가람', channel: 'say', text: '안녕' })

    // 발화자에게만 전달되고, 미등록 멤버(char-ghost)에는 safeSend가 호출되지 않는다.
    const targetedIds = new Set(safeSend.mock.calls.map((call) => call[0].id))
    expect(targetedIds).toEqual(new Set(['sock-char-a1']))
  })

  it('occupants에 있고 세션 색인에도 있으나 소켓이 정리된 멤버는 조용히 스킵한다', () => {
    // 방 1: 발화자 char-a1 + 세션 등록됐으나 소켓이 drop된 char-dropped가 점유.
    const roomA = makeRoom(1, ['char-a1', 'char-dropped'])
    const worldGraph = new Map<number, RoomNode>([[1, roomA]])
    const h = makeBundle(worldGraph)
    h.liveRegistry.register({ character: makeCharacter('char-a1', 1), inventory: [] })
    const wiring = createLiveWorldWiring(h.bundle)

    const sessionRegistry = createSessionRegistry()
    const socketByCtx = new Map<ConnectionContext, FakeSocket>()
    const ctxA = createConnectionContext()
    sessionRegistry.register('char-a1', 'acct-1', ctxA, () => {})
    socketByCtx.set(ctxA, { id: 'sock-char-a1' })
    // char-dropped는 세션 등록되나 socketByCtx에 매핑이 없다 → resolveSocket undefined → sendTo가 safeSend 전에 bail.
    const ctxDropped = createConnectionContext()
    sessionRegistry.register('char-dropped', 'acct-1', ctxDropped, () => {})

    const safeSend = vi.fn<(socket: FakeSocket, event: ServerEvent) => void>()
    const channelPort = assembleRoomChannelPort<FakeSocket>({
      resolveRoom: wiring.resolveRoom,
      registry: sessionRegistry,
      resolveSocket: (connection) => socketByCtx.get(connection),
      safeSend,
      resolveActorFlags: wiring.getDeps.resolveActorFlags,
      logger: { error: vi.fn() },
    })

    channelPort.deliver({ speaker, speakerName: '가람', channel: 'say', text: '안녕' })

    // 발화자에게만 전달되고, 소켓이 정리된 멤버(char-dropped)에는 safeSend가 호출되지 않는다.
    const targetedIds = new Set(safeSend.mock.calls.map((call) => call[0].id))
    expect(targetedIds).toEqual(new Set(['sock-char-a1']))
  })
})
