import type { GoldenFixture } from '../types.js'
import { makeManualFixture, writeFixtureFile } from './fixtureIo.js'
import { oracleChance } from './spellFailFixture.js'

// 재생성 명령이 `import { buildFixture, writeFixtureFile }`로 소비하므로 writer를 re-export한다.
export { writeFixtureFile }

/**
 * debuff_cast_target 골든 옮겨 적기-diff fixture 생성기 — manual 오라클.
 *
 * 플레이어가 몬스터에게 거는 디버프 6종의 CAST 대상 분기(`cmnd->num != 2`)를 오라클 함수마다
 * **탐색 단계를 빼고 문장 순서대로** 독립 옮겨 적는다(옮겨 적기 pass 2). 고정 대상은 마나 차감 위치,
 * `mrand`·`dice`·spell_fail 굴림 순서, 면역·반탄 분기, dur·loss 계산이다. 기존 fixture
 * (`debuff_duration.json`의 dur 공식, `spell_fail.json`의 chance)를 엮는 **순서**를 고정한다.
 *
 * 오라클 위치: befuddle magic3.c:667-810, blind magic8.c:182-291, fear magic8.c:299-423,
 * silence magic8.c:432-556, charm magic8.c:662-781, drain_exp magic7.c:423-526.
 *
 * expected는 이 파일의 oracleDebuffCast에서 계산한다 — server의 castDebuff·debuffEffects·spellFail을
 * import하지 않는다(anti-tautology). flag 값도 server 상수가 아닌 mtype.h 리터럴(MFEARS 47·MSILNC 48·
 * MBLIND 49·MCHARM 50·MBEFUD 51)로 쓴다. 포트와 공유하는 것은 spell_fail 옮겨 적기의 D6 관례 하나다 —
 * chance 표 밖 클래스(INVINCIBLE·CARETAKER·SUB_DM·DM)는 굴림을 소비하지 않고 성공한다(오라클은
 * `mrand(1,100)`을 먼저 굴리지만 magic.md D6). 그 관례는 `spellFailFixture.ts`의 oracleChance(오라클 쪽
 * 옮겨 적기)를 그대로 가져와 쓴다.
 *
 * SUT 소비 approve는 server가 담당한다(`packages/server/src/magic/castDebuff.test.ts`).
 *
 * ## 재생성 (수동 트리거)
 * `.js` 확장자 ESM re-export를 소비하므로 plain `node -e`는 `.js`→`.ts` 해석에 실패한다. TS 로더(tsx)로 실행한다:
 * ```
 * cd packages/shared
 * node ../server/node_modules/tsx/dist/cli.mjs --eval "import { buildFixture, writeFixtureFile } from './src/oracle/generators/debuffCastFixture.ts'; writeFixtureFile('./src/oracle/fixtures/debuff_cast.json', buildFixture(() => new Date('2026-12-10T00:00:00.000Z')))"
 * ```
 */

/** 디버프 주문 — 오라클 함수 이름과 1:1. */
type DebuffSpell = 'befuddle' | 'blind' | 'fear' | 'silence' | 'charm' | 'drainExp'

/** 케이스 입력 — 주문, 시전자, 대상(저항·고정·매혹불가 비트), 결정적 굴림 스크립트. */
export interface DebuffCastInput {
  readonly spell: DebuffSpell
  readonly caster: {
    readonly class: number
    readonly level: number
    /** bonus[intelligence]. */
    readonly intBonus: number
    readonly mpCurrent: number
  }
  readonly target: {
    readonly level: number
    readonly experience: number
    readonly mrmagi: boolean
    readonly mrbefd: boolean
    readonly mpermt: boolean
    readonly mnocha: boolean
  }
  /** 굴림 스크립트 — `mrand`·`dice`·spell_fail이 앞에서부터 하나씩 꺼낸다. */
  readonly rolls: readonly number[]
}

/** 케이스 기대값 — 결과 종류, 시전자 남은 마나, 굴림 소비 수, 반영 값(flag·dur·expLoss). */
export interface DebuffCastExpected {
  readonly kind: 'failed' | 'resisted' | 'applied'
  readonly mpAfter: number
  readonly rngConsumed: number
  readonly flag?: number
  readonly dur?: number
  readonly expLoss?: number
}

type DebuffCastCases = GoldenFixture<DebuffCastInput, DebuffCastExpected>['cases']

