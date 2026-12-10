import type { GoldenFixture } from '../types.js'
import { makeManualFixture, writeFixtureFile } from './fixtureIo.js'
import { oracleChance } from './spellFailFixture.js'

// 재생성 명령이 `import { buildFixture, writeFixtureFile }`로 소비하므로 writer를 re-export한다.
export { writeFixtureFile }

/**
 * buff_cast 골든 옮겨 적기-diff fixture 생성기 — manual 오라클.
 *
 * 플레이어가 자기 또는 같은 방 플레이어에게 거는 버프 14종의 CAST 분기를 오라클 함수마다 **대상 탐색을
 * 빼고 문장 순서대로** 독립 옮겨 적는다(옮겨 적기 pass 2). 열네 함수의 골격은 같다 — 마나 검사 →
 * 습득 검사 → spell_fail(선악감지 없음, 실패면 마나 차감) → (은둔법만) 방 몬스터 적대 검사 → 분기 안
 * 마나 차감 → `interval`. 고정 대상은 이 순서와 차감 위치, 굴림 수, dur이다. 기존 fixture
 * (`buff_duration.json`의 표준 dur 공식, `spell_fail.json`의 chance)를 엮는 **순서**를 고정한다.
 *
 * 오라클 위치: light magic2.c:284-326, protection magic2.c:336-452, bless magic3.c:20-145,
 * invisibility magic3.c:407-538, detectinvis magic4.c:20-133, detectmagic magic4.c:142-253,
 * levitate magic5.c:480-568, resist_fire magic5.c:578-668, fly magic5.c:679-769,
 * resist_magic magic6.c:20-111, know_alignment magic6.c:120-207, resist_cold magic7.c:18-110,
 * breathe_water magic7.c:121-212, earth_shield magic7.c:223-313.
 *
 * ## 특수 dur 3종 (A6 §11 divergence)
 * 옮겨 적기는 as-shipped 식(발광 600 고정, 은둔법 `1200+B*600`, 부양술 `2400+B*600`)을 그대로 둔다.
 * 기대값 `dur`에는 포트가 확정한 A6 §11 복원값(발광 `300+L4*300+(RPMEXT?600:0)`, 은둔법·부양술 MAX(300)
 * 하한)을 싣는다. 두 값이 다른 행은 note에 `A6 §11 divergence`와 as-shipped 값을 자동으로 붙인다.
 * 복원 결정을 되돌리면(스펙 OQ3) 기대값만 as-shipped로 바꾸면 된다.
 *
 * expected는 이 파일에서 계산한다 — server의 castBuff·buffEffects·spellDuration·spellFail을 import하지
 * 않는다(anti-tautology). 클래스도 server 상수가 아닌 mtype.h 리터럴로 쓴다. 포트와 공유하는 것은
 * spell_fail 옮겨 적기의 D6 관례 하나다 — chance 표 밖 클래스(INVINCIBLE·CARETAKER·SUB_DM·DM)는 굴림을
 * 소비하지 않고 성공한다. 그 관례는 `spellFailFixture.ts`의 oracleChance를 그대로 가져와 쓴다.
 *
 * 마나 검사(`mpcur < 비용`)와 습득 검사는 포트에서 게이트 ⑧이 맡는다. fixture 행은 그 뒤만 다루므로
 * 마나가 모자란 입력은 옮겨 적기 오류로 보고 던진다.
 *
 * SUT 소비 approve는 server가 담당한다(`packages/server/src/magic/castBuff.test.ts`).
 *
 * ## 재생성 (수동 트리거)
 * `.js` 확장자 ESM re-export를 소비하므로 plain `node -e`는 `.js`→`.ts` 해석에 실패한다. TS 로더(tsx)로 실행한다:
 * ```
 * cd packages/shared
 * node ../server/node_modules/tsx/dist/cli.mjs --eval "import { buildFixture, writeFixtureFile } from './src/oracle/generators/buffCastFixture.ts'; writeFixtureFile('./src/oracle/fixtures/buff_cast.json', buildFixture(() => new Date('2026-12-10T00:00:00.000Z')))"
 * ```
 */

/** 버프 주문 — 서버 규칙 표의 `effect` 값과 1:1. */
type BuffSpell =
  | 'light'
  | 'protection'
  | 'bless'
  | 'invisibility'
  | 'detectInvisible'
  | 'detectMagic'
  | 'levitate'
  | 'resistFire'
  | 'fly'
  | 'resistMagic'
  | 'knowAlignment'
  | 'resistCold'
  | 'breatheWater'
  | 'earthShield'

