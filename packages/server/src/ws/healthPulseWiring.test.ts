import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveHpMax, resolveMpMax, type Character, type RoomNode, type ServerEvent } from 'shared'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { createCreatureLedgers } from '../combat/creatureLedgers.js'
import { maxRollRng, seqRng } from '../combat/dice.testutil.js'
import type { CombatRng } from '../combat/dice.js'
import { grantDisease, grantPoison, INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { WIELD_SLOT } from '../items/taxonomy.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, PPOISN } from '../world/hexFlags.js'
import { createLiveCharacterRegistry, type LiveCharacter } from '../world/liveCharacterRegistry.js'
import {
  makeRoom,
  NO_FLAGS,
  roomFlags,
  makeRoomViewSources,
} from '../world/roomFixtures.testutil.js'
import { RHEALR, RPHARM, RPPOIS } from '../world/roomFlags.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../world/spawn.js'
import { assembleDeathSeams } from './assembleDeathSeams.js'
import { createRoomBroadcast } from './roomBroadcast.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import {
  createHealthPulseHandler,
  INITIAL_HEAL_INTERVAL_SEC,
  type HealthPulseWiringDeps,
} from './healthPulseWiring.js'
import { skipWorldNotices } from './worldNotice.testutil.js'

/**
 * 플레이어별 health-pulse 라이브 처리기(스펙 §3.3). 라이브·전투 레지스트리와 사망 seam은 실물을 쓰고,
 * 시계·굴림·전송·영속 마킹·presence만 fake로 둔다.
 */

const P = 'char-p'
const Q = 'char-q'
const PULSE_ROOM = 100
const REVIVE_ROOM = 1008
/** 입장 tick. 첫 pulse 판정 기준점. */
const ENTER = 10
/** 첫 pulse가 실행되는 tick — `now > ENTER + INITIAL_HEAL_INTERVAL_SEC`. */
const FIRST_DUE = ENTER + INITIAL_HEAL_INTERVAL_SEC + 1

interface SetupOptions {
  readonly rng?: CombatRng
  readonly pulseRoomFlags?: number[]
  readonly markCharacterDirty?: HealthPulseWiringDeps['markCharacterDirty']
  /** false면 부활 방을 해석하지 못한다 — 사망 seam이 조기 반환하는 조립 오류 경로. */
  readonly withReviveRoom?: boolean
  readonly presence?: HealthPulseWiringDeps['revival']['presence']
  /** pulse 방의 다른 점유자(사망한 방 world:room 수신자). */
  readonly observers?: readonly string[]
  /** pulse 방 번호. `REVIVE_ROOM`이면 부활 방에서 죽는다(출발 방 = 부활 방). */
  readonly pulseRoomId?: number
}

