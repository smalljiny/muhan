import { describe, it, expect, vi } from 'vitest'
import { bonusOf, resolveHpMax, StatIndex } from 'shared'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
// health-pulse 처리기도 같은 export를 굴림 seam으로 받으므로 독 피해 굴림이 같은 큐에서 나간다.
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
  MONSTER_HIT,
  MISS,
  COUNTER_HIT,
  monster,
  player,
  only,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { INITIAL_HEAL_INTERVAL_SEC } from './healthPulseWiring.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { applyVitals } from '../combat/applyVitals.js'
import { INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { regenVitals } from '../progression/regen.js'
import { F_ISSET, MPOISS, PDISEA, PPOISN } from '../world/hexFlags.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'

/**
 * health-pulse 프로덕션 조립 통합 테스트(스펙 완료 기준 1~4) — boot 순서대로 조립한 하네스(바인딩 슬롯 +
 * worldRuntime + wiring)에서 health-pulse 슬롯을 실행해 회복·사망 취소 해소·독 DoT·DoT 사망을 검증한다.
 *
 * 처리기는 처음 보는 플레이어를 `{lastAt: now, interval: INITIAL_HEAL_INTERVAL_SEC}`로 초기화하므로, 시나리오는
 * 입장 직후 START_TICK에 pulse를 1회 돌려 스케줄을 심고 `FIRST_PULSE`(도래 판정 `now > lastAt + interval`)에
 * 첫 pulse를 실행한다. 굴림은 독 피해 `rng(1, trunc(hpmax/5))`만 소비한다(분기 A 재생은 굴림 없음).
 */

const P = 'char-p'
/** 첫 pulse 실행 시각 — START_TICK 초기화 뒤 처음으로 도래하는 tick. */
const FIRST_PULSE = START_TICK + INITIAL_HEAL_INTERVAL_SEC + 1
/** MPOISS 게이트 `rng(1,100)` 최솟값 — 게이트(≤15) 통과. */
const GATE_PASS = 1
/** 독 피해 굴림 `rng(1, trunc(hpmax/5))`. */
const POISON_ROLL = 5
/** 분기 A 재생 주기(player.c:594 `interval = 5`, RHEALR 아님). */
const REGEN_INTERVAL_SEC = 5
/** 체질 17 — bonus 2라 독 주기(30 - 3*bonus)와 피해 감산이 기본 시드(bonus 0)와 구별된다. */
const STURDY_STATS: [number, number, number, number, number] = [16, 18, 17, 10, 14]

const harness = useTrackedHarness()

/** 입장 직후 health-pulse 스케줄을 심는다(START_TICK — 이 실행은 초기화만 하고 재생하지 않는다). */
async function enterAndSchedule(h: LiveWorldHarness, characterId: string): Promise<void> {
  await h.enter(characterId)
  h.runHealthPulse()
}

/** 지정 시각으로 옮겨 health-pulse를 1회 실행한다. 송신 기록은 그 직전에 비운다. */
function pulseAt(h: LiveWorldHarness, tick: number, rolls: readonly number[] = []): void {
  h.setNow(tick)
  h.clearSent()
  combatRngScript.load(rolls)
  h.runHealthPulse()
  expect(combatRngScript.remaining()).toBe(0)
  expect(h.logger.error).not.toHaveBeenCalled()
}

/** 분기 A 재생 기대값(현재 방 기준)을 계산한 뒤 pulse를 돌려, hp 증가가 전투상태·본인 stats에 반영됐는지 단언한다. */
function expectRegenPulse(h: LiveWorldHarness, tick: number): void {
  const before = h.state(P).hpCurrent
  const room = h.live(P).currentRoom === REVIVE ? h.revive : h.arena
  const expected = regenVitals(applyVitals(h.live(P), h.state(P)), room, tick).hpCurrent
  expect(expected).toBeGreaterThan(before)

  pulseAt(h, tick)

  expect(h.state(P).hpCurrent).toBe(expected)
  expect(only(h.eventsFor(P), 'character:stats').hpCurrent).toBe(expected)
}

/** 분기 B 독 주기 `30 - 3*bonus[con]`(player.c:615). */
function poisonIntervalOf(h: LiveWorldHarness, characterId: string): number {
  return 30 - 3 * bonusOf(h.live(characterId).stats[StatIndex.constitution])
}

describe('health-pulse — 프로덕션 조립 경로', () => {
  it('(1) 몬스터에게 깎인 hp가 도래한 pulse에서 재생되어 통지·저장된다', async () => {
    const m = monster(`${ARENA}:c0`, '고블린', { enemies: [P] })
    const h = harness({ arenaCreatures: [m], seeds: [player(P, '갑돌', ARENA)] })
    await enterAndSchedule(h, P)
    const seedHp = h.live(P).hpCurrent

    // 굴림 예산 2: 몬스터 근접 명중 1 + P 반격 빗맞음 1.
    combatRngScript.load([MONSTER_HIT, MISS])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)
    const hurt = h.state(P).hpCurrent
    expect(hurt).toBeLessThan(seedHp)
    const expected = regenVitals(applyVitals(h.live(P), h.state(P)), h.arena, FIRST_PULSE).hpCurrent
    expect(expected).toBeGreaterThan(hurt)

    pulseAt(h, FIRST_PULSE)

    expect(h.state(P).hpCurrent).toBe(expected)
    expect(only(h.eventsFor(P), 'character:stats').hpCurrent).toBe(expected)
    expect(h.lastSaved(P)?.hpCurrent).toBe(expected)
  })

  it('(2) 사망 취소 상태(hp<1 생존) 플레이어가 pulse 재생으로 hp≥1이 된다', async () => {
    const opener = monster(`${ARENA}:c0`, '고블린', { hpmax: 10, hpcur: 1, enemies: [P] })
    const h = harness({
      arenaCreatures: [opener],
      seeds: [player(P, '갑돌', ARENA, { hpCurrent: 1 })],
    })
    await enterAndSchedule(h, P)

    // 굴림 예산 4: 고블린 근접 명중 1(P HP<1 → 사망 대기) + P 반격 명중 3(고블린 처치 → 사망 취소).
    combatRngScript.load([MONSTER_HIT, ...COUNTER_HIT])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)
    expect(h.state(P).hpCurrent).toBeLessThan(1)
    expect(h.live(P).currentRoom).toBe(ARENA)

    pulseAt(h, FIRST_PULSE)

    const healed = h.state(P).hpCurrent
    expect(healed).toBeGreaterThanOrEqual(1)
    expect(h.live(P).hpCurrent).toBe(healed)
    expect(only(h.eventsFor(P), 'character:stats').hpCurrent).toBe(healed)
    expect(h.lastSaved(P)?.hpCurrent).toBe(healed)
    // 사망 seam을 타지 않았다 — 전투 방에 남는다.
    expect(h.live(P).currentRoom).toBe(ARENA)
  })

  it('(3) MPOISS 명중으로 부여된 독이 다음 pulse에서 재생 대신 피해를 주고, 주기는 30-3*bonus[con]이다', async () => {
    const m = monster(`${ARENA}:c0`, '독거미', { enemies: [P], flags: flagsHex(MPOISS) })
    const h = harness({
      arenaCreatures: [m],
      seeds: [player(P, '갑돌', ARENA, { stats: STURDY_STATS })],
    })
    await enterAndSchedule(h, P)

    // 굴림 예산 3: 몬스터 근접 명중 1 + MPOISS 게이트 1 + P 반격 빗맞음 1.
    combatRngScript.load([MONSTER_HIT, GATE_PASS, MISS])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)
    expect(h.live(P).statusEffects?.poison?.until).toBe(INDEFINITE_UNTIL)

    const con = bonusOf(STURDY_STATS[StatIndex.constitution])
    const poisonDamage = Math.max(1, POISON_ROLL - con)
    const beforeFirst = h.state(P).hpCurrent
    pulseAt(h, FIRST_PULSE, [POISON_ROLL])
    expect(h.state(P).hpCurrent).toBe(beforeFirst - poisonDamage)
    expect(only(h.eventsFor(P), 'character:stats').hpCurrent).toBe(beforeFirst - poisonDamage)

    // 다음 실행 = lastAt + interval 초과. 경계 tick(lastAt + interval)에는 실행하지 않는다 — 굴림·통지·변화 없음.
    const interval = poisonIntervalOf(h, P)
    expect(interval).toBe(30 - 3 * 2)
    const afterFirst = h.state(P).hpCurrent
    const savesBeforeBoundary = h.markDirty.mock.calls.length
    pulseAt(h, FIRST_PULSE + interval)
    // 미실행 증명: 생존 pulse는 항상 되쓰기 마킹을 하므로(6단계) 마킹 수 불변이면 처리기가 이 플레이어를 건너뛰었다.
    expect(h.markDirty.mock.calls.length).toBe(savesBeforeBoundary)
    expect(h.state(P).hpCurrent).toBe(afterFirst)
    expect(h.eventsFor(P)).toEqual([])

    pulseAt(h, FIRST_PULSE + interval + 1, [POISON_ROLL])
    expect(h.state(P).hpCurrent).toBe(afterFirst - poisonDamage)
  })

  it('(4) 독 피해로 hp<1이면 사망 seam이 돌고, 부활 문서에서 독·질병이 풀리며 다음 pulse부터 재생이 재개된다', async () => {
    const h = harness({
      seeds: [
        player(P, '갑돌', ARENA, {
          hpCurrent: 1,
          statusEffects: {
            poison: { until: INDEFINITE_UNTIL, interval: 0 },
            disease: { until: INDEFINITE_UNTIL, interval: 0 },
          },
        }),
      ],
    })
    await enterAndSchedule(h, P)
    expect(F_ISSET(h.state(P).flags, PPOISN) && F_ISSET(h.state(P).flags, PDISEA)).toBe(true)
    // 사망 pulse도 분기 B라 스케줄 interval이 독 주기로 갱신된다(사망 경로도 4단계 스케줄 대입을 거친다).
    const interval = poisonIntervalOf(h, P)

    // 굴림 예산 1: 독 피해 1(hp<1 → 사망 래치, 질병 굴림은 건너뛴다).
    pulseAt(h, FIRST_PULSE, [POISON_ROLL])

    expect(h.live(P).currentRoom).toBe(REVIVE)
    expect(h.revive.occupants.has(P)).toBe(true)
    expect(h.live(P).statusEffects?.poison).toBeUndefined()
    expect(h.live(P).statusEffects?.disease).toBeUndefined()
    expect(F_ISSET(h.state(P).flags, PPOISN)).toBe(false)
    expect(F_ISSET(h.state(P).flags, PDISEA)).toBe(false)
    // pulse 사망 순서: 부활 방 world:room → death 스냅샷(#226) → 부활 문서 stats(부활 알림 → stats 보존).
    expect(h.eventsFor(P).map((e) => e.type)).toEqual([
      'chat:notice',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
    expect(only(h.eventsFor(P), 'character:stats')).toEqual(
      characterStatsEvent(h.live(P), FIRST_PULSE),
    )

    // 부활 풀회복이라 재생이 보이도록 전투상태 hp를 낮춘다(재생 증분 5보다 크게 — hpMax 클램프에 묻히지 않게).
    const hpMax = resolveHpMax(h.live(P))
    h.state(P).hpCurrent = hpMax - 10

    // 다음 도래 pulse — 독 굴림 없이(분기 A) 재생한다.
    const resumedAt = FIRST_PULSE + interval + 1
    expectRegenPulse(h, resumedAt)

    // 분기 A 주기 5(player.c:594) — +5 경계에는 미실행(마킹 불변), +6에 다시 재생한다.
    const hpAfterResume = h.state(P).hpCurrent
    const savesBeforeBoundary = h.markDirty.mock.calls.length
    pulseAt(h, resumedAt + REGEN_INTERVAL_SEC)
    expect(h.markDirty.mock.calls.length).toBe(savesBeforeBoundary)
    expect(h.state(P).hpCurrent).toBe(hpAfterResume)
    expectRegenPulse(h, resumedAt + REGEN_INTERVAL_SEC + 1)
  })
})

