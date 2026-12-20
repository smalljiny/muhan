import { describe, it, expect } from 'vitest'
import type { CreatureInstance, RoomNode } from 'shared'
import { crtSpell, selectSpell, isSelfTargetSpell } from './crtSpell.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { ResolveContext } from '../combat/resolveAttack.js'
import type { CombatRng } from '../combat/dice.js'
import { F_SET, MMAGIC } from '../world/hexFlags.js'
import {
  ASSASSIN,
  BARBARIAN,
  CLERIC,
  FIGHTER,
  INVINCIBLE,
  MAGE,
  PALADIN,
  RANGER,
  THIEF,
} from '../combat/constants.js'
import { createCombatTick } from '../combat/combatTick.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { seqRng, spyRng } from '../combat/dice.testutil.js'

/**
 * crtSpell — MMAGIC 몬스터의 시전 seam(update.c:654-701 crt_spell). CastSpellSeam 시그니처
 * `(caster, target, ctx) => 'cast'|'none'`를 직접 만족한다: 'cast'=근접 대체, 'none'=근접 진행.
 *
 * 오라클 대응(byte 확인, update.c:654-701 · magic1.c:820-841 offensive_spell CAST 게이트):
 *   - spells 16바이트를 비트 순서로 훑어 아는 주문 최대 10개 수집 → 한 번만 pick(재추첨 없음).
 *   - 빈 경우 spl=SHURTS(1)이나 몬스터가 SHURTS를 모르므로 knowledge 게이트가 항상 막는다 → 'none'.
 *   - offensive는 mana→knowledge 게이트 → 공통 코어(마나 소비→spell_fail→주사위→tier5 도술사 검사) →
 *     명중이면 'cast'(spell_fail 실패·도술사 차단이면 'none', #221).
 *   - self 치유 3종은 주문별 게이트(SVIGOR·SFHEAL healer-class, SMENDW 3클래스 spell_fail) 통과 시 회복 → 'cast'.
 *   - 그 외 비-offensive는 #106 보류 → 'none'(근접 진행).
 */

// 주문번호 상수(mtype.h) — 테스트가 비트 위치·분기를 이름으로 참조한다.
const SVIGOR = 0
const SHURTS = 1
const SBLESS = 4
const SFIREB = 6
const SICEBL = 14
const SMENDW = 18
const SFHEAL = 19
const STHUND = 38

const ZERO_SPELLS = '0'.repeat(32)
/** 몬스터 M-flags(8바이트=16 hex chars) 빈 값 — MMAGIC 세팅 기준. */
const ZERO_FLAGS_HEX = '0000000000000000'

/** 지정 spellNo 비트만 세팅한 spells hex(16바이트=32 hex chars). */
function spellsWith(...bits: readonly number[]): string {
  return bits.reduce((hex, bit) => F_SET(hex, bit), ZERO_SPELLS)
}

/** 어떤 굴림에도 throw하는 rng — "rng 미소비"를 강제 검증한다. */
const throwingRng: CombatRng = (min, max) => {
  throw new Error(`rng는 호출되면 안 됨: (${min}, ${max})`)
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

function makeCtx(rng: CombatRng, over: Partial<ResolveContext> = {}): ResolveContext {
  return {
    rng,
    room: makeRoom(),
    now: 1000,
    fireCreatureDeath: () => {},
    firePlayerDeath: () => {},
    ledger: new Map<string, number>(),
    ...over,
  }
}

function makePlayer(over: Partial<PlayerCombatState> = {}): PlayerCombatState {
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
    flags: '',
    alignment: 1,
    weapon: { ndice: 1, sdice: 6, pdice: 0, adjustment: 0, proficiency: 0 },
    nextAttackAt: 0,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
    ...over,
  }
}

function makeCreature(over: Partial<CreatureInstance> = {}): CreatureInstance {
  return {
    instanceId: 'm1',
    templateId: null,
    name: '고블린',
    level: 3,
    hpmax: 100,
    hpcur: 100,
    mpmax: 30,
    mpcur: 30,
    dexterity: 12,
    gold: 0,
    special: 0,
    armor: 0,
    thaco: 10,
    ndice: 1,
    sdice: 6,
    pdice: 0,
    realm: [0, 0, 0, 0],
    spells: ZERO_SPELLS,
    class: 0,
    intelligence: 10,
    piety: 0,
    flags: '',
    enemies: ['p1'],
    inventory: [],
    ...over,
  }
}

