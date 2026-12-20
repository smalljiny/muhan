import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type CreatureInstance } from 'shared'
import { SpellDispatch } from './dispatch.js'
import { toCombatant } from '../combat/combatant.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { seqRng } from '../combat/dice.testutil.js'
import {
  F_SET,
  MPERMT,
  MNOCHA,
  MRMAGI,
  MRBEFD,
  MFEARS,
  MSILNC,
  MBLIND,
  MCHARM,
  MBEFUD,
  PRMAGI,
} from '../world/hexFlags.js'
import { MAGE, FIGHTER } from '../combat/constants.js'
import type { Caster } from './caster.js'
import type { ResolveContext } from '../combat/resolveAttack.js'
import { castContextOf, type CastContext } from './castContext.js'
import { registerDebuffs, DEBUFF_SPELLS, type DebuffEffectHandler } from './debuffEffects.js'

/**
 * debuffEffects 단위 테스트 — Story 8(G6). offensiveSpell 패러다임(target=Combatant creature)을 미러링한
 * pure-report DebuffOutcome. 모든 굴림은 seqRng(초과 호출 시 throw)로 결정화 — 각 케이스의 굴림 개수가
 * 계약이다(fear/charm=1굴림, silence/blind=0, befuddle=2, drain=L4굴림).
 *
 * dur은 상대 초(초 단위)로 보고한다(#99 라이브 조립이 now+dur을 계산) — offensiveSpell.realmGrowth의
 * defer-write 선례. 실 charmedUntil/befuddledUntil/flags write·MUNKIL·caster-class 게이트는 이 모듈 밖.
 */

const ZERO16 = '0000000000000000'

function makeCaster(over: Partial<Caster> = {}): Caster {
  return {
    mpCurrent: 100,
    level: 20,
    realm: [0, 0, 0, 0],
    class: MAGE,
    intBonus: 0,
    knows: () => true,
    ...over,
  }
}

function makeCreature(over: Partial<CreatureInstance> = {}): CreatureInstance {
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
    spells: ZERO16.repeat(2),
    class: 0,
    intelligence: 0,
    piety: 0,
    experience: 1000,
    flags: ZERO16,
    enemies: [],
    inventory: [],
    ...over,
  }
}

function makePlayer(over: Partial<PlayerCombatState> = {}): PlayerCombatState {
  return {
    characterId: 'char-1',
    hpCurrent: 30,
    mpCurrent: 0,
    level: 10,
    class: FIGHTER,
    effectiveStrength: 10,
    effectiveIntelligence: 10,
    piety: 0,
    armor: 0,
    thaco: 10,
    dexterity: 12,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    flags: '',
    alignment: 0,
    weapon: null,
    nextAttackAt: 0,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
    ...over,
  }
}

function makeCtx(rolls: readonly number[]): CastContext {
  const base: ResolveContext = {
    rng: seqRng(rolls),
    room: {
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
    },
    now: 1000,
    fireCreatureDeath: () => {},
    firePlayerDeath: () => {},
    ledger: new Map<string, number>(),
  }
  return castContextOf(base, 'cast')
}

function dispatch(): SpellDispatch<DebuffEffectHandler> {
  const d = new SpellDispatch<DebuffEffectHandler>()
  registerDebuffs(d)
  return d
}

// ── 등록(Completion Criterion 1·7) ───────────────────────────────────────────
describe('registerDebuffs — 6주문 등록', () => {
  it('debuff family 정확히 6주문 {SBEFUD,SDREXP,SFEARS,SBLIND,SSILNC,SCHARM}을 등록한다', () => {
    expect([...DEBUFF_SPELLS].sort((a, b) => a - b)).toEqual(
      [
        SPELL_NO.SBEFUD,
        SPELL_NO.SDREXP,
        SPELL_NO.SFEARS,
        SPELL_NO.SBLIND,
        SPELL_NO.SSILNC,
        SPELL_NO.SCHARM,
      ].sort((a, b) => a - b),
    )
  })

  it('각 주문이 resolve로 핸들러를 반환한다', () => {
    const d = dispatch()
    for (const spellNo of DEBUFF_SPELLS) {
      expect(d.resolve(spellNo)).toBeTypeOf('function')
    }
  })
})

