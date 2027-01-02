import { describe, it, expect, vi } from 'vitest'
import type { Character, RoomNode, ServerEvent } from 'shared'
import {
  createSeededAuthAdapter,
  SEED_ACCOUNT_ID,
  SEED_CHARACTER_ID,
} from '../../auth/seedSessionAuth.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
} from '../../world/liveCharacterRegistry.js'
import { createLiveCharacterEntry } from '../../world/liveCharacterEntry.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { noopBroadcastJoin, noopBroadcastLeave } from '../../world/presence.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { CREATE } from './characterRequests.testutil.js'
import {
  ConnectionState,
  decideCharacterSelectInput,
  stateHandlers,
  applyTransition,
  enterInitialState,
  handleSessionFrame,
  type FsmContext,
  type SessionContext,
  type SessionLiveWorld,
} from './sessionFsm.js'

/**
 * 세션 FSM 단위 스펙 — 3층 아키텍처를 각 층 고유의 테스트 스타일로 검증한다.
 *
 * 1층(순수 decider): plain data 입력→결정 단언(포트·emit·소켓 없음, 동기 유지).
 * 2층(StateHandler): 시드 인메모리 어댑터 + 배열 수집 emit으로 포트 호출·이벤트 발생을 소켓 없이 관찰.
 * 3층 연결(applyTransition·enterInitialState·handleSessionFrame): ctx.state 변이 단일화·onEnter 콜백 실행.
 *
 * 포트가 async(Promise 반환)라 2·3층 연결 함수도 async다 — 각 테스트는 호출을 await한다. 1층 decider는
 * 포트를 부르지 않아 동기로 유지한다.
 */

/**
 * 배열 수집 emit과 시드 어댑터를 연결한 세션 컨텍스트를 만든다(소켓 없이 2층 테스트).
 * rearmDeadline/clearDeadline은 vi.fn() 스파이로 연결해 데드라인 seam 호출을 관찰한다.
 */
function makeSession(): {
  session: SessionContext
  events: ServerEvent[]
  rearmDeadline: ReturnType<typeof vi.fn>
  clearDeadline: ReturnType<typeof vi.fn>
  enterWorld: ReturnType<typeof vi.fn>
  isClosed: ReturnType<typeof vi.fn>
} {
  const events: ServerEvent[] = []
  const rearmDeadline = vi.fn()
  const clearDeadline = vi.fn()
  // enterWorld는 기본으로 'entered'를 반환한다(테스트가 재연결 경로를 볼 땐 mockReturnValue로 덮는다).
  const enterWorld = vi.fn((): 'entered' | 'resumed' => 'entered')
  // isClosed는 기본으로 false(살아 있는 연결). close-race 테스트가 mockReturnValue(true)로 덮는다.
  const isClosed = vi.fn((): boolean => false)
  const session: SessionContext = {
    account: { accountId: SEED_ACCOUNT_ID },
    sessionAuth: createSeededAuthAdapter(),
    emit: (event) => {
      events.push(event)
    },
    rearmDeadline,
    clearDeadline,
    enterWorld,
    isClosed,
  }
  return { session, events, rearmDeadline, clearDeadline, enterWorld, isClosed }
}

function makeCtx(state: ConnectionState = ConnectionState.characterSelect): FsmContext {
  return { state }
}