/** 케이스 입력 — 주문, 시전자, 시전 방 RPMEXT, 은둔법 전투 검사 결과, 결정적 굴림 스크립트. */
export interface BuffCastInput {
  readonly spell: BuffSpell
  readonly caster: {
    readonly class: number
    readonly level: number
    /** bonus[intelligence]. */
    readonly intBonus: number
    readonly mpCurrent: number
  }
  readonly rpmext: boolean
  /** 방 몬스터 중 하나라도 시전자를 적으로 두는지(`is_enm_crt`). 은둔법만 본다. */
  readonly inCombat: boolean
  /** 굴림 스크립트 — spell_fail이 앞에서부터 하나씩 꺼낸다. */
  readonly rolls: readonly number[]
}

/** 케이스 기대값 — 결과 종류, 시전자 남은 마나, 굴림 소비 수, 적용 dur(applied만). */
export interface BuffCastExpected {
  readonly kind: 'failed' | 'rejected' | 'applied'
  readonly mpAfter: number
  readonly rngConsumed: number
  readonly dur?: number
}

type BuffCastCases = GoldenFixture<BuffCastInput, BuffCastExpected>['cases']
type Caster = BuffCastInput['caster']

// mtype.h 클래스 리터럴 — server 상수를 참조하지 않는다.
const CLERIC = 3
const FIGHTER = 4
const MAGE = 5
const PALADIN = 6
const DM = 12

/** 굴림 스크립트 리더 — 꺼낸 수를 센다. 스크립트가 모자라면 던진다(옮겨 적기 오류를 숨기지 않는다). */
interface RollReader {
  readonly next: () => number
  readonly consumed: () => number
}

function makeRollReader(rolls: readonly number[]): RollReader {
  let index = 0
  return {
    next: () => {
      const value = rolls[index]
      if (value === undefined) throw new Error(`굴림 스크립트 부족: ${index + 1}번째 굴림이 없다`)
      index += 1
      return value
    },
    consumed: () => index,
  }
}

/** C 정수 나눗셈 L4 = (level+3)/4. */
function l4(level: number): number {
  return Math.trunc((level + 3) / 4)
}

/** spell_fail — chance 표 밖(null)이면 굴리지 않고 성공(false), 아니면 1회 꺼내 `n > chance`면 실패(true). */
function spellFails(reader: RollReader, caster: Caster): boolean {
  const chance = oracleChance(caster.class, caster.level, caster.intBonus)
  if (chance === null) return false
  return reader.next() > chance
}

/** `MAX(300, base + B*600)` — 표준 버프의 하한 붙은 base 항. */
function flooredBase(base: number, caster: Caster): number {
  return Math.max(300, base + caster.intBonus * 600)
}

/** 클래스 보너스 `60*L4` — 시전자 클래스가 목록에 있을 때만. */
function classBonus(caster: Caster, classes: readonly number[]): number {
  return classes.includes(caster.class) ? 60 * l4(caster.level) : 0
}

/** 오라클 함수 한 개의 CAST 분기에서 옮겨 적은 값. */
interface OracleBranch {
  /** `mpcur < 비용` 검사와 두 차감 위치의 비용. */
  readonly cost: number
  /** spell_fail 호출 여부 — 선악감지만 false. */
  readonly failRoll: boolean
  /** 은둔법만 — spell_fail 뒤 방 몬스터 적대 검사(magic3.c:439-447). */
  readonly combatCheck: boolean
  /** as-shipped `interval`(CAST, 자기 분기). RPMEXT 가산 포함. */
  readonly interval: (caster: Caster, rpmext: boolean) => number
}