// ── fear (Completion Criterion 2·4) ──────────────────────────────────────────
describe('fear — SFEARS', () => {
  it('dur = 600 + mrand(1,30)*10 + B*150, flag MFEARS', () => {
    const h = dispatch().resolve(SPELL_NO.SFEARS)!
    const out = h({
      caster: makeCaster({ intBonus: 2 }),
      target: toCombatant(makeCreature()),
      ctx: makeCtx([30]),
    })
    // 600 + 30*10 + 2*150 = 1200
    expect(out).toEqual({ applied: true, flag: MFEARS, dur: 1200 })
  })

  it('PRMAGI(MRMAGI) 대상이면 dur/2', () => {
    const h = dispatch().resolve(SPELL_NO.SFEARS)!
    const out = h({
      caster: makeCaster({ intBonus: 2 }),
      target: toCombatant(makeCreature({ flags: F_SET(ZERO16, MRMAGI) })),
      ctx: makeCtx([30]),
    })
    // trunc(1200/2) = 600
    expect(out).toEqual({ applied: true, flag: MFEARS, dur: 600 })
  })

  it('MPERMT 대상이면 완전 면역(applied=false, 효과 미부여)', () => {
    const h = dispatch().resolve(SPELL_NO.SFEARS)!
    const out = h({
      caster: makeCaster({ intBonus: 2 }),
      target: toCombatant(makeCreature({ flags: F_SET(ZERO16, MPERMT) })),
      // roll-then-guard: 오라클은 면역이어도 dur mrand를 최상단에서 소비한다 → 굴림 1개 필요.
      ctx: makeCtx([30]),
    })
    expect(out).toEqual({ applied: false })
  })
})

// ── silence (Completion Criterion 2) ─────────────────────────────────────────
describe('silence — SSILNC', () => {
  it('dur = 3600 고정(굴림·int 항 없음), flag MSILNC', () => {
    const h = dispatch().resolve(SPELL_NO.SSILNC)!
    const out = h({
      caster: makeCaster({ intBonus: 5 }),
      target: toCombatant(makeCreature()),
      ctx: makeCtx([]), // rollDie=0 → rng 미소비
    })
    expect(out).toEqual({ applied: true, flag: MSILNC, dur: 3600 })
  })

  it('PRMAGI 대상이면 dur/2 = 1800', () => {
    const h = dispatch().resolve(SPELL_NO.SSILNC)!
    const out = h({
      caster: makeCaster(),
      target: toCombatant(makeCreature({ flags: F_SET(ZERO16, MRMAGI) })),
      ctx: makeCtx([]),
    })
    expect(out).toEqual({ applied: true, flag: MSILNC, dur: 1800 })
  })
})

// ── charm (Completion Criterion 2·3) ─────────────────────────────────────────
describe('charm — SCHARM', () => {
  it('dur = 300 + mrand(1,30)*10 + B*30, flag MCHARM', () => {
    const h = dispatch().resolve(SPELL_NO.SCHARM)!
    const out = h({
      caster: makeCaster({ level: 20, intBonus: 2 }),
      target: toCombatant(makeCreature({ level: 3 })),
      ctx: makeCtx([30]),
    })
    // 300 + 30*10 + 2*30 = 660
    expect(out).toEqual({ applied: true, flag: MCHARM, dur: 660 })
  })

  it('시전자 lvl < 대상 lvl이면 완전 반탄(applied=false)', () => {
    const h = dispatch().resolve(SPELL_NO.SCHARM)!
    const out = h({
      caster: makeCaster({ level: 3 }),
      target: toCombatant(makeCreature({ level: 10 })),
      // roll-then-guard: 반탄되어도 dur mrand는 최상단에서 소비된다 → 굴림 1개 필요.
      ctx: makeCtx([30]),
    })
    expect(out).toEqual({ applied: false })
  })

  it('시전자 lvl == 대상 lvl이면 반탄되지 않고 성공한다(엄격 < 경계)', () => {
    const h = dispatch().resolve(SPELL_NO.SCHARM)!
    const out = h({
      caster: makeCaster({ level: 5, intBonus: 0 }),
      target: toCombatant(makeCreature({ level: 5 })),
      ctx: makeCtx([10]),
    })
    // 300 + 10*10 + 0 = 400
    expect(out).toEqual({ applied: true, flag: MCHARM, dur: 400 })
  })

  it('MNOCHA 대상이면 완전 반탄(applied=false)', () => {
    const h = dispatch().resolve(SPELL_NO.SCHARM)!
    const out = h({
      caster: makeCaster({ level: 99 }),
      target: toCombatant(makeCreature({ level: 1, flags: F_SET(ZERO16, MNOCHA) })),
      // roll-then-guard: MNOCHA 반탄이어도 dur mrand는 소비된다 → 굴림 1개 필요.
      ctx: makeCtx([30]),
    })
    expect(out).toEqual({ applied: false })
  })

  it('PRMAGI 대상이면 dur/2', () => {
    const h = dispatch().resolve(SPELL_NO.SCHARM)!
    const out = h({
      caster: makeCaster({ level: 20, intBonus: 2 }),
      target: toCombatant(makeCreature({ level: 3, flags: F_SET(ZERO16, MRMAGI) })),
      ctx: makeCtx([30]),
    })
    // trunc(660/2) = 330
    expect(out).toEqual({ applied: true, flag: MCHARM, dur: 330 })
  })
})