describe('decideCharacterSelectInput (1층 순수 decider)', () => {
  it('유효 session:selectCharacter 프레임을 select 결정으로 해석한다 (요청 전이=command)', () => {
    const decision = decideCharacterSelectInput({
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    expect(decision).toEqual({
      kind: 'select',
      characterId: SEED_CHARACTER_ID,
      nextState: ConnectionState.command,
    })
  })

  it('미지 type 프레임을 session_state reject로 해석한다', () => {
    const decision = decideCharacterSelectInput({ type: 'no:such:command' })
    expect(decision).toEqual({ kind: 'reject', code: 'session_state' })
  })

  it('characterId 누락 session:selectCharacter를 reject한다 (strict 파싱)', () => {
    const decision = decideCharacterSelectInput({ type: 'session:selectCharacter' })
    expect(decision).toEqual({ kind: 'reject', code: 'session_state' })
  })

  it('다른 상태의 유효 명령(debug:echo)도 characterSelect에선 reject한다', () => {
    const decision = decideCharacterSelectInput({ type: 'debug:echo', text: '핑' })
    expect(decision).toEqual({ kind: 'reject', code: 'session_state' })
  })

  it('객체가 아닌 프레임을 reject한다', () => {
    expect(decideCharacterSelectInput(null)).toEqual({ kind: 'reject', code: 'session_state' })
    expect(decideCharacterSelectInput('문자열')).toEqual({ kind: 'reject', code: 'session_state' })
  })
})

describe('characterSelect StateHandler.onEnter (2층)', () => {
  it('session:characterList 하나만 발생시킨다', async () => {
    const { session, events } = makeSession()

    await stateHandlers[ConnectionState.characterSelect].onEnter?.(session)

    expect(events).toEqual([
      {
        type: 'session:characterList',
        characters: [
          { characterId: SEED_CHARACTER_ID, name: '무한전사', class: 1, race: 1, level: 5 },
        ],
      },
    ])
  })
})

describe('characterSelect StateHandler.handleInput (2층)', () => {
  it('소유 캐릭터 선택 시 enterWorld 등록 후 session:entered 발생 후 command로 전이한다', async () => {
    const { session, events, enterWorld } = makeSession()

    const next = await stateHandlers[ConnectionState.characterSelect].handleInput(session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    expect(next).toBe(ConnectionState.command)
    // enterWorld가 emit보다 먼저 characterId로 호출된다(등록 확정 후 이벤트 발생).
    expect(enterWorld).toHaveBeenCalledWith(SEED_CHARACTER_ID)
    expect(events).toEqual([{ type: 'session:entered', characterId: SEED_CHARACTER_ID }])
  })

  it('enterWorld가 resumed를 반환하면 session:resumed를 발생시킨다 (재연결 경로)', async () => {
    const { session, events, enterWorld } = makeSession()
    enterWorld.mockReturnValue('resumed')

    const next = await stateHandlers[ConnectionState.characterSelect].handleInput(session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    expect(next).toBe(ConnectionState.command)
    expect(events).toEqual([{ type: 'session:resumed', characterId: SEED_CHARACTER_ID }])
  })

  it('소유하지 않은 캐릭터 선택은 unauthorized error 발생 후 상태를 유지한다', async () => {
    const { session, events } = makeSession()

    const next = await stateHandlers[ConnectionState.characterSelect].handleInput(session, {
      type: 'session:selectCharacter',
      characterId: 'not-owned',
    })

    expect(next).toBe(ConnectionState.characterSelect)
    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'unauthorized' })])
  })

  it('현재 상태에서 허용되지 않는 프레임은 session_state error 발생 후 상태를 유지한다', async () => {
    const { session, events } = makeSession()

    const next = await stateHandlers[ConnectionState.characterSelect].handleInput(session, {
      type: 'debug:echo',
      text: '핑',
    })

    expect(next).toBe(ConnectionState.characterSelect)
    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'session_state' })])
  })

  it('OwnershipError가 아닌 포트 예외는 삼키지 않고 그대로 전파한다 (셸 internal 격리에 위임)', async () => {
    const boom = new Error('어댑터 내부 오류')
    const events: ServerEvent[] = []
    // 포트가 async라 fake도 rejected Promise로 예외를 낸다. handleInput은 assertOwnership을 await하므로
    // OwnershipError가 아닌 reject는 그대로 이 handleInput의 Promise를 reject시킨다(삼키지 않음).
    const faultySession: SessionContext = {
      account: { accountId: SEED_ACCOUNT_ID },
      sessionAuth: {
        validateSessionCookie: () => Promise.resolve(null),
        listCharacters: () => Promise.resolve([]),
        createCharacter: () => Promise.reject(boom),
        assertOwnership: () => Promise.reject(boom),
        deleteCharacter: () => Promise.reject(boom),
      },
      emit: (event) => {
        events.push(event)
      },
      rearmDeadline: vi.fn(),
      clearDeadline: vi.fn(),
      enterWorld: vi.fn((): 'entered' | 'resumed' => 'entered'),
      isClosed: vi.fn((): boolean => false),
    }

    await expect(
      stateHandlers[ConnectionState.characterSelect].handleInput(faultySession, {
        type: 'session:selectCharacter',
        characterId: SEED_CHARACTER_ID,
      }),
    ).rejects.toThrow(boom)
    // entered는 발생하지 않는다(전파로 중단).
    expect(events).toEqual([])
  })
})