const BRANCHES: Readonly<Record<BuffSpell, OracleBranch>> = {
  // light magic2.c:293(마나 5) → :302-306(spell_fail, :304 차감) → :311 차감 → :316-317 interval.
  // `300L+L4*300L + (RPMEXT) ? 600L : 0`은 연산자 우선순위로 `(합) ? 600 : 0` — 합이 0이 될 수 없어 항상 600.
  light: {
    cost: 5,
    failRoll: true,
    combatCheck: false,
    interval: (c, rpmext) => (300 + l4(c.level) * 300 + (rpmext ? 1 : 0) !== 0 ? 600 : 0),
  },
  // protection magic2.c:350 → :360-364 → :374-384 MAX(300,1200+B*600) + CLERIC·PALADIN 60*L4, :380 차감, RPMEXT 800.
  protection: {
    cost: 10,
    failRoll: true,
    combatCheck: false,
    interval: (c, rpmext) =>
      flooredBase(1200, c) + classBonus(c, [CLERIC, PALADIN]) + (rpmext ? 800 : 0),
  },
  // bless magic3.c:34 → :45-49 → :59-70 protection과 같은 식, :65 차감.
  bless: {
    cost: 10,
    failRoll: true,
    combatCheck: false,
    interval: (c, rpmext) =>
      flooredBase(1200, c) + classBonus(c, [CLERIC, PALADIN]) + (rpmext ? 800 : 0),
  },
  // invisibility magic3.c:422 → :433-437 → :439-447 적대 검사(마나 불변) → :454-464 `1200+B*600`(MAX 없음)
  // + MAGE 60*L4, :459 차감, RPMEXT 600.
  invisibility: {
    cost: 15,
    failRoll: true,
    combatCheck: true,
    interval: (c, rpmext) => 1200 + c.intBonus * 600 + classBonus(c, [MAGE]) + (rpmext ? 600 : 0),
  },
  // detectinvis magic4.c:34 → :44-48 → :55-65 MAX(300,…) + MAGE 60*L4, :60 차감, RPMEXT 600.
  detectInvisible: {
    cost: 10,
    failRoll: true,
    combatCheck: false,
    interval: (c, rpmext) => flooredBase(1200, c) + classBonus(c, [MAGE]) + (rpmext ? 600 : 0),
  },
  // detectmagic magic4.c:156 → :165-169 → :176-185 detectinvis와 같은 식, :181 차감.
  detectMagic: {
    cost: 10,
    failRoll: true,
    combatCheck: false,
    interval: (c, rpmext) => flooredBase(1200, c) + classBonus(c, [MAGE]) + (rpmext ? 600 : 0),
  },
  // levitate magic5.c:492 → :501-505 → :514 차감 → :515-520 `2400+B*600`(MAX 없음), RPMEXT 800.
  levitate: {
    cost: 10,
    failRoll: true,
    combatCheck: false,
    interval: (c, rpmext) => 2400 + c.intBonus * 600 + (rpmext ? 800 : 0),
  },
  // resist_fire magic5.c:590 → :599-603 → :612 차감 → :613-618 MAX(300,…), RPMEXT 800.
  resistFire: {
    cost: 12,
    failRoll: true,
    combatCheck: false,
    interval: (c, rpmext) => flooredBase(1200, c) + (rpmext ? 800 : 0),
  },
  // fly magic5.c:691 → :700-704 → :713 차감 → :714-719 MAX(300,…), RPMEXT 600.
  fly: {
    cost: 15,
    failRoll: true,
    combatCheck: false,
    interval: (c, rpmext) => flooredBase(1200, c) + (rpmext ? 600 : 0),
  },
  // resist_magic magic6.c:32 → :41-45 → :54 차감 → :55-60 MAX(300,…), RPMEXT 800.
  resistMagic: {
    cost: 12,
    failRoll: true,
    combatCheck: false,
    interval: (c, rpmext) => flooredBase(1200, c) + (rpmext ? 800 : 0),
  },
  // know_alignment magic6.c:132 → (spell_fail 없음) → :149 차감 → :150-155 MAX(300,…), RPMEXT 800.
  knowAlignment: {
    cost: 6,
    failRoll: false,
    combatCheck: false,
    interval: (c, rpmext) => flooredBase(1200, c) + (rpmext ? 800 : 0),
  },
  // resist_cold magic7.c:30 → :39-43 → :54 차감 → :55-60 MAX(300,…), RPMEXT 800.
  resistCold: {
    cost: 12,
    failRoll: true,
    combatCheck: false,
    interval: (c, rpmext) => flooredBase(1200, c) + (rpmext ? 800 : 0),
  },
  // breathe_water magic7.c:133 → :142-146 → :156 차감 → :157-162 MAX(300,…), RPMEXT 800.
  breatheWater: {
    cost: 12,
    failRoll: true,
    combatCheck: false,
    interval: (c, rpmext) => flooredBase(1200, c) + (rpmext ? 800 : 0),
  },
  // earth_shield magic7.c:235 → :244-248 → :257 차감 → :258-263 MAX(300,…), RPMEXT 800.
  earthShield: {
    cost: 12,
    failRoll: true,
    combatCheck: false,
    interval: (c, rpmext) => flooredBase(1200, c) + (rpmext ? 800 : 0),
  },
}