// ── befuddle (Completion Criterion 2 — HANDOFF B shortening 모델) ─────────────
describe('befuddle — SBEFUD (computeDebuffDur 미사용, shortening 모델)', () => {
  it('CAST dur = B + dice(2,6,0), else MAX(5,dur), flag MBEFUD', () => {
    const h = dispatch().resolve(SPELL_NO.SBEFUD)!
    const out = h({
      caster: makeCaster({ intBonus: 4 }),
      target: toCombatant(makeCreature()),
      ctx: makeCtx([6, 6]), // dice(2,6,0)=12
    })
    // 4 + 12 = 16, MAX(5,16)=16
    expect(out).toEqual({ applied: true, flag: MBEFUD, dur: 16 })
  })

  it('MAX(5) 하한 — 낮은 굴림은 5로 바닥된다', () => {
    const h = dispatch().resolve(SPELL_NO.SBEFUD)!
    const out = h({
      caster: makeCaster({ intBonus: 0 }),
      target: toCombatant(makeCreature()),
      ctx: makeCtx([1, 1]), // dice(2,6,0)=2 → 0+2=2 → MAX(5,2)=5
    })
    expect(out).toEqual({ applied: true, flag: MBEFUD, dur: 5 })
  })

  it('MRMAGI 대상이면 dur=3(단축, dice는 여전히 굴린다)', () => {
    const h = dispatch().resolve(SPELL_NO.SBEFUD)!
    const out = h({
      caster: makeCaster({ intBonus: 4 }),
      target: toCombatant(makeCreature({ flags: F_SET(ZERO16, MRMAGI) })),
      ctx: makeCtx([6, 6]), // dice 굴림 소비 후 dur=3 오버라이드
    })
    expect(out).toEqual({ applied: true, flag: MBEFUD, dur: 3 })
  })

  it('MRBEFD(혼동 저항) 대상이면 dur=3', () => {
    const h = dispatch().resolve(SPELL_NO.SBEFUD)!
    const out = h({
      caster: makeCaster({ intBonus: 4 }),
      target: toCombatant(makeCreature({ flags: F_SET(ZERO16, MRBEFD) })),
      ctx: makeCtx([6, 6]),
    })
    expect(out).toEqual({ applied: true, flag: MBEFUD, dur: 3 })
  })
})

// ── blind (Completion Criterion 6 — OpenQ #3-b) ──────────────────────────────
describe('blind — SBLIND (타이머 없음 = 영구 실명, 원본 충실)', () => {
  it('flag MBLIND를 부여하되 dur을 걸지 않는다(magic8.c dur 미사용 = 개안 전까지 영구)', () => {
    const h = dispatch().resolve(SPELL_NO.SBLIND)!
    const out = h({
      caster: makeCaster(),
      target: toCombatant(makeCreature()),
      ctx: makeCtx([]), // 굴림 없음
    })
    expect(out).toEqual({ applied: true, flag: MBLIND })
    expect(out.dur).toBeUndefined()
  })
})

