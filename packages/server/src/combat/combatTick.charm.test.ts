import { describe, it, expect, vi } from 'vitest'
import { createCombatTick, type AutoFleeSeam, type CastSpellSeam } from './combatTick.js'
import { noDamageOutcome } from './resolveAttack.js'
import { MCHARM, MMAGIC, PWIMPY } from '../world/hexFlags.js'
import {
  collectReports,
  flagsWith,
  makeCreature,
  makeDeps,
  makePlayer,
  makeRoom,
} from './combatTick.testutil.js'

/**
 * createCombatTick 매혹 억제(오라클 update.c:343-383) — 표적이 그 몬스터 이름을 매혹 목록(charmList)에 가진
 * 플레이어이고 몬스터에 MCHARM이 있으면(p) 시전 확률 굴림·근접 명중 굴림을 소비한 뒤 시전하지 않고
 * 빗나감으로 처리한다(D4). MCHARM만으로 누구에게도 시전하지 않던 근사는 없다(D5).
 *
 * 굴림 기준: 몬스터 thaco 10 vs 플레이어 armor 70 → 명중 임계 2. 시전 굴림 10(<=20)은 시전 확률 통과,
 * 근접 [15,5] = 명중·피해 5. 반격 [20,5,50,50,2] = 명중·피해 5(hit·1d6·crit·fumble·내구도).
 */

const NOW = 1000
const NO_COUNTER = 5000
const MONSTER = '고블린'

/** 호출 횟수를 세는 castSpell spy — 반환값은 시나리오가 정한다. */
function castSpy(result: 'cast' | 'none') {
  return vi.fn<CastSpellSeam>(() => result)
}

describe('createCombatTick — 매혹 억제: 시전·근접 (D4)', () => {
  it('(a) MMAGIC+MCHARM, 표적 목록에 이름: 시전 굴림·명중 굴림 소비, 시전 없음, 빗나감·피해 0, 반격 유지', () => {
    const player = makePlayer({
      characterId: 'p1',
      hpCurrent: 50,
      nextAttackAt: 0,
      charmList: [MONSTER],
    })
    const creature = makeCreature({
      name: MONSTER,
      hpcur: 100,
      enemies: ['p1'],
      flags: flagsWith(MMAGIC, MCHARM),
    })
    const room = makeRoom(['p1'])
    const castSpell = castSpy('cast')
    const { reports, onRoundResolved } = collectReports()
    // 시전 굴림 10(통과지만 억제) → 명중 굴림 15(평소면 명중이나 억제) → 반격 [20,5,50,50,2]
    const { deps, registry, playerDeaths, ledger } = makeDeps([10, 15, 20, 5, 50, 50, 2], {
      now: NOW,
      castSpell,
      onRoundResolved,
    })
    registry.register(player)

    createCombatTick(deps)(creature, room)

    expect(castSpell).not.toHaveBeenCalled()
    expect(vi.mocked(deps.rng).mock.calls).toEqual([
      [1, 100], // 시전 확률
      [1, 20], // 근접 명중(억제 — 피해·특수공격 굴림 없음)
      [1, 30], // 반격 명중(플레이어 상한 30)
      [1, 6], // 반격 피해 1d6
      [1, 100], // 크리
      [1, 100], // 불발
      [0, 3], // 내구도
    ])
    expect(player.hpCurrent).toBe(50)
    expect(creature.hpcur).toBe(95)
    expect(ledger.get('p1')).toBe(5)
    expect(player.nextAttackAt).toBe(NOW + 1)
    expect(playerDeaths).toHaveLength(0)
    expect(reports).toHaveLength(1)
    const report = reports[0]!
    expect(report.incoming).toEqual({ kind: 'melee', outcome: noDamageOutcome(false) })
    expect(report.counters.map((c) => c.characterId)).toEqual(['p1'])
    expect(report.monsterDied).toBe(false)
  })

  it('(a) MCHARM만(MMAGIC 없음), 표적 목록에 이름: 시전 굴림 없이 명중 굴림 1개만 소비하고 빗나간다', () => {
    const player = makePlayer({
      characterId: 'p1',
      hpCurrent: 50,
      nextAttackAt: NO_COUNTER,
      charmList: [MONSTER],
    })
    const creature = makeCreature({ name: MONSTER, enemies: ['p1'], flags: flagsWith(MCHARM) })
    const room = makeRoom(['p1'])
    const { deps, registry } = makeDeps([15], { now: NOW })
    registry.register(player)

    createCombatTick(deps)(creature, room)

    expect(vi.mocked(deps.rng).mock.calls).toEqual([[1, 20]])
    expect(player.hpCurrent).toBe(50)
  })
})

