import { describe, it, expect, vi } from 'vitest'
import type { Mock } from 'vitest'
import { createCombatTick, type AutoFleeSeam, type CastSpellSeam } from './combatTick.js'
import type { FleePlayer } from './flee.js'
import type { PlayerCombatState } from './playerState.js'
import { MMAGIC, PFEARS, PWIMPY } from '../world/hexFlags.js'
import {
  collectReports,
  flagsWith,
  makeCreature,
  makeDeps,
  makePlayer,
  makeRoom,
} from './combatTick.testutil.js'

/**
 * createCombatTick 자동 도주 판정 seam(#198, 오라클 update.c:525-553) — 몬스터 근접이 표적을 명중했고 반격
 * 처치·라운드 끝 사망이 없을 때만 라운드 보고 뒤에 표적 1명에게 decideFlee를 적용한다. 미주입이면 판정도
 * 굴림도 없다. combatTick.test.ts가 800줄 상한을 넘어 떼어 냈다(combatTick.aggro.test.ts 선례).
 *
 * 굴림 기준: 몬스터 thaco 10 vs 플레이어 armor 70 → 명중 임계 2. 근접 [15,5] = 명중·피해 5, [1] = 빗맞음.
 * 반격을 끄려고 표적 nextAttackAt을 now보다 뒤로 둔다(반격 굴림 없음). PFEARS ff = 40 + 40(hp<hpMax)
 * + bonusOf(10)*3(=0) = 80 — 굴림 81이면 도주, 80이면 머문다.
 */

const NOW = 1000
const NO_COUNTER = 5000

interface SeamSpy {
  readonly seam: AutoFleeSeam
  readonly profile: Mock<AutoFleeSeam['profile']>
  readonly execute: Mock<AutoFleeSeam['execute']>
}

/** 표적 전투상태를 FleePlayer로 옮기는 profile spy — 도주 플래그·임계값만 시나리오가 정한다. */
function seamSpy(flee: { flags: string; wimpyValue?: number } | undefined): SeamSpy {
  const profile = vi.fn<AutoFleeSeam['profile']>(
    (target: PlayerCombatState): FleePlayer | undefined =>
      flee === undefined
        ? undefined
        : {
            flags: flee.flags,
            hpCurrent: target.hpCurrent,
            hpMax: 50,
            constitution: 10,
            class: 4,
            wimpyValue: flee.wimpyValue ?? 0,
          },
  )
  const execute = vi.fn<AutoFleeSeam['execute']>()
  return { seam: { profile, execute }, profile, execute }
}

/** 근접 명중(피해 5)만 있고 반격이 없는 단일 표적 라운드. 추가 굴림 값은 rolls 뒤에 붙인다. */
function hitRound(extraRolls: readonly number[], seam: SeamSpy | undefined, playerFlags = '') {
  const player = makePlayer({
    characterId: 'p1',
    hpCurrent: 50,
    nextAttackAt: NO_COUNTER,
    flags: playerFlags,
  })
  const creature = makeCreature({ hpcur: 100, enemies: ['p1'] })
  const room = makeRoom(['p1'])
  const { reports, onRoundResolved } = collectReports()
  const reportSpy = vi.fn(onRoundResolved)
  const script = [15, 5, ...extraRolls]
  const harness = makeDeps(script, {
    now: NOW,
    onRoundResolved: reportSpy,
    ...(seam !== undefined ? { autoFlee: seam.seam } : {}),
  })
  harness.registry.register(player)
  createCombatTick(harness.deps)(creature, room)
  return { ...harness, player, room, reports, reportSpy, script }
}

/** mock의 n번째 호출 전역 순서 번호. */
function orderOf(mock: Mock, n = 0): number {
  const order = mock.mock.invocationCallOrder[n]
  if (order === undefined) throw new Error(`호출 ${n} 없음`)
  return order
}