/** 등록 전투상태 우선, 없으면 라이브 문서의 hp(스펙 D10 실효 HP). 라이브 엔트리가 없으면 undefined. */
function effectiveHp(h: LiveWorldHarness, id: string): number | undefined {
  const registered = h.wiring.combatRegistry.get(id)
  if (registered !== undefined) return registered.hpCurrent
  return h.liveRegistry.get(id)?.character.hpCurrent
}

/** 독·질병에 걸린 HP 1 플레이어 — 첫 독 피해 pulse에서 죽는다. */
function poisonedAtOneHp(): ReturnType<typeof player> {
  return player(P, '갑돌', ARENA, {
    hpCurrent: 1,
    statusEffects: {
      poison: { until: INDEFINITE_UNTIL, interval: 0 },
      disease: { until: INDEFINITE_UNTIL, interval: 0 },
    },
  })
}

/**
 * #234 G3 — DoT 사망 경로 조사(health-pulse 호출자). 정상 조립: 이 경로는 실효 HP ≤ 0 라이브 엔트리를 남기지
 * 않는다. 부활 방 미해석 조립 오류: 이 경로는 실효 HP ≤ 0 라이브 엔트리를 남긴다 — 처리기가 seam 호출 전에
 * 등록 상태 hp를 치사값으로 쓰고(`healthPulseWiring.ts` pulsePlayer 4단계), seam은 선행 조건 실패로 아무것도
 * 바꾸지 않는다(seam 결함, 이슈 초안 대상). 현재 동작을 고정하며 프로덕션 코드를 바꾸지 않는다.
 */
