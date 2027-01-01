import { describe, expect, it, vi } from 'vitest'
import type { Character, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { XLOCKD } from '../../world/door.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { XCLIMB, XFEMAL, XNAKED, XREPEL } from '../../world/moveGates.js'
import {
  exitFlags,
  makeExitTo,
  makeRoom,
  NO_FLAGS,
  makeRoomViewSources,
} from '../../world/roomFixtures.testutil.js'
import { createScriptedMrand } from '../../world/scriptedMrand.testutil.js'
import { noopOnRoomEntered, noopOnRoomLeft, noopReleaseStealth } from '../../world/tryMove.js'
import type { ActorContext } from '../actorContext.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { createApplyFall } from '../climbFall.js'
import { createPresenceBroadcaster } from '../presenceBroadcaster.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import type { MoveFallDeps } from './move.js'
import { createGoHandler } from './go.js'

/**
 * `world:go` 응답 조립 — 성공·공격 대기·낙상·은신 실패·go 문구·관찰자 presence(스펙 §3.3, D9·D12).
 *
 * 출발 방 100에 출구 `문`(→300)·`문짝`(→200)이 있고, 명령은 늘 `{exit:'문', exitOrdinal:2}`라 `문짝`으로 간다.
 * 라이브·전투 레지스트리, 낙상 반영기, 방 송신기, presence 방송기는 실물이고 굴림은 스크립트 큐다.
 * 이동자는 dex 10·등반 장비 없음이라 등반 출구의 fall = 50이다 — 굴림 49는 낙상이다.
 */

const ME = 'me'
const OBSERVER = 'obs'
const SOURCE = 100
const TARGET = 200
const OTHER = 300
const NOW = 500
const HP = 40
const FALL = 49
const DAMAGE = 7

const actor: ActorContext = { accountId: 'acc-1', characterId: ME }

interface SetupOptions {
  readonly exitBits?: readonly number[]
  readonly climbRolls?: readonly number[]
  readonly stealthRoll?: number
  readonly character?: Partial<Character>
  readonly inventory?: readonly ObjectInstance[]
  readonly target?: Partial<RoomNode>
  /** 전투상태의 다음 공격 가능 시각. 기본 0(대기 없음). */
  readonly nextAttackAt?: number
  /** 전투상태 hp(낙상 판정 기준). 기본 HP. */
  readonly stateHp?: number
}

function setup(options: SetupOptions = {}) {
  const source = makeRoom({
    roomId: SOURCE,
    exits: [
      makeExitTo('문', OTHER),
      makeExitTo('문짝', TARGET, exitFlags(...(options.exitBits ?? []))),
    ],
    occupants: new Set([ME, OBSERVER]),
  })
  const dest = makeRoom({ roomId: TARGET, name: '안채', exits: [], ...options.target })
  const other = makeRoom({ roomId: OTHER, name: '헛간' })
  const graph = new Map([
    [SOURCE, source],
    [TARGET, dest],
    [OTHER, other],
  ])
  const resolveRoom = (roomId: number) => graph.get(roomId)

  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const character = makeCharacter({
    _id: ME,
    name: '나그네',
    currentRoom: SOURCE,
    hpCurrent: HP,
    stats: [16, 10, 12, 10, 14],
    ...options.character,
  })
  const live = { character, inventory: [...(options.inventory ?? [])] }
  liveRegistry.register(live)
  combatRegistry.register({
    ...assemblePlayerCombatState(live, NO_FLAGS),
    hpCurrent: options.stateHp ?? HP,
    nextAttackAt: options.nextAttackAt ?? 0,
  })

  const sent: Array<{ to: string; event: ServerEvent }> = []
  const sendToCharacter = (to: string, event: ServerEvent) => {
    sent.push({ to, event })
  }
  const logger = { warn: vi.fn(), error: vi.fn() }
  const sendToRoom = createRoomBroadcast({ sendToCharacter, logger })
  const names: Record<string, string> = { [ME]: '나그네', [OBSERVER]: '구경꾼' }
  const resolveCharacterName = (id: string) => names[id]
  const resolveActorFlags = () => ''
  const presence = createPresenceBroadcaster({
    resolveCharacterName,
    resolveActorFlags,
    sendToRoom,
    logger,
  })
  const order: string[] = []
  const markCharacterDirty = vi.fn((_id: string, doc: Character) => {
    order.push(`mark:${doc.currentRoom}:${String(doc.trapPrepare?.active)}`)
  })
  const firePlayerDeath = vi.fn()
  const fall: MoveFallDeps = {
    liveRegistry,
    combatRegistry,
    firePlayerDeath,
    resolveRoomById: resolveRoom,
    sendToCharacter,
    sendToRoom,
    revival: {
      ...makeRoomViewSources(),
      resolveCharacterName,
      resolveActorFlags,
      presence: { broadcastLeave: vi.fn(), broadcastJoin: vi.fn() },
    },
    logger,
  }
  const climb = createScriptedMrand(options.climbRolls ?? [])
  const stealthRng = vi.fn(() => options.stealthRoll ?? 1)
  const handler = createGoHandler({
    liveRegistry,
    tryMoveDeps: {
      resolveRoom,
      currentHour: () => 12,
      broadcastLeave: presence.broadcastLeave,
      broadcastJoin: presence.broadcastJoin,
      onRoomEntered: noopOnRoomEntered,
      onRoomLeft: noopOnRoomLeft,
      stealthRng,
      releaseStealth: noopReleaseStealth,
      climbRng: climb.rng,
      applyFall: createApplyFall({
        ...fall,
        markCharacterDirty,
        resolveCharacterName,
        resolveActorFlags,
      }),
    },
    markCharacterDirty,
    ...makeRoomViewSources(),
    resolveCharacterName,
    resolveActorFlags,
    now: () => NOW,
    fall,
  })
  const run = (id?: string) =>
    handler(
      { type: 'world:go', exit: '문', exitOrdinal: 2, ...(id === undefined ? {} : { id }) },
      actor,
    )
  const doc = () => {
    const entry = liveRegistry.get(ME)
    if (entry === undefined) throw new Error('라이브 엔트리 없음')
    return entry.character
  }
  return { run, doc, sent, source, dest, order, markCharacterDirty, firePlayerDeath, stealthRng }
}

const hurtEvent = { type: 'world:fell', outcome: { kind: 'hurt', damage: DAMAGE } } as const
const rejected = (message: string, correlationId?: string) => ({
  type: 'error',
  code: 'rule_rejected',
  message,
  ...(correlationId === undefined ? {} : { correlationId }),
})

/** 숨은 THIEF(8) L5 dex 17 — 유지 chance 23, 굴림 24는 lost-roll. */
const HIDDEN_THIEF: Partial<Character> = {
  class: 8,
  level: 5,
  stats: [16, 17, 12, 10, 14],
  hidden: { until: 1000 },
}

describe('createGoHandler — 성공 응답', () => {
  it('도착 방 world:room을 돌려주고 currentRoom 갱신 → 도착 경계 해제 → 마킹 1회 순서다', () => {
    const h = setup({
      character: { trapPrepare: { active: true, readyAt: 515 } },
      target: { trap: 0 },
    })

    expect(h.run()).toEqual({
      type: 'world:room',
      roomId: TARGET,
      name: '안채',
      longDesc: '먼지 쌓인 작은 방이다.',
      exits: [],
      exitPlaces: [],
      occupants: [{ characterId: ME, name: '나그네' }],
      items: [],
      creatures: [],
      trainingClass: null,
      services: [],
    })
    expect(h.doc()).toMatchObject({ currentRoom: TARGET, trapPrepare: { active: false } })
    expect(h.order).toEqual([`mark:${TARGET}:false`])
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ME, h.doc())
    expect(h.dest.occupants.has(ME)).toBe(true)
  })

  it('관찰자 world:presence의 direction이 출구 전체 이름("문짝")이다', () => {
    const h = setup()
    h.run()

    // command6.c:294-303 — "%M이 %s쪽으로 갔습니다."의 %s는 ext->name
    const observed = h.sent.find(
      ({ to, event }) => to === OBSERVER && event.type === 'world:presence',
    )
    expect(observed?.event).toMatchObject({
      type: 'world:presence',
      roomId: SOURCE,
      change: { change: 'moved-out', direction: '문짝' },
    })
  })
})