// ── drain_exp (Completion Criterion 5) ───────────────────────────────────────
describe('drain_exp — SDREXP (즉발, 타이머·플래그 없음)', () => {
  it('expLoss = dice(L4,L4,1)*30, L4=trunc((lvl+3)/4)', () => {
    const h = dispatch().resolve(SPELL_NO.SDREXP)!
    // lvl 20 → L4=5 → dice(5,5,1)=sum5 + 1
    const out = h({
      caster: makeCaster({ level: 20 }),
      target: toCombatant(makeCreature({ experience: 100000 })),
      ctx: makeCtx([5, 5, 5, 5, 5]), // sum=25 → +1 = 26 → *30 = 780
    })
    expect(out).toEqual({ applied: true, expLoss: 780 })
    expect(out.flag).toBeUndefined()
    expect(out.dur).toBeUndefined()
  })

  it('expLoss는 대상 현재 경험치로 캡된다(MIN)', () => {
    const h = dispatch().resolve(SPELL_NO.SDREXP)!
    const out = h({
      caster: makeCaster({ level: 20 }),
      target: toCombatant(makeCreature({ experience: 100 })),
      ctx: makeCtx([5, 5, 5, 5, 5]), // raw 780 → min(780,100)=100
    })
    expect(out).toEqual({ applied: true, expLoss: 100 })
  })

  it('experience 미설정 대상이면 expLoss=0(?? 0)', () => {
    const h = dispatch().resolve(SPELL_NO.SDREXP)!
    const out = h({
      caster: makeCaster({ level: 20 }),
      target: toCombatant(makeCreature({ experience: undefined })),
      ctx: makeCtx([5, 5, 5, 5, 5]),
    })
    expect(out).toEqual({ applied: true, expLoss: 0 })
  })
})

// ── 사람 대상(pvp-spell-debuff-opening 스펙 §3.3 표) ──────────────────────────
describe('사람 대상', () => {
  const PRMAGI_FLAGS = F_SET(ZERO16, PRMAGI)

  function castAt(
    spellNo: number,
    victim: Partial<PlayerCombatState>,
    rolls: readonly number[],
    over: { caster?: Partial<Caster>; targetExperience?: number } = {},
  ) {
    const h = dispatch().resolve(spellNo)!
    return h({
      caster: makeCaster(over.caster),
      target: toCombatant(makePlayer({ flags: ZERO16, ...victim })),
      ctx: makeCtx(rolls),
      ...(over.targetExperience === undefined ? {} : { targetExperience: over.targetExperience }),
    })
  }

  describe('혼동(magic3.c:772-778)', () => {
    it('PRMAGI가 아니면 max(5, intBonus + dice(2,6)) — 6+6+2 = 14', () => {
      expect(castAt(SPELL_NO.SBEFUD, {}, [6, 6], { caster: { intBonus: 2 } })).toEqual({
        applied: true,
        dur: 14,
      })
    })

    it('낮은 굴림은 5로 바닥된다', () => {
      expect(castAt(SPELL_NO.SBEFUD, {}, [1, 1])).toEqual({ applied: true, dur: 5 })
    })

    it('PRMAGI 피해자는 dur = 3(주사위는 굴린다)', () => {
      expect(castAt(SPELL_NO.SBEFUD, { flags: PRMAGI_FLAGS }, [6, 6])).toEqual({
        applied: true,
        dur: 3,
      })
    })
  })

  describe('공포·봉합구·이혼대법 — PRMAGI면 dur/2(magic8.c:395-397·:529·:745-746)', () => {
    it.each([
      // 공포 CAST: 600 + 1*10 + 1*150 = 760 → 380
      ['공포', SPELL_NO.SFEARS, [1], 1, 760, 380],
      // 봉합구 CAST: 3600 고정 → 1800
      ['봉합구', SPELL_NO.SSILNC, [], 0, 3600, 1800],
      // 이혼대법 CAST: 300 + 1*10 + 1*30 = 340 → 170
      ['이혼대법', SPELL_NO.SCHARM, [1], 1, 340, 170],
    ] as const)(
      '%s: PRMAGI 피해자는 dur이 절반이다',
      (_label, spellNo, rolls, intBonus, plain, halved) => {
        const caster = { intBonus }
        expect(castAt(spellNo, {}, rolls, { caster })).toEqual({ applied: true, dur: plain })
        expect(castAt(spellNo, { flags: PRMAGI_FLAGS }, rolls, { caster })).toEqual({
          applied: true,
          dur: halved,
        })
      },
    )

    it('아이템 경로도 PRMAGI면 dur/2다 — 막대 이혼대법 100+2*10 = 120 → 60, 두루마리 공포 660 → 330', () => {
      const charm = dispatch().resolve(SPELL_NO.SCHARM)!
      expect(
        charm({
          caster: makeCaster(),
          target: toCombatant(makePlayer({ flags: PRMAGI_FLAGS, level: 1 })),
          ctx: { rng: seqRng([2]), delivery: 'wand' },
        }),
      ).toEqual({ applied: true, dur: 60 })
      const fear = dispatch().resolve(SPELL_NO.SFEARS)!
      expect(
        fear({
          caster: makeCaster({ intBonus: 1 }),
          target: toCombatant(makePlayer({ flags: PRMAGI_FLAGS })),
          ctx: { rng: seqRng([1]), delivery: 'scroll' },
        }),
      ).toEqual({ applied: true, dur: 330 })
    })

    it('공포는 사람에게 MPERMT 면역이 없다(magic8.c:390 `type != PLAYER`)', () => {
      expect(castAt(SPELL_NO.SFEARS, { flags: F_SET(ZERO16, MPERMT) }, [30])).toEqual({
        applied: true,
        dur: 900,
      })
    })
  })

  describe('이혼대법 반탄(magic8.c:748)', () => {
    it('시전자와 피해자가 같은 레벨이면 성공한다', () => {
      expect(castAt(SPELL_NO.SCHARM, { level: 20 }, [10], { caster: { level: 20 } })).toEqual({
        applied: true,
        dur: 400,
      })
    })

    it('시전자 레벨이 낮으면 반탄이고 dur 굴림 1개는 소비한다', () => {
      const rng = vi.fn(seqRng([10]))
      const h = dispatch().resolve(SPELL_NO.SCHARM)!
      const out = h({
        caster: makeCaster({ level: 20 }),
        target: toCombatant(makePlayer({ flags: ZERO16, level: 21 })),
        ctx: { rng, delivery: 'cast' },
      })
      expect(out).toEqual({ applied: false })
      expect(rng).toHaveBeenCalledTimes(1)
    })
  })

  it('실명은 dur 없이 적용한다(magic8.c:269-272)', () => {
    expect(castAt(SPELL_NO.SBLIND, { flags: PRMAGI_FLAGS }, [])).toEqual({ applied: true })
  })

  describe('백치술(magic7.c:505-518)', () => {
    it('expLoss = min(loss, 피해자 경험치) — 780 vs 100000', () => {
      expect(castAt(SPELL_NO.SDREXP, {}, [5, 5, 5, 5, 5], { targetExperience: 100000 })).toEqual({
        applied: true,
        expLoss: 780,
      })
    })

    it('피해자 경험치가 작으면 경험치로 자른다', () => {
      expect(castAt(SPELL_NO.SDREXP, {}, [5, 5, 5, 5, 5], { targetExperience: 100 })).toEqual({
        applied: true,
        expLoss: 100,
      })
    })

    it('사람 대상인데 targetExperience가 없으면 던진다', () => {
      expect(() => castAt(SPELL_NO.SDREXP, {}, [5, 5, 5, 5, 5])).toThrow()
    })
  })
})

