import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveHpMax, resolveMpMax, type Character, type RoomNode, type ServerEvent } from 'shared'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { createCreatureLedgers } from '../combat/creatureLedgers.js'
import { maxRollRng, seqRng } from '../combat/dice.testutil.js'
import type { CombatRng } from '../combat/dice.js'
import { grantDisease, grantPoison, INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, PPOISN } from '../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeRoom, NO_FLAGS, roomFlags } from '../world/roomFixtures.testutil.js'
import { RPHARM, RPPOIS } from '../world/roomFlags.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../world/spawn.js'
import { assembleDeathSeams } from './assembleDeathSeams.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import {
  createHealthPulseHandler,
  INITIAL_HEAL_INTERVAL_SEC,
  type HealthPulseWiringDeps,
} from './healthPulseWiring.js'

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
}

function setup(options: SetupOptions = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const pulseRoom = makeRoom({
    roomId: PULSE_ROOM,
    flags: options.pulseRoomFlags ?? roomFlags(),
    occupants: new Set([P]),
  })
  const reviveRoom = makeRoom({ roomId: REVIVE_ROOM, name: '부활의 방' })
  const rooms = new Map<number, RoomNode>([[PULSE_ROOM, pulseRoom]])
  if (options.withReviveRoom !== false) rooms.set(REVIVE_ROOM, reviveRoom)
  const resolveRoomById = (roomId: number): RoomNode | undefined => rooms.get(roomId)
  const markCharacterDirty = vi.fn(options.markCharacterDirty ?? (() => undefined))
  const logger = {
    warn: vi.fn(),
    error: vi.fn<(context: Record<string, unknown>, message: string) => void>(),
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
    firePlayerDeath,
    revival: {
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
  ): void => {
    const live = { character, inventory: [] }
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
  return {
    deps,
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

  it('레지스트리에서 빠진 플레이어의 스케줄을 지우고, 재진입하면 그 tick부터 다시 초기화한다', () => {
    const h = setup()
    h.enter(woundedPlayer())
    h.runAt(ENTER)

    h.liveRegistry.remove(P)
    h.runAt(ENTER + 1)
    h.enter(woundedPlayer())
    h.runAt(ENTER + 2)
    // 옛 스케줄이 남았다면 FIRST_DUE에 실행됐을 것이다 — 재진입 tick(ENTER+2)으로 재초기화돼 미실행.
    h.runAt(FIRST_DUE)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()

    h.runAt(ENTER + 2 + INITIAL_HEAL_INTERVAL_SEC + 1)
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

    expect(h.firePlayerDeath).toHaveBeenCalledTimes(1)
    const revived = h.liveDoc(P)
    expect(revived.currentRoom).toBe(REVIVE_ROOM)
    expect(revived.statusEffects?.poison).toBeUndefined()
    expect(h.sent.map(({ to, event }) => `${event.type}>${to}`)).toEqual([
      'world:room>' + P,
      'character:stats>' + P,
    ])
    expect(h.sent[0]?.event).toMatchObject({ type: 'world:room', roomId: REVIVE_ROOM })
    expect(h.sent[1]?.event).toMatchObject({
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
})