describe('createCombatTick — 자동 도주 seam 미주입', () => {
  it('PWIMPY 표적이 임계 이하로 맞아도 판정 굴림이 없다 (seam 없는 근접 라운드와 같은 굴림 수)', () => {
    const { deps, player, script } = hitRound([], undefined, flagsWith(PWIMPY))

    expect(player.hpCurrent).toBe(45)
    expect(deps.rng).toHaveBeenCalledTimes(script.length) // 스크립트 잔여 0, 초과 굴림은 seqRng가 던진다
  })

  it('PFEARS 표적이 맞아도 rng(1,100)을 굴리지 않는다', () => {
    const { deps, script } = hitRound([], undefined, flagsWith(PFEARS))

    expect(deps.rng).toHaveBeenCalledTimes(script.length)
  })
})

describe('createCombatTick — 자동 도주 판정 체인(D1)', () => {
  it('PWIMPY hp ≤ 임계: 보고 뒤 execute(targetId, room, now) 1회, 추가 굴림 0', () => {
    const spy = seamSpy({ flags: flagsWith(PWIMPY), wimpyValue: 45 })
    const { deps, room, reportSpy, script } = hitRound([], spy)

    expect(spy.profile).toHaveBeenCalledTimes(1)
    expect(spy.profile.mock.calls[0]![1]).toBe(NOW)
    expect(spy.execute).toHaveBeenCalledTimes(1)
    expect(spy.execute).toHaveBeenCalledWith('p1', room, NOW)
    expect(reportSpy).toHaveBeenCalledTimes(1)
    expect(orderOf(spy.profile)).toBeGreaterThan(orderOf(reportSpy))
    expect(orderOf(spy.execute)).toBeGreaterThan(orderOf(reportSpy))
    expect(deps.rng).toHaveBeenCalledTimes(script.length)
  })

  it('profile은 라운드 끝 hp(근접 차감 뒤)를 본다', () => {
    const spy = seamSpy({ flags: flagsWith(PWIMPY), wimpyValue: 45 })
    hitRound([], spy)

    expect(spy.profile.mock.calls[0]![0].hpCurrent).toBe(45)
  })

  it('PWIMPY hp > 임계: execute 0회, 추가 굴림 0', () => {
    const spy = seamSpy({ flags: flagsWith(PWIMPY), wimpyValue: 44 })
    const { deps, script } = hitRound([], spy)

    expect(spy.profile).toHaveBeenCalledTimes(1)
    expect(spy.execute).not.toHaveBeenCalled()
    expect(deps.rng).toHaveBeenCalledTimes(script.length)
  })

  it('PFEARS만: 보고 뒤 rng(1,100) 1회, ff < roll이면 execute 1회', () => {
    const spy = seamSpy({ flags: flagsWith(PFEARS) })
    const { deps, reportSpy, script } = hitRound([81], spy)

    expect(deps.rng).toHaveBeenCalledTimes(script.length)
    expect(deps.rng).toHaveBeenLastCalledWith(1, 100)
    expect(orderOf(deps.rng as Mock, script.length - 1)).toBeGreaterThan(orderOf(reportSpy))
    expect(spy.execute).toHaveBeenCalledTimes(1)
    expect(orderOf(spy.execute)).toBeGreaterThan(orderOf(deps.rng as Mock, script.length - 1))
  })

  it('PFEARS만: ff >= roll이면 rng(1,100) 1회 소비하고 execute 0회', () => {
    const spy = seamSpy({ flags: flagsWith(PFEARS) })
    const { deps, script } = hitRound([80], spy)

    expect(deps.rng).toHaveBeenCalledTimes(script.length)
    expect(deps.rng).toHaveBeenLastCalledWith(1, 100)
    expect(spy.execute).not.toHaveBeenCalled()
  })

  it('PWIMPY + PFEARS hp > 임계: PFEARS 굴림 0, execute 0회 (else-if)', () => {
    const spy = seamSpy({ flags: flagsWith(PWIMPY, PFEARS), wimpyValue: 10 })
    const { deps, script } = hitRound([], spy)

    expect(spy.profile).toHaveBeenCalledTimes(1)
    expect(deps.rng).toHaveBeenCalledTimes(script.length)
    expect(spy.execute).not.toHaveBeenCalled()
  })

  it('PWIMPY + PFEARS hp ≤ 임계: PFEARS 굴림 0, execute 1회 (PWIMPY 분기가 결정)', () => {
    const spy = seamSpy({ flags: flagsWith(PWIMPY, PFEARS), wimpyValue: 45 })
    const { deps, room, script } = hitRound([], spy)

    expect(spy.profile).toHaveBeenCalledTimes(1)
    expect(deps.rng).toHaveBeenCalledTimes(script.length)
    expect(spy.execute).toHaveBeenCalledTimes(1)
    expect(spy.execute).toHaveBeenCalledWith('p1', room, NOW)
  })

  it('도주 플래그 없음: profile 1회, 굴림 0, execute 0회', () => {
    const spy = seamSpy({ flags: '' })
    const { deps, script } = hitRound([], spy)

    expect(spy.profile).toHaveBeenCalledTimes(1)
    expect(deps.rng).toHaveBeenCalledTimes(script.length)
    expect(spy.execute).not.toHaveBeenCalled()
  })

  it('profile이 undefined(라이브 미등록 등): 굴림 0, execute 0회', () => {
    const spy = seamSpy(undefined)
    const { deps, script } = hitRound([], spy)

    expect(spy.profile).toHaveBeenCalledTimes(1)
    expect(deps.rng).toHaveBeenCalledTimes(script.length)
    expect(spy.execute).not.toHaveBeenCalled()
  })
})

