import { describe, expect, it, vi } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { OCLIMB } from '../../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { XCLIMB, XREPEL } from '../../world/moveGates.js'
import {
  exitFlags,
  flagsHex,
  makeExitTo,
  makeRoom,
  NO_FLAGS,
  makeRoomViewSources,
} from '../../world/roomFixtures.testutil.js'
import { createScriptedMrand } from '../../world/scriptedMrand.testutil.js'
import {
  noopOnRoomEntered,
  noopOnRoomLeft,
  noopReleaseStealth,
  type TryMoveDeps,
} from '../../world/tryMove.js'
import type { ActorContext } from '../actorContext.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { createApplyFall } from '../climbFall.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import { createMoveHandler, type MoveFallDeps } from './move.js'

/**
 * 이동 핸들러의 등반 낙상 응답(스펙 §3.1 응답 순서, D3·D10·D11). 라이브·전투 레지스트리, 낙상 피해 반영기
 * (`createApplyFall`), 방 송신기는 실물이고 굴림은 스크립트 큐다. 사망 seam만 부활 문서를 등록하는 fake다.
 *
 * 이동자는 dex 10(bonus 0)·착용 등반 장비 없음이라 등반 출구의 fall = 50이다 — 굴림 49는 낙상이다.
 */

const ME = 'me'
const OBSERVER = 'obs'
const SOURCE = 100
const TARGET = 200
const REVIVE = 1008
const NOW = 500
const HP = 40
const FALL = 49
const DAMAGE = 7

const actor: ActorContext = { accountId: 'acc-1', characterId: ME }

interface SetupOptions {
  readonly exitBits: readonly number[]
  readonly climbRolls?: readonly number[]
  /** 은신 유지 굴림 값(숨은 도둑일 때만 소비). */
  readonly stealthRoll?: number
  readonly character?: Partial<Character>
  readonly inventory?: readonly ObjectInstance[]
  readonly target?: Partial<RoomNode>
  /** false면 전투상태를 등록하지 않는다(P3 가드). */
  readonly withCombatState?: boolean
}

function setup(options: SetupOptions) {
  const source = makeRoom({
    roomId: SOURCE,
    exits: [makeExitTo('위', TARGET, exitFlags(...options.exitBits))],
    occupants: new Set([ME, OBSERVER]),
  })
  const dest = makeRoom({ roomId: TARGET, name: '절벽 위', exits: [], ...options.target })
  const revive = makeRoom({ roomId: REVIVE, name: '부활의 방' })
  const rooms = new Map([
    [SOURCE, source],
    [TARGET, dest],
    [REVIVE, revive],
  ])
  const resolveRoom = (roomId: number) => rooms.get(roomId)

  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const character = makeCharacter({
    _id: ME,
    name: '등반자',
    currentRoom: SOURCE,
    hpCurrent: HP,
    stats: [16, 10, 12, 10, 14],
    ...options.character,
  })
  const live = { character, inventory: [...(options.inventory ?? [])] }
  liveRegistry.register(live)
  if (options.withCombatState !== false) {
    combatRegistry.register({ ...assemblePlayerCombatState(live, NO_FLAGS), hpCurrent: HP })
  }

  const sent: Array<{ to: string; event: ServerEvent }> = []
  const sendToCharacter = (to: string, event: ServerEvent) => {
    sent.push({ to, event })
  }
  const logger = { warn: vi.fn(), error: vi.fn() }
  const sendToRoom = createRoomBroadcast({ sendToCharacter, logger })
  const names: Record<string, string> = { [ME]: '등반자', [OBSERVER]: '구경꾼' }
  const resolveCharacterName = (id: string) => names[id]
  const resolveActorFlags = () => ''
  const markCharacterDirty = vi.fn()

  // 사망 seam fake — 부활 방으로 옮긴 풀회복 문서를 등록한다(실 seam은 death.ts가 맡는다).
  const firePlayerDeath = vi.fn(() => {
    const current = liveRegistry.get(ME) ?? live
    source.occupants.delete(ME)
    revive.occupants.add(ME)
    liveRegistry.register({
      ...current,
      character: { ...current.character, currentRoom: REVIVE, hpCurrent: HP },
    })
  })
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
  const tryMoveDeps: TryMoveDeps = {
    resolveRoom: vi.fn(resolveRoom),
    currentHour: () => 12,
    broadcastLeave: vi.fn(),
    broadcastJoin: vi.fn(),
    onRoomEntered: noopOnRoomEntered,
    onRoomLeft: noopOnRoomLeft,
    stealthRng: () => options.stealthRoll ?? 1,
    releaseStealth: noopReleaseStealth,
    climbRng: climb.rng,
    applyFall: createApplyFall({
      ...fall,
      markCharacterDirty,
      resolveCharacterName,
      resolveActorFlags,
    }),
  }
  const handler = createMoveHandler({
    liveRegistry,
    tryMoveDeps,
    markCharacterDirty,
    ...makeRoomViewSources(),
    resolveCharacterName,
    resolveActorFlags,
    now: () => NOW,
    fall,
  })
  const move = (id?: string) =>
    handler({ type: 'world:move', direction: '위', ...(id === undefined ? {} : { id }) }, actor)
  const state = () => {
    const registered = combatRegistry.get(ME)
    if (registered === undefined) throw new Error('전투상태 없음')
    return registered
  }
  const doc = () => {
    const entry = liveRegistry.get(ME)
    if (entry === undefined) throw new Error('라이브 엔트리 없음')
    return entry.character
  }
  return {
    move,
    sent,
    source,
    dest,
    climb,
    combatRegistry,
    state,
    doc,
    firePlayerDeath,
    logger,
  }
}

