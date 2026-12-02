import { describe, it, expect, vi } from 'vitest'
import { createCombatTick, type AggroReport, type CastSpellSeam } from './combatTick.js'
import { MAGGRE, MMAGIC, PINVIS } from '../world/hexFlags.js'
import {
  collectReports,
  flagsWith,
  makeCreature,
  makeDeps,
  makePlayer,
  makeRoom,
} from './combatTick.testutil.js'

/**
 * createCombatTick 선공 분기(#195) — 방에 있는 적이 없는 공격형 몬스터가 표적을 골라 적대만 등록한다.
 * combatTick.test.ts가 800줄 상한을 넘어 떼어 냈다(combatTick.killer.test.ts 선례). 픽스처는 testutil 공용.
 */

/** 선공 보고 수집기 — onAggro로 넘어온 보고서를 순서대로 쌓는다. */
function collectAggro(): {
  readonly aggros: AggroReport[]
  readonly onAggro: (report: AggroReport) => void
} {
  const aggros: AggroReport[] = []
  return { aggros, onAggro: (report) => aggros.push(report) }
}

describe('createCombatTick — 선공 분기(#195)', () => {
  // 몬스터 기본 민첩 12, 플레이어 기본 민첩 12 → 민첩 우위 없음이라 회피 굴림이 없다.
  // MAGGRE 가중치 = max(1, 25 − piety) — piety 0이면 25.
  const AGGRO_FLAGS = flagsWith(MAGGRE)

  it('(G1) 적 없는 공격형 몬스터는 표적에게 적대만 걸고 같은 tick에는 공격하지 않는다', () => {
    const player = makePlayer({ characterId: 'p1', hpCurrent: 50, nextAttackAt: 0 })
    const creature = makeCreature({ hpcur: 100, enemies: [], flags: AGGRO_FLAGS })
    const room = makeRoom(['p1'])
    const { aggros, onAggro } = collectAggro()
    const { reports, onRoundResolved } = collectReports()
    const forSpy = vi.fn(() => new Map<string, number>())
    // 선공 tick: pick=1. 다음 tick: 근접 [15,5] + 반격 [20,5,50,50,2](근접+반격 케이스와 같은 굴림).
    const { deps, registry } = makeDeps([1, 15, 5, 20, 5, 50, 50, 2], {
      now: 1000,
      ledgers: { for: forSpy },
      onAggro,
      onRoundResolved,
    })
    registry.register(player)
    const tick = createCombatTick(deps)

    tick(creature, room)

    expect(player.hpCurrent).toBe(50)
    expect(creature.enemies).toEqual(['p1'])
    expect(aggros).toHaveLength(1)
    expect(aggros[0]!.targetId).toBe('p1')
    expect(aggros[0]!.creature).toBe(creature)
    expect(aggros[0]!.room).toBe(room)
    expect(reports).toHaveLength(0)
    expect(deps.rng).toHaveBeenCalledTimes(1)
    expect(forSpy).toHaveBeenCalledTimes(0)

    // 다음 tick — 등록된 적과 기존 근접 라운드가 진행된다.
    tick(creature, room)

    expect(player.hpCurrent).toBe(45)
    expect(reports).toHaveLength(1)
    expect(reports[0]!.targetId).toBe('p1')
    expect(aggros).toHaveLength(1)
  })

  it('(G1 시전) MAGGRE+MMAGIC 몬스터도 선공 tick에는 castSpell을 부르지 않는다', () => {
    const player = makePlayer({ characterId: 'p1' })
    const creature = makeCreature({ enemies: [], flags: flagsWith(MAGGRE, MMAGIC) })
    const room = makeRoom(['p1'])
    const castSpell = vi.fn<CastSpellSeam>(() => 'cast')
    // pick=1, 두 번째 값 1은 시전 확률 굴림(<=20)이 통과하는 값이다 — 소비되지 않아야 한다.
    const { deps, registry } = makeDeps([1, 1], { castSpell })
    registry.register(player)

    createCombatTick(deps)(creature, room)

    expect(creature.enemies).toEqual(['p1'])
    expect(castSpell).not.toHaveBeenCalled()
    expect(deps.rng).toHaveBeenCalledTimes(1)
  })

  it('(G2a) 적이 있어도 방에 있는 적이 없으면 방의 플레이어를 선공 표적으로 더한다', () => {
    const creature = makeCreature({ enemies: ['A'], flags: AGGRO_FLAGS })
    const room = makeRoom(['B'])
    const { aggros, onAggro } = collectAggro()
    const { deps, registry } = makeDeps([1], { onAggro })
    registry.register(makePlayer({ characterId: 'B' }))

    createCombatTick(deps)(creature, room)

    expect(creature.enemies).toEqual(['A', 'B'])
    expect(aggros).toHaveLength(1)
    expect(aggros[0]!.targetId).toBe('B')
  })

  it('(G2b) 방에 있는 적이 하나라도 있으면 기존 라운드를 진행하고 선공하지 않는다', () => {
    const b = makePlayer({ characterId: 'B', hpCurrent: 50, nextAttackAt: 0 })
    const c = makePlayer({ characterId: 'C', hpCurrent: 50, nextAttackAt: 0 })
    const creature = makeCreature({ hpcur: 100, enemies: ['A', 'B'], flags: AGGRO_FLAGS })
    const room = makeRoom(['B', 'C'])
    const { aggros, onAggro } = collectAggro()
    const { reports, onRoundResolved } = collectReports()
    // B와의 라운드: 근접 [15,5] + B 반격 [20,5,50,50,2]. C는 적이 아니라 반격하지 않는다.
    const { deps, registry } = makeDeps([15, 5, 20, 5, 50, 50, 2], {
      now: 1000,
      onAggro,
      onRoundResolved,
    })
    registry.register(b)
    registry.register(c)

    createCombatTick(deps)(creature, room)

    expect(reports).toHaveLength(1)
    expect(reports[0]!.targetId).toBe('B')
    expect(aggros).toHaveLength(0)
    expect(creature.enemies).toEqual(['A', 'B'])
  })

  it('(G3) 비공격형 몬스터는 적이 없어도 선공하지 않는다', () => {
    const creature = makeCreature({ enemies: [], flags: '' })
    const room = makeRoom(['p1'])
    const { aggros, onAggro } = collectAggro()
    const { deps, registry } = makeDeps([], { onAggro })
    registry.register(makePlayer({ characterId: 'p1' }))

    createCombatTick(deps)(creature, room)

    expect(creature.enemies).toEqual([])
    expect(aggros).toHaveLength(0)
    expect(deps.rng).not.toHaveBeenCalled()
  })

  it('(G4 회피) 민첩 우위 표적이 회피하면 적대 등록도 통지도 없다', () => {
    const creature = makeCreature({ enemies: [], dexterity: 12, flags: AGGRO_FLAGS })
    const room = makeRoom(['p1'])
    const { aggros, onAggro } = collectAggro()
    // pick=1, 회피 굴림 1(<4 → 회피).
    const { deps, registry } = makeDeps([1, 1], { onAggro })
    registry.register(makePlayer({ characterId: 'p1', dexterity: 13 }))

    createCombatTick(deps)(creature, room)

    expect(creature.enemies).toEqual([])
    expect(aggros).toHaveLength(0)
  })

  it('(G4 회피) 표적 선택 굴림(1,25) 뒤 민첩 회피 굴림(1,10)을 순서대로 1회씩 굴린다', () => {
    const creature = makeCreature({ enemies: [], dexterity: 12, flags: AGGRO_FLAGS })
    const room = makeRoom(['p1'])
    const { deps, registry } = makeDeps([1, 1])
    registry.register(makePlayer({ characterId: 'p1', dexterity: 13, piety: 0 }))

    createCombatTick(deps)(creature, room)

    expect(vi.mocked(deps.rng).mock.calls).toEqual([
      [1, 25],
      [1, 10],
    ])
  })

  it.each([
    ['방 점유자 없음', makeRoom([])],
    ['점유자는 있으나 레지스트리 미등록', makeRoom(['ghost'])],
  ])('(G4 후보 0명 — %s) 적대 등록도 통지도 없다', (_label, room) => {
    const creature = makeCreature({ enemies: [], flags: AGGRO_FLAGS })
    const { aggros, onAggro } = collectAggro()
    const { deps } = makeDeps([], { onAggro })

    createCombatTick(deps)(creature, room)

    expect(creature.enemies).toEqual([])
    expect(aggros).toHaveLength(0)
  })

  it('(§3.3) 두 번째 후보가 뽑히면 같은 id가 enemies와 onAggro.targetId에 쓰인다', () => {
    const creature = makeCreature({ enemies: [], flags: AGGRO_FLAGS })
    const room = makeRoom(['p1', 'p2'])
    const { aggros, onAggro } = collectAggro()
    // 가중치 25 + 25 = 50. pick=26 → 누적 25(p1) < 26 ≤ 50(p2).
    // 레지스트리 등록은 p2를 먼저 해, 후보가 레지스트리가 아닌 occupants 순서를 따름을 고정한다(D5).
    const { deps, registry } = makeDeps([26], { onAggro })
    registry.register(makePlayer({ characterId: 'p2', piety: 0 }))
    registry.register(makePlayer({ characterId: 'p1', piety: 0 }))

    createCombatTick(deps)(creature, room)

    expect(creature.enemies).toEqual(['p2'])
    expect(aggros).toHaveLength(1)
    expect(aggros[0]!.targetId).toBe('p2')
  })

  it('(투명 만료) currentFlags가 주입되면 스냅샷의 만료된 PINVIS 대신 tick 시각 flags로 후보를 거른다', () => {
    const creature = makeCreature({ enemies: [], flags: AGGRO_FLAGS })
    const room = makeRoom(['p1'])
    const { aggros, onAggro } = collectAggro()
    const currentFlags = vi.fn((_id: string) => '')
    const { deps, registry } = makeDeps([1], { onAggro, currentFlags })
    registry.register(makePlayer({ characterId: 'p1', flags: flagsWith(PINVIS) }))

    createCombatTick(deps)(creature, room)

    expect(currentFlags).toHaveBeenCalledWith('p1')
    expect(creature.enemies).toEqual(['p1'])
    expect(aggros).toHaveLength(1)
  })

  it('(투명 활성) currentFlags가 PINVIS를 돌려주면 스냅샷에 없어도 후보에서 빠지고 굴림도 없다', () => {
    const creature = makeCreature({ enemies: [], flags: AGGRO_FLAGS })
    const room = makeRoom(['p1'])
    const { aggros, onAggro } = collectAggro()
    const { deps, registry } = makeDeps([], { onAggro, currentFlags: () => flagsWith(PINVIS) })
    registry.register(makePlayer({ characterId: 'p1', flags: '' }))

    createCombatTick(deps)(creature, room)

    expect(creature.enemies).toEqual([])
    expect(aggros).toHaveLength(0)
    expect(deps.rng).not.toHaveBeenCalled()
  })

  it('onAggro 미주입이어도 적대 등록은 같다', () => {
    const creature = makeCreature({ enemies: [], flags: AGGRO_FLAGS })
    const room = makeRoom(['p1'])
    const { deps, registry } = makeDeps([1])
    registry.register(makePlayer({ characterId: 'p1' }))

    createCombatTick(deps)(creature, room)

    expect(creature.enemies).toEqual(['p1'])
  })

  it('(D11) 사망 취소 상태(hpCurrent 0) 플레이어도 선공 후보가 된다', () => {
    const creature = makeCreature({ enemies: [], flags: AGGRO_FLAGS })
    const room = makeRoom(['p1'])
    const { aggros, onAggro } = collectAggro()
    const { deps, registry } = makeDeps([1], { onAggro })
    registry.register(makePlayer({ characterId: 'p1', hpCurrent: 0 }))

    createCombatTick(deps)(creature, room)

    expect(creature.enemies).toEqual(['p1'])
    expect(aggros).toHaveLength(1)
  })

  it('(stale-dead) 이미 사망(hpcur 0)한 공격형 몬스터는 선공하지 않는다', () => {
    const creature = makeCreature({ hpcur: 0, enemies: [], flags: AGGRO_FLAGS })
    const room = makeRoom(['p1'])
    const { aggros, onAggro } = collectAggro()
    const { deps, registry } = makeDeps([], { onAggro })
    registry.register(makePlayer({ characterId: 'p1' }))

    createCombatTick(deps)(creature, room)

    expect(creature.enemies).toEqual([])
    expect(aggros).toHaveLength(0)
    expect(deps.rng).not.toHaveBeenCalled()
  })
})