describe('selectSpell — 주문 선택(update.c:663-680)', () => {
  it('빈 spells면 SHURTS(1)로 폴백하며 rng를 호출하지 않는다', () => {
    // knowctr==0 → spl=1(오라클), 랜덤 pick 없음.
    expect(selectSpell(ZERO_SPELLS, throwingRng)).toBe(SHURTS)
  })

  it('아는 주문이 하나면 rng(1,1)로 그 주문을 pick한다', () => {
    const { rng, calls } = spyRng([1])
    expect(selectSpell(spellsWith(SFIREB), rng)).toBe(SFIREB)
    expect(calls).toEqual([[1, 1]]) // 한 번만 pick(재추첨 없음)
  })

  it('여러 주문 중 rng 인덱스로 pick한다(known[i-1])', () => {
    // 세팅 비트 = [SVIGOR(0), SHURTS(1), SFIREB(6)] 비트 순서. rng(1,3)=2 → known[1]=SHURTS.
    const { rng, calls } = spyRng([2])
    expect(selectSpell(spellsWith(SVIGOR, SHURTS, SFIREB), rng)).toBe(SHURTS)
    expect(calls).toEqual([[1, 3]])
  })

  it('아는 주문이 10개를 넘으면 처음 10개로 cap한다(known[10])', () => {
    // 비트 0..11(12개) 세팅 → cap 10 → rng(1,10). 11·12번째(bit 10,11)는 후보에서 제외.
    const { rng, calls } = spyRng([10])
    const spl = selectSpell(spellsWith(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11), rng)
    expect(calls).toEqual([[1, 10]]) // 12가 아니라 10으로 cap
    expect(spl).toBe(9) // known[9] = 10번째 세팅 비트 = spellNo 9
  })
})

describe('isSelfTargetSpell — 대상 분기(update.c:681-687, cmnd.num 2 vs 3)', () => {
  it('치유 3종(SVIGOR·SMENDW·SFHEAL)은 self 대상이다', () => {
    expect(isSelfTargetSpell(SVIGOR)).toBe(true)
    expect(isSelfTargetSpell(SMENDW)).toBe(true)
    expect(isSelfTargetSpell(SFHEAL)).toBe(true)
  })

  it('나머지 주문은 공격자(target) 대상이다', () => {
    expect(isSelfTargetSpell(SHURTS)).toBe(false)
    expect(isSelfTargetSpell(SFIREB)).toBe(false)
    expect(isSelfTargetSpell(SICEBL)).toBe(false)
  })
})

