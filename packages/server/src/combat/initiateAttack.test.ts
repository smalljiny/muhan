import { describe, it, expect } from 'vitest'
import type { CreatureInstance, RoomNode } from 'shared'
import { initiateAttack, type InitiateContext } from './initiateAttack.js'
import { toCombatant } from './combatant.js'
import type { PlayerCombatState } from './playerState.js'
import type { DamageLedger } from './enmity.js'
import { seqRng } from './dice.testutil.js'
import { F_SET, MUNKIL, MMGONL, MENONL, PCHAOS, PFAMIL } from '../world/hexFlags.js'
import { setFlag } from '../world/door.js'
import { RNOKIL, RSUVIV } from '../world/moveGates.js'
import { PVP_COOLDOWN_INCREMENT } from './constants.js'

/**
 * initiateAttack — 플레이어 오프너의 오라클 충실 이식 검증(command5.c attack_crt 진입부 :146-209).
 *
 * 오프너 = 개시 게이트(Story 6) → resolveAttack 1회(Story 5/8) → 적대 등록(Story 7)의 순수 합성.
 * 게이트 실패 시 resolveAttack가 호출되지 않음을 seqRng([])로 pin한다(굴림 시도 시 즉시 throw).
 */

// resolveAttack.test.ts 하네스 재사용(로컬 헬퍼).
function makePlayer(overrides: Partial<PlayerCombatState> = {}): PlayerCombatState {
  return {
    characterId: 'char-1',
    hpCurrent: 50,
    mpCurrent: 0,
    level: 10,
    class: 4,
    effectiveStrength: 10,
    effectiveIntelligence: 10,
    piety: 0,
    armor: 0,
    thaco: 10,
    dexterity: 12,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    flags: '',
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

function makeCreature(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return {
    instanceId: 'crt-1',
    templateId: null,
    name: '고블린',
    level: 3,
    hpmax: 30,
    hpcur: 30,
    mpmax: 0,
    mpcur: 0,
    dexterity: 12,
    gold: 0,
    special: 0,
    armor: 0,
    thaco: 10,
    ndice: 1,
    sdice: 6,
    pdice: 0,
    realm: [0, 0, 0, 0],
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 0,
    piety: 0,
    flags: '',
    enemies: [],
    inventory: [],
    ...overrides,
  }
}

function makeRoom(over: Partial<RoomNode> = {}): RoomNode {
  return {
    roomId: 50,
    name: '방',
    shortDesc: '',
    longDesc: '',
    exits: [],
    items: [],
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    occupants: new Set<string>(),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
    ...over,
  }
}

type DeathCall = readonly [unknown, RoomNode, number]

interface CtxHarness {
  readonly ctx: InitiateContext
  readonly ledger: DamageLedger
  readonly creatureDeaths: DeathCall[]
  readonly playerDeaths: DeathCall[]
}

function makeCtx(
  values: readonly number[],
  room: RoomNode = makeRoom(),
  checkWarResult = true,
  now = 1000,
): CtxHarness {
  const ledger: DamageLedger = new Map<string, number>()
  const creatureDeaths: DeathCall[] = []
  const playerDeaths: DeathCall[] = []
  const ctx: InitiateContext = {
    rng: seqRng(values),
    room,
    now,
    fireCreatureDeath: (dead, r, n) => {
      creatureDeaths.push([dead, r, n])
    },
    firePlayerDeath: (dead, r, n) => {
      playerDeaths.push([dead, r, n])
    },
    ledger,
    checkWarResult,
  }
  return { ctx, ledger, creatureDeaths, playerDeaths }
}

// 방 flags를 number[] + setFlag(door.ts)로 구성한다.
function roomWith(...bits: number[]): RoomNode {
  const flags: number[] = [0, 0, 0, 0, 0, 0, 0, 0]
  for (const bit of bits) setFlag(flags, bit)
  return makeRoom({ flags })
}

describe('initiateAttack — 게이트 거부(개시 차단)', () => {
  it('무적 게이트 거부: MUNKIL 몬스터면 resolveAttack 미호출 + 부수효과 불변', () => {
    const attacker = toCombatant(makePlayer())
    const defender = makeCreature({ flags: F_SET('', MUNKIL) })
    // seqRng([]) — resolveAttack가 굴림을 시도하면 즉시 throw.
    const { ctx, ledger, creatureDeaths } = makeCtx([])

    const result = initiateAttack(attacker, toCombatant(defender), ctx)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(typeof result.reason).toBe('string')
    expect(defender.hpcur).toBe(30) // 피해 미적용
    expect(defender.enemies).toEqual([]) // 적대 미등록
    expect(ledger.size).toBe(0)
    expect(creatureDeaths).toHaveLength(0)
  })

  it('PvP 게이트 거부: RNOKIL 방이면 resolveAttack 미호출', () => {
    const attacker = toCombatant(makePlayer({ flags: F_SET('', PCHAOS), level: 1 }))
    const defenderState = makePlayer({ characterId: 'char-2', flags: F_SET('', PCHAOS) })
    const room = roomWith(RNOKIL)
    const { ctx } = makeCtx([], room)

    const result = initiateAttack(attacker, toCombatant(defenderState), ctx)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(typeof result.reason).toBe('string')
    expect(defenderState.hpCurrent).toBe(50) // 피해 미적용
  })
})

describe('initiateAttack — 게이트 통과(개시 성공)', () => {
  it('몬스터 defender 통과: resolveAttack 1회 + 적대 등록 + cooldownIncrement 0', () => {
    const attacker = toCombatant(makePlayer())
    const defender = makeCreature({ hpcur: 30 })
    // seq: hit=20, mdice=5, crit=50(p=0 미크리), fumble=50, durability=2
    const { ctx, ledger } = makeCtx([20, 5, 50, 50, 2])

    const result = initiateAttack(attacker, toCombatant(defender), ctx)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.outcome.hit).toBe(true)
    expect(result.outcome.damage).toBe(5)
    expect(result.cooldownIncrement).toBe(0)
    expect(defender.hpcur).toBe(25) // in-place 차감
    expect(defender.enemies).toContain('char-1') // 적대 등록
    expect(ledger.get('char-1')).toBe(5)
  })

  it('PvP defender 통과: resolveAttack 1회 + cooldownIncrement 3 + 적대 등록 생략', () => {
    const attacker = toCombatant(makePlayer({ flags: F_SET('', PCHAOS), level: 1 }))
    const defenderState = makePlayer({
      characterId: 'char-2',
      hpCurrent: 50,
      flags: F_SET('', PCHAOS),
    })
    // 양측 PCHAOS·평범한 방 → PvP 게이트 통과. seq: hit=20, mdice=5, crit=50, fumble=50, durability=2
    const { ctx, ledger } = makeCtx([20, 5, 50, 50, 2])

    const result = initiateAttack(attacker, toCombatant(defenderState), ctx)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.outcome.hit).toBe(true)
    expect(result.cooldownIncrement).toBe(PVP_COOLDOWN_INCREMENT)
    expect(defenderState.hpCurrent).toBe(45) // in-place 차감
    // 플레이어 defender엔 enemies[] 모델이 없어 적대 등록 생략 — ledger 미누적(defender=player).
    expect(ledger.size).toBe(0)
  })

  it('PvP defender 통과: RSUVIV 대련장에서도 개시된다', () => {
    const attacker = toCombatant(makePlayer({ flags: '', level: 1 }))
    const defenderState = makePlayer({ characterId: 'char-2', hpCurrent: 50, flags: '' })
    const room = roomWith(RSUVIV)
    const { ctx } = makeCtx([20, 5, 50, 50, 2], room)

    const result = initiateAttack(attacker, toCombatant(defenderState), ctx)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.cooldownIncrement).toBe(PVP_COOLDOWN_INCREMENT)
  })

  it('중복 등록 없음: 이미 적인 attacker면 enemies에 중복 추가 안 함', () => {
    const attacker = toCombatant(makePlayer())
    const defender = makeCreature({ hpcur: 30, enemies: ['char-1'] })
    const { ctx } = makeCtx([20, 5, 50, 50, 2])

    const result = initiateAttack(attacker, toCombatant(defender), ctx)

    expect(result.ok).toBe(true)
    expect(defender.enemies).toEqual(['char-1']) // 중복 없음
  })

  it('checkWarResult 미주입 시 기본 true(전쟁 쌍 아님)라 양쪽 패거리원에게도 선악 검사가 적용된다', () => {
    // 양측 PFAMIL·비 PCHAOS — 기본값이 false("서로 전쟁 중")였다면 선악 검사를 건너뛰어 통과했다.
    const attacker = toCombatant(makePlayer({ flags: F_SET('', PFAMIL), level: 1 }))
    const defenderState = makePlayer({ characterId: 'char-2', flags: F_SET('', PFAMIL) })
    const ledger: DamageLedger = new Map<string, number>()
    const ctx: InitiateContext = {
      rng: seqRng([]), // 굴림 시도 시 throw — 게이트가 resolveAttack 전에 끊어야 한다.
      room: makeRoom(),
      now: 1000,
      fireCreatureDeath: () => {},
      firePlayerDeath: () => {},
      ledger,
    }

    const result = initiateAttack(attacker, toCombatant(defenderState), ctx)

    expect(result).toEqual({ ok: false, reason: '당신은 선하다는걸 아세요.' })
    expect(defenderState.hpCurrent).toBe(50)
  })

  it('양쪽 패거리원 + checkWarResult=false(서로 전쟁 중)를 명시하면 선악 검사를 생략하고 개시한다', () => {
    const attacker = toCombatant(makePlayer({ flags: F_SET('', PFAMIL), level: 1 }))
    const defenderState = makePlayer({ characterId: 'char-2', flags: F_SET('', PFAMIL) })
    const { ctx } = makeCtx([20, 5, 50, 50, 2], makeRoom(), false)

    const result = initiateAttack(attacker, toCombatant(defenderState), ctx)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.cooldownIncrement).toBe(3)
  })
})

