import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type ServerEvent } from 'shared'

// 굴림 결정성 — `healthPulseLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
// 이동 조립의 등반 굴림(`climbRng`)은 공격 의존의 `rng`(= defaultCombatRng)라 같은 큐에서 나간다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  REVIVE,
  START_TICK,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { INITIAL_HEAL_INTERVAL_SEC } from './healthPulseWiring.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { createMoveDeps } from './moveWiring.js'
import { createMoveHandler } from './handlers/move.js'
import { applyVitals } from '../combat/applyVitals.js'
import { regenVitals } from '../progression/regen.js'
import { XCLIMB, XREPEL } from '../world/moveGates.js'
import { exitFlags, makeExitTo } from '../world/roomFixtures.testutil.js'

/**
 * 등반 낙상 프로덕션 조립 통합 테스트(스펙 §3.1·D10·D11) — boot 순서대로 조립한 하네스에서 이동 의존을
 * `createMoveDeps(wiring.moveDeps, wiring.attackDeps)`(commandRegistryDeps와 같은 호출)로 만들어 world:move를 실행한다.
 *
 * 전투장(ARENA)에 부활 방(REVIVE)으로 가는 등반 출구 '위'를 단다. 이동자는 dex 10(bonus 0)·등반 장비 없음이라
 * fall = 50이다 — 굴림 49는 낙상, 피해 굴림 범위는 [5, 20]이다.
 */

const P = 'char-p'
const O = 'char-o'
const S = 'char-s'
const P_NAME = '등반자'
const FALL = 49
const DAMAGE = 7
/** dex 10(bonus 0) — 낙상 저항 0. */
const CLIMBER_STATS: [number, number, number, number, number] = [16, 10, 12, 10, 14]
/** 첫 pulse 실행 시각 — START_TICK 초기화 뒤 처음으로 도래하는 tick(healthPulseLiveWorld 선례). */
const FIRST_PULSE = START_TICK + INITIAL_HEAL_INTERVAL_SEC + 1
const LONG = START_TICK + 10_000
const invisible = { [String(SPELL_NO.SINVIS)]: { until: LONG } }
const detecting = { [String(SPELL_NO.SDINVI)]: { until: LONG } }

const harness = useTrackedHarness()

function climber(overrides: Parameters<typeof player>[3] = {}) {
  return player(P, P_NAME, ARENA, { stats: CLIMBER_STATS, lastSeenTick: START_TICK, ...overrides })
}

/** 등반 출구를 달고 모두 입장시킨 뒤, 프로덕션 조립 경로로 만든 이동 핸들러를 돌려준다. */
async function setup(h: LiveWorldHarness, exitBits: readonly number[], ids: readonly string[]) {
  h.arena.exits.push(makeExitTo('위', REVIVE, exitFlags(...exitBits)))
  for (const id of ids) await h.enter(id)
  const handler = createMoveHandler(createMoveDeps(h.wiring.moveDeps, h.wiring.attackDeps))
  return (rolls: readonly number[]) => {
    h.clearSent()
    combatRngScript.load(rolls)
    const events = handler(
      { type: 'world:move', direction: '위' },
      { accountId: `acct-${P}`, characterId: P },
    )
    expect(combatRngScript.remaining()).toBe(0)
    return events
  }
}

const fellObservedBy = (h: LiveWorldHarness, id: string): ServerEvent[] =>
  h.eventsFor(id).filter((event) => event.type === 'world:fellObserved')