describe('crtSpell — CastSpellSeam 어댑트', () => {
  it('offensive 주문을 게이트 통과 후 시전하면 target 피해 + 마나 소비 + "cast"', () => {
    // SHURTS(offensive tier1, mp=3) 보유·class0·mpcur=30 → rng(1,1)=1 pick, dmg 굴림 rng(1,8)=5.
    const creature = makeCreature({ spells: spellsWith(SHURTS), mpcur: 30, class: 0 })
    const target = makePlayer({ hpCurrent: 50 })
    const { rng, calls } = spyRng([1, 5])

    const result = crtSpell(creature, target, makeCtx(rng))

    expect(result).toBe('cast')
    expect(calls).toEqual([
      [1, 1],
      [1, 8],
    ]) // class 0은 spell_fail chance 행이 없어 굴림 미소비(D6)
    expect(target.hpCurrent).toBeLessThan(50) // 주문 피해 적용
    expect(creature.mpcur).toBe(27) // 30 - SHURTS.mp(3) 소비(게이트 통과 경로)
  })

  it('비-치유 비-offensive(SBLESS 버프) 선택 시 "none" 폴백(근접 진행, 자기 hp·마나 불변)', () => {
    // SBLESS(buff, non-offensive, non-self) → pick → 비-치유 비-offensive → 'none'. 피해·hp·마나 불변.
    const creature = makeCreature({ spells: spellsWith(SBLESS), mpcur: 30, hpcur: 50, hpmax: 100 })
    const target = makePlayer({ hpCurrent: 50 })
    const { rng } = spyRng([1])

    const result = crtSpell(creature, target, makeCtx(rng))

    expect(result).toBe('none')
    expect(target.hpCurrent).toBe(50)
    expect(creature.hpcur).toBe(50) // 자기 hp 불변(치유 아님)
    expect(creature.mpcur).toBe(30) // 비-offensive는 게이트 진입 없이 폴백 → 마나 미소비
  })

  it('빈 spells면 SHURTS 폴백이 knowledge 게이트에 막혀 "none"(오라클 magic1.c:839)', () => {
    // 빈 spells → spl=SHURTS이나 몬스터가 SHURTS 미보유 → knowledge 실패 → 'none'. 선택 rng 미소비.
    const creature = makeCreature({ spells: ZERO_SPELLS, mpcur: 30 })
    const target = makePlayer({ hpCurrent: 50 })

    const result = crtSpell(creature, target, makeCtx(throwingRng))

    expect(result).toBe('none')
    expect(target.hpCurrent).toBe(50)
    expect(creature.mpcur).toBe(30) // knowledge 실패 → 마나 미소비
  })

  it('시전 피해가 치명이면 death seam 1회 실행(cast→데미지→사망 end-to-end)', () => {
    // hp=1 플레이어에 SHURTS 시전 → 주문 피해로 사망 → firePlayerDeath 1회. crtSpell이 담당하는
    // cast→데미지→사망 체인을 직접 검증한다(#82 death seam 재사용).
    const creature = makeCreature({ spells: spellsWith(SHURTS), mpcur: 30, class: 0 })
    const target = makePlayer({ hpCurrent: 1 })
    const deaths: PlayerCombatState[] = []
    const { rng } = spyRng([1, 5])
    const ctx = makeCtx(rng, { firePlayerDeath: (dead) => deaths.push(dead) })

    const result = crtSpell(creature, target, ctx)

    expect(result).toBe('cast')
    expect(target.hpCurrent).toBeLessThan(1) // 치명 피해
    expect(deaths).toHaveLength(1) // death seam 정확히 1회
    expect(deaths[0]).toBe(target)
  })

  it('마나 부족(mpcur < osp.mp)이면 "none"(마나 게이트 차단, 마나 미소비)', () => {
    // SHURTS.mp=3인데 mpcur=2 → mana 실패 → 'none'.
    const creature = makeCreature({ spells: spellsWith(SHURTS), mpcur: 2, class: 0 })
    const target = makePlayer({ hpCurrent: 50 })
    const { rng } = spyRng([1])

    const result = crtSpell(creature, target, makeCtx(rng))

    expect(result).toBe('none')
    expect(target.hpCurrent).toBe(50)
    expect(creature.mpcur).toBe(2)
  })
})

