import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Character, ClientCommand, RoomNode, ServerEvent } from 'shared'
import { XCLOSD } from '../../world/door.js'
import { RONEPL } from '../../world/moveGates.js'
import {
  exitFlags,
  makeCreature,
  makeExitTo,
  makeRoom,
  roomFlags,
  makeRoomViewSources,
} from '../../world/roomFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { projectRoomView } from '../../world/roomView.js'
import { noopReleaseStealth, type TryMoveBaseDeps } from '../../world/tryMove.js'
import { createCombatRegistry, type CombatRegistry } from '../../combat/combatRegistry.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { CARETAKER, PALADIN } from '../../combat/constants.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { normalizeHandlerEvents } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { createStealthRelease, type ReleaseStealth } from '../stealthRelease.js'
import type { BroadcastVisibility } from '../presenceBroadcaster.js'
import { createFleeHandler, type FleeHandlerDeps } from './flee.js'

/**
 * combat:flee 핸들러 — 오라클 command7.c `flee()` 순서(출구 선택 → 팔라딘 손실 → 도착 판정 → 재배치)와
 * 스펙 G3 응답 순서·방송·영속화 규칙(G5a)을 고정한다. 순수 판정은 world/flee·combat/flee가 따로 고정하므로
 * 여기서는 핸들러가 결과를 사상·반영·영속화하는 방식만 본다.
 */

const ME = 'char-1'
/** 도망자 본인 기준·숨은 점유자 없음 — 도착 방 world:room 기대값의 가시성. */
const SOURCE = 100
const TARGET = 200
const NOW = 50

const actor: ActorContext = { accountId: 'acct-1', characterId: ME }
const flee = (id?: string): ClientCommand =>
  id === undefined ? { type: 'combat:flee' } : { type: 'combat:flee', id }

/** 출발 방 몬스터 — enemies에 도망자가 있으면 전투 중이다. */
function enemyMonster(enemies: string[] = [ME]) {
  return makeCreature('100:c0', '고블린', { enemies })
}

function sourceRoom(overrides: Partial<RoomNode> = {}): RoomNode {
  return makeRoom({
    roomId: SOURCE,
    name: '출발방',
    exits: [makeExitTo('북', TARGET)],
    occupants: new Set([ME]),
    creatures: [enemyMonster()],
    ...overrides,
  })
}

function targetRoom(overrides: Partial<RoomNode> = {}): RoomNode {
  return makeRoom({
    roomId: TARGET,
    name: '도착방',
    exits: [makeExitTo('남', SOURCE)],
    ...overrides,
  })
}

/** 스크립트 큐 rng — 값을 앞에서부터 꺼낸다. 큐가 비면 실패 굴림(100)이다. 소비 횟수를 센다. */
function scriptedRng(values: number[] = []) {
  const queue = [...values]
  const rng = vi.fn((_min: number, _max: number): number => queue.shift() ?? 100)
  return rng
}

interface Fixture {
  readonly character?: Partial<Character>
  readonly rooms?: readonly RoomNode[]
  readonly rolls?: number[]
  /** 전투상태를 등록한다. hp·mp는 문서 값과 다르게 덮어쓴다. */
  readonly combat?: { readonly hpCurrent: number; readonly mpCurrent: number }
}