describe('등반 낙상 — 프로덕션 조립 경로', () => {
  it('XCLIMB 부상은 전투상태·라이브 문서·저장을 같은 hp로 맞추고, 이어진 pulse가 피해를 되돌리지 않는다', async () => {
    const h = harness({ seeds: [climber({ hpCurrent: 30 })] })
    const move = await setup(h, [XCLIMB], [P])
    h.runHealthPulse() // START_TICK 스케줄 초기화(재생 없음)
    const before = h.state(P).hpCurrent
    h.markDirty.mockClear()

    const events = move([FALL, DAMAGE])

    expect(events).toEqual([
      { type: 'world:fell', outcome: { kind: 'hurt', damage: DAMAGE } },
      characterStatsEvent(h.live(P), START_TICK),
    ])
    expect(h.state(P).hpCurrent).toBe(before - DAMAGE)
    expect(h.live(P).hpCurrent).toBe(before - DAMAGE)
    expect(h.lastSaved(P)?.hpCurrent).toBe(before - DAMAGE)
    expect(h.live(P).currentRoom).toBe(ARENA)
    expect(h.arena.occupants.has(P)).toBe(true)

    // 다음 pulse의 재생은 깎인 hp에서 출발한다 — 낙상 전 hp 기준 재생과 다르다.
    const fromHurt = regenVitals(applyVitals(h.live(P), h.state(P)), h.arena, FIRST_PULSE).hpCurrent
    const fromBefore = regenVitals(
      applyVitals(h.live(P), { ...h.state(P), hpCurrent: before }),
      h.arena,
      FIRST_PULSE,
    ).hpCurrent
    expect(fromHurt).not.toBe(fromBefore)
    h.setNow(FIRST_PULSE)
    h.runHealthPulse()
    expect(h.state(P).hpCurrent).toBe(fromHurt)
    expect(h.live(P).hpCurrent).toBe(fromHurt)
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('XREPEL 부상은 피해를 남긴 채 도착 방으로 옮긴다', async () => {
    const h = harness({ seeds: [climber()] })
    const move = await setup(h, [XREPEL], [P])
    const before = h.state(P).hpCurrent

    const events = move([FALL, DAMAGE])

    expect(events).toEqual([
      expect.objectContaining({ type: 'world:fell' }),
      expect.objectContaining({ type: 'character:stats', hpCurrent: before - DAMAGE }),
      expect.objectContaining({ type: 'world:room', roomId: REVIVE }),
    ])
    expect(h.live(P)).toMatchObject({ currentRoom: REVIVE, hpCurrent: before - DAMAGE })
    expect(h.lastSaved(P)).toMatchObject({ currentRoom: REVIVE, hpCurrent: before - DAMAGE })
  })

  it('관찰자 world:fellObserved — 본인은 받지 않고 같은 방 관찰자가 받는다', async () => {
    const h = harness({ seeds: [climber(), player(O, '구경꾼', ARENA)] })
    const move = await setup(h, [XCLIMB], [P, O])

    move([FALL, DAMAGE])

    expect(fellObservedBy(h, O)).toEqual([
      { type: 'world:fellObserved', actor: { characterId: P, name: P_NAME }, died: false },
    ])
    expect(fellObservedBy(h, P)).toEqual([])
  })

  it('투명 행위자의 낙상은 투명 감지(PDINVI) 관찰자만 받는다', async () => {
    const h = harness({
      seeds: [
        climber({ buffs: invisible }),
        player(O, '맨눈', ARENA, { lastSeenTick: START_TICK }),
        player(S, '감지자', ARENA, { buffs: detecting, lastSeenTick: START_TICK }),
      ],
    })
    const move = await setup(h, [XCLIMB], [P, O, S])

    move([FALL, DAMAGE])

    expect(fellObservedBy(h, O)).toEqual([])
    expect(fellObservedBy(h, S)).toHaveLength(1)
    expect(fellObservedBy(h, P)).toEqual([])
  })

  it('낙상 사망은 world:fell{died} → 부활 알림 → death 스냅샷 → stats 순으로 본인에게 가고 부활 방으로 옮긴다', async () => {
    const h = harness({ seeds: [climber({ hpCurrent: DAMAGE }), player(O, '구경꾼', ARENA)] })
    const move = await setup(h, [XCLIMB], [P, O])

    const events = move([FALL, DAMAGE])

    expect(events).toBeUndefined()
    const mine = h.eventsFor(P)
    expect(mine.map((e) => e.type)).toEqual([
      'world:fell',
      'chat:notice',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
    expect(mine[0]).toEqual({ type: 'world:fell', outcome: { kind: 'died' } })
    expect(only(mine, 'world:room').roomId).toBe(REVIVE)
    expect(only(mine, 'inventory:snapshot').reason).toBe('death')
    expect(only(mine, 'character:stats')).toEqual(characterStatsEvent(h.live(P), START_TICK))
    expect(fellObservedBy(h, O)).toEqual([
      { type: 'world:fellObserved', actor: { characterId: P, name: P_NAME }, died: true },
    ])
    expect(h.live(P).currentRoom).toBe(REVIVE)
    expect(h.revive.occupants.has(P)).toBe(true)
    expect(h.arena.occupants.has(P)).toBe(false)
    expect(h.state(P).hpCurrent).toBeGreaterThan(0)
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})