describe('initiateAttack — 사람 대상 게이트·쿨다운·적대 (pvp-gate-opening S1)', () => {
  it('선악 게이트 거부: resolveAttack 미호출 — 대상 HP 불변·rng 미소비·사망 미실행', () => {
    const attacker = toCombatant(makePlayer({ flags: F_SET('', PCHAOS), level: 1 }))
    const defenderState = makePlayer({ characterId: 'char-2', flags: '' })
    // seqRng([]) — resolveAttack가 굴림을 시도하면 즉시 throw.
    const { ctx, ledger, playerDeaths } = makeCtx([])

    const result = initiateAttack(attacker, toCombatant(defenderState), ctx)

    expect(result).toEqual({ ok: false, reason: '그 사용자는 선해서 공격할 수 없습니다.' })
    expect(defenderState.hpCurrent).toBe(50)
    expect(ledger.size).toBe(0)
    expect(playerDeaths).toHaveLength(0)
  })

  it('통과 후 사망: cooldownIncrement 3 + firePlayerDeath 1회 + 적대 미등록', () => {
    const attackerState = makePlayer({ flags: F_SET('', PCHAOS), level: 1 })
    const defenderState = makePlayer({
      characterId: 'char-2',
      hpCurrent: 1,
      flags: F_SET('', PCHAOS),
    })
    const { ctx, ledger, creatureDeaths, playerDeaths } = makeCtx([20, 5, 50, 50, 2])

    const result = initiateAttack(toCombatant(attackerState), toCombatant(defenderState), ctx)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.cooldownIncrement).toBe(3)
    expect(result.outcome.died).toBe(true)
    expect(playerDeaths).toHaveLength(1)
    expect(playerDeaths[0]?.[0]).toBe(defenderState)
    expect(creatureDeaths).toHaveLength(0)
    // 적대 미등록 — 원본 add_enm_crt는 MONSTER 분기에만 있다. 방 몬스터·ledger 모두 그대로다.
    expect(ledger.size).toBe(0)
    expect(ctx.room.creatures).toEqual([])
  })
})