// mtype.h 몬스터 flag 리터럴 — server hexFlags를 참조하지 않는다.
const MFEARS = 47
const MSILNC = 48
const MBLIND = 49
const MCHARM = 50
const MBEFUD = 51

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

/** `dice(n,s,p)` — n회 꺼내 더하고 p를 더한다(s는 스크립트 값이 이미 반영하므로 쓰지 않는다). */
function dice(reader: RollReader, n: number, plus: number): number {
  return Array.from({ length: n }, () => reader.next()).reduce((sum, roll) => sum + roll, plus)
}

/** spell_fail — chance 표 밖(null)이면 굴리지 않고 성공(false), 아니면 1회 꺼내 `n > chance`면 실패(true). */
function spellFails(reader: RollReader, caster: DebuffCastInput['caster']): boolean {
  const chance = oracleChance(caster.class, caster.level, caster.intBonus)
  if (chance === null) return false
  return reader.next() > chance
}

type Outcome = Omit<DebuffCastExpected, 'rngConsumed'>

/** befuddle magic3.c:699-703(spell_fail·실패 차감) → :766-778(dur·차감·저항) → :783 MBEFUD. */
function befuddle(input: DebuffCastInput, reader: RollReader): Outcome {
  const { caster, target } = input
  if (spellFails(reader, caster)) return { kind: 'failed', mpAfter: caster.mpCurrent - 10 }
  const rolled = caster.intBonus + dice(reader, 2, 0)
  const mpAfter = caster.mpCurrent - 10
  const dur = target.mrmagi || target.mrbefd ? 3 : Math.max(5, rolled)
  return { kind: 'applied', mpAfter, flag: MBEFUD, dur }
}

/** blind magic8.c:215-219(spell_fail·실패 차감) → :221-223(차감) → :272 MBLIND. 타이머 없음. */
function blind(input: DebuffCastInput, reader: RollReader): Outcome {
  const { caster } = input
  if (spellFails(reader, caster)) return { kind: 'failed', mpAfter: caster.mpCurrent - 15 }
  return { kind: 'applied', mpAfter: caster.mpCurrent - 15, flag: MBLIND }
}

/** fear magic8.c:328-331(dur·차감) → :337-339(spell_fail) → :390-393(MPERMT 면역) → :395-404(MRMAGI·MFEARS). */
function fear(input: DebuffCastInput, reader: RollReader): Outcome {
  const { caster, target } = input
  const rolled = 600 + reader.next() * 10 + caster.intBonus * 150
  const mpAfter = caster.mpCurrent - 15
  if (spellFails(reader, caster)) return { kind: 'failed', mpAfter }
  if (target.mpermt) return { kind: 'resisted', mpAfter }
  const dur = target.mrmagi ? Math.trunc(rolled / 2) : rolled
  return { kind: 'applied', mpAfter, flag: MFEARS, dur }
}

/** silence magic8.c:466-469(dur 3600·차감) → :475-477(spell_fail) → :528-537(MRMAGI·MSILNC). */
function silence(input: DebuffCastInput, reader: RollReader): Outcome {
  const { caster, target } = input
  const base = 3600
  const mpAfter = caster.mpCurrent - 12
  if (spellFails(reader, caster)) return { kind: 'failed', mpAfter }
  const dur = target.mrmagi ? Math.trunc(base / 2) : base
  return { kind: 'applied', mpAfter, flag: MSILNC, dur }
}

/** charm magic8.c:688-690(dur, 탐색 전) → :742-743(차감) → :745-747(MRMAGI) → :748-756(반탄) → :773 MCHARM. */
function charm(input: DebuffCastInput, reader: RollReader): Outcome {
  const { caster, target } = input
  const rolled = 300 + reader.next() * 10 + caster.intBonus * 30
  const mpAfter = caster.mpCurrent - 15
  const dur = target.mrmagi ? Math.trunc(rolled / 2) : rolled
  if (caster.level < target.level || target.mnocha) return { kind: 'resisted', mpAfter }
  return { kind: 'applied', mpAfter, flag: MCHARM, dur }
}

/** drain_exp magic7.c:483-484(loss, 탐색 전) → :507 MIN(loss, exp). 마나 검사·차감 없음. */
function drainExp(input: DebuffCastInput, reader: RollReader): Outcome {
  const { caster, target } = input
  const n = l4(caster.level)
  const loss = dice(reader, n, 1) * 30
  return { kind: 'applied', mpAfter: caster.mpCurrent, expLoss: Math.min(loss, target.experience) }
}