function setup(options: SetupOptions = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const pulseRoomId = options.pulseRoomId ?? PULSE_ROOM
  const pulseRoom = makeRoom({
    roomId: pulseRoomId,
    flags: options.pulseRoomFlags ?? roomFlags(),
    occupants: new Set([P, ...(options.observers ?? [])]),
  })
  const reviveRoom = makeRoom({ roomId: REVIVE_ROOM, name: '부활의 방' })
  const rooms = new Map<number, RoomNode>([[pulseRoomId, pulseRoom]])
  if (options.withReviveRoom !== false && pulseRoomId !== REVIVE_ROOM) {
    rooms.set(REVIVE_ROOM, reviveRoom)
  }
  const resolveRoomById = (roomId: number): RoomNode | undefined => rooms.get(roomId)
  const markCharacterDirty = vi.fn(options.markCharacterDirty ?? (() => undefined))
  const logger = {
    warn: vi.fn(),
    error: vi.fn<(context: Record<string, unknown>, message: string) => void>(),
    debug: vi.fn(),
  }
  const sent: Array<{ to: string; event: ServerEvent }> = []
  const sendToCharacter = vi.fn((to: string, event: ServerEvent) => {
    sent.push({ to, event })
  })
  let clock = ENTER
  const now = vi.fn(() => clock)

  const seams = assembleDeathSeams({
    liveRegistry,
    ledgers: createCreatureLedgers(),
    markCharacterDirty,
    creatureDeathDeps: {
      templates: buildSpawnTemplateIndex([]),
      alloc: createInstanceIdAllocator(),
    },
    logger,
    playerDeathDeps: {
      resolveRoom: resolveRoomById,
      combatRegistry,
      onRoomEntered: () => undefined,
      onRoomLeft: () => undefined,
      markObjectDirty: () => undefined,
      markObjectDeleted: () => undefined,
    },
  })
  const firePlayerDeath = vi.fn(seams.firePlayerDeath)

  const deps = {
    liveRegistry,
    combatRegistry,
    resolveRoomById,
    now,
    rng: options.rng ?? maxRollRng,
    markCharacterDirty,
    sendToCharacter,
    // 라이브 월드 조립과 같이 같은 전송 함수로 만든 실물 방 송신기(spy 교체가 반영되게 위임한다).
    sendToRoom: createRoomBroadcast({
      sendToCharacter: (to, event) => sendToCharacter(to, event),
      logger,
    }),
    firePlayerDeath,
    revival: {
      ...makeRoomViewSources(),
      resolveCharacterName: () => '테스토스',
      resolveActorFlags: () => '',
      presence: options.presence ?? { broadcastLeave: vi.fn(), broadcastJoin: vi.fn() },
    },
    logger,
  } satisfies HealthPulseWiringDeps
  const pulse = createHealthPulseHandler(deps)

  /** 라이브 문서와 전투상태를 등록한다. `vitals`는 전투상태 쪽 값(세션 중 hp·mp 기준, D8). */
  const enter = (
    character: Character,
    vitals: Partial<{ hpCurrent: number; mpCurrent: number; nextAttackAt: number }> = {},
    inventory: LiveCharacter['inventory'] = [],
  ): void => {
    const live = { character, inventory }
    liveRegistry.register(live)
    combatRegistry.register({ ...assemblePlayerCombatState(live, NO_FLAGS), ...vitals })
  }
  /** 시계를 `tick`으로 맞추고 처리기를 1회 돌린다. */
  const runAt = (tick: number): void => {
    clock = tick
    pulse(tick)
  }
  const statsTo = (id: string) =>
    sent.filter(({ to, event }) => to === id && event.type === 'character:stats')
  const liveDoc = (id: string): Character => {
    const live = liveRegistry.get(id)
    if (live === undefined) throw new Error(`라이브 엔트리 없음: ${id}`)
    return live.character
  }
  const order = () => sent.map(({ to, event }) => `${event.type}>${to}`)
  return {
    deps,
    pulseRoom,
    order,
    liveRegistry,
    combatRegistry,
    markCharacterDirty,
    logger,
    sent,
    firePlayerDeath,
    enter,
    runAt,
    statsTo,
    liveDoc,
  }
}

function player(overrides: Partial<Character> = {}): Character {
  return makeCharacter({ _id: P, currentRoom: PULSE_ROOM, ...overrides })
}

/** 풀피·풀엠 — 분기 A 재생이 클램프에 막혀 hp·mp가 바뀌지 않는다. */
function fullPlayer(id = P): Character {
  const base = makeCharacter({ _id: id, currentRoom: PULSE_ROOM })
  return { ...base, hpCurrent: resolveHpMax(base), mpCurrent: resolveMpMax(base) }
}

/**
 * 빈사·빈마 — 분기 A 재생이 매 pulse hp·mp를 바꿔 등록·영속 마킹이 일어난다. 무변경 pulse는 마킹을
 * 생략하므로, pulse 실행 여부를 마킹 횟수로 관측하는 테스트는 이 픽스처를 쓴다.
 */
function woundedPlayer(id = P): Character {
  return { ...makeCharacter({ _id: id, currentRoom: PULSE_ROOM }), hpCurrent: 1, mpCurrent: 0 }
}