/**
 * Story 10(T10.1 ripple) — resolveAttack가 fire-free가 되면서 initiateAttack이 death 실행 책임을 진다.
 * 오프너가 몬스터를 죽이면 initiateAttack이 스스로 `if(outcome.died) fireDeath`를 호출해야 하며,
 * 안 그러면 오프너 킬이 loot/exp/death를 silently 드롭한다. 단타 semantics는 관측상 즉시 실행으로 동일하다.
 */
describe('initiateAttack — 오프너 킬 death 실행 (T10.1 ripple)', () => {
  it('오프너가 몬스터를 죽이면 fireCreatureDeath 정확히 1회 + died=true', () => {
    const attacker = toCombatant(makePlayer())
    const defender = makeCreature({ hpcur: 3 })
    const room = makeRoom({ creatures: [] })
    // seq: hit=20, mdice=5(>=3 사망), crit=50, fumble=50, durability=2
    const { ctx, creatureDeaths, playerDeaths } = makeCtx([20, 5, 50, 50, 2], room, false, 2000)

    const result = initiateAttack(attacker, toCombatant(defender), ctx)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.outcome.died).toBe(true)
    expect(defender.hpcur).toBe(-2)
    expect(defender.enemies).toContain('char-1') // 적대 등록(실행 전)
    expect(creatureDeaths).toHaveLength(1) // initiateAttack이 실행
    expect(creatureDeaths[0]?.[0]).toBe(defender)
    expect(creatureDeaths[0]?.[2]).toBe(2000)
    expect(playerDeaths).toHaveLength(0)
  })

  it('PvP 오프너가 대상 플레이어를 죽이면 firePlayerDeath 정확히 1회 + died=true', () => {
    const attacker = toCombatant(makePlayer({ flags: F_SET('', PCHAOS), level: 1 }))
    const defenderState = makePlayer({
      characterId: 'char-2',
      hpCurrent: 1,
      flags: F_SET('', PCHAOS),
    })
    // 양측 PCHAOS·평범한 방 → PvP 게이트 통과. seq: hit=20, mdice=5(1-5=-4 사망), crit=50, fumble=50, dura=2
    const { ctx, creatureDeaths, playerDeaths } = makeCtx(
      [20, 5, 50, 50, 2],
      makeRoom(),
      false,
      4000,
    )

    const result = initiateAttack(attacker, toCombatant(defenderState), ctx)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.outcome.died).toBe(true)
    expect(defenderState.hpCurrent).toBe(-4)
    expect(playerDeaths).toHaveLength(1) // initiateAttack이 실행(PvP 경로도 fire-free ripple)
    expect(playerDeaths[0]?.[0]).toBe(defenderState)
    expect(creatureDeaths).toHaveLength(0)
  })
})