const SPELL_BRANCHES: Readonly<
  Record<DebuffSpell, (input: DebuffCastInput, reader: RollReader) => Outcome>
> = {
  befuddle,
  blind,
  fear,
  silence,
  charm,
  drainExp,
}

/** 독립 옮겨 적기 — 입력 한 행의 CAST 대상 분기를 실행해 기대값을 만든다. 굴림 스크립트가 모자라면 던진다. */
export function oracleDebuffCast(input: DebuffCastInput): DebuffCastExpected {
  const reader = makeRollReader(input.rolls)
  const { kind, mpAfter, ...effect } = SPELL_BRANCHES[input.spell](input, reader)
  return { kind, mpAfter, rngConsumed: reader.consumed(), ...effect }
}

// ── 케이스 입력 조립 ──────────────────────────────────────────────────────────
// 클래스 리터럴(mtype.h): MAGE 5, INVINCIBLE 9, SUB_DM 11, DM 12. 시전자 마나는 30으로 통일한다.
const MAGE_L7: DebuffCastInput['caster'] = { class: 5, level: 7, intBonus: 0, mpCurrent: 30 }
const INVINCIBLE_L7: DebuffCastInput['caster'] = { class: 9, level: 7, intBonus: 0, mpCurrent: 30 }
const SUB_DM_L20: DebuffCastInput['caster'] = { class: 11, level: 20, intBonus: 0, mpCurrent: 30 }
const DM_L20: DebuffCastInput['caster'] = { class: 12, level: 20, intBonus: 0, mpCurrent: 30 }
const CHARM_CASTER: DebuffCastInput['caster'] = { class: 5, level: 10, intBonus: 0, mpCurrent: 30 }

const PLAIN: DebuffCastInput['target'] = {
  level: 5,
  experience: 1000,
  mrmagi: false,
  mrbefd: false,
  mpermt: false,
  mnocha: false,
}

function target(overrides: Partial<DebuffCastInput['target']>): DebuffCastInput['target'] {
  return { ...PLAIN, ...overrides }
}

function makeCase(
  spell: DebuffSpell,
  caster: DebuffCastInput['caster'],
  tgt: DebuffCastInput['target'],
  rolls: readonly number[],
  note: string,
): DebuffCastCases[number] {
  const input: DebuffCastInput = { spell, caster, target: tgt, rolls }
  return { input, expected: oracleDebuffCast(input), note }
}

/**
 * 케이스 24행을 조립한다(주문별 성공 1행 이상, spell_fail 실패, MRMAGI 반감, 혼동 단축·하한,
 * 공포 MPERMT 면역, 이혼대법 반탄 두 경우와 동레벨 성공, 백치술 절단).
 * MAGE L7 int0의 spell_fail chance는 (2+0)*5+75 = 85다.
 */