function setup(fixture: Fixture = {}) {
  const rooms = fixture.rooms ?? [sourceRoom(), targetRoom()]
  const graph = new Map<number, RoomNode>(rooms.map((room) => [room.roomId, room]))
  const character = makeCharacter({
    _id: ME,
    currentRoom: SOURCE,
    experience: 1000,
    ...fixture.character,
  })
  const registry: LiveCharacterRegistry = createLiveCharacterRegistry()
  registry.register({ character, inventory: [] })
  // 은신 해제 헬퍼(#247)의 조회는 spy 설치 전 원본 get에 묶는다 — 테스트의 get 시퀀스(mockReturnValueOnce)에
  // 해제 조회가 섞이지 않게 한다. 쓰기는 레지스트리 메서드를 그때그때 불러 register spy가 해제 쓰기를 본다.
  const rawGet = registry.get.bind(registry)
  const register = vi.spyOn(registry, 'register')

  const combatRegistry: CombatRegistry = createCombatRegistry()
  if (fixture.combat !== undefined) {
    const live = { character, inventory: [] }
    const state = assemblePlayerCombatState(live, composeCharacterFlags(character, NOW))
    combatRegistry.register({ ...state, ...fixture.combat })
  }

  const tryMoveDeps: TryMoveBaseDeps = {
    resolveRoom: vi.fn((roomId: number) => graph.get(roomId)),
    currentHour: () => 12,
    broadcastLeave: vi.fn(),
    broadcastJoin: vi.fn(),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    stealthRng: vi.fn(() => 1),
    releaseStealth: noopReleaseStealth,
  }
  const rng = scriptedRng(fixture.rolls)
  const markCharacterDirty = vi.fn<(id: string, character: Character) => void>()
  const broadcastVisibility = vi.fn<BroadcastVisibility>()
  const releaseStealth = vi.fn<ReleaseStealth>(
    createStealthRelease({
      liveRegistry: { get: rawGet, register: (entry) => registry.register(entry) },
      markCharacterDirty,
      resolveRoom: () => graph.get(SOURCE),
      presence: { broadcastVisibility },
    }),
  )
  const deps: FleeHandlerDeps = {
    liveRegistry: registry,
    combatRegistry,
    tryMoveDeps,
    rng,
    now: () => NOW,
    markCharacterDirty,
    ...makeRoomViewSources(),
    resolveCharacterName: () => undefined,
    resolveActorFlags: () => '',
    releaseStealth,
  }
  const handler = createFleeHandler(deps)
  const run = (command: ClientCommand = flee()): ServerEvent[] => [
    ...normalizeHandlerEvents(handler(command, actor)),
  ]
  return {
    run,
    registry,
    register,
    tryMoveDeps,
    rng,
    markCharacterDirty,
    graph,
    releaseStealth,
    broadcastVisibility,
  }
}

type Harness = ReturnType<typeof setup>

/** 재배치·방송·훅이 없었음을 단언한다(G5a). */
function expectNoRelocation(h: Harness): void {
  expect(h.graph.get(SOURCE)?.occupants.has(ME)).toBe(true)
  expect(h.graph.get(TARGET)?.occupants.has(ME) ?? false).toBe(false)
  expect(h.tryMoveDeps.broadcastLeave).not.toHaveBeenCalled()
  expect(h.tryMoveDeps.broadcastJoin).not.toHaveBeenCalled()
  expect(h.tryMoveDeps.onRoomLeft).not.toHaveBeenCalled()
  expect(h.tryMoveDeps.onRoomEntered).not.toHaveBeenCalled()
  expect(h.registry.get(ME)?.character.currentRoom).toBe(SOURCE)
}

const PALADIN_21 = { class: PALADIN, level: 21, experience: 1000 } as const

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createFleeHandler — 거부', () => {
  it('combat:flee가 아닌 명령은 undefined다(방어선)', () => {
    const h = setup()
    expect(h.run({ type: 'debug:echo', text: 'x' })).toEqual([])
  })

  it('라이브 미등록이면 error{internal}이고 id를 반향한다', () => {
    const h = setup()
    h.registry.remove(ME)
    expect(h.run(flee('c1'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'c1' }),
    ])
    expect(h.rng).not.toHaveBeenCalled()
  })

  it('출발 방을 해석하지 못하면 error{internal}이다', () => {
    const h = setup({ rooms: [targetRoom()] })
    expect(h.run(flee('c2'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'c2' }),
    ])
    expect(h.rng).not.toHaveBeenCalled()
  })

  it('비전투 + 후보 있음이면 rule_rejected이고 아무 부작용이 없다(G5a)', () => {
    const h = setup({
      rooms: [sourceRoom({ creatures: [enemyMonster([])] }), targetRoom()],
      character: PALADIN_21,
    })

    expect(h.run(flee('c3'))).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '누구에게서 도망가시려구요?',
        correlationId: 'c3',
      },
    ])
    expect(h.rng).not.toHaveBeenCalled()
    expectNoRelocation(h)
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})