// ── 순수성(immutability) ─────────────────────────────────────────────────────
describe('순수 함수 — 입력 creature를 변형하지 않는다', () => {
  it('charm 성공이 target.instance.flags를 변형하지 않는다(pure-report)', () => {
    const h = dispatch().resolve(SPELL_NO.SCHARM)!
    const creature = makeCreature({ level: 3 })
    const before = creature.flags
    h({ caster: makeCaster({ level: 20 }), target: toCombatant(creature), ctx: makeCtx([10]) })
    expect(creature.flags).toBe(before)
    expect(creature.charmedUntil).toBeUndefined()
  })

  it('drain_exp가 target.instance.experience를 변형하지 않는다(pure-report)', () => {
    const h = dispatch().resolve(SPELL_NO.SDREXP)!
    const creature = makeCreature({ experience: 1000 })
    h({
      caster: makeCaster({ level: 20 }),
      target: toCombatant(creature),
      ctx: makeCtx([5, 5, 5, 5, 5]),
    })
    expect(creature.experience).toBe(1000)
  })
})

// ── 아이템 경로 지속시간·손실량(T6.1, OQ4 디버프 행) ─────────────────────────────
/**
 * 두루마리·막대 경로는 원본 how 분기대로 dur·loss 식이 CAST와 다르다. 굴림 범위(rng 인자)까지 기록해 식의 주사위
 * 면 수를 고정한다. 시전자 intBonus 2(B), 대상 저항 없음. 물약은 타인 대상 분기 앞에서 "자신에게만" 거부라
 * (magic3.c:744, magic8.c:240·360·490·718, magic7.c:486) 이 표에 없다.
 */