/**
 * A6 §11 복원값 — 특수 dur 3종만 as-shipped와 다르다(docs/specs/magic-progression.md:107-109).
 * 발광은 의도된 스케일식, 은둔법·부양술은 base 항에 MAX(300) 하한을 건 뒤 보너스를 더한다.
 * 그 밖의 주문은 as-shipped 그대로다.
 */
function restoredDur(input: BuffCastInput, asShipped: number): number {
  const { caster, rpmext } = input
  switch (input.spell) {
    case 'light':
      return 300 + l4(caster.level) * 300 + (rpmext ? 600 : 0)
    case 'invisibility':
      return flooredBase(1200, caster) + classBonus(caster, [MAGE]) + (rpmext ? 600 : 0)
    case 'levitate':
      return flooredBase(2400, caster) + (rpmext ? 800 : 0)
    default:
      return asShipped
  }
}

/** 기대값과 as-shipped dur — note의 divergence 표기에 as-shipped 값이 필요하다. */
interface OracleOutcome {
  readonly expected: BuffCastExpected
  readonly asShippedDur?: number
}

/** 공통 골격 — 마나 검사 → spell_fail → (은둔법) 적대 검사 → 차감 → interval. */
function runBranch(input: BuffCastInput): OracleOutcome {
  const { caster } = input
  const branch = BRANCHES[input.spell]
  if (caster.mpCurrent < branch.cost) {
    throw new Error(`마나 부족 입력(${caster.mpCurrent} < ${branch.cost})은 게이트 ⑧ 영역이다`)
  }
  const reader = makeRollReader(input.rolls)
  const settle = (kind: BuffCastExpected['kind'], mpAfter: number): BuffCastExpected => ({
    kind,
    mpAfter,
    rngConsumed: reader.consumed(),
  })
  if (branch.failRoll && spellFails(reader, caster)) {
    return { expected: settle('failed', caster.mpCurrent - branch.cost) }
  }
  if (branch.combatCheck && input.inCombat) {
    return { expected: settle('rejected', caster.mpCurrent) }
  }
  const asShippedDur = branch.interval(caster, input.rpmext)
  const dur = restoredDur(input, asShippedDur)
  return {
    expected: { ...settle('applied', caster.mpCurrent - branch.cost), dur },
    asShippedDur,
  }
}

/** 독립 옮겨 적기 — 입력 한 행의 CAST 분기를 실행해 기대값을 만든다. 굴림 부족·마나 부족이면 던진다. */
export function oracleBuffCast(input: BuffCastInput): BuffCastExpected {
  return runBranch(input).expected
}

// ── 케이스 입력 조립 ──────────────────────────────────────────────────────────
// 기본 시전자는 FIGHTER L8 int0(클래스 보너스 없음, chance (2+0)*5+10 = 20), 마나 30.
const FIGHTER_L8: Caster = { class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 }
const MAGE_L8: Caster = { ...FIGHTER_L8, class: MAGE }
const SUCCESS = [1] as const
const FAIL = [100] as const

interface CaseSpec {
  readonly caster?: Caster
  readonly rpmext?: boolean
  readonly inCombat?: boolean
}

function makeCase(
  spell: BuffSpell,
  rolls: readonly number[],
  note: string,
  spec: CaseSpec = {},
): BuffCastCases[number] {
  const input: BuffCastInput = {
    spell,
    caster: spec.caster ?? FIGHTER_L8,
    rpmext: spec.rpmext ?? false,
    inCombat: spec.inCombat ?? false,
    rolls,
  }
  const { expected, asShippedDur } = runBranch(input)
  const diverges = asShippedDur !== undefined && asShippedDur !== expected.dur
  const marked = diverges ? `${note} — A6 §11 divergence: as-shipped ${asShippedDur}` : note
  return { input, expected, note: marked }
}

/** 선악감지를 뺀 13주문 — spell_fail 실패 행 대상. */
const FAIL_ROLL_SPELLS: readonly BuffSpell[] = (Object.keys(BRANCHES) as BuffSpell[]).filter(
  (spell) => BRANCHES[spell].failRoll,
)

/** (A) 주문마다 성공 1행 — 선악감지는 굴림 없음. */
function successCases(): BuffCastCases {
  return (Object.keys(BRANCHES) as BuffSpell[]).map((spell) =>
    BRANCHES[spell].failRoll
      ? makeCase(spell, SUCCESS, 'FIGHTER L8 int0 성공: spell_fail 1≤20, 마나 차감')
      : makeCase(spell, [], 'FIGHTER L8 int0 성공: spell_fail 호출 없음(굴림 0), 마나 차감'),
  )
}