describe('createFleeHandler — failed', () => {
  const FAILED = { type: 'combat:flee', outcome: { kind: 'failed' }, expLost: 0 }

  it('후보 0개(모든 출구 XCLOSD)면 failed이고 재배치·방송·마킹이 없다', () => {
    const closed = [makeExitTo('북', TARGET, exitFlags(XCLOSD))]
    const h = setup({ rooms: [sourceRoom({ exits: closed }), targetRoom()] })

    expect(h.run()).toEqual([FAILED])
    expect(h.rng).not.toHaveBeenCalled()
    expectNoRelocation(h)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('전 굴림 실패면 failed이고 rng 소비 = 후보 수다', () => {
    const exits = [makeExitTo('북', TARGET), makeExitTo('동', TARGET), makeExitTo('서', TARGET)]
    const h = setup({ rooms: [sourceRoom({ exits }), targetRoom()], rolls: [100, 100, 100] })

    expect(h.run()).toEqual([FAILED])
    expect(h.rng).toHaveBeenCalledTimes(3)
    expectNoRelocation(h)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('팔라딘 level 21이 후보 0개로 failed면 expLost 0이고 마킹이 없다', () => {
    const closed = [makeExitTo('북', TARGET, exitFlags(XCLOSD))]
    const h = setup({ rooms: [sourceRoom({ exits: closed }), targetRoom()], character: PALADIN_21 })

    expect(h.run()).toEqual([FAILED])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.registry.get(ME)?.character.experience).toBe(1000)
  })

  it('팔라딘 level 21이 전 굴림 실패로 failed면 expLost 0이고 마킹이 없다', () => {
    const h = setup({ character: PALADIN_21, rolls: [100] })

    expect(h.run()).toEqual([FAILED])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.register).not.toHaveBeenCalled()
  })
})

describe('createFleeHandler — bounced', () => {
  const bounced = (reason: string, expLost = 0) => ({
    type: 'combat:flee',
    outcome: { kind: 'bounced', reason },
    expLost,
  })

  it('dangling 출구가 선택되면 "그쪽으로 지도가 없습니다"로 되돌아온다', () => {
    const h = setup({ rooms: [sourceRoom()], rolls: [1] })

    expect(h.run()).toEqual([bounced('그쪽으로 지도가 없습니다')])
    expectNoRelocation(h)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('대상 방 lolevel > level이면 "어떤 힘에 의해 다시 되돌아 왔습니다."다', () => {
    const h = setup({ rooms: [sourceRoom(), targetRoom({ lolevel: 50 })], rolls: [1] })

    expect(h.run()).toEqual([bounced('어떤 힘에 의해 다시 되돌아 왔습니다.')])
    expectNoRelocation(h)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('CARETAKER여도 레벨 제한 방이면 되돌아온다(D13 도망 면제 없음)', () => {
    const h = setup({
      rooms: [sourceRoom(), targetRoom({ lolevel: 50 })],
      character: { class: CARETAKER, level: 21 },
      rolls: [1],
    })

    expect(h.run()).toEqual([bounced('어떤 힘에 의해 다시 되돌아 왔습니다.')])
    expectNoRelocation(h)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('대상 방 정원 초과면 "도망갈려는 방의 정원이 가득 찼습니다!"다', () => {
    const full = targetRoom({ flags: roomFlags(RONEPL), occupants: new Set(['other']) })
    const h = setup({ rooms: [sourceRoom(), full], rolls: [1] })

    expect(h.run()).toEqual([bounced('도망갈려는 방의 정원이 가득 찼습니다!')])
    expectNoRelocation(h)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('팔라딘 level 21·exp 1000이 되돌아오면 손실 60을 반영·마킹하고 stats를 잇는다(D5·D16)', () => {
    const h = setup({
      rooms: [sourceRoom(), targetRoom({ lolevel: 50 })],
      character: PALADIN_21,
      rolls: [1],
    })

    const events = h.run()

    const relive = h.registry.get(ME)
    expect(relive?.character.experience).toBe(940)
    expect(events).toEqual([
      bounced('어떤 힘에 의해 다시 되돌아 왔습니다.', 60),
      characterStatsEvent(relive!.character, NOW),
    ])
    expect(events.map((e) => e.type)).toEqual(['combat:flee', 'character:stats'])
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty.mock.calls[0]?.[1].experience).toBe(940)
    expect(h.markCharacterDirty.mock.calls[0]?.[1].currentRoom).toBe(SOURCE)
    expectNoRelocation(h)
  })
})

describe('createFleeHandler — bounced 재조회 실패', () => {
  it('손실 반영 직전 재조회에 실패하면 error{internal}이고 마킹이 없다', () => {
    const h = setup({
      rooms: [sourceRoom(), targetRoom({ lolevel: 50 })],
      character: PALADIN_21,
      rolls: [1],
    })
    const first = h.registry.get(ME)
    vi.spyOn(h.registry, 'get').mockReturnValueOnce(first).mockReturnValue(undefined)

    expect(h.run(flee('c11'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'c11' }),
    ])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})

describe('createFleeHandler — fled', () => {
  it('비팔라딘 성공 — combat:flee → world:room, 재배치·방송·훅·마킹 1회(P13)', () => {
    const h = setup({ rolls: [1] })

    const events = h.run(flee('c9'))

    const target = h.graph.get(TARGET)!
    const source = h.graph.get(SOURCE)!
    expect(events).toEqual([
      { type: 'combat:flee', outcome: { kind: 'fled', direction: '북' }, expLost: 0 },
      {
        type: 'world:room',
        ...projectRoomView(
          target,
          makeRoomViewSources({ resolveCharacterName: () => undefined }),
          ME,
        ),
      },
    ])
    expect(source.occupants.has(ME)).toBe(false)
    expect(target.occupants.has(ME)).toBe(true)
    const exit = source.exits[0]
    expect(h.tryMoveDeps.broadcastLeave).toHaveBeenCalledWith(
      source,
      { characterId: ME, currentRoomId: SOURCE },
      { change: 'moved-out', mode: 'flee', exit },
    )
    expect(h.tryMoveDeps.broadcastJoin).toHaveBeenCalledWith(
      target,
      { characterId: ME, currentRoomId: SOURCE },
      { change: 'moved-in', mode: 'flee', exit },
    )
    expect(h.tryMoveDeps.onRoomLeft).toHaveBeenCalledTimes(1)
    expect(h.tryMoveDeps.onRoomEntered).toHaveBeenCalledTimes(1)
    expect(h.registry.get(ME)?.character.currentRoom).toBe(TARGET)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty.mock.calls[0]?.[1].currentRoom).toBe(TARGET)
  })

  it('팔라딘 level 21 성공 — combat:flee → character:stats → world:room, 마킹 1회에 방·경험치 함께', () => {
    const h = setup({ character: PALADIN_21, rolls: [1] })

    const events = h.run()

    const relive = h.registry.get(ME)!
    expect(events).toEqual([
      { type: 'combat:flee', outcome: { kind: 'fled', direction: '북' }, expLost: 60 },
      characterStatsEvent(relive.character, NOW),
      {
        type: 'world:room',
        ...projectRoomView(
          h.graph.get(TARGET)!,
          makeRoomViewSources({ resolveCharacterName: () => undefined }),
          ME,
        ),
      },
    ])
    expect(events.map((e) => e.type)).toEqual(['combat:flee', 'character:stats', 'world:room'])
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    const snapshot = h.markCharacterDirty.mock.calls[0]?.[1]
    expect(snapshot?.currentRoom).toBe(TARGET)
    expect(snapshot?.experience).toBe(940)
  })

  it('전투상태가 등록된 채 손실이 나면 stats.hpCurrent는 전투상태 hp다(P12)', () => {
    const h = setup({ character: PALADIN_21, rolls: [1], combat: { hpCurrent: 7, mpCurrent: 3 } })

    const stats = h.run().find((e) => e.type === 'character:stats')

    expect(stats).toMatchObject({ hpCurrent: 7, mpCurrent: 3, experience: 940 })
  })

  it('비팔라딘이 전투상태가 등록된 채 fled하면 마킹 스냅샷 hp·mp가 전투상태 값이다(P12)', () => {
    const h = setup({ rolls: [1], combat: { hpCurrent: 9, mpCurrent: 2 } })

    const events = h.run()

    expect(events.map((e) => e.type)).toEqual(['combat:flee', 'world:room'])
    const snapshot = h.markCharacterDirty.mock.calls[0]?.[1]
    expect(snapshot).toMatchObject({ hpCurrent: 9, mpCurrent: 2, currentRoom: TARGET })
    expect(h.registry.get(ME)?.character).toBe(snapshot)
  })

  it('출발 방 몬스터의 enemies에 도망자가 그대로 남는다(§3)', () => {
    const h = setup({ rolls: [1] })

    h.run()

    expect(h.graph.get(SOURCE)?.creatures[0]?.enemies).toEqual([ME])
  })

  it('이동 게이트를 거치지 않는다 — 출발 방이 전투 중이어도 도망은 성공한다', () => {
    // 전투 게이트라면 "싸우는 중에는 이동할 수 없습니다"로 막혔을 상태다(enemies에 도망자 있음).
    const h = setup({ rolls: [1] })

    const [first] = h.run()

    expect(first).toEqual({
      type: 'combat:flee',
      outcome: { kind: 'fled', direction: '북' },
      expLost: 0,
    })
  })

  it('재배치 훅이 엔트리를 교체하면 반영은 교체된 최신 문서 위에 한다(재조회)', () => {
    const h = setup({ character: PALADIN_21, rolls: [1] })
    vi.mocked(h.tryMoveDeps.onRoomEntered).mockImplementation(() => {
      const current = h.registry.get(ME)!
      h.registry.register({ ...current, character: { ...current.character, gold: 777 } })
    })

    h.run()

    const character = h.registry.get(ME)?.character
    expect(character).toMatchObject({ gold: 777, experience: 940, currentRoom: TARGET })
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toBe(character)
  })

  it('재배치 뒤 재조회에 실패하면 error{internal}이고 마킹이 없다', () => {
    const h = setup({ rolls: [1] })
    vi.mocked(h.tryMoveDeps.onRoomEntered).mockImplementation(() => h.registry.remove(ME))

    expect(h.run(flee('c10'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'c10' }),
    ])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('첫 굴림이 실패하면 다음 후보 출구로 도망한다', () => {
    const other = makeRoom({ roomId: 300, name: '동쪽방' })
    const exits = [makeExitTo('북', TARGET), makeExitTo('동', 300)]
    const h = setup({ rooms: [sourceRoom({ exits }), targetRoom(), other], rolls: [100, 1] })

    const [first] = h.run()

    expect(first).toMatchObject({ outcome: { kind: 'fled', direction: '동' } })
    expect(h.registry.get(ME)?.character.currentRoom).toBe(300)
  })
})

// ── 은신 해제(#247) ──────────────────────────────────────────────────────────

/**
 * 도망 은신 해제 지점(스펙 §3.3) — 오라클 flee()는 출구가 정해진 뒤 "줄행랑" 출력 다음에 `F_CLR(PHIDDN)`
 * (command7.c:95)을 하고, 그 뒤에 방송·팔라딘 손실·도착 판정(:117·:125)을 한다. 즉 비전투·failed는 풀지 않고,
 * fled·bounced는 (손실 여부와 무관하게) 푼다.
 */
describe('createFleeHandler — 은신 해제', () => {
  const HIDDEN = { hidden: { until: NOW + 100 } } as const

  it('비전투 거부는 은신을 풀지 않는다', () => {
    const h = setup({
      character: HIDDEN,
      rooms: [sourceRoom({ creatures: [enemyMonster([])] }), targetRoom()],
    })

    expect(h.run()[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.registry.get(ME)?.character.hidden).toEqual({ until: NOW + 100 })
  })

  it('failed(전 굴림 실패)는 은신을 풀지 않는다', () => {
    const h = setup({ character: HIDDEN, rolls: [100] })

    expect(h.run()).toEqual([{ type: 'combat:flee', outcome: { kind: 'failed' }, expLost: 0 }])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.registry.get(ME)?.character.hidden).toEqual({ until: NOW + 100 })
  })

  it('fled는 leave 방송 전에 1회 풀고 도착 반영 문서도 hidden === null이다', () => {
    const h = setup({ character: HIDDEN, rolls: [1] })

    const [first] = h.run()

    expect(first).toMatchObject({ outcome: { kind: 'fled' } })
    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.releaseStealth).toHaveBeenCalledWith(ME)
    const releaseOrder = h.releaseStealth.mock.invocationCallOrder[0] ?? Infinity
    const leaveOrder = vi.mocked(h.tryMoveDeps.broadcastLeave).mock.invocationCallOrder[0] ?? 0
    expect(releaseOrder).toBeLessThan(leaveOrder)
    expect(h.broadcastVisibility).toHaveBeenCalledWith(
      h.graph.get(SOURCE),
      { characterId: ME },
      'revealed',
    )
    const live = h.registry.get(ME)?.character
    expect(live).toMatchObject({ hidden: null, currentRoom: TARGET })
    expect(h.markCharacterDirty).toHaveBeenLastCalledWith(
      ME,
      expect.objectContaining({ hidden: null, currentRoom: TARGET }),
    )
  })

  it('bounced이면서 손실 0이어도 은신이 풀려 라이브 문서 hidden === null이다', () => {
    const h = setup({
      character: HIDDEN,
      rooms: [sourceRoom(), targetRoom({ lolevel: 50 })],
      rolls: [1],
    })

    expect(h.run()).toEqual([
      {
        type: 'combat:flee',
        outcome: { kind: 'bounced', reason: '어떤 힘에 의해 다시 되돌아 왔습니다.' },
        expLost: 0,
      },
    ])
    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.registry.get(ME)?.character.hidden).toBeNull()
  })

  it('팔라딘 level 21 bounced는 은신을 풀고 손실을 반영한 마지막 마킹 문서도 hidden === null이다', () => {
    const h = setup({
      character: { ...PALADIN_21, ...HIDDEN },
      rooms: [sourceRoom(), targetRoom({ lolevel: 50 })],
      rolls: [1],
    })

    const events = h.run()

    expect(events[0]).toMatchObject({ outcome: { kind: 'bounced' }, expLost: 60 })
    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.registry.get(ME)?.character).toMatchObject({ hidden: null, experience: 940 })
    // 해제 1회 + 손실 반영 1회 — 손실 반영이 옛 엔트리로 hidden을 되살리지 않는다.
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(2)
    expect(h.markCharacterDirty).toHaveBeenLastCalledWith(
      ME,
      expect.objectContaining({ hidden: null, experience: 940, currentRoom: SOURCE }),
    )
  })

  it('팔라딘 level 21 fled는 은신을 풀고 손실·도착을 함께 반영한 문서가 hidden === null이다', () => {
    const h = setup({ character: { ...PALADIN_21, ...HIDDEN }, rolls: [1] })

    const events = h.run()

    expect(events[0]).toMatchObject({ outcome: { kind: 'fled' }, expLost: 60 })
    expect(h.registry.get(ME)?.character).toMatchObject({
      hidden: null,
      experience: 940,
      currentRoom: TARGET,
    })
    expect(h.markCharacterDirty).toHaveBeenLastCalledWith(
      ME,
      expect.objectContaining({ hidden: null, experience: 940, currentRoom: TARGET }),
    )
  })
})

describe('createFleeHandler — 도착 방 경계 해제(D8)', () => {
  const PREPARING = { active: true, readyAt: 65 } as const

  it('도망 통과로 trap 0 방에 도착하면 같은 반영 문서에서 경계를 끄고 register·마킹은 1회씩이다', () => {
    const h = setup({
      rooms: [sourceRoom(), targetRoom({ trap: 0 })],
      character: { trapPrepare: PREPARING },
      rolls: [1],
    })

    const events = h.run()

    expect(events.map((e) => e.type)).toEqual(['combat:flee', 'world:room'])
    expect(h.registry.get(ME)?.character).toMatchObject({
      currentRoom: TARGET,
      trapPrepare: { active: false, readyAt: 65 },
    })
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toMatchObject({
      currentRoom: TARGET,
      trapPrepare: { active: false, readyAt: 65 },
    })
  })

  it('팔라딘 손실과 해제가 한 문서에 함께 실린다(register·마킹 1회)', () => {
    const h = setup({
      rooms: [sourceRoom(), targetRoom({ trap: 3 })],
      character: { ...PALADIN_21, trapPrepare: PREPARING },
      rolls: [1],
    })

    h.run()

    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toMatchObject({
      experience: 940,
      currentRoom: TARGET,
      trapPrepare: { active: false, readyAt: 65 },
    })
  })

  it('trap 49 방에 도망 통과하면 경계를 유지하고 register·마킹은 1회씩이다', () => {
    const h = setup({
      rooms: [sourceRoom(), targetRoom({ trap: 49 })],
      character: { trapPrepare: PREPARING },
      rolls: [1],
    })

    h.run()

    expect(h.registry.get(ME)?.character).toMatchObject({
      currentRoom: TARGET,
      trapPrepare: PREPARING,
    })
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty.mock.calls[0]?.[1].trapPrepare).toEqual(PREPARING)
  })

  it('되돌아오면(trap 0 목적지라도) 경계를 유지하고 register·마킹이 없다', () => {
    const h = setup({
      rooms: [sourceRoom(), targetRoom({ trap: 0, lolevel: 50 })],
      character: { trapPrepare: PREPARING },
      rolls: [1],
    })

    h.run()

    expect(h.registry.get(ME)?.character).toMatchObject({
      currentRoom: SOURCE,
      trapPrepare: PREPARING,
    })
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('팔라딘이 되돌아와 손실을 반영해도 경계는 유지한다(register·마킹 1회)', () => {
    const h = setup({
      rooms: [sourceRoom(), targetRoom({ trap: 0, lolevel: 50 })],
      character: { ...PALADIN_21, trapPrepare: PREPARING },
      rolls: [1],
    })

    h.run()

    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toMatchObject({
      experience: 940,
      currentRoom: SOURCE,
      trapPrepare: PREPARING,
    })
  })
})