describe('crtSpell — tier5 도술사 검사 순서(#221, magic1.c:1086-1115)', () => {
  /** tier5(4d5) 피해 주사위 4회 — 오라클 순서상 도술사 검사 前에 소비된다. */
  const TIER5_DICE: [number, number][] = [
    [1, 5],
    [1, 5],
    [1, 5],
    [1, 5],
  ]

  it('FIGHTER 몬스터 tier5는 마나 차감 → spell_fail 1회 → 주사위 뒤 차단되어 "none"', () => {
    // FIGHTER L3 int10: chance 15 → rng(1,100)=1 성공. 주사위 4d5를 굴린 뒤 도술사 검사에서 차단.
    const creature = makeCreature({ spells: spellsWith(SICEBL), mpcur: 30, class: FIGHTER })
    const target = makePlayer({ hpCurrent: 50 })
    const { rng, calls } = spyRng([1, 1, 5, 5, 5, 5])

    const result = crtSpell(creature, target, makeCtx(rng))

    expect(result).toBe('none')
    expect(calls).toEqual([[1, 1], [1, 100], ...TIER5_DICE])
    expect(target.hpCurrent).toBe(50)
    expect(creature.mpcur).toBe(5) // 30 - SICEBL.mp(25) — 차단돼도 마나 소비 유지
  })

  it('class 0 몬스터 tier5는 spell_fail 굴림 없이 마나 차감·주사위 뒤 차단되어 "none"', () => {
    // 구리 용류(class0)가 SICEBL(14, tier5)를 알면 마나를 쓰고 주사위까지 굴린 뒤 막힌다(magic1.c:1093-1097).
    // class 0은 spell_fail chance 행이 없어 굴림을 소비하지 않는다(spellFail.ts D6).
    const creature = makeCreature({ spells: spellsWith(SICEBL), mpcur: 30, class: 0 })
    const target = makePlayer({ hpCurrent: 50 })
    const { rng, calls } = spyRng([1, 5, 5, 5, 5])

    const result = crtSpell(creature, target, makeCtx(rng))

    expect(result).toBe('none')
    expect(calls).toEqual([[1, 1], ...TIER5_DICE])
    expect(target.hpCurrent).toBe(50)
    expect(creature.mpcur).toBe(30 - 25)
  })

  it('INVINCIBLE 몬스터 tier5는 피해가 적용되어 "cast"', () => {
    const creature = makeCreature({ spells: spellsWith(SICEBL), mpcur: 30, class: INVINCIBLE })
    const target = makePlayer({ hpCurrent: 500 })
    const { rng, calls } = spyRng([1, 5, 5, 5, 5])

    const result = crtSpell(creature, target, makeCtx(rng))

    expect(result).toBe('cast')
    expect(calls).toEqual([[1, 1], ...TIER5_DICE])
    expect(target.hpCurrent).toBeLessThan(500)
    expect(creature.mpcur).toBe(5)
  })

  it('tier5 주문(STHUND)을 아는 MAGE 몬스터는 게이트 통과 후 시전 "cast"', () => {
    // STHUND(38, tier5, mp=25). MAGE(5) → 클래스 게이트 통과. 굴림 = 선택 1 + spell_fail 1(1 ≤ 80
    // 성공) + 4d5 4회.
    const creature = makeCreature({ spells: spellsWith(STHUND), mpcur: 30, class: MAGE })
    const target = makePlayer({ hpCurrent: 500 })
    const { rng, calls } = spyRng([1, 1, 5, 5, 5, 5])

    const result = crtSpell(creature, target, makeCtx(rng))

    expect(result).toBe('cast')
    expect(calls).toEqual([
      [1, 1],
      [1, 100],
      [1, 5],
      [1, 5],
      [1, 5],
      [1, 5],
    ])
    expect(target.hpCurrent).toBeLessThan(500)
    expect(creature.mpcur).toBe(5) // 30 - STHUND.mp(25)
  })
})