/** (B) spell_fail 실패 13행 — 실패 분기에서 마나를 차감한다. */
function failCases(): BuffCastCases {
  return FAIL_ROLL_SPELLS.map((spell) =>
    makeCase(spell, FAIL, 'FIGHTER 실패: 100>20, 실패 분기에서 마나 차감(대상 탐색 전)'),
  )
}

/**
 * 케이스 42행을 조립한다 — (A) 성공 14, (B) spell_fail 실패 13, (C) 클래스 보너스 5, (D) 표준 하한 1,
 * (E) 특수 하한 divergence 2, (F) RPMEXT 3, (G) 은둔법 전투 중 거부 1, (H) 전투 중 spell_fail 실패 1,
 * (I) 은둔법 외 inCombat 무시 1, (J) chance 표 밖 DM 1.
 */
export function buildCases(): BuffCastCases {
  return [
    ...successCases(),
    ...failCases(),
    // (C) 클래스 보너스 +60*L4 = 120.
    makeCase('protection', SUCCESS, 'CLERIC 보너스 +60*L4: 1200+120', {
      caster: { ...FIGHTER_L8, class: CLERIC },
    }),
    makeCase('bless', SUCCESS, 'PALADIN 보너스 +60*L4: 1200+120', {
      caster: { ...FIGHTER_L8, class: PALADIN },
    }),
    makeCase('invisibility', SUCCESS, 'MAGE 보너스 +60*L4: 1200+120', { caster: MAGE_L8 }),
    makeCase('detectInvisible', SUCCESS, 'MAGE 보너스 +60*L4: 1200+120', { caster: MAGE_L8 }),
    makeCase('detectMagic', SUCCESS, 'MAGE 보너스 +60*L4: 1200+120', { caster: MAGE_L8 }),
    // (D) 표준식 하한.
    makeCase('resistFire', SUCCESS, 'B=-2 표준 하한: MAX(300, 1200-1200)=300(chance 10)', {
      caster: { ...FIGHTER_L8, intBonus: -2 },
    }),
    // (E) 특수 하한 — as-shipped에는 MAX가 없다.
    makeCase('invisibility', SUCCESS, 'B=-2 복원 하한: MAX(300, 0)=300(chance 10)', {
      caster: { ...FIGHTER_L8, intBonus: -2 },
    }),
    makeCase('levitate', SUCCESS, 'B=-4 복원 하한: MAX(300, 0)=300(MAGE chance 65)', {
      caster: { ...MAGE_L8, intBonus: -4 },
    }),
    // (F) RPMEXT.
    makeCase('fly', SUCCESS, 'RPMEXT +600: 1800', { rpmext: true }),
    makeCase('resistFire', SUCCESS, 'RPMEXT +800: 2000', { rpmext: true }),
    makeCase('light', SUCCESS, 'RPMEXT 복원 +600: 900+600', { rpmext: true }),
    // (G)·(H) 은둔법 전투 검사는 spell_fail 뒤(magic3.c:433 → :439).
    makeCase('invisibility', SUCCESS, 'MAGE 전투 중: spell_fail 1≤85 통과 뒤 거부, 마나 불변', {
      caster: MAGE_L8,
      inCombat: true,
    }),
    makeCase('invisibility', FAIL, 'MAGE 전투 중 spell_fail 실패(100>85): failed, 마나 15 차감', {
      caster: MAGE_L8,
      inCombat: true,
    }),
    // (I) 은둔법 외 주문은 적대 검사가 없다.
    makeCase('protection', SUCCESS, '수호진 전투 중: 적대 검사 없음 → applied', {
      inCombat: true,
    }),
    // (J) chance 표 밖 클래스 — spell_fail 무굴림(D6).
    makeCase('protection', [], 'DM 시전자: chance 표 밖이라 spell_fail 무굴림(D6)', {
      caster: { ...FIGHTER_L8, class: DM },
    }),
  ]
}

/** 케이스를 골든 fixture로 감싼다. `generatedAt`은 주입 clock으로 결정적 스탬프. */
export function buildFixture(clock: () => Date): GoldenFixture<BuffCastInput, BuffCastExpected> {
  return makeManualFixture(
    'buff_cast',
    'magic2.c:284-326·336-452, magic3.c:20-145·407-538, magic4.c:20-133·142-253, ' +
      'magic5.c:480-568·578-668·679-769, magic6.c:20-111·120-207, magic7.c:18-110·121-212·223-313',
    buildCases(),
    clock,
  )
}