type ItemDurRow = readonly [
  label: string,
  spellNo: number,
  delivery: 'scroll' | 'wand',
  rolls: readonly number[],
  ranges: readonly (readonly [number, number])[],
  expected: { readonly applied: true; readonly flag: number; readonly dur: number },
]

const ITEM_DUR_TABLE: readonly ItemDurRow[] = [
  // 혼동 magic3.c:766-770 — 비CAST dur = dice(2,5,0), 지능 항 없음. 4+5 = 9 ≥ 5.
  [
    '혼동 두루마리 dice(2,5)',
    SPELL_NO.SBEFUD,
    'scroll',
    [4, 5],
    [
      [1, 5],
      [1, 5],
    ],
    { applied: true, flag: MBEFUD, dur: 9 },
  ],
  [
    '혼동 막대 dice(2,5)',
    SPELL_NO.SBEFUD,
    'wand',
    [4, 5],
    [
      [1, 5],
      [1, 5],
    ],
    { applied: true, flag: MBEFUD, dur: 9 },
  ],
  // 공포 magic8.c:328-335 — 두루마리 600 + mrand(1,15)*10 + B*50 = 600+150+100, 막대 600 + mrand(1,30)*10 = 600+300.
  [
    '공포 두루마리',
    SPELL_NO.SFEARS,
    'scroll',
    [15],
    [[1, 15]],
    { applied: true, flag: MFEARS, dur: 850 },
  ],
  [
    '공포 막대',
    SPELL_NO.SFEARS,
    'wand',
    [30],
    [[1, 30]],
    { applied: true, flag: MFEARS, dur: 900 },
  ],
  // 봉합구 magic8.c:466-473 — 두루마리 300 + mrand(1,15)*10 + B*75 = 300+150+150, 막대 300 + mrand(1,15)*10.
  [
    '봉합구 두루마리',
    SPELL_NO.SSILNC,
    'scroll',
    [15],
    [[1, 15]],
    { applied: true, flag: MSILNC, dur: 600 },
  ],
  [
    '봉합구 막대',
    SPELL_NO.SSILNC,
    'wand',
    [15],
    [[1, 15]],
    { applied: true, flag: MSILNC, dur: 450 },
  ],
  // 이혼대법 magic8.c:688-694 — 두루마리 100 + mrand(1,15)*10 + B*30 = 100+150+60, 막대 100 + mrand(1,15)*10.
  [
    '이혼대법 두루마리',
    SPELL_NO.SCHARM,
    'scroll',
    [15],
    [[1, 15]],
    { applied: true, flag: MCHARM, dur: 310 },
  ],
  [
    '이혼대법 막대',
    SPELL_NO.SCHARM,
    'wand',
    [15],
    [[1, 15]],
    { applied: true, flag: MCHARM, dur: 250 },
  ],
]

/** 아이템 경로 굴림 기록 ctx — 시퀀스를 넘겨 호출하면 던진다. */
function itemCtx(
  rolls: readonly number[],
  delivery: 'scroll' | 'potion' | 'wand',
  itemDice?: { ndice: number; sdice: number; pdice: number },
) {
  const inner = seqRng(rolls)
  const ranges: [number, number][] = []
  const rng = (min: number, max: number): number => {
    ranges.push([min, max])
    return inner(min, max)
  }
  return { ctx: { rng, delivery, ...(itemDice === undefined ? {} : { itemDice }) }, ranges }
}