describe('createGoHandler — 공격 대기(13b)', () => {
  it('nextAttackAt = now + 3이면 "3초동안 기다리세요."로 거부하고 옮기지 않는다', () => {
    const h = setup({ nextAttackAt: NOW + 3 })

    // command6.c:204-210
    expect(h.run('w1')).toEqual(rejected('3초동안 기다리세요.', 'w1'))
    expect(h.doc().currentRoom).toBe(SOURCE)
    expect(h.source.occupants.has(ME)).toBe(true)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('nextAttackAt = now면 통과한다(t < i만 거부)', () => {
    // command6.c:207
    expect(setup({ nextAttackAt: NOW }).run()).toMatchObject({ type: 'world:room', roomId: TARGET })
  })
})

describe('createGoHandler — 등반 낙상', () => {
  it('XREPEL 부상 뒤 대기 거부는 [world:fell{hurt}, character:stats, error]이고 은신을 굴리지 않는다', () => {
    const h = setup({ exitBits: [XREPEL], climbRolls: [FALL, DAMAGE], nextAttackAt: NOW + 2 })

    // command6.c:174-202 → command6.c:204-210
    expect(h.run('w2')).toEqual([
      hurtEvent,
      characterStatsEvent(h.doc(), NOW),
      rejected('2초동안 기다리세요.', 'w2'),
    ])
    expect(h.doc()).toMatchObject({ hpCurrent: HP - DAMAGE, currentRoom: SOURCE })
    expect(h.stealthRng).not.toHaveBeenCalled()
  })

  it('XCLIMB 부상은 [world:fell, character:stats]로 끝난다(대기 단계에 닿지 않는다)', () => {
    const h = setup({ exitBits: [XCLIMB], climbRolls: [FALL, DAMAGE], nextAttackAt: NOW + 3 })

    expect(h.run()).toEqual([hurtEvent, characterStatsEvent(h.doc(), NOW)])
    expect(h.doc().currentRoom).toBe(SOURCE)
  })

  it('낙상 사망은 world:fell{died}를 push하고 사망 통지를 실행한 뒤 아무것도 반환하지 않는다', () => {
    const h = setup({ exitBits: [XCLIMB], climbRolls: [FALL, DAMAGE], stateHp: DAMAGE })

    expect(h.run()).toBeUndefined()
    expect(h.sent).toContainEqual({
      to: ME,
      event: { type: 'world:fell', outcome: { kind: 'died' } },
    })
    expect(h.firePlayerDeath).toHaveBeenCalledTimes(1)
    expect(h.firePlayerDeath).toHaveBeenCalledWith(expect.anything(), h.source, NOW)
  })
})

describe('createGoHandler — 은신 실패 순서', () => {
  it('굴림 실패면 world:stealthFailed가 world:room보다 먼저다', () => {
    const h = setup({ stealthRoll: 24, character: HIDDEN_THIEF })

    expect(h.run()).toEqual([
      { type: 'world:stealthFailed' },
      expect.objectContaining({ type: 'world:room', roomId: TARGET }),
    ])
  })

  it('굴림 실패 뒤 목적지 거부면 world:stealthFailed가 error보다 먼저다', () => {
    const h = setup({ stealthRoll: 24, character: HIDDEN_THIEF, target: { lolevel: 99 } })

    // command6.c:253-257 — go 문구는 마침표를 보존한다
    expect(h.run()).toEqual([
      { type: 'world:stealthFailed' },
      rejected('레벨 99 이상이어야 그 곳으로 갈 수 있습니다.'),
    ])
  })
})

describe('createGoHandler — go 문구', () => {
  it('잠긴 출구는 "그 출구는 잠겨 있습니다."다', () => {
    // command6.c:117-120
    expect(setup({ exitBits: [XLOCKD] }).run('l1')).toEqual(
      rejected('그 출구는 잠겨 있습니다.', 'l1'),
    )
  })

  it('XNAKED + XFEMAL 출구에서 소지품 있는 남성은 무소지 문구가 먼저다', () => {
    const h = setup({
      exitBits: [XNAKED, XFEMAL],
      character: { gender: 1 },
      inventory: [makeObjectInstance({ name: '돌', weight: 5 })],
    })

    // command6.c:159-162 → command6.c:164-167
    expect(h.run()).toEqual(rejected('뭘 가지고는 들어갈 수 없습니다.'))
  })
})