describe('crtSpell — createCombatTick 주입 데모(T6.4, combatTick.ts 미변경)', () => {
  it('offensive 시전 성공 → 근접 스킵("cast"), 마나 소비 + 반격 없음(쿨다운 미도래)', () => {
    // MMAGIC 몬스터가 SHURTS를 알고 mpcur 충분 → crtSpell이 'cast' → doMelee=false.
    // player.nextAttackAt=5000으로 반격 굴림을 억제해 시퀀스를 [MMAGIC, pick, 주문dmg]로 고정.
    const player = makePlayer({ characterId: 'p1', hpCurrent: 50, nextAttackAt: 5000 })
    const creature = makeCreature({
      spells: spellsWith(SHURTS),
      mpcur: 30,
      class: 0,
      flags: F_SET(ZERO_FLAGS_HEX, MMAGIC),
      enemies: ['p1'],
    })
    const room = makeRoom({ occupants: new Set(['p1']) })
    const registry = createCombatRegistry()
    registry.register(player)
    // [MMAGIC 시전 굴림=10(<=20), 선택 rng(1,1)=1, 주문 dmg rng(1,8)=5].
    const rng = seqRng([10, 1, 5])

    createCombatTick({
      rng,
      registry,
      ledgers: { for: () => new Map<string, number>() },
      fireCreatureDeath: () => {},
      firePlayerDeath: () => {},
      now: () => 1000,
      castSpell: crtSpell,
    })(creature, room)

    expect(creature.mpcur).toBe(27) // 시전 발생(30-3) 증거
    expect(player.hpCurrent).toBeLessThan(50) // 주문 피해
    expect(creature.hpcur).toBe(100) // 반격 없음(쿨다운 미도래)
  })

  it('게이트 실패(빈 spells) → "none" → 근접 진행', () => {
    // 빈 spells → SHURTS 폴백이 knowledge 게이트 차단 → 'none' → 근접 실행.
    const player = makePlayer({ characterId: 'p1', hpCurrent: 50, nextAttackAt: 5000 })
    const creature = makeCreature({
      spells: ZERO_SPELLS,
      mpcur: 30,
      flags: F_SET(ZERO_FLAGS_HEX, MMAGIC),
      enemies: ['p1'],
    })
    const room = makeRoom({ occupants: new Set(['p1']) })
    const registry = createCombatRegistry()
    registry.register(player)
    // [MMAGIC=10, (선택 rng 없음: 빈 spells), 근접 hit=15, mdice=5].
    const rng = seqRng([10, 15, 5])

    createCombatTick({
      rng,
      registry,
      ledgers: { for: () => new Map<string, number>() },
      fireCreatureDeath: () => {},
      firePlayerDeath: () => {},
      now: () => 1000,
      castSpell: crtSpell,
    })(creature, room)

    expect(creature.mpcur).toBe(30) // 시전 없음(마나 미소비)
    expect(player.hpCurrent).toBe(45) // 근접 진행(50-5)
  })
  it('FIGHTER 몬스터의 SHURTS가 spell_fail로 실패 → "none" → 근접 진행(마나 소비 유지)', () => {
    // FIGHTER(chance 15) SHURTS 보유 → 게이트 통과(마나 3 소비) → spell_fail rng(1,100)=100 > 15 실패
    // → 'none' → 근접 진행. 근접 굴림은 기존 'none' 데모와 같다(hit=15, mdice=5 → hp 45).
    const player = makePlayer({ characterId: 'p1', hpCurrent: 50, nextAttackAt: 5000 })
    const creature = makeCreature({
      spells: spellsWith(SHURTS),
      mpcur: 30,
      class: FIGHTER,
      flags: F_SET(ZERO_FLAGS_HEX, MMAGIC),
      enemies: ['p1'],
    })
    const room = makeRoom({ occupants: new Set(['p1']) })
    const registry = createCombatRegistry()
    registry.register(player)
    // [MMAGIC 시전 확률=10, 선택 (1,1)=1, spell_fail (1,100)=100, 근접 hit=15, 근접 dice=5].
    const { rng, calls } = spyRng([10, 1, 100, 15, 5])

    createCombatTick({
      rng,
      registry,
      ledgers: { for: () => new Map<string, number>() },
      fireCreatureDeath: () => {},
      firePlayerDeath: () => {},
      now: () => 1000,
      castSpell: crtSpell,
    })(creature, room)

    expect(calls).toEqual([
      [1, 100],
      [1, 1],
      [1, 100],
      [1, 20],
      [1, 6],
    ]) // 시전 확률 → 선택 → 실패 판정 → 근접 명중 → 근접 피해
    expect(creature.mpcur).toBe(27) // 마나 소비 유지(magic1.c:1086 소비 뒤 spell_fail)
    expect(player.hpCurrent).toBe(45) // 근접 진행(50-5)
  })
})