describe('아이템 경로 지속시간 — 두루마리·막대(T6.1)', () => {
  it.each(ITEM_DUR_TABLE)('%s', (_label, spellNo, delivery, rolls, expectedRanges, expected) => {
    const h = dispatch().resolve(spellNo)!
    const { ctx, ranges } = itemCtx(rolls, delivery)
    const out = h({
      caster: makeCaster({ level: 20, intBonus: 2 }),
      target: toCombatant(makeCreature()),
      ctx,
    })
    expect(out).toEqual(expected)
    expect(ranges).toEqual(expectedRanges)
  })

  it('혼동 비CAST도 MAX(5,·) 하한은 경로 무관이다(magic3.c:775) — 1+1 = 2 → 5', () => {
    const h = dispatch().resolve(SPELL_NO.SBEFUD)!
    const { ctx } = itemCtx([1, 1], 'wand')
    const out = h({ caster: makeCaster({ intBonus: 2 }), target: toCombatant(makeCreature()), ctx })
    expect(out).toEqual({ applied: true, flag: MBEFUD, dur: 5 })
  })

  it('혼동 비CAST도 저항 대상이면 3이다(magic3.c:772-774)', () => {
    const h = dispatch().resolve(SPELL_NO.SBEFUD)!
    const { ctx } = itemCtx([5, 5], 'scroll')
    const target = toCombatant(makeCreature({ flags: F_SET(ZERO16, MRBEFD) }))
    expect(h({ caster: makeCaster(), target, ctx })).toEqual({
      applied: true,
      flag: MBEFUD,
      dur: 3,
    })
  })

  it('공포 두루마리도 MRMAGI 대상이면 dur/2다(magic8.c:395-397 경로 무관) — 850/2 = 425', () => {
    const h = dispatch().resolve(SPELL_NO.SFEARS)!
    const { ctx } = itemCtx([15], 'scroll')
    const target = toCombatant(makeCreature({ flags: F_SET(ZERO16, MRMAGI) }))
    const out = h({ caster: makeCaster({ intBonus: 2 }), target, ctx })
    expect(out).toEqual({ applied: true, flag: MFEARS, dur: 425 })
  })

  it('이혼대법 막대도 반탄 판정 전에 dur을 굴린다(magic8.c:688-694 → :751)', () => {
    const h = dispatch().resolve(SPELL_NO.SCHARM)!
    const { ctx, ranges } = itemCtx([15], 'wand')
    const out = h({
      caster: makeCaster({ level: 1 }),
      target: toCombatant(makeCreature({ level: 5 })),
      ctx,
    })
    expect(out).toEqual({ applied: false })
    expect(ranges).toEqual([[1, 15]])
  })

  it('실명은 경로와 무관하게 지속 없음(magic8.c:269-272)', () => {
    const h = dispatch().resolve(SPELL_NO.SBLIND)!
    const { ctx, ranges } = itemCtx([], 'wand')
    expect(h({ caster: makeCaster(), target: toCombatant(makeCreature()), ctx })).toEqual({
      applied: true,
      flag: MBLIND,
    })
    expect(ranges).toEqual([])
  })
})

describe('아이템 경로 백치술 손실량 — 막대 mdice(obj)(T6.3)', () => {
  it('막대는 itemDice로 dice(ndice,sdice,pdice)를 굴린다(magic7.c:481-482) — 30배 없음', () => {
    const h = dispatch().resolve(SPELL_NO.SDREXP)!
    const { ctx, ranges } = itemCtx([6, 4], 'wand', { ndice: 2, sdice: 6, pdice: 3 })
    const out = h({
      caster: makeCaster({ level: 20 }),
      target: toCombatant(makeCreature({ experience: 1000 })),
      ctx,
    })
    // 6 + 4 + 3 = 13
    expect(out).toEqual({ applied: true, expLoss: 13 })
    expect(ranges).toEqual([
      [1, 6],
      [1, 6],
    ])
  })

  it('막대 손실량도 대상 경험치로 자른다(magic7.c:507 MIN)', () => {
    const h = dispatch().resolve(SPELL_NO.SDREXP)!
    const { ctx } = itemCtx([6, 6], 'wand', { ndice: 2, sdice: 6, pdice: 100 })
    const out = h({
      caster: makeCaster({ level: 20 }),
      target: toCombatant(makeCreature({ experience: 50 })),
      ctx,
    })
    expect(out).toEqual({ applied: true, expLoss: 50 })
  })

  it('막대인데 itemDice가 없으면 던진다 — 명령 핸들러가 아이템 주사위를 넘겨야 한다', () => {
    const h = dispatch().resolve(SPELL_NO.SDREXP)!
    const { ctx } = itemCtx([], 'wand')
    expect(() => h({ caster: makeCaster(), target: toCombatant(makeCreature()), ctx })).toThrow(
      /itemDice/,
    )
  })

  it('두루마리는 사전 게이트가 거부하므로 효과에 닿으면 던진다(magic7.c:447-450)', () => {
    const h = dispatch().resolve(SPELL_NO.SDREXP)!
    const { ctx } = itemCtx([], 'scroll', { ndice: 1, sdice: 6, pdice: 0 })
    expect(() => h({ caster: makeCaster(), target: toCombatant(makeCreature()), ctx })).toThrow(
      /두루마리/,
    )
  })
})