describe('close-race 가드 (Story 4 — 포트 await 도중 소켓 close)', () => {
  it('characterSelect: assertOwnership await 도중 닫히면 enterWorld·entered 없이 현재 상태로 bail한다', async () => {
    const { session, events, enterWorld, isClosed } = makeSession()
    // 포트 await가 끝난 시점엔 연결이 닫혀 있다(await 도중 close를 시뮬레이션).
    isClosed.mockReturnValue(true)

    const next = await stateHandlers[ConnectionState.characterSelect].handleInput(session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    // 현재 상태(characterSelect) 반환 → applyTransition no-op으로 command 상태 대입도 건너뛴다.
    expect(next).toBe(ConnectionState.characterSelect)
    // 죽은 연결을 registry에 등록하지 않는다(좀비 바인딩·형제 evict 방지).
    expect(enterWorld).not.toHaveBeenCalled()
    // entered/resumed emit도 없다.
    expect(events).toEqual([])
  })

  it('handleSessionFrame: isClosed면 ctx.state가 command로 전이하지 않는다(상태 대입 스킵)', async () => {
    const { session, enterWorld, clearDeadline, isClosed } = makeSession()
    isClosed.mockReturnValue(true)
    const ctx: FsmContext = { state: ConnectionState.characterSelect }

    await handleSessionFrame(ctx, session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    // 상태 대입이 일어나지 않아 characterSelect로 유지된다(no-op 전이). clearDeadline(command 진입 부수효과)도 없다.
    expect(ctx.state).toBe(ConnectionState.characterSelect)
    expect(enterWorld).not.toHaveBeenCalled()
    expect(clearDeadline).not.toHaveBeenCalled()
  })
})

describe('command 스텁 StateHandler (2층 — 라우터 위임 이전)', () => {
  it('command 상태 스텁 입력은 session_state error 발생 후 상태를 유지한다', async () => {
    const { session, events } = makeSession()

    const next = await stateHandlers[ConnectionState.command].handleInput(session, {
      type: 'anything',
    })

    expect(next).toBe(ConnectionState.command)
    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'session_state' })])
  })
})

describe('데드라인 seam (Story 6 — 진행 시 rearm, command 도달 시 clear)', () => {
  it('characterSelect 진입 시 rearmDeadline을 호출한다 (미진행 연결 설정)', async () => {
    const { session, rearmDeadline, clearDeadline } = makeSession()
    const ctx: FsmContext = { state: ConnectionState.characterSelect }

    await enterInitialState(ctx, session)

    expect(rearmDeadline).toHaveBeenCalled()
    expect(clearDeadline).not.toHaveBeenCalled()
  })

  it('command 도달 시 clearDeadline을 호출한다 (in-world 도달점 — 진행 데드라인 해제)', async () => {
    const { session, clearDeadline } = makeSession()
    const ctx: FsmContext = { state: ConnectionState.characterSelect }

    await handleSessionFrame(ctx, session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    expect(ctx.state).toBe(ConnectionState.command)
    expect(clearDeadline).toHaveBeenCalledTimes(1)
  })
})

describe('applyTransition (3층 — ctx.state 변이 단일화)', () => {
  it('상태가 바뀌면 목적 상태의 onEnter를 실행하고 ctx.state를 대입한다', async () => {
    const { session, events } = makeSession()
    const ctx: FsmContext = { state: ConnectionState.characterSelect }

    await applyTransition(ctx, session, ConnectionState.command)

    expect(ctx.state).toBe(ConnectionState.command)
    // command onEnter는 no-op이라 추가 이벤트가 없다.
    expect(events).toEqual([])
  })

  it('동일 상태로의 전이는 no-op이며 onEnter를 다시 실행하지 않는다 (재발생 없음)', async () => {
    const { session, events } = makeSession()
    const ctx: FsmContext = { state: ConnectionState.characterSelect }

    await applyTransition(ctx, session, ConnectionState.characterSelect)

    expect(ctx.state).toBe(ConnectionState.characterSelect)
    expect(events).toEqual([])
  })
})

describe('enterInitialState (3층 — accept 시 characterSelect 진입)', () => {
  it('characterSelect onEnter를 실행해 session:characterList 하나만 발생시킨다', async () => {
    const { session, events } = makeSession()
    const ctx: FsmContext = makeCtx()

    await enterInitialState(ctx, session)

    expect(ctx.state).toBe(ConnectionState.characterSelect)
    expect(events.map((e) => e.type)).toEqual(['session:characterList'])
  })
})

describe('handleSessionFrame (3층 — handleInput + applyTransition 결합)', () => {
  it('유효 선택 프레임으로 entered 발생 후 ctx.state를 command로 전이한다', async () => {
    const { session, events } = makeSession()
    const ctx: FsmContext = { state: ConnectionState.characterSelect }

    await handleSessionFrame(ctx, session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    expect(ctx.state).toBe(ConnectionState.command)
    expect(events).toEqual([{ type: 'session:entered', characterId: SEED_CHARACTER_ID }])
  })

  it('거부 프레임은 error만 발생시키고 상태를 유지한다', async () => {
    const { session, events } = makeSession()
    const ctx: FsmContext = { state: ConnectionState.characterSelect }

    await handleSessionFrame(ctx, session, { type: 'debug:echo', text: '핑' })

    expect(ctx.state).toBe(ConnectionState.characterSelect)
    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'session_state' })])
  })
})

// ── Story 4: 월드 진입 seam(liveWorld) — hydrate→enterWorld→place→world:room ──────