/** 오프너 처치 시 처치자 매혹 목록 정리 — 원본 creature.c die()의 del_charm_crt. */
describe('initiateAttack — 오프너 처치 시 처치자 매혹 목록 정리', () => {
  it('오프너가 몬스터를 죽이면 공격자 목록에서 그 이름 하나를 지운다', () => {
    const state = makePlayer({ charmList: ['고블린', '오크'] })
    const defender = makeCreature({ hpcur: 3 })
    // seq: hit=20, mdice=5(>=3 사망), crit=50, fumble=50, durability=2
    const { ctx, creatureDeaths } = makeCtx([20, 5, 50, 50, 2])

    const result = initiateAttack(toCombatant(state), toCombatant(defender), ctx)

    expect(result.ok && result.outcome.died).toBe(true)
    expect(creatureDeaths).toHaveLength(1)
    expect(state.charmList).toEqual(['오크'])
  })

  it('명중했지만 죽이지 못하면 목록을 그대로 둔다', () => {
    const state = makePlayer({ charmList: ['고블린'] })
    const defender = makeCreature({ hpcur: 30 })
    const { ctx, creatureDeaths } = makeCtx([20, 5, 50, 50, 2])

    const result = initiateAttack(toCombatant(state), toCombatant(defender), ctx)

    expect(result.ok && result.outcome.hit && !result.outcome.died).toBe(true)
    expect(creatureDeaths).toHaveLength(0)
    expect(state.charmList).toEqual(['고블린'])
  })
})