describe('#234 G3 DoT 사망(health-pulse 호출자)', () => {
  it('정상 조립: 이 경로는 실효 HP ≤ 0 라이브 엔트리를 남기지 않는다 — 독 치사 → 부활 뒤 등록 상태·라이브 문서 hp 최대치', async () => {
    const h = harness({ seeds: [poisonedAtOneHp()] })
    await enterAndSchedule(h, P)
    const hpMax = resolveHpMax(h.live(P))

    // 굴림 예산 1: 독 피해 1(hp<1 → 사망 래치).
    pulseAt(h, FIRST_PULSE, [POISON_ROLL])

    expect(h.live(P).currentRoom).toBe(REVIVE)
    expect(h.state(P).hpCurrent).toBe(hpMax)
    expect(h.live(P).hpCurrent).toBe(hpMax)
    expect(effectiveHp(h, P)).toBeGreaterThan(0)
  })

  it('부활 방 미해석 조립 오류: 이 경로는 실효 HP ≤ 0 라이브 엔트리를 남긴다 — 등록 상태 hp를 치사값으로 쓴 뒤 seam이 로그만 남기고 반환', async () => {
    const h = harness({ seeds: [poisonedAtOneHp()], omitReviveRoom: true })
    await enterAndSchedule(h, P)
    const expBefore = h.live(P).experience

    h.setNow(FIRST_PULSE)
    h.clearSent()
    // 굴림 예산 1: 독 피해 1(hp<1 → 사망 래치).
    combatRngScript.load([POISON_ROLL])
    h.runHealthPulse()
    expect(combatRngScript.remaining()).toBe(0)

    // 사망 seam 분기 진입 — '부활 방을 찾을 수 없다' 1건.
    const reviveErrors = h.logger.error.mock.calls.filter(
      ([, msg]) => typeof msg === 'string' && msg.includes('부활 방을 찾을 수 없다'),
    )
    expect(reviveErrors).toHaveLength(1)

    // seam이 아무것도 바꾸지 않았다 — 라이브 등록·전투 방 점유·경험치·독 그대로.
    expect(h.liveRegistry.get(P)).toBeDefined()
    expect(h.live(P).currentRoom).toBe(ARENA)
    expect(h.arena.occupants.has(P)).toBe(true)
    expect(h.live(P).experience).toBe(expBefore)
    expect(h.live(P).statusEffects?.poison).toBeDefined()
    // 처리기(healthPulseWiring 4단계)가 seam 호출 전에 등록 상태 hp를 치사값으로 썼다 — 실효 HP ≤ 0.
    expect(h.state(P).hpCurrent).toBeLessThan(1)
    expect(effectiveHp(h, P)).toBeLessThanOrEqual(0)
  })
})