describe('createCombatTick — 매혹 억제 조건 (D5)', () => {
  it.each([
    ['빈 목록', [] as string[]],
    ['다른 이름', ['오크']],
  ])('(b) MMAGIC+MCHARM, 표적 목록 %s: 시전 굴림 통과 시 castSpell 호출', (_label, charmList) => {
    const player = makePlayer({ characterId: 'p1', hpCurrent: 50, nextAttackAt: 0, charmList })
    const creature = makeCreature({
      name: MONSTER,
      hpcur: 100,
      enemies: ['p1'],
      flags: flagsWith(MMAGIC, MCHARM),
    })
    const room = makeRoom(['p1'])
    const castSpell = castSpy('cast')
    // 시전 10 → 'cast'(근접 스킵) → 반격 [20,5,50,50,2]
    const { deps, registry } = makeDeps([10, 20, 5, 50, 50, 2], { now: NOW, castSpell })
    registry.register(player)

    createCombatTick(deps)(creature, room)

    expect(castSpell).toHaveBeenCalledTimes(1)
    expect(castSpell.mock.calls[0]![0]).toBe(creature)
    expect(castSpell.mock.calls[0]![1]).toBe(player)
    expect(creature.hpcur).toBe(95)
  })

  it('(c) 이름은 목록에 있으나 MCHARM 없음(MMAGIC): 평소대로 시전 시도하고 근접 진행', () => {
    const player = makePlayer({
      characterId: 'p1',
      hpCurrent: 50,
      nextAttackAt: NO_COUNTER,
      charmList: [MONSTER],
    })
    const creature = makeCreature({ name: MONSTER, enemies: ['p1'], flags: flagsWith(MMAGIC) })
    const room = makeRoom(['p1'])
    const castSpell = castSpy('none')
    const { deps, registry } = makeDeps([10, 15, 5], { now: NOW, castSpell })
    registry.register(player)

    createCombatTick(deps)(creature, room)

    expect(castSpell).toHaveBeenCalledTimes(1)
    expect(player.hpCurrent).toBe(45)
  })

  it('(c) 이름은 목록에 있으나 MCHARM 없음(MMAGIC 없음): 평소대로 근접 명중·피해', () => {
    const player = makePlayer({
      characterId: 'p1',
      hpCurrent: 50,
      nextAttackAt: NO_COUNTER,
      charmList: [MONSTER],
    })
    const creature = makeCreature({ name: MONSTER, enemies: ['p1'], flags: '' })
    const room = makeRoom(['p1'])
    const { deps, registry } = makeDeps([15, 5], { now: NOW })
    registry.register(player)

    createCombatTick(deps)(creature, room)

    expect(player.hpCurrent).toBe(45)
  })

  it('(d) 매혹한 플레이어가 두 번째 적이면 첫 present 적에게 평소대로 근접 명중·피해', () => {
    const p1 = makePlayer({ characterId: 'p1', hpCurrent: 50, nextAttackAt: NO_COUNTER })
    const p2 = makePlayer({
      characterId: 'p2',
      hpCurrent: 50,
      nextAttackAt: NO_COUNTER,
      charmList: [MONSTER],
    })
    const creature = makeCreature({
      name: MONSTER,
      enemies: ['p1', 'p2'],
      flags: flagsWith(MCHARM),
    })
    const room = makeRoom(['p1', 'p2'])
    const { deps, registry } = makeDeps([15, 5], { now: NOW })
    registry.register(p1)
    registry.register(p2)

    createCombatTick(deps)(creature, room)

    expect(p1.hpCurrent).toBe(45)
    expect(p2.hpCurrent).toBe(50)
  })
})