/** 진입 뷰의 끝에 가는 싸움 상태. */
const AT_PEACE: Extract<ServerEvent, { type: 'combat:state' }> = {
  type: 'combat:state',
  fighting: false,
  opponentIds: [],
}

/** 진입 코어 없이 만든 liveWorld의 기본 답 — 낡지 않았고, 종결된 엔트리가 없고, 싸우지 않는다. */
const FRESH_READ: Pick<SessionLiveWorld, 'isFresh' | 'captureRelease' | 'combatState'> = {
  isFresh: () => true,
  combatState: () => AT_PEACE,
  captureRelease: (_characterId, run) => ({ result: run(), released: undefined }),
}

/** 진입 뷰 시계(`SessionLiveWorld.now`) — `character:stats` 유효 최대치 판정 시점. */
const ENTRY_NOW = 5000

/** liveWorld 테스트용 Character 문서(currentRoom 지정). liveCharacterEntry.test.ts 픽스처 미러. */
function makeLiveCharacter(id: string, currentRoom: number): Character {
  return {
    _id: id,
    name: '무한전사',
    class: 1,
    race: 1,
    stats: [16, 18, 12, 10, 14],
    gold: 100,
    currentRoom,
    hpCurrent: 42,
    mpCurrent: 15,
    level: 5,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 2,
    accountId: SEED_ACCOUNT_ID,
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
  }
}

/** occupants Set을 가진 최소 RoomNode(liveCharacterEntry.test.ts 픽스처 미러). */
function makeRoomNode(roomId: number, exitNames: string[] = []): RoomNode {
  return {
    roomId,
    name: `방-${roomId}`,
    shortDesc: '',
    longDesc: '',
    exits: exitNames.map((name) => ({
      name,
      targetRoomId: roomId + 1,
      flags: [],
      key: 0,
      ltime: 0,
      interval: 60,
    })),
    items: [],
    flags: [],
    occupants: new Set<string>(),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
  }
}

/**
 * roomSummary 페이크가 돌려줄 world:room 페이로드 픽스처 — 확장 계약 전 필드를 한 곳에서 채운다.
 * `makeRoomNode`가 만드는 방을 실 변환(projectRoomView)한 결과와 같은 값을 낸다(이름 `방-<id>`, 빈 설명,
 * 점유자·아이템·몬스터 없음). FSM은 이 페이로드를 그대로 스프레드해 발생시킬 뿐 해석하지 않는다.
 */
function makeRoomView(
  roomId: number,
  exits: string[],
): NonNullable<ReturnType<SessionLiveWorld['roomSummary']>> {
  return {
    roomId,
    name: `방-${roomId}`,
    longDesc: '',
    exits,
    exitPlaces: exits.map(() => null),
    occupants: [],
    items: [],
    creatures: [],
    trainingClass: null,
    services: [],
  }
}

