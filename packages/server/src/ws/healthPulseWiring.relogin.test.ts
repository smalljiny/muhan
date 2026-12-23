import { describe, expect, it, vi } from 'vitest'
import { bonusOf, StatIndex, type Character, type RoomNode, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../character/flags.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { minRollRng } from '../combat/dice.testutil.js'
import { clearPoison, grantPoison, INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeRoom, makeRoomViewSources } from '../world/roomFixtures.testutil.js'
import {
  createHealthPulseHandler,
  INITIAL_HEAL_INTERVAL_SEC,
  type HealthPulseWiringDeps,
} from './healthPulseWiring.js'

/**
 * 재로그인과 회복·주기 피해 일정(#429). 나가기는 라이브·전투 레지스트리에서 빼는 것, 들어오기는 나갈 때의
 * 문서로 다시 등록하는 것이다. 나가 있는 사이 처리기를 한 번 이상 돌려야 처리기가 빠진 순간을 본다.
 */

const P = 'char-p'
const Q = 'char-q'
const ROOM = 100
const ENTER = 10
/** 처리 조건이 엄격 비교(`now > lastAt + interval`)라 실제 간격은 interval + 1초다. */
const FIRST_DUE = ENTER + INITIAL_HEAL_INTERVAL_SEC + 1
/** 체질 보너스가 0이 아니어야 간격 식의 보너스 항까지 확인된다. */
const CONSTITUTION = 16
/** 중독 간격 — `combat/healthPulse.ts`의 `30 - 3 * bonus[constitution]`. */
const POISON_INTERVAL = 30 - 3 * bonusOf(CONSTITUTION)
/** 첫 피해 뒤 다음 처리 시각. */
const SECOND_DUE = FIRST_DUE + POISON_INTERVAL + 1

function wounded(id = P): Character {
  const base = makeCharacter({ _id: id, currentRoom: ROOM, hpCurrent: 20, mpCurrent: 0 })
  const stats: Character['stats'] = [...base.stats]
  stats[StatIndex.constitution] = CONSTITUTION
  return { ...base, stats }
}

const poisoned = (): Character => grantPoison(wounded(), INDEFINITE_UNTIL, 0)

function setup() {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const room: RoomNode = makeRoom({ roomId: ROOM })
  const markCharacterDirty = vi.fn<HealthPulseWiringDeps['markCharacterDirty']>()
  const sendToCharacter = vi.fn<(to: string, event: ServerEvent) => void>()
  const sendToRoom = vi.fn<HealthPulseWiringDeps['sendToRoom']>()
  const firePlayerDeath = vi.fn<HealthPulseWiringDeps['firePlayerDeath']>()
  const logger = { warn: vi.fn(), error: vi.fn() }
  let clock = ENTER
  const pulse = createHealthPulseHandler({
    liveRegistry,
    combatRegistry,
    resolveRoomById: (roomId) => (roomId === ROOM ? room : undefined),
    now: () => clock,
    rng: minRollRng,
    markCharacterDirty,
    sendToCharacter,
    sendToRoom,
    firePlayerDeath,
    revival: {
      ...makeRoomViewSources(),
      resolveCharacterName: () => '테스토스',
      resolveActorFlags: () => '',
      presence: { broadcastLeave: vi.fn(), broadcastJoin: vi.fn() },
    },
    logger,
  })

  const enter = (character: Character): void => {
    const live = { character, inventory: [] }
    liveRegistry.register(live)
    combatRegistry.register(
      assemblePlayerCombatState(live, composeCharacterFlags(character, clock)),
    )
  }
  const doc = (id = P): Character => {
    const live = liveRegistry.get(id)
    if (live === undefined) throw new Error(`라이브 엔트리 없음: ${id}`)
    return live.character
  }
  /** 두 레지스트리에서 빼고, 다시 들어올 때 쓸 문서를 돌려준다. */
  const leave = (id = P): Character => {
    const character = doc(id)
    liveRegistry.remove(id)
    combatRegistry.remove(id)
    return character
  }
  const runAt = (tick: number): void => {
    clock = tick
    pulse(tick)
  }
  /** `from`부터 `to`까지(양끝 포함) 1초마다 처리기를 돌린다. */
  const runThrough = (from: number, to: number): void => {
    for (let tick = from; tick <= to; tick += 1) runAt(tick)
  }
  const marksOf = (id: string): number =>
    markCharacterDirty.mock.calls.filter(([marked]) => marked === id).length
  /** 처리 한 번이 남기는 흔적. 오류 없이 처리되면 마킹과 송신이 1씩 는다. */
  const trace = () => ({
    marks: markCharacterDirty.mock.calls.length,
    sent: sendToCharacter.mock.calls.length,
    roomSent: sendToRoom.mock.calls.length,
    deaths: firePlayerDeath.mock.calls.length,
    errors: logger.error.mock.calls.length,
  })
  return { liveRegistry, combatRegistry, enter, doc, leave, runAt, runThrough, marksOf, trace }
}

/** 오류·사망 없이 `count`번 처리된 흔적. */
const processed = (count: number) => ({
  marks: count,
  sent: count,
  roomSent: 0,
  deaths: 0,
  errors: 0,
})

/** 중독된 채 들어와 첫 피해를 막 받은 상태. 다음 처리는 `SECOND_DUE`다. */
function afterFirstDamage() {
  const h = setup()
  h.enter(poisoned())
  h.runThrough(ENTER, FIRST_DUE)
  expect(h.trace()).toEqual(processed(1))
  return h
}

describe('재로그인해도 이어지는 회복·주기 피해 일정', () => {
  it('6초가 되기 전에 나갔다 오기를 되풀이해도 다음 중독 피해가 원래 시각에 한 번 온다', () => {
    const h = afterFirstDamage()
    const hp = h.doc().hpCurrent

    // 5초를 한 바퀴로, 첫 1초는 나가 있고 나머지 4초는 들어와 있다.
    const cycle = 5
    const isAway = (tick: number): boolean => (tick - FIRST_DUE) % cycle === 1
    expect(isAway(SECOND_DUE)).toBe(false)

    for (let tick = FIRST_DUE + 1; tick < SECOND_DUE; tick += 1) {
      if (isAway(tick)) {
        const character = h.leave()
        h.runAt(tick)
        h.enter(character)
      } else {
        h.runAt(tick)
      }
    }
    expect(h.trace()).toEqual(processed(1))
    expect(h.doc().hpCurrent).toBe(hp)

    h.runAt(SECOND_DUE)
    expect(h.trace()).toEqual(processed(2))
    expect(h.doc().hpCurrent).toBeLessThan(hp)
    h.runAt(SECOND_DUE + 1)
    expect(h.trace()).toEqual(processed(2))
  })

  it('첫 처리 전에 나갔다 와도 첫 중독 피해가 원래 시각에 온다', () => {
    const h = setup()
    h.enter(poisoned())
    h.runAt(ENTER)

    const character = h.leave()
    h.runAt(ENTER + 1)
    h.enter(character)

    h.runThrough(ENTER + 2, FIRST_DUE - 1)
    expect(h.trace()).toEqual(processed(0))
    h.runAt(FIRST_DUE)
    expect(h.trace()).toEqual(processed(1))
  })

  it('중독 피해 뒤 해독하고 다시 들어와도 원래 시각 전에는 회복하지 않는다', () => {
    const h = afterFirstDamage()
    h.enter(clearPoison(h.doc()))
    const hp = h.doc().hpCurrent

    const character = h.leave()
    h.runAt(FIRST_DUE + 1)
    h.enter(character)

    h.runThrough(FIRST_DUE + 2, SECOND_DUE - 1)
    expect(h.trace()).toEqual(processed(1))
    expect(h.doc().hpCurrent).toBe(hp)

    h.runAt(SECOND_DUE)
    expect(h.trace()).toEqual(processed(2))
    expect(h.doc().hpCurrent).toBeGreaterThan(hp)
  })

  it.each([
    ['일정 시각까지', SECOND_DUE],
    ['간격의 네 배 동안', FIRST_DUE + 4 * (POISON_INTERVAL + 1)],
  ])('%s 나가 있다 오면 첫 tick에 한 번만 처리하고 다음은 새 간격 뒤다', (_name, lastAwayTick) => {
    const h = afterFirstDamage()
    const character = h.leave()
    h.runThrough(FIRST_DUE + 1, lastAwayTick)
    expect(h.trace()).toEqual(processed(1))

    h.enter(character)
    const back = lastAwayTick + 1
    h.runAt(back)
    expect(h.trace()).toEqual(processed(2))
    // 최소 굴림의 중독 피해 1회분이다. 밀린 횟수만큼 깎이지 않는다.
    expect(h.doc().hpCurrent).toBe(character.hpCurrent - 1)

    h.runThrough(back + 1, back + POISON_INTERVAL)
    expect(h.trace()).toEqual(processed(2))
    h.runAt(back + POISON_INTERVAL + 1)
    expect(h.trace()).toEqual(processed(3))
  })

  it('나가 있는 동안에는 일정 시각이 지나도 전투상태·문서·송신·마킹·오류 로그가 모두 0회다', () => {
    const h = afterFirstDamage()
    const state = h.combatRegistry.get(P)
    const stateBefore = structuredClone(state)
    const character = h.leave()
    const characterBefore = structuredClone(character)
    const registerLive = vi.spyOn(h.liveRegistry, 'register')
    const registerCombat = vi.spyOn(h.combatRegistry, 'register')

    h.runThrough(FIRST_DUE + 1, SECOND_DUE + POISON_INTERVAL + 1)

    expect(h.trace()).toEqual(processed(1))
    expect(registerLive).not.toHaveBeenCalled()
    expect(registerCombat).not.toHaveBeenCalled()
    expect(state).toBeDefined()
    expect(state).toEqual(stateBefore)
    expect(character).toEqual(characterBefore)
  })

  it('한 사람이 나갔다 와도 계속 있던 사람의 일정은 그대로다', () => {
    const h = setup()
    h.enter(poisoned())
    h.enter(wounded(Q))
    h.runAt(ENTER)

    const character = h.leave()
    h.runAt(ENTER + 1)
    h.enter(character)

    h.runThrough(ENTER + 2, FIRST_DUE - 1)
    expect(h.marksOf(Q)).toBe(0)
    h.runAt(FIRST_DUE)
    expect(h.marksOf(Q)).toBe(1)
    // Q는 중독이 아니라 회복 간격(5초)으로 이어진다.
    h.runThrough(FIRST_DUE + 1, FIRST_DUE + 5)
    expect(h.marksOf(Q)).toBe(1)
    h.runAt(FIRST_DUE + 6)
    expect(h.marksOf(Q)).toBe(2)
  })

  it('남은 일정이 있어도 처음 보는 캐릭터의 첫 처리는 들어온 지 6초 뒤다', () => {
    const h = afterFirstDamage()
    h.leave()
    h.runAt(FIRST_DUE + 1)

    const enteredAt = FIRST_DUE + 2
    h.enter(wounded(Q))
    h.runThrough(enteredAt, enteredAt + INITIAL_HEAL_INTERVAL_SEC)
    expect(h.marksOf(Q)).toBe(0)
    h.runAt(enteredAt + INITIAL_HEAL_INTERVAL_SEC + 1)
    expect(h.marksOf(Q)).toBe(1)
  })
})
