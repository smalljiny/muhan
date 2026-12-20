import { describe, it, expect, vi } from 'vitest'
import type { CreatureInstance } from 'shared'
import { createCombatTick, type CastSpellSeam, type CombatTickDeps } from './combatTick.js'
import { createCombatRegistry } from './combatRegistry.js'
import type { PlayerCombatState } from './playerState.js'
import type { FirePlayerDeath } from './playerDeathSeam.js'
import { seqRng } from './dice.testutil.js'
import { F_SET, MMAGIC } from '../world/hexFlags.js'
import { NO_FLAGS, makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'

/**
 * createCombatTick — 플레이어 사망 seam에 죽인 몬스터(`killer`)를 넘기는 계약(스펙 §3.4, D7b).
 *
 * `ResolveContext['firePlayerDeath']`는 3인자 그대로이고, 라운드 로컬 클로저가 이번 라운드 몬스터를 4번째
 * 인자로 덧붙여 `deps.firePlayerDeath`에 넘긴다. 근접 치사(end-of-round)와 시전 치사(castSpell 안)가 모두 그
 * 클로저를 지나므로 두 경로를 각각 런타임으로 고정한다 — 타입 테스트(`playerDeathSeam.test.ts`)만으로는 클로저가
 * `killer`를 빠뜨려도 통과한다(선택 인자).
 *
 * 굴림 산술은 `combatTick.test.ts`의 같은 시나리오(근접에 죽어가는 target의 last 반격, 시전 치사)를 따른다.
 */

/** fighter, 힘 10(보너스 0), 무기 1d6 — `combatTick.test.ts` 픽스처와 같은 산술. */
function makePlayer(overrides: Partial<PlayerCombatState> = {}): PlayerCombatState {
  return {
    characterId: 'p1',
    hpCurrent: 50,
    mpCurrent: 0,
    level: 10,
    class: 4,
    effectiveStrength: 10,
    effectiveIntelligence: 10,
    piety: 0,
    armor: 70,
    thaco: 10,
    dexterity: 12,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    flags: NO_FLAGS,
    alignment: 1,
    weapon: { ndice: 1, sdice: 6, pdice: 0, adjustment: 0, proficiency: 0 },
    nextAttackAt: 0,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
    ...overrides,
  }
}

/** `combatTick.test.ts`의 몬스터 픽스처와 같은 전투 수치(thaco 10, 1d6, 민첩 12, hp 100). */
function makeMonster(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeCreature('m1', '고블린', {
    hpmax: 100,
    hpcur: 100,
    dexterity: 12,
    thaco: 10,
    ndice: 1,
    sdice: 6,
    ...overrides,
  })
}

function makeDeps(values: readonly number[], castSpell?: CastSpellSeam) {
  const registry = createCombatRegistry()
  const firePlayerDeath = vi.fn<FirePlayerDeath>()
  const deps: CombatTickDeps = {
    rng: seqRng(values),
    registry,
    ledgers: { for: () => new Map<string, number>() },
    fireCreatureDeath: () => {},
    firePlayerDeath,
    now: () => 1000,
    ...(castSpell !== undefined ? { castSpell } : {}),
  }
  return { deps, registry, firePlayerDeath }
}

/** 표적을 HP<1로 만들고 3인자 ctx seam으로 사망을 실행하는 시전 스텁(offensiveSpell 치사 경로 모사). */
const lethalCast: CastSpellSeam = (_caster, target, ctx) => {
  target.hpCurrent -= 30
  ctx.firePlayerDeath(target, ctx.room, ctx.now)
  return 'cast'
}

describe('createCombatTick — 플레이어 사망 seam의 killer 전달(D7b)', () => {
  it('근접 치사(end-of-round): 4번째 인자가 이번 라운드 몬스터와 같은 참조다', () => {
    const player = makePlayer({ hpCurrent: 3 })
    const creature = makeMonster({ enemies: ['p1'] })
    // 같은 방의 다른 몬스터 — killer가 "방의 아무 몬스터"가 아니라 행동한 몬스터임을 가른다.
    const bystander = makeMonster({ instanceId: 'm2', enemies: ['p1'] })
    const room = makeRoom({
      roomId: 50,
      creatures: [bystander, creature],
      occupants: new Set(['p1']),
    })
    // 근접 [15,5]: p1 3-5 → 사망 대기. p1 last 반격 [20,5,50,50,2]: 몬스터 생존 → 라운드 끝 사망 1회.
    const { deps, registry, firePlayerDeath } = makeDeps([15, 5, 20, 5, 50, 50, 2])
    registry.register(player)

    createCombatTick(deps)(creature, room)

    expect(firePlayerDeath).toHaveBeenCalledTimes(1)
    const [dead, deathRoom, deathNow, killer] = firePlayerDeath.mock.calls[0]!
    expect(dead).toBe(player)
    expect(deathRoom).toBe(room)
    expect(deathNow).toBe(1000)
    expect(killer).toBe(creature)
  })

  it('시전 치사(castSpell seam): 3인자 ctx seam으로 불러도 4번째 인자가 시전한 몬스터다', () => {
    const p1 = makePlayer({ characterId: 'p1', hpCurrent: 20 })
    const creature = makeMonster({ enemies: ['p1'], flags: F_SET(NO_FLAGS, MMAGIC) })
    const room = makeRoom({ roomId: 50, creatures: [creature], occupants: new Set(['p1']) })
    // 굴림 예산 = MMAGIC 시전 확률 굴림 1개. 시전 치사(D7)로 근접·반격이 없다.
    const { deps, registry, firePlayerDeath } = makeDeps([10], lethalCast)
    registry.register(p1)

    createCombatTick(deps)(creature, room)

    expect(firePlayerDeath).toHaveBeenCalledTimes(1)
    const [dead, , , killer] = firePlayerDeath.mock.calls[0]!
    expect(dead).toBe(p1)
    expect(killer).toBe(creature)
  })
})