const hurtEvent = { type: 'world:fell', outcome: { kind: 'hurt', damage: DAMAGE } } as const

/** 숨은 THIEF(8) L5 dex 17(bonus 2) — 유지 chance 23, 굴림 24는 lost-roll. 낙상 저항은 bonus 2 × 5 = 10(fall 40). */
const HIDDEN_THIEF: Partial<Character> = {
  class: 8,
  level: 5,
  stats: [16, 17, 12, 10, 14],
  hidden: { until: 1000 },
}

describe('이동 핸들러 — 등반 낙상 응답 순서', () => {
  it('XCLIMB 부상은 [world:fell, character:stats]로 끝나고 error·world:room이 없다', () => {
    const h = setup({ exitBits: [XCLIMB], climbRolls: [FALL, DAMAGE] })

    const events = h.move('c1')

    expect(events).toEqual([hurtEvent, characterStatsEvent(h.doc(), NOW)])
    expect(h.doc().hpCurrent).toBe(HP - DAMAGE)
    expect(h.doc().currentRoom).toBe(SOURCE)
    expect(h.source.occupants.has(ME)).toBe(true)
  })

  it('XREPEL 부상은 [world:fell, character:stats, world:room]으로 이동한다', () => {
    const h = setup({ exitBits: [XREPEL], climbRolls: [FALL, DAMAGE] })

    const events = h.move()

    expect(events).toEqual([
      hurtEvent,
      characterStatsEvent(h.doc(), NOW),
      expect.objectContaining({ type: 'world:room', roomId: TARGET }),
    ])
    expect(h.doc()).toMatchObject({ hpCurrent: HP - DAMAGE, currentRoom: TARGET })
  })

  it('XREPEL 부상 뒤 은신 굴림 실패면 world:stealthFailed가 stats와 world:room 사이에 온다', () => {
    // 숨은 도둑은 낙상 저항 10이라 fall 40 — 굴림 39 낙상, 피해 범위 [5, 19].
    const h = setup({
      exitBits: [XREPEL],
      climbRolls: [39, DAMAGE],
      stealthRoll: 24,
      character: HIDDEN_THIEF,
    })

    const events = h.move()

    expect(events).toEqual([
      hurtEvent,
      characterStatsEvent(h.doc(), NOW),
      { type: 'world:stealthFailed' },
      expect.objectContaining({ type: 'world:room', roomId: TARGET }),
    ])
  })

  it('XREPEL 부상 뒤 목적지 거부는 [world:fell, character:stats, (world:stealthFailed), error]이다', () => {
    const plain = setup({ exitBits: [XREPEL], climbRolls: [FALL, DAMAGE], target: { lolevel: 99 } })
    expect(plain.move('c2')).toEqual([
      hurtEvent,
      characterStatsEvent(plain.doc(), NOW),
      {
        type: 'error',
        code: 'rule_rejected',
        message: '레벨 99 이상이어야 그 곳으로 갈 수 있습니다',
        correlationId: 'c2',
      },
    ])
    expect(plain.doc()).toMatchObject({ hpCurrent: HP - DAMAGE, currentRoom: SOURCE })

    const hidden = setup({
      exitBits: [XREPEL],
      climbRolls: [39, DAMAGE],
      stealthRoll: 24,
      character: HIDDEN_THIEF,
      target: { lolevel: 99 },
    })
    expect(hidden.move()).toEqual([
      hurtEvent,
      characterStatsEvent(hidden.doc(), NOW),
      { type: 'world:stealthFailed' },
      expect.objectContaining({ type: 'error', code: 'rule_rejected' }),
    ])
  })

  it('낙상 사망은 전투상태 hp를 기준으로 한다(라이브 문서 hp보다 우선) — world:fell{died} → 부활 알림 → death 스냅샷 → 사망한 방 world:room → stats를 push하고 아무것도 반환하지 않는다', () => {
    // 라이브 문서 hp는 HP 그대로 두고 전투상태만 낮춘다 — 전투상태 hp가 우선하므로 죽는다.
    const h = setup({ exitBits: [XCLIMB], climbRolls: [FALL, DAMAGE] })
    h.state().hpCurrent = DAMAGE

    const events = h.move()

    expect(events).toBeUndefined()
    expect(h.firePlayerDeath).toHaveBeenCalledTimes(1)
    expect(h.firePlayerDeath).toHaveBeenCalledWith(expect.anything(), h.source, NOW)
    expect(
      h.sent.map(({ to, event }) =>
        event.type === 'inventory:snapshot'
          ? `${to}:${event.type}:${event.reason}`
          : `${to}:${event.type}`,
      ),
    ).toEqual([
      `${OBSERVER}:world:fellObserved`,
      `${ME}:world:fell`,
      `${ME}:chat:notice`,
      `${ME}:world:room`,
      `${ME}:inventory:snapshot:death`,
      `${OBSERVER}:world:room`,
      `${ME}:character:stats`,
    ])
    expect(h.sent[1]?.event).toEqual({ type: 'world:fell', outcome: { kind: 'died' } })
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('착용한 등반 장비가 낙상 저항으로 이동자에 실린다(OCLIMB pdice 4 → 저항 12, fall 38)', () => {
    const gear = makeObjectInstance({
      _id: 'rope',
      equipped: true,
      flags: flagsHex(OCLIMB),
      pdice: 4,
    })
    const h = setup({ exitBits: [XCLIMB], climbRolls: [38], inventory: [gear] })

    expect(h.move()).toMatchObject({ type: 'world:room', roomId: TARGET })
    expect(h.climb.consumed()).toEqual([[1, 100, 38]])
  })
})

describe('이동 핸들러 — 전투상태 없음 가드(P3)', () => {
  it('등반 판정이 걸리는 출구면 error{internal}로 격리하고 굴리지도 옮기지도 않는다', () => {
    const h = setup({ exitBits: [XCLIMB], withCombatState: false })

    expect(h.move('c3')).toMatchObject({ type: 'error', code: 'internal', correlationId: 'c3' })
    expect(h.climb.consumed()).toEqual([])
    expect(h.source.occupants.has(ME)).toBe(true)
    expect(h.combatRegistry.get(ME)).toBeUndefined()
  })

  it('일반 출구는 라이브 문서 hp로 그대로 이동한다', () => {
    const h = setup({ exitBits: [], withCombatState: false })

    expect(h.move()).toMatchObject({ type: 'world:room', roomId: TARGET })
    expect(h.combatRegistry.get(ME)).toBeUndefined()
  })

  it('PLEVIT 이동자의 등반 출구는 등반 판정이 걸리지 않아 그대로 이동한다', () => {
    const h = setup({
      exitBits: [XREPEL],
      withCombatState: false,
      character: { buffs: { [String(SPELL_NO.SLEVIT)]: { until: 10_000 } } },
    })

    expect(h.move()).toMatchObject({ type: 'world:room', roomId: TARGET })
  })
})

describe('이동 핸들러 — 등반 낙상과 경계 해제(D8)', () => {
  const PREPARING = { active: true, readyAt: 515 } as const

  it('XCLIMB 부상(fell)은 도착이 아니라 trap 0 목적지여도 경계를 유지한다', () => {
    const h = setup({
      exitBits: [XCLIMB],
      climbRolls: [FALL, DAMAGE],
      character: { trapPrepare: PREPARING },
      target: { trap: 0 },
    })

    h.move()

    expect(h.doc()).toMatchObject({ currentRoom: SOURCE, trapPrepare: PREPARING })
  })

  it('XREPEL 부상 뒤 trap 0 방에 도착하면 낙상 피해 위에서 경계를 끈다', () => {
    const h = setup({
      exitBits: [XREPEL],
      climbRolls: [FALL, DAMAGE],
      character: { trapPrepare: PREPARING },
      target: { trap: 0 },
    })

    h.move()

    expect(h.doc()).toMatchObject({
      currentRoom: TARGET,
      hpCurrent: HP - DAMAGE,
      trapPrepare: { active: false, readyAt: 515 },
    })
  })

  it('XREPEL 부상 뒤 목적지 거부면 경계를 유지한다', () => {
    const h = setup({
      exitBits: [XREPEL],
      climbRolls: [FALL, DAMAGE],
      character: { trapPrepare: PREPARING },
      target: { trap: 0, lolevel: 99 },
    })

    h.move()

    expect(h.doc()).toMatchObject({ currentRoom: SOURCE, trapPrepare: PREPARING })
  })
})