describe('crtSpell — G8 몬스터 self-target 치유 시전(update.c:681-687 cmnd.num==2)', () => {
  it('치유(self, SFHEAL 완치) pick 시 자기 hp를 hpmax로 회복하고 "cast"', () => {
    // SFHEAL(완치, self) 단독 보유 → pick → G7 healing effect(toFull) 재사용 → hpcur=hpmax, 'cast'.
    // toFull은 회복 굴림이 없어 pick rng(1,1)=1만 소비한다(공격자 target 불변 — self 대상).
    // INVINCIBLE — healer-class 게이트(magic5.c:266-270) 통과.
    const creature = makeCreature({
      spells: spellsWith(SFHEAL),
      mpcur: 30,
      hpcur: 40,
      hpmax: 100,
      class: INVINCIBLE,
    })
    const target = makePlayer({ hpCurrent: 50 })
    const { rng } = spyRng([1])

    const result = crtSpell(creature, target, makeCtx(rng))

    expect(result).toBe('cast')
    expect(creature.hpcur).toBe(100) // 완치 → hpmax
    expect(target.hpCurrent).toBe(50) // 공격자 불변(self 대상)
    expect(creature.mpcur).toBe(30) // self-heal은 마나를 소비하지 않는다(계약 고정 — 오라클 mpcur-= 미이식)
  })

  it('치유(self, SVIGOR 스칼라) pick 시 자기 hp를 회복하되 hpmax로 clamp하고 "cast"', () => {
    // SVIGOR(회복, self) → scalar heal. hpcur 50 → +heal, hpmax 100 clamp.
    // INVINCIBLE(healer 게이트 통과) → 클래스 굴림 없음.
    const creature = makeCreature({
      spells: spellsWith(SVIGOR),
      mpcur: 30,
      hpcur: 50,
      hpmax: 100,
      class: INVINCIBLE,
    })
    const target = makePlayer({ hpCurrent: 50 })
    // pick rng(1,1)=1; vigorHeal: max(intBonus,pietyBonus) + rng(1,6). 굴림 넉넉히 공급.
    const { rng } = spyRng([1, 3])

    const result = crtSpell(creature, target, makeCtx(rng))

    expect(result).toBe('cast')
    expect(creature.hpcur).toBeGreaterThan(50) // scalar 회복 발생
    expect(creature.hpcur).toBeLessThanOrEqual(100) // hpmax clamp
    expect(target.hpCurrent).toBe(50) // 공격자 불변(self 대상)
  })

  it('치유(self, SMENDW 스칼라) pick 시 hpcur+healed로 회복하고 "cast"(clamp 미도달)', () => {
    // SMENDW(원기회복, self). hpcur 10, hpmax 100 → 회복분이 clamp 아래라 정확히 hpcur+healed 관찰.
    const creature = makeCreature({
      spells: spellsWith(SMENDW),
      mpcur: 30,
      hpcur: 10,
      hpmax: 100,
      class: 0,
    })
    const target = makePlayer({ hpCurrent: 50 })
    // pick rng(1,1)=1; mendHeal: dice(2,6,0) → rng 2회. 굴림 공급.
    const { rng } = spyRng([1, 2, 2])

    const result = crtSpell(creature, target, makeCtx(rng))

    expect(result).toBe('cast')
    expect(creature.hpcur).toBeGreaterThan(10) // 스칼라 회복
    expect(creature.hpcur).toBeLessThan(100) // clamp 미도달
    expect(target.hpCurrent).toBe(50)
  })
})