describe('createCombatTick — 매혹 억제와 사망 취소·자동 도주', () => {
  it('(e) 사망 취소 상태 표적 + 매혹: 명중 굴림 1개 소비, 라운드 끝 사망 seam 미실행', () => {
    const player = makePlayer({
      characterId: 'p1',
      hpCurrent: 0,
      nextAttackAt: 0,
      charmList: [MONSTER],
    })
    const creature = makeCreature({ name: MONSTER, enemies: ['p1'], flags: flagsWith(MCHARM) })
    const room = makeRoom(['p1'])
    const { reports, onRoundResolved } = collectReports()
    // 15는 평소라면 명중 → 사망 대기. 매혹이면 빗나감.
    const { deps, registry, playerDeaths } = makeDeps([15], { now: NOW, onRoundResolved })
    registry.register(player)

    createCombatTick(deps)(creature, room)

    expect(vi.mocked(deps.rng).mock.calls).toEqual([[1, 20]])
    expect(playerDeaths).toHaveLength(0)
    expect(player.hpCurrent).toBe(0)
    expect(reports).toHaveLength(1)
    expect(reports[0]!.incoming).toEqual({ kind: 'melee', outcome: noDamageOutcome(false) })
    expect(reports[0]!.playerDeaths).toEqual([])
  })

  it('(f) autoFlee 주입 + 매혹 빗나감: profile·execute 미호출', () => {
    const player = makePlayer({
      characterId: 'p1',
      hpCurrent: 50,
      nextAttackAt: NO_COUNTER,
      charmList: [MONSTER],
      flags: flagsWith(PWIMPY),
    })
    const creature = makeCreature({ name: MONSTER, enemies: ['p1'], flags: flagsWith(MCHARM) })
    const room = makeRoom(['p1'])
    const profile = vi.fn<AutoFleeSeam['profile']>(() => ({
      flags: flagsWith(PWIMPY),
      hpCurrent: 50,
      hpMax: 50,
      constitution: 10,
      class: 4,
      wimpyValue: 100,
    }))
    const execute = vi.fn<AutoFleeSeam['execute']>()
    const { deps, registry } = makeDeps([15], { now: NOW, autoFlee: { profile, execute } })
    registry.register(player)

    createCombatTick(deps)(creature, room)

    expect(deps.rng).toHaveBeenCalledTimes(1)
    expect(profile).not.toHaveBeenCalled()
    expect(execute).not.toHaveBeenCalled()
  })
})

describe('createCombatTick — 반격 처치 시 처치자 매혹 목록 정리(creature.c die()의 del_charm_crt)', () => {
  it('반격으로 몬스터를 죽인 A의 목록에서 이름을 지우고, 같은 라운드 B의 목록은 그대로다', () => {
    const a = makePlayer({
      characterId: 'pA',
      hpCurrent: 50,
      nextAttackAt: 0,
      charmList: [MONSTER, '오크'],
    })
    // B는 같은 라운드의 적이지만 반격 쿨다운이라 처치하지 않는다.
    const b = makePlayer({
      characterId: 'pB',
      hpCurrent: 50,
      nextAttackAt: NO_COUNTER,
      charmList: [MONSTER],
    })
    const creature = makeCreature({
      name: MONSTER,
      hpcur: 3,
      enemies: ['pA', 'pB'],
      flags: flagsWith(MCHARM),
    })
    const room = makeRoom(['pA', 'pB'])
    const { reports, onRoundResolved } = collectReports()
    // A는 매혹 표적 → 명중 굴림 15 소비 후 빗나감. A 반격 [20,5,50,50,2] = 피해 5 → 몬스터 사망.
    const { deps, registry, creatureDeaths } = makeDeps([15, 20, 5, 50, 50, 2], {
      now: NOW,
      onRoundResolved,
    })
    registry.register(a)
    registry.register(b)

    createCombatTick(deps)(creature, room)

    expect(creatureDeaths).toHaveLength(1)
    expect(reports[0]?.monsterDied).toBe(true)
    expect(registry.get('pA')?.charmList).toEqual(['오크'])
    expect(registry.get('pB')?.charmList).toEqual([MONSTER])
  })
})