/**
 * Story 10(T10.3) — 무적 게이트 분해. 오라클 command5.c는 add_enm_crt(:153, 적대 등록)를 MUNKIL 거부(:148)
 * 뒤·MMGONL(:160)·MENONL(:167) 거부 앞에 두어, MMGONL/MENONL 몬스터를 물리 공격하면 타격은 거부돼도
 * aggro는 등록돼 몬스터가 이후 틱에 반격한다. 게이트를 2단계로 분해한다:
 *   - MUNKIL = pre-registerEnemy 거부(aggro 미등록).
 *   - MMGONL·MENONL = post-registerEnemy 거부(aggro 등록·물리 공격만 실패).
 */
describe('initiateAttack — 무적 게이트 분해 (T10.3)', () => {
  it('MMGONL 몬스터: 물리 공격 실패하나 registerEnemy로 aggro는 등록된다', () => {
    const attacker = toCombatant(makePlayer())
    const defender = makeCreature({ flags: F_SET('', MMGONL) })
    // seqRng([]) — resolveAttack가 굴림을 시도하면 throw(post-gate가 공격 전 차단해야 통과).
    const { ctx, ledger, creatureDeaths } = makeCtx([])

    const result = initiateAttack(attacker, toCombatant(defender), ctx)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(typeof result.reason).toBe('string')
    expect(defender.hpcur).toBe(30) // 물리 공격 실패 — 피해 없음
    expect(defender.enemies).toContain('char-1') // aggro 등록됨(post-거부라 등록 후 차단)
    expect(ledger.size).toBe(0)
    expect(creatureDeaths).toHaveLength(0)
  })

  it('MENONL 몬스터 + 비마법무기(class<CARETAKER): 공격 실패하나 aggro 등록', () => {
    // class=4(<CARETAKER=10), weapon adjustment=0(비마법) → MENONL 관통 불가.
    const attacker = toCombatant(
      makePlayer({
        class: 4,
        weapon: { ndice: 1, sdice: 6, pdice: 0, adjustment: 0, proficiency: 0 },
      }),
    )
    const defender = makeCreature({ flags: F_SET('', MENONL) })
    const { ctx } = makeCtx([])

    const result = initiateAttack(attacker, toCombatant(defender), ctx)

    expect(result.ok).toBe(false)
    expect(defender.hpcur).toBe(30) // 공격 실패
    expect(defender.enemies).toContain('char-1') // aggro 등록
  })

  it('MUNKIL 몬스터: pre-거부라 registerEnemy도 하지 않는다 (aggro 미등록)', () => {
    const attacker = toCombatant(makePlayer())
    const defender = makeCreature({ flags: F_SET('', MUNKIL) })
    const { ctx } = makeCtx([])

    const result = initiateAttack(attacker, toCombatant(defender), ctx)

    expect(result.ok).toBe(false)
    expect(defender.enemies).toEqual([]) // pre-거부 — aggro 미등록
  })
})