describe('createCombatTick — 자동 도주 판정 지점(D2)', () => {
  const WIMPY_ALWAYS = { flags: flagsWith(PWIMPY, PFEARS), wimpyValue: 1000 }

  it('근접이 빗나가면 profile 0회', () => {
    const spy = seamSpy(WIMPY_ALWAYS)
    const player = makePlayer({ characterId: 'p1', nextAttackAt: NO_COUNTER })
    const { deps, registry } = makeDeps([1], { now: NOW, autoFlee: spy.seam })
    registry.register(player)

    createCombatTick(deps)(makeCreature({ enemies: ['p1'] }), makeRoom(['p1']))

    expect(deps.rng).toHaveBeenCalledTimes(1)
    expect(spy.profile).not.toHaveBeenCalled()
    expect(spy.execute).not.toHaveBeenCalled()
  })

  it("MMAGIC 'cast' 라운드(근접 없음)면 profile 0회", () => {
    const spy = seamSpy(WIMPY_ALWAYS)
    const castSpell = vi.fn<CastSpellSeam>(() => 'cast')
    const player = makePlayer({ characterId: 'p1', nextAttackAt: NO_COUNTER })
    const { deps, registry } = makeDeps([10], { now: NOW, castSpell, autoFlee: spy.seam })
    registry.register(player)

    createCombatTick(deps)(
      makeCreature({ enemies: ['p1'], flags: flagsWith(MMAGIC) }),
      makeRoom(['p1']),
    )

    expect(castSpell).toHaveBeenCalledTimes(1)
    expect(deps.rng).toHaveBeenCalledTimes(1)
    expect(spy.profile).not.toHaveBeenCalled()
  })

  it("MMAGIC 시전 굴림 뒤 'none'(근접 전환)이고 근접이 명중하면 판정한다", () => {
    const spy = seamSpy(WIMPY_ALWAYS)
    const castSpell = vi.fn<CastSpellSeam>(() => 'none')
    const player = makePlayer({ characterId: 'p1', nextAttackAt: NO_COUNTER })
    const room = makeRoom(['p1'])
    // 시전 확률 [10](≤ 20 → castSpell 시도, 'none') → 근접 [15,5] 명중.
    const { deps, registry } = makeDeps([10, 15, 5], { now: NOW, castSpell, autoFlee: spy.seam })
    registry.register(player)

    createCombatTick(deps)(makeCreature({ enemies: ['p1'], flags: flagsWith(MMAGIC) }), room)

    expect(castSpell).toHaveBeenCalledTimes(1)
    expect(deps.rng).toHaveBeenCalledTimes(3)
    expect(spy.profile).toHaveBeenCalledTimes(1)
    expect(spy.execute).toHaveBeenCalledWith('p1', room, NOW)
  })

  it('반격으로 몬스터가 죽으면 근접이 명중했어도 profile 0회', () => {
    const spy = seamSpy(WIMPY_ALWAYS)
    const player = makePlayer({ characterId: 'p1', hpCurrent: 50, nextAttackAt: 0 })
    const creature = makeCreature({ hpcur: 3, enemies: ['p1'] })
    // 근접 [15,5] 명중 → 반격 [20,5,50,50,2]: 몬스터 3-5 사망.
    const { deps, registry, creatureDeaths } = makeDeps([15, 5, 20, 5, 50, 50, 2], {
      now: NOW,
      autoFlee: spy.seam,
    })
    registry.register(player)

    createCombatTick(deps)(creature, makeRoom(['p1']))

    expect(creatureDeaths).toHaveLength(1)
    expect(deps.rng).toHaveBeenCalledTimes(7)
    expect(spy.profile).not.toHaveBeenCalled()
  })

  it('근접으로 hp < 1이면 사망 seam 1회만 돌고 profile 0회 (사망 우선)', () => {
    const spy = seamSpy(WIMPY_ALWAYS)
    const player = makePlayer({ characterId: 'p1', hpCurrent: 3, nextAttackAt: NO_COUNTER })
    const { deps, registry, playerDeaths } = makeDeps([15, 5], { now: NOW, autoFlee: spy.seam })
    registry.register(player)

    createCombatTick(deps)(makeCreature({ enemies: ['p1'] }), makeRoom(['p1']))

    expect(playerDeaths).toHaveLength(1)
    expect(deps.rng).toHaveBeenCalledTimes(2)
    expect(spy.profile).not.toHaveBeenCalled()
  })

  it('사망 취소 상태 표적(D8)이 명중되면 사망 seam 1회, profile 0회', () => {
    const spy = seamSpy(WIMPY_ALWAYS)
    const player = makePlayer({ characterId: 'p1', hpCurrent: 0, nextAttackAt: 0 })
    const { deps, registry, playerDeaths } = makeDeps([15], { now: NOW, autoFlee: spy.seam })
    registry.register(player)

    createCombatTick(deps)(makeCreature({ enemies: ['p1'] }), makeRoom(['p1']))

    expect(playerDeaths).toHaveLength(1)
    expect(deps.rng).toHaveBeenCalledTimes(1)
    expect(spy.profile).not.toHaveBeenCalled()
  })

  it('presentEnemies[1]이 PWIMPY여도 profile은 표적으로만 1회 호출된다', () => {
    const spy = seamSpy({ flags: flagsWith(PWIMPY), wimpyValue: 1000 })
    const p1 = makePlayer({ characterId: 'p1', nextAttackAt: NO_COUNTER })
    const p2 = makePlayer({ characterId: 'p2', nextAttackAt: NO_COUNTER })
    const room = makeRoom(['p1', 'p2'])
    const { deps, registry } = makeDeps([15, 5], { now: NOW, autoFlee: spy.seam })
    registry.register(p1)
    registry.register(p2)

    createCombatTick(deps)(makeCreature({ enemies: ['p1', 'p2'] }), room)

    expect(spy.profile).toHaveBeenCalledTimes(1)
    expect(spy.profile.mock.calls[0]![0]).toBe(p1)
    expect(spy.execute).toHaveBeenCalledTimes(1)
    expect(spy.execute).toHaveBeenCalledWith('p1', room, NOW)
  })
})