export function buildCases(): DebuffCastCases {
  return [
    // 혼동 6 — spell_fail이 dur 굴림보다 먼저(magic3.c:699 → :767).
    makeCase(
      'befuddle',
      MAGE_L7,
      PLAIN,
      [1, 3, 4],
      'MAGE 성공: spell_fail 1≤85, dur 0+3+4=7, 마나 10 차감',
    ),
    makeCase(
      'befuddle',
      MAGE_L7,
      PLAIN,
      [100],
      'MAGE 실패: 100>85, 실패 분기에서 마나 10 차감(magic3.c:700-701)',
    ),
    makeCase('befuddle', MAGE_L7, PLAIN, [1, 1, 1], 'MAX(5,·) 하한: dur 2 → 5'),
    makeCase(
      'befuddle',
      MAGE_L7,
      target({ mrmagi: true }),
      [1, 3, 4],
      'MRMAGI 대상: dur 3(굴림은 소비)',
    ),
    makeCase(
      'befuddle',
      MAGE_L7,
      target({ mrbefd: true }),
      [1, 3, 4],
      'MRBEFD 대상: dur 3(굴림은 소비)',
    ),
    makeCase(
      'befuddle',
      DM_L20,
      PLAIN,
      [3, 4],
      'DM 시전자: chance 표 밖이라 spell_fail 무굴림(D6)',
    ),
    // 실명 3 — 굴림은 spell_fail뿐.
    makeCase(
      'blind',
      SUB_DM_L20,
      PLAIN,
      [],
      'SUB_DM 성공: spell_fail 무굴림, 마나 15 차감, MBLIND',
    ),
    makeCase('blind', DM_L20, PLAIN, [], 'DM 성공: spell_fail 무굴림, 마나 15 차감, MBLIND'),
    makeCase(
      'blind',
      MAGE_L7,
      PLAIN,
      [100],
      'MAGE spell_fail 실패(마나 15 차감) — 라이브에서는 class<SUB_DM 게이트가 먼저 막아 도달 불가',
    ),
    // 공포 5 — dur 굴림 뒤 spell_fail(magic8.c:329 → :337), MPERMT 면역은 그 뒤(:390).
    makeCase('fear', MAGE_L7, PLAIN, [5, 1], 'MAGE 성공: dur 600+5*10=650, MFEARS'),
    makeCase(
      'fear',
      MAGE_L7,
      PLAIN,
      [5, 100],
      'MAGE 실패: dur 굴림 뒤 spell_fail 실패, 마나는 이미 차감',
    ),
    makeCase('fear', MAGE_L7, target({ mrmagi: true }), [5, 1], 'MRMAGI 반감: 650/2=325'),
    makeCase(
      'fear',
      MAGE_L7,
      target({ mpermt: true }),
      [5, 1],
      'MPERMT 면역: dur·spell_fail 굴림 2회 소비 뒤 resisted',
    ),
    makeCase(
      'fear',
      INVINCIBLE_L7,
      target({ mpermt: true }),
      [5],
      'MPERMT 면역 + INVINCIBLE: spell_fail 무굴림이라 굴림 1회',
    ),
    // 봉합구 3 — dur 3600 고정(굴림 없음), spell_fail은 차감 뒤.
    makeCase('silence', SUB_DM_L20, PLAIN, [], 'SUB_DM 성공: 굴림 0, dur 3600, MSILNC'),
    makeCase('silence', SUB_DM_L20, target({ mrmagi: true }), [], 'MRMAGI 반감: 3600/2=1800'),
    makeCase(
      'silence',
      MAGE_L7,
      PLAIN,
      [100],
      'MAGE spell_fail 실패: 굴림 1, 마나 12 차감 — 라이브에서는 class<SUB_DM 게이트가 먼저 막아 도달 불가',
    ),
    // 이혼대법 4 — dur 굴림은 탐색 전, 차감은 탐색 뒤, spell_fail 없음.
    makeCase(
      'charm',
      CHARM_CASTER,
      target({ level: 10 }),
      [10],
      '동레벨 성공: dur 300+10*10=400, MCHARM',
    ),
    makeCase(
      'charm',
      CHARM_CASTER,
      target({ level: 11 }),
      [10],
      '반탄: 시전자 레벨 < 대상 레벨, 마나 15 차감',
    ),
    makeCase(
      'charm',
      CHARM_CASTER,
      target({ level: 10, mnocha: true }),
      [10],
      '반탄: MNOCHA, 마나 15 차감',
    ),
    makeCase(
      'charm',
      CHARM_CASTER,
      target({ level: 10, mrmagi: true }),
      [10],
      'MRMAGI 반감: 400/2=200',
    ),
    // 백치술 3 — DM L20의 L4=5, loss = dice(5,5,1)*30. 마나·spell_fail 없음.
    makeCase('drainExp', DM_L20, PLAIN, [1, 1, 1, 1, 1], 'DM L20: dice(5,5,1)=6 → 180'),
    makeCase(
      'drainExp',
      DM_L20,
      target({ experience: 100 }),
      [1, 1, 1, 1, 1],
      'MIN(loss, exp) 절단: 180 → 100',
    ),
    makeCase(
      'drainExp',
      DM_L20,
      target({ experience: 0 }),
      [1, 1, 1, 1, 1],
      '경험치 0 대상: expLoss 0',
    ),
  ]
}

/** 케이스를 골든 fixture로 감싼다. `generatedAt`은 주입 clock으로 결정적 스탬프. */
export function buildFixture(
  clock: () => Date,
): GoldenFixture<DebuffCastInput, DebuffCastExpected> {
  return makeManualFixture(
    'debuff_cast_target',
    'magic3.c:667-810, magic7.c:423-526, magic8.c:182-291·299-423·432-556·662-781',
    buildCases(),
    clock,
  )
}