describe('createHealthPulseHandler', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('첫 pulse는 입장 tick+5에는 실행되지 않고 +6에 실행된다(OQ1 초안)', () => {
    const h = setup()
    h.enter(woundedPlayer())

    h.runAt(ENTER)
    h.runAt(ENTER + INITIAL_HEAL_INTERVAL_SEC)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()

    h.runAt(FIRST_DUE)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('hp·mp가 바뀐 pulse만 회복실 여부와 앞뒤 체력을 디버그 로그로 남긴다', () => {
    const h = setup({ pulseRoomFlags: roomFlags(RHEALR) })
    h.enter(woundedPlayer())
    h.enter(fullPlayer(Q))

    h.runAt(ENTER)
    h.runAt(FIRST_DUE)

    const healed = h.liveDoc(P)
    expect(h.logger.debug).toHaveBeenCalledExactlyOnceWith(
      {
        characterId: P,
        roomId: PULSE_ROOM,
        healRoom: true,
        hp: [1, healed.hpCurrent],
        mp: [0, healed.mpCurrent],
        intervalSec: 1,
        died: false,
      },
      '회복 pulse',
    )
  })

  it('다음 pulse는 결과 intervalSec 기준이고, 처리기 호출마다 now를 1회만 읽는다', () => {
    const h = setup()
    h.enter(woundedPlayer())
    h.enter(woundedPlayer(Q))

    h.runAt(ENTER)
    expect(h.deps.now).toHaveBeenCalledTimes(1)
    h.runAt(FIRST_DUE)
    expect(h.deps.now).toHaveBeenCalledTimes(2)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(2)

    // 분기 A(무플래그 방) interval 5 — FIRST_DUE+5는 미실행, +6에 실행.
    h.runAt(FIRST_DUE + 5)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(2)
    h.runAt(FIRST_DUE + 6)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(4)
  })

  it('재생은 전투상태 hp·mp를 입력으로 삼아 되쓰고, 바뀐 문서로 stats 1건을 보낸다', () => {
    const h = setup()
    // 문서(hp 42·mp 15)와 전투상태(hp 20·mp 4)를 갈라 입력 출처가 전투상태임을 가른다(D8).
    h.enter(player(), { hpCurrent: 20, mpCurrent: 4 })

    h.runAt(ENTER)
    h.runAt(FIRST_DUE)

    const state = h.combatRegistry.get(P)
    const doc = h.liveDoc(P)
    expect(state?.hpCurrent).toBeGreaterThan(20)
    expect(state?.mpCurrent).toBeGreaterThan(4)
    expect(doc).toMatchObject({ hpCurrent: state?.hpCurrent, mpCurrent: state?.mpCurrent })
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(P, doc)
    expect(h.sent).toEqual([{ to: P, event: characterStatsEvent(doc, FIRST_DUE) }])
  })

  it('hp·mp·statusEffects가 바뀌지 않으면(풀피 분기 A) stats·등록·영속 마킹이 모두 0건이다', () => {
    const h = setup()
    h.enter(fullPlayer())
    h.runAt(ENTER)
    const before = h.liveDoc(P)

    h.runAt(FIRST_DUE)

    expect(h.sent).toEqual([])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.liveDoc(P)).toBe(before)
  })

  it('레지스트리에서 빠진 플레이어의 스케줄을 남겨, 재진입해도 원래 시각에 처리한다', () => {
    const h = setup()
    h.enter(woundedPlayer())
    h.runAt(ENTER)

    h.liveRegistry.remove(P)
    h.runAt(ENTER + 1)
    h.enter(woundedPlayer())
    h.runAt(ENTER + 2)
    h.runAt(FIRST_DUE - 1)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()

    // 재진입 tick(ENTER+2)으로 다시 초기화됐다면 아직 실행되지 않는다.
    h.runAt(FIRST_DUE)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('전투상태가 없으면 건너뛰고 characterId 로그를 남긴다', () => {
    const h = setup()
    h.enter(fullPlayer())
    h.combatRegistry.remove(P)

    h.runAt(ENTER)
    h.runAt(FIRST_DUE)

    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sent).toEqual([])
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: P }),
      expect.any(String),
    )
  })

  it('방을 해석하지 못하면 건너뛰고 characterId 로그를 남긴다', () => {
    const h = setup()
    h.enter({ ...fullPlayer(), currentRoom: 9999 })

    h.runAt(ENTER)
    h.runAt(FIRST_DUE)

    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: P }),
      expect.any(String),
    )
  })

  it('질병 공격 쿨다운이 nextAttackAt을 now+cooldown으로 덮어쓴다(남은 쿨다운보다 짧아도, D14)', () => {
    // 분기 B 질병: 쿨다운 dice(1,6,3) 굴림 2 → 5초, 질병 피해 rng(1,6) 굴림 1.
    const h = setup({ rng: seqRng([2, 1]) })
    h.enter(grantDisease(fullPlayer(), INDEFINITE_UNTIL, 0), { nextAttackAt: FIRST_DUE + 100 })

    h.runAt(ENTER)
    h.runAt(FIRST_DUE)

    expect(h.combatRegistry.get(P)?.nextAttackAt).toBe(FIRST_DUE + 5)
  })

  it('RPPOIS 무기한 독 부여 시 라이브 문서에 poison을 등록하고 재조립 전투상태 flags에 PPOISN을 세운다', () => {
    const h = setup({ pulseRoomFlags: roomFlags(RPHARM, RPPOIS) })
    h.enter(fullPlayer(), { nextAttackAt: 77 })

    h.runAt(ENTER)
    h.runAt(FIRST_DUE)

    const state = h.combatRegistry.get(P)
    const doc = h.liveDoc(P)
    expect(doc.statusEffects?.poison).toEqual({ until: INDEFINITE_UNTIL, interval: 0 })
    expect(F_ISSET(state?.flags ?? NO_FLAGS, PPOISN)).toBe(true)
    // 재조립 carry(nextAttackAt)는 보존되고, pulse 결과 hp·mp는 재조립된 상태에 얹힌다.
    expect(state?.nextAttackAt).toBe(77)
    expect(doc).toMatchObject({ hpCurrent: state?.hpCurrent, mpCurrent: state?.mpCurrent })
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(P, doc)
  })

  it('DoT 사망이면 사망 seam 1회 → 부활 알림 → 부활 문서 stats를 보내고 생존 되쓰기를 건너뛴다', () => {
    // 분기 B 독: hp 1에서 최대 굴림 → 피해 ≥ 1 → 사망.
    const h = setup()
    h.enter(grantPoison(player({ experience: 1000 }), INDEFINITE_UNTIL, 0), { hpCurrent: 1 })

    h.runAt(ENTER)
    h.runAt(FIRST_DUE)
    skipWorldNotices(h.sent)

    expect(h.firePlayerDeath).toHaveBeenCalledTimes(1)
    const revived = h.liveDoc(P)
    expect(revived.currentRoom).toBe(REVIVE_ROOM)
    expect(revived.statusEffects?.poison).toBeUndefined()
    // pulse 방에 다른 점유자가 없어 사망한 방 world:room 수신자는 없다.
    expect(h.order()).toEqual([
      'world:room>' + P,
      'inventory:snapshot>' + P,
      'character:stats>' + P,
    ])
    expect(h.sent[0]?.event).toMatchObject({ type: 'world:room', roomId: REVIVE_ROOM })
    expect(h.sent[2]?.event).toMatchObject({
      hpCurrent: resolveHpMax(revived),
      experience: revived.experience,
    })
    expect(revived.experience).toBeLessThan(1000)
    // 영속 마킹은 사망 seam의 1회뿐이다(생존 되쓰기 생략) — 마킹 문서가 부활 문서다.
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(P, revived)
  })

  it('한 플레이어의 예외는 로그만 남기고 다음 플레이어 처리를 막지 않는다', () => {
    const h = setup({
      markCharacterDirty: (id) => {
        if (id === P) throw new Error('flush 큐 고장')
      },
    })
    h.enter(player(), { hpCurrent: 20 })
    h.enter({ ...player(), _id: Q }, { hpCurrent: 20 })

    h.runAt(ENTER)
    expect(() => h.runAt(FIRST_DUE)).not.toThrow()

    const [fields] = h.logger.error.mock.calls[0] ?? []
    expect(fields).toMatchObject({ characterId: P, err: new Error('flush 큐 고장') })
    expect(h.markCharacterDirty).toHaveBeenCalledWith(Q, h.liveDoc(Q))
    expect(h.statsTo(Q)).toHaveLength(1)
  })

  it('RPPOIS 부여와 DoT 사망이 같은 pulse에 겹치면 사망 후 라이브 문서 hp ≥ 0이고 poison이 없다', () => {
    const h = setup({ pulseRoomFlags: roomFlags(RPHARM, RPPOIS) })
    h.enter(fullPlayer(), { hpCurrent: 1 })

    h.runAt(ENTER)
    h.runAt(FIRST_DUE)

    expect(h.firePlayerDeath).toHaveBeenCalledTimes(1)
    const revived = h.liveDoc(P)
    expect(revived.hpCurrent).toBeGreaterThanOrEqual(0)
    expect(revived.statusEffects?.poison).toBeUndefined()
  })

  it('RPPOIS 부여 시 라이브 문서에는 statusEffects만 반영한다(사망 seam 조기 반환 시 pulse 전 hp 유지)', () => {
    const h = setup({ pulseRoomFlags: roomFlags(RPHARM, RPPOIS), withReviveRoom: false })
    const before = fullPlayer()
    h.enter(before, { hpCurrent: 1 })

    h.runAt(ENTER)
    h.runAt(FIRST_DUE)

    // seam이 부활 방을 못 찾아 아무것도 바꾸지 않았다 — 라이브 문서는 pulse 결과(hp 0)가 아니라
    // 기존 문서에 poison만 얹은 것이다.
    expect(h.liveDoc(P)).toEqual({
      ...before,
      statusEffects: { poison: { until: INDEFINITE_UNTIL, interval: 0 } },
    })
  })

  it('RPPOIS 상주 중 두 번째 pulse부터는 statusEffects가 그대로라 전투상태를 재등록하지 않는다', () => {
    const h = setup({ pulseRoomFlags: roomFlags(RPHARM, RPPOIS) })
    h.enter(fullPlayer())
    h.runAt(ENTER)
    h.runAt(FIRST_DUE)
    const stateRegister = vi.spyOn(h.combatRegistry, 'register')

    let tick = FIRST_DUE
    while (h.markCharacterDirty.mock.calls.length < 2 && tick < FIRST_DUE + 30) h.runAt(++tick)

    expect(h.markCharacterDirty).toHaveBeenCalledTimes(2)
    expect(stateRegister).not.toHaveBeenCalled()
  })

  it('건너뛴 플레이어는 한 주기 뒤에 다시 시도한다(같은 원인 로그가 매 tick 반복되지 않는다)', () => {
    const h = setup()
    h.enter(fullPlayer())
    h.combatRegistry.remove(P)
    h.runAt(ENTER)

    h.runAt(FIRST_DUE)
    h.runAt(FIRST_DUE + 1)
    expect(h.logger.error).toHaveBeenCalledTimes(1)

    h.runAt(FIRST_DUE + INITIAL_HEAL_INTERVAL_SEC + 1)
    expect(h.logger.error).toHaveBeenCalledTimes(2)
  })

  it('시계가 던져도 처리기는 던지지 않고 로그를 남긴다', () => {
    const h = setup()
    h.deps.now.mockImplementationOnce(() => {
      throw new Error('시계 고장')
    })

    expect(() => h.runAt(ENTER)).not.toThrow()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('사망 경로에서 부활 알림이 던져도 부활 문서 stats는 보낸다', () => {
    const fail = (): never => {
      throw new Error('presence 고장')
    }
    const h = setup({ presence: { broadcastLeave: fail, broadcastJoin: fail } })
    h.enter(grantPoison(player(), INDEFINITE_UNTIL, 0), { hpCurrent: 1 })

    h.runAt(ENTER)
    h.runAt(FIRST_DUE)

    expect(h.statsTo(P)).toEqual([{ to: P, event: characterStatsEvent(h.liveDoc(P), FIRST_DUE) }])
    const [fields] = h.logger.error.mock.calls[0] ?? []
    expect(fields).toMatchObject({ characterId: P, err: new Error('presence 고장') })
  })

  describe('사망 장비 알림(#226)', () => {
    /** 착용 무기 — DoT(`'player'` 원인)면 사망한 방 바닥으로 간다. */
    const sword = makeObjectInstance({
      _id: 'o-sword',
      name: '장검',
      owner: { type: 'character', id: P },
      equipped: true,
      slot: WIELD_SLOT,
    })
    const bread = makeObjectInstance({
      _id: 'o-bread',
      name: '빵',
      owner: { type: 'character', id: P },
    })

    it('사망자마다 부활 이동 알림 뒤 death 스냅샷과 사망한 방 world:room을 보낸다', () => {
      const h = setup({ observers: ['o1'] })
      h.enter(grantPoison(player(), INDEFINITE_UNTIL, 0), { hpCurrent: 1 }, [sword, bread])

      h.runAt(ENTER)
      h.runAt(FIRST_DUE)
      skipWorldNotices(h.sent)

      expect(h.order()).toEqual([
        'world:room>' + P,
        'inventory:snapshot>' + P,
        'world:room>o1',
        'character:stats>' + P,
      ])
      // 스냅샷은 사망 seam 뒤 최신 라이브 소지품이다 — 무기는 바닥으로 가고 빵만 남는다.
      expect(h.sent[1]?.event).toEqual({
        type: 'inventory:snapshot',
        reason: 'death',
        items: [{ id: 'o-bread', name: '빵', equipped: false, slot: null }],
      })
      const view = h.sent[2]?.event
      if (view?.type !== 'world:room') throw new Error('world:room이 아니다')
      expect(view.roomId).toBe(PULSE_ROOM)
      expect(view.items.map((item) => item.name)).toContain('장검')
      expect(view.occupants.map((o) => o.characterId)).toEqual(['o1'])
    })

    it('출발 방 = 부활 방이면 다른 점유자만 사망한 방 world:room을 받고 사망자는 부활 알림의 방 뷰 하나만 받는다', () => {
      const h = setup({ observers: ['o1'], pulseRoomId: REVIVE_ROOM })
      h.enter(grantPoison(player({ currentRoom: REVIVE_ROOM }), INDEFINITE_UNTIL, 0), {
        hpCurrent: 1,
      })

      h.runAt(ENTER)
      h.runAt(FIRST_DUE)
      skipWorldNotices(h.sent)

      expect(h.firePlayerDeath).toHaveBeenCalledTimes(1)
      const roomViews = h.sent.filter(({ event }) => event.type === 'world:room')
      expect(roomViews.map(({ to }) => to)).toEqual([P, 'o1'])
      expect(h.order()).toEqual([
        'world:room>' + P,
        'inventory:snapshot>' + P,
        'world:room>o1',
        'character:stats>' + P,
      ])
    })

    it('death 스냅샷 전송이 던져도 사망한 방 world:room과 다음 단계가 계속된다', () => {
      const h = setup({ observers: ['o1'] })
      h.deps.sendToCharacter.mockImplementation((to: string, event: ServerEvent) => {
        if (event.type === 'inventory:snapshot') throw new Error('소켓 닫힘')
        h.sent.push({ to, event })
      })
      h.enter(grantPoison(player(), INDEFINITE_UNTIL, 0), { hpCurrent: 1 }, [sword])

      h.runAt(ENTER)
      h.runAt(FIRST_DUE)
      skipWorldNotices(h.sent)

      expect(h.order()).toEqual(['world:room>' + P, 'world:room>o1', 'character:stats>' + P])
      expect(h.logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ characterId: P, step: 'death-inventory' }),
        expect.any(String),
      )
    })

    it('사망 seam이 조기 반환해도 현재 라이브 소지품으로 death 스냅샷을 1건 보낸다', () => {
      const h = setup({ withReviveRoom: false })
      h.enter(grantPoison(player(), INDEFINITE_UNTIL, 0), { hpCurrent: 1 }, [sword])

      h.runAt(ENTER)
      h.runAt(FIRST_DUE)

      const snapshots = h.sent.filter(({ event }) => event.type === 'inventory:snapshot')
      expect(snapshots).toEqual([
        {
          to: P,
          event: {
            type: 'inventory:snapshot',
            reason: 'death',
            items: [{ id: 'o-sword', name: '장검', equipped: true, slot: WIELD_SLOT }],
          },
        },
      ])
    })
  })
})