describe('crtSpell — offensive spell_fail(magic1.c:1089-1091, #100)', () => {
  it.each([ASSASSIN, BARBARIAN, CLERIC, FIGHTER, MAGE, PALADIN, RANGER, THIEF])(
    'class %i: 게이트 통과(마나 소비) 뒤 spell_fail 실패면 피해 없이 "none"',
    (cls) => {
      // rng(1,100)=100은 level3·int10의 모든 chance(5~80)를 넘어 실패. 클래스 필터 없음(G2).
      const creature = makeCreature({ spells: spellsWith(SHURTS), mpcur: 30, class: cls })
      const target = makePlayer({ hpCurrent: 1 }) // 시전되면 치사 — death 미호출을 의미 있게 만든다.
      const playerDeaths: PlayerCombatState[] = []
      const creatureDeaths: CreatureInstance[] = []
      const { rng, calls } = spyRng([1, 100])
      const ctx = makeCtx(rng, {
        firePlayerDeath: (dead) => playerDeaths.push(dead),
        fireCreatureDeath: (dead) => creatureDeaths.push(dead),
      })
      const ledger = ctx.ledger

      const result = crtSpell(creature, target, ctx)

      expect(calls).toEqual([
        [1, 1],
        [1, 100],
      ]) // 피해 굴림 없음
      expect(result).toBe('none')
      expect(creature.mpcur).toBe(27) // 마나 소비 유지(D1)
      expect(target.hpCurrent).toBe(1)
      expect(playerDeaths).toHaveLength(0)
      expect(creatureDeaths).toHaveLength(0)
      expect(ledger.size).toBe(0)
    },
  )

  it('FIGHTER spell_fail 성공(1 ≤ 15)이면 피해 굴림 후 "cast"', () => {
    const creature = makeCreature({ spells: spellsWith(SHURTS), mpcur: 30, class: FIGHTER })
    const target = makePlayer({ hpCurrent: 50 })
    const { rng, calls } = spyRng([1, 1, 5])

    const result = crtSpell(creature, target, makeCtx(rng))

    expect(calls).toEqual([
      [1, 1],
      [1, 100],
      [1, 8],
    ])
    expect(result).toBe('cast')
    expect(creature.mpcur).toBe(27)
    expect(target.hpCurrent).toBeLessThan(50)
  })

  it('FIGHTER 경계: n == chance(15)는 성공 "cast"', () => {
    const creature = makeCreature({ spells: spellsWith(SHURTS), mpcur: 30, class: FIGHTER })
    const { rng } = spyRng([1, 15, 5])

    expect(crtSpell(creature, makePlayer({ hpCurrent: 50 }), makeCtx(rng))).toBe('cast')
  })

  it('FIGHTER 경계: n == chance+1(16)은 실패 "none"', () => {
    const creature = makeCreature({ spells: spellsWith(SHURTS), mpcur: 30, class: FIGHTER })
    const { rng, calls } = spyRng([1, 16])

    const result = crtSpell(creature, makePlayer({ hpCurrent: 50 }), makeCtx(rng))

    expect(result).toBe('none')
    expect(calls).toEqual([
      [1, 1],
      [1, 100],
    ])
  })

  it.each([0, INVINCIBLE])('chance 행 없는 class %i는 spell_fail 굴림 없이 "cast"(D6)', (cls) => {
    const creature = makeCreature({ spells: spellsWith(SHURTS), mpcur: 30, class: cls })
    const { rng, calls } = spyRng([1, 5])

    const result = crtSpell(creature, makePlayer({ hpCurrent: 50 }), makeCtx(rng))

    expect(calls).toEqual([
      [1, 1],
      [1, 8],
    ])
    expect(result).toBe('cast')
    expect(creature.mpcur).toBe(27)
  })
})