describe('월드 진입 seam (Story 4 — liveWorld hydrate/place/world:room)', () => {
  it('배치(entry): enterWorld→place→session:entered→world:room→inventory:snapshot→character:spells→character:stats→combat:state 순서로 발생시키고 place는 1회, world:room은 exit 이름을 싣는다', async () => {
    const R = 501
    const live: LiveCharacter = {
      character: makeLiveCharacter(SEED_CHARACTER_ID, R),
      inventory: [
        makeObjectInstance({ _id: 'obj-1', name: '장검', equipped: true, slot: 3 }),
        makeObjectInstance({ _id: 'obj-2', name: '단검' }),
      ],
    }
    const order: string[] = []
    const events: ServerEvent[] = []
    const place = vi.fn((l: LiveCharacter) => {
      order.push('place')
      return l
    })
    const hydrate = vi.fn(() => Promise.resolve(live))
    const roomSummary = vi.fn((roomId: number) => makeRoomView(roomId, ['북', '남']))
    const enterWorld = vi.fn((): 'entered' | 'resumed' => {
      order.push('enterWorld')
      return 'entered'
    })
    const session: SessionContext = {
      account: { accountId: SEED_ACCOUNT_ID },
      sessionAuth: createSeededAuthAdapter(),
      emit: (e) => {
        events.push(e)
        order.push(`emit:${e.type}`)
      },
      rearmDeadline: vi.fn(),
      clearDeadline: vi.fn(),
      enterWorld,
      isClosed: () => false,
      liveWorld: { hydrate, place, roomSummary, now: () => ENTRY_NOW, ...FRESH_READ },
    }

    const next = await stateHandlers[ConnectionState.characterSelect].handleInput(session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    expect(next).toBe(ConnectionState.command)
    expect(hydrate).toHaveBeenCalledWith(SEED_CHARACTER_ID)
    expect(place).toHaveBeenCalledTimes(1)
    // 순서 불변식: register(enterWorld) → place → session:entered → world:room → inventory:snapshot
    // → character:spells → character:stats → combat:state(진입 뷰의 마지막 프레임).
    expect(order).toEqual([
      'enterWorld',
      'place',
      'emit:session:entered',
      'emit:world:room',
      'emit:inventory:snapshot',
      'emit:character:spells',
      'emit:character:stats',
      'emit:combat:state',
    ])
    // 진입 스냅샷은 정확히 1회, 착용품 포함 라이브 인벤 전체를 순서대로 싣는다(#222 §3.5).
    expect(events.filter((e) => e.type === 'inventory:snapshot')).toEqual([
      {
        type: 'inventory:snapshot',
        reason: 'entry',
        items: [
          { id: 'obj-1', name: '장검', equipped: true, slot: 3 },
          { id: 'obj-2', name: '단검', equipped: false, slot: null },
        ],
      },
    ])
    const roomEvents = events.filter((e) => e.type === 'world:room')
    expect(roomEvents).toHaveLength(1)
    // 요약 필드를 재열거하지 않고 통째로 스프레드해 발생시킨다(계약 확장이 조용히 누락되지 않는다).
    expect(roomEvents[0]).toEqual({ type: 'world:room', ...makeRoomView(R, ['북', '남']) })
  })

  it('D-G 3 순서 불변식: 옛 세션 종결(eviction)이 occupants·registry를 지워도 이후 place가 재배치해 최종적으로 방에 있다', async () => {
    // 실 createLiveCharacterEntry + 실 registry + 실 RoomNode(Set occupants)로 재-배치를 관측한다.
    const R = 777
    const room = makeRoomNode(R, ['북'])
    const rooms = new Map<number, RoomNode>([[R, room]])
    const character = makeLiveCharacter(SEED_CHARACTER_ID, R)
    const registry = createLiveCharacterRegistry()
    const findById = vi.fn(() => Promise.resolve(character))
    const onRoomEntered = vi.fn()
    const onRoomLeft = vi.fn()
    const entry = createLiveCharacterEntry({
      characterRepo: { findById, hydrateInventory: vi.fn(() => Promise.resolve([])) },
      liveRegistry: registry,
      resolveRoom: (id) => rooms.get(id),
      onRoomEntered,
      onRoomLeft,
      broadcastJoin: noopBroadcastJoin,
      broadcastLeave: noopBroadcastLeave,
      peekPendingCharacter: () => undefined,
      peekPendingObjects: () => [],
      whenUnfenced: () => Promise.resolve(),
      // 무보정 — 오프라인 타이머 보정은 이 테스트의 관심사가 아니다.
      now: () => 0,
      shiftTimers: (c) => c,
      logger: { warn: vi.fn(), error: vi.fn() },
    })

    // 옛 세션이 이미 캐릭터를 방에 배치해 둔 상태(registry+occupants 점유).
    entry.place({ character, inventory: [] })
    expect(room.occupants.has(SEED_CHARACTER_ID)).toBe(true)
    // 사전 배치 카운트를 지워, 이번 재로그인 흐름의 hook 호출만 관측한다.
    onRoomEntered.mockClear()
    onRoomLeft.mockClear()

    const events: ServerEvent[] = []
    // enterWorld 스파이가 옛 세션 종결(Story 6 teardown)을 실제로 enact한다 —
    // release가 occupants·registry에서 캐릭터를 제거한다. 그 뒤 enterCommand의 place가 재배치해야 한다.
    const enterWorld = vi.fn((): 'entered' | 'resumed' => {
      entry.release(SEED_CHARACTER_ID)
      return 'entered'
    })
    const session: SessionContext = {
      account: { accountId: SEED_ACCOUNT_ID },
      sessionAuth: createSeededAuthAdapter(),
      emit: (e) => void events.push(e),
      rearmDeadline: vi.fn(),
      clearDeadline: vi.fn(),
      enterWorld,
      isClosed: () => false,
      liveWorld: {
        now: () => ENTRY_NOW,
        hydrate: (id) => entry.hydrate(id),
        place: (l) => entry.place(l),
        isFresh: (l) => entry.isFresh(l),
        captureRelease: (id, run) => entry.captureRelease(id, run),
        combatState: () => AT_PEACE,
        roomSummary: (roomId) => {
          const r = rooms.get(roomId)
          return r === undefined
            ? undefined
            : makeRoomView(
                r.roomId,
                r.exits.map((e) => e.name),
              )
        },
      },
    }

    await stateHandlers[ConnectionState.characterSelect].handleInput(session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    // 최종 상태: 캐릭터가 방에 있다(place가 eviction을 이겼다 — register→place 순서).
    expect(room.occupants.has(SEED_CHARACTER_ID)).toBe(true)
    expect(registry.has(SEED_CHARACTER_ID)).toBe(true)
    // eviction이 실제로 일어났다(non-vacuous): release가 onRoomLeft를 1회 호출했다.
    expect(onRoomLeft).toHaveBeenCalledTimes(1)
    // 이후 place가 재배치했다: onRoomEntered가 1회 호출됐다.
    expect(onRoomEntered).toHaveBeenCalledTimes(1)
    // D-G 1: hydrate가 등록된 엔트리를 재로드 없이 반환(findById 미호출).
    expect(findById).toHaveBeenCalledTimes(0)
    expect(events.some((e) => e.type === 'session:entered')).toBe(true)
    expect(events.some((e) => e.type === 'world:room')).toBe(true)
  })

  it('재연결(resumed): 재로드·재배치 없이 world:room과 진입 인벤 스냅샷을 발생시키고 currentRoom을 보존한다', async () => {
    const R = 888
    const room = makeRoomNode(R, ['동', '서'])
    const rooms = new Map<number, RoomNode>([[R, room]])
    const character = makeLiveCharacter(SEED_CHARACTER_ID, R)
    const registry = createLiveCharacterRegistry()
    const findById = vi.fn(() => Promise.resolve(character))
    const onRoomEntered = vi.fn()
    const entry = createLiveCharacterEntry({
      characterRepo: { findById, hydrateInventory: vi.fn(() => Promise.resolve([])) },
      liveRegistry: registry,
      resolveRoom: (id) => rooms.get(id),
      onRoomEntered,
      onRoomLeft: vi.fn(),
      broadcastJoin: noopBroadcastJoin,
      broadcastLeave: noopBroadcastLeave,
      peekPendingCharacter: () => undefined,
      peekPendingObjects: () => [],
      whenUnfenced: () => Promise.resolve(),
      // 무보정 — 오프라인 타이머 보정은 이 테스트의 관심사가 아니다.
      now: () => 0,
      shiftTimers: (c) => c,
      logger: { warn: vi.fn(), error: vi.fn() },
    })

    // 이미 등록·배치된 상태(link-dead 세션의 라이브 엔트리 잔존). 라이브 인벤은 재연결 스냅샷의 출처다.
    const carried = makeObjectInstance({ _id: 'obj-r', name: '방패', equipped: true, slot: 5 })
    entry.place({ character, inventory: [carried] })
    onRoomEntered.mockClear()

    const events: ServerEvent[] = []
    const enterWorld = vi.fn((): 'entered' | 'resumed' => 'resumed') // rebind — eviction 없음
    const session: SessionContext = {
      account: { accountId: SEED_ACCOUNT_ID },
      sessionAuth: createSeededAuthAdapter(),
      emit: (e) => void events.push(e),
      rearmDeadline: vi.fn(),
      clearDeadline: vi.fn(),
      enterWorld,
      isClosed: () => false,
      liveWorld: {
        now: () => ENTRY_NOW,
        hydrate: (id) => entry.hydrate(id),
        place: (l) => entry.place(l),
        isFresh: (l) => entry.isFresh(l),
        captureRelease: (id, run) => entry.captureRelease(id, run),
        combatState: () => AT_PEACE,
        roomSummary: (roomId) => {
          const r = rooms.get(roomId)
          return r === undefined
            ? undefined
            : makeRoomView(
                r.roomId,
                r.exits.map((e) => e.name),
              )
        },
      },
    }

    await stateHandlers[ConnectionState.characterSelect].handleInput(session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    // D-G 1: 재접속은 재로드하지 않는다(findById 0회).
    expect(findById).toHaveBeenCalledTimes(0)
    // place는 멱등 no-op: occupants 중복 추가·onRoomEntered 재호출 없음.
    expect(room.occupants.size).toBe(1)
    expect(onRoomEntered).not.toHaveBeenCalled()
    // currentRoom은 라이브 값으로 보존된다(디스크 문서로 덮어쓰지 않음).
    expect(registry.get(SEED_CHARACTER_ID)?.character.currentRoom).toBe(R)
    // resumed + world:room이 여전히 발생한다(재연결 클라도 위치가 필요 — D-C). 그 뒤 기존 라이브 엔트리의
    // 인벤으로 진입 스냅샷이 정확히 1회 나가고(#222 §3.5), 같은 엔트리의 문서로 스탯 스냅샷이, 끝에 싸움 상태가 나간다.
    const resumedEntry = registry.get(SEED_CHARACTER_ID)
    if (resumedEntry === undefined) throw new Error('registry entry missing')
    expect(events).toEqual([
      { type: 'session:resumed', characterId: SEED_CHARACTER_ID },
      { type: 'world:room', ...makeRoomView(R, ['동', '서']) },
      {
        type: 'inventory:snapshot',
        reason: 'entry',
        items: [{ id: 'obj-r', name: '방패', equipped: true, slot: 5 }],
      },
      { type: 'character:spells', spells: [] },
      characterStatsEvent(resumedEntry.character, ENTRY_NOW),
      AT_PEACE,
    ])
  })

  it('겹친 hydrate: place가 no-op이면 진입 스냅샷은 hydrate 사본이 아니라 레지스트리 기준 엔트리에서 투영한다', async () => {
    // 인계 로그인이 DB 왕복 중일 때 두 hydrate가 겹치면, 뒤쪽 hydrate는 등록 전이라 새 사본을 받는다. 그 사이
    // 먼저 배치된 엔트리에서 줍기가 일어났다면 뒤쪽 place는 멱등 no-op이고 진실은 레지스트리 엔트리다.
    const R = 889
    const room = makeRoomNode(R, ['남'])
    const rooms = new Map<number, RoomNode>([[R, room]])
    const character = makeLiveCharacter(SEED_CHARACTER_ID, R)
    const registry = createLiveCharacterRegistry()
    const entry = createLiveCharacterEntry({
      characterRepo: {
        findById: vi.fn(() => Promise.resolve(character)),
        hydrateInventory: vi.fn(() => Promise.resolve([])),
      },
      liveRegistry: registry,
      resolveRoom: (id) => rooms.get(id),
      onRoomEntered: vi.fn(),
      onRoomLeft: vi.fn(),
      broadcastJoin: noopBroadcastJoin,
      broadcastLeave: noopBroadcastLeave,
      peekPendingCharacter: () => undefined,
      peekPendingObjects: () => [],
      whenUnfenced: () => Promise.resolve(),
      // 무보정 — 오프라인 타이머 보정은 이 테스트의 관심사가 아니다.
      now: () => 0,
      shiftTimers: (c) => c,
      logger: { warn: vi.fn(), error: vi.fn() },
    })
    // 앞선 세션이 배치한 뒤 줍기로 인벤이 갱신된 기준 엔트리.
    const picked = makeObjectInstance({ _id: 'obj-new', name: '단검' })
    entry.place({ character, inventory: [picked] })
    // 뒤쪽 hydrate가 등록 전에 디스크에서 읽은 사본(줍기 이전 인벤).
    const staleCopy: LiveCharacter = { character: { ...character }, inventory: [] }

    const events: ServerEvent[] = []
    const session: SessionContext = {
      account: { accountId: SEED_ACCOUNT_ID },
      sessionAuth: createSeededAuthAdapter(),
      emit: (e) => void events.push(e),
      rearmDeadline: vi.fn(),
      clearDeadline: vi.fn(),
      enterWorld: vi.fn((): 'entered' | 'resumed' => 'entered'),
      isClosed: () => false,
      liveWorld: {
        now: () => ENTRY_NOW,
        hydrate: vi.fn(() => Promise.resolve(staleCopy)),
        place: (l) => entry.place(l),
        isFresh: (l) => entry.isFresh(l),
        captureRelease: (id, run) => entry.captureRelease(id, run),
        combatState: () => AT_PEACE,
        roomSummary: (roomId) => makeRoomView(roomId, ['남']),
      },
    }

    await stateHandlers[ConnectionState.characterSelect].handleInput(session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    expect(events.filter((e) => e.type === 'inventory:snapshot')).toEqual([
      {
        type: 'inventory:snapshot',
        reason: 'entry',
        items: [{ id: 'obj-new', name: '단검', equipped: false, slot: null }],
      },
    ])
  })

  it('실명(PBLIND) 캐릭터도 진입 스냅샷은 그대로 받는다(D12 — 거부는 inventory:list에만 있다)', async () => {
    const R = 502
    const live: LiveCharacter = {
      character: {
        ...makeLiveCharacter(SEED_CHARACTER_ID, R),
        statusEffects: { blind: { until: Number.MAX_SAFE_INTEGER } },
      },
      inventory: [makeObjectInstance({ _id: 'obj-b', name: '횃불' })],
    }
    const events: ServerEvent[] = []
    const session: SessionContext = {
      account: { accountId: SEED_ACCOUNT_ID },
      sessionAuth: createSeededAuthAdapter(),
      emit: (e) => void events.push(e),
      rearmDeadline: vi.fn(),
      clearDeadline: vi.fn(),
      enterWorld: vi.fn((): 'entered' | 'resumed' => 'entered'),
      isClosed: () => false,
      liveWorld: {
        now: () => ENTRY_NOW,
        hydrate: vi.fn(() => Promise.resolve(live)),
        place: vi.fn((l: LiveCharacter) => l),
        ...FRESH_READ,
        roomSummary: (roomId) => makeRoomView(roomId, []),
      },
    }

    await stateHandlers[ConnectionState.characterSelect].handleInput(session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    expect(events.filter((e) => e.type === 'inventory:snapshot')).toEqual([
      {
        type: 'inventory:snapshot',
        reason: 'entry',
        items: [{ id: 'obj-b', name: '횃불', equipped: false, slot: null }],
      },
    ])
    // 스탯 스냅샷과 싸움 상태도 실명과 무관하게 진입 뷰의 끝에 나간다.
    expect(events.slice(-2)).toEqual([characterStatsEvent(live.character, ENTRY_NOW), AT_PEACE])
  })

  it('close-race: hydrate await 뒤 isClosed면 enterWorld·place 없이 bail한다(hydrate는 부수효과 없음)', async () => {
    const R = 999
    const live: LiveCharacter = {
      character: makeLiveCharacter(SEED_CHARACTER_ID, R),
      inventory: [],
    }
    const events: ServerEvent[] = []
    const hydrate = vi.fn(() => Promise.resolve(live))
    const place = vi.fn((l: LiveCharacter) => l)
    const enterWorld = vi.fn((): 'entered' | 'resumed' => 'entered')
    const session: SessionContext = {
      account: { accountId: SEED_ACCOUNT_ID },
      sessionAuth: createSeededAuthAdapter(),
      emit: (e) => void events.push(e),
      rearmDeadline: vi.fn(),
      clearDeadline: vi.fn(),
      enterWorld,
      isClosed: () => true, // hydrate await 도중 소켓이 닫혔다.
      liveWorld: { hydrate, place, roomSummary: vi.fn(), now: () => ENTRY_NOW, ...FRESH_READ },
    }

    const next = await stateHandlers[ConnectionState.characterSelect].handleInput(session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    expect(next).toBe(ConnectionState.characterSelect)
    // hydrate는 가드 이전에 호출된다(부수효과 없어 롤백 불필요).
    expect(hydrate).toHaveBeenCalledTimes(1)
    // 가드가 등록·배치를 막는다.
    expect(enterWorld).not.toHaveBeenCalled()
    expect(place).not.toHaveBeenCalled()
    expect(events).toEqual([])
  })

  it('만들기 경로도 hydrate→place→world:room을 연결한다(양 진입점 대칭)', async () => {
    const R = 601
    const created: LiveCharacter = { character: makeLiveCharacter('char-1', R), inventory: [] }
    const events: ServerEvent[] = []
    const place = vi.fn((l: LiveCharacter) => l)
    const hydrate = vi.fn(() => Promise.resolve(created))
    const session: SessionContext = {
      account: { accountId: SEED_ACCOUNT_ID },
      sessionAuth: createSeededAuthAdapter(),
      emit: (e) => void events.push(e),
      rearmDeadline: vi.fn(),
      clearDeadline: vi.fn(),
      enterWorld: vi.fn((): 'entered' | 'resumed' => 'entered'),
      isClosed: () => false,
      liveWorld: {
        hydrate,
        place,
        ...FRESH_READ,
        roomSummary: (roomId) => makeRoomView(roomId, ['북']),
        now: () => ENTRY_NOW,
      },
    }
    const next = await stateHandlers[ConnectionState.characterSelect].handleInput(session, CREATE)

    expect(next).toBe(ConnectionState.command)
    // 시드 어댑터(fresh)의 첫 생성 캐릭터 id로 hydrate한다.
    expect(hydrate).toHaveBeenCalledWith('char-1')
    expect(place).toHaveBeenCalledTimes(1)
    expect(events).toEqual([
      { type: 'session:entered', characterId: 'char-1' },
      { type: 'world:room', ...makeRoomView(R, ['북']) },
      { type: 'inventory:snapshot', reason: 'entry', items: [] },
      { type: 'character:spells', spells: [] },
      characterStatsEvent(created.character, ENTRY_NOW),
      AT_PEACE,
    ])
  })

  it('liveWorld 미주입(absent): hydrate/place 없이 기존 동작대로 entered만 발생시킨다(T4.5)', async () => {
    const { session, events, enterWorld } = makeSession() // liveWorld 없음

    const next = await stateHandlers[ConnectionState.characterSelect].handleInput(session, {
      type: 'session:selectCharacter',
      characterId: SEED_CHARACTER_ID,
    })

    expect(next).toBe(ConnectionState.command)
    expect(enterWorld).toHaveBeenCalledWith(SEED_CHARACTER_ID)
    // world:room 없음 — 기존과 동일하게 session:entered만.
    expect(events).toEqual([{ type: 'session:entered', characterId: SEED_CHARACTER_ID }])
  })
})