describe('crtSpell — self-heal 주문별 게이트(magic2.c:40-43·481-484·magic5.c:266-270, #108)', () => {
  /** 게이트 검증용 self-heal 몬스터 — hp 10/100, 마나 30. */
  function healer(spellNo: number, cls: number): CreatureInstance {
    return makeCreature({
      spells: spellsWith(spellNo),
      mpcur: 30,
      hpcur: 10,
      hpmax: 100,
      class: cls,
    })
  }

  // G3 차단 — SVIGOR·SFHEAL은 CLERIC·PALADIN·class ≥ INVINCIBLE만 회복한다(THIEF=8은 INVINCIBLE 바로 아래 경계).
  it.each([
    [SVIGOR, 0],
    [SVIGOR, FIGHTER],
    [SVIGOR, MAGE],
    [SVIGOR, THIEF],
    [SFHEAL, 0],
    [SFHEAL, FIGHTER],
    [SFHEAL, MAGE],
    [SFHEAL, THIEF],
  ])('주문 %i · 비-healer class %i는 회복 없이 "none"(게이트는 굴림 미소비)', (spellNo, cls) => {
    const creature = healer(spellNo, cls)
    const target = makePlayer({ hpCurrent: 50 })
    const { rng, calls } = spyRng([1])

    const result = crtSpell(creature, target, makeCtx(rng))

    expect(calls).toEqual([[1, 1]])
    expect(result).toBe('none')
    expect(creature.hpcur).toBe(10)
    expect(creature.mpcur).toBe(30)
    expect(target.hpCurrent).toBe(50)
  })

  it.each([CLERIC, PALADIN, INVINCIBLE])('SFHEAL · healer class %i는 완치 "cast"', (cls) => {
    const creature = healer(SFHEAL, cls)
    const { rng, calls } = spyRng([1])

    const result = crtSpell(creature, makePlayer({ hpCurrent: 50 }), makeCtx(rng))

    expect(calls).toEqual([[1, 1]])
    expect(result).toBe('cast')
    expect(creature.hpcur).toBe(100)
  })

  // vigorHeal(instantEffects.ts): max(intBonus 0, pietyBonus -4)=0 + 클래스 보너스 + rng(1,6). L4=1.
  it('SVIGOR · CLERIC은 클래스 보너스 L4 + rng(1,1)을 더해 회복 "cast"', () => {
    const creature = healer(SVIGOR, CLERIC)
    const { rng, calls } = spyRng([1, 1, 3])

    const result = crtSpell(creature, makePlayer({ hpCurrent: 50 }), makeCtx(rng))

    expect(calls).toEqual([
      [1, 1],
      [1, 1],
      [1, 6],
    ])
    expect(result).toBe('cast')
    expect(creature.hpcur).toBe(15) // 10 + 0 + (1 + 1) + 3
  })

  it('SVIGOR · PALADIN은 클래스 보너스 trunc(L4/2) + rng(1,1)을 더해 회복 "cast"', () => {
    const creature = healer(SVIGOR, PALADIN)
    const { rng, calls } = spyRng([1, 1, 3])

    const result = crtSpell(creature, makePlayer({ hpCurrent: 50 }), makeCtx(rng))

    expect(calls).toEqual([
      [1, 1],
      [1, 1],
      [1, 6],
    ])
    expect(result).toBe('cast')
    expect(creature.hpcur).toBe(14) // 10 + 0 + (0 + 1) + 3
  })

  it('SVIGOR · INVINCIBLE은 클래스 보너스 굴림 없이 회복 "cast"', () => {
    const creature = healer(SVIGOR, INVINCIBLE)
    const { rng, calls } = spyRng([1, 3])

    const result = crtSpell(creature, makePlayer({ hpCurrent: 50 }), makeCtx(rng))

    expect(calls).toEqual([
      [1, 1],
      [1, 6],
    ])
    expect(result).toBe('cast')
    expect(creature.hpcur).toBe(13) // 10 + 0 + 3
  })

  // G4 — SMENDW는 BARBARIAN·FIGHTER·ASSASSIN일 때만 spell_fail을 굴린다(class 게이트는 주석 처리).
  it.each([BARBARIAN, FIGHTER, ASSASSIN])(
    'SMENDW · class %i spell_fail 실패면 회복 없이 "none"',
    (cls) => {
      const creature = healer(SMENDW, cls)
      const { rng, calls } = spyRng([1, 100])

      const result = crtSpell(creature, makePlayer({ hpCurrent: 50 }), makeCtx(rng))

      expect(calls).toEqual([
        [1, 1],
        [1, 100],
      ]) // 회복 굴림 없음
      expect(result).toBe('none')
      expect(creature.hpcur).toBe(10)
      expect(creature.mpcur).toBe(30)
    },
  )

  it('SMENDW · BARBARIAN spell_fail 성공(1 ≤ 5)이면 dice(2,6) 회복 "cast"', () => {
    const creature = healer(SMENDW, BARBARIAN)
    const { rng, calls } = spyRng([1, 1, 2, 2])

    const result = crtSpell(creature, makePlayer({ hpCurrent: 50 }), makeCtx(rng))

    expect(calls).toEqual([
      [1, 1],
      [1, 100],
      [1, 6],
      [1, 6],
    ])
    expect(result).toBe('cast')
    expect(creature.hpcur).toBe(14) // 10 + max(0,-4) + 2 + 2
  })

  // RANGER·THIEF는 전사계(rollsSpellFail)지만 mend의 실패 굴림 대상이 아니다 — 6클래스 집합으로 바뀌면 깨진다.
  // 클래스 보너스 굴림이 없는 클래스만 모아 같은 굴림 시퀀스로 단언한다.
  it.each([0, MAGE, RANGER, THIEF])(
    'SMENDW · class %i(spell_fail 비대상)는 굴림 없이 dice(2,6) 회복 "cast"',
    (cls) => {
      const creature = healer(SMENDW, cls)
      const { rng, calls } = spyRng([1, 2, 2])

      const result = crtSpell(creature, makePlayer({ hpCurrent: 50 }), makeCtx(rng))

      expect(calls).toEqual([
        [1, 1],
        [1, 6],
        [1, 6],
      ])
      expect(result).toBe('cast')
      expect(creature.hpcur).toBe(14)
    },
  )
})
