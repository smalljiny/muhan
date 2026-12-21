import { bonusOf } from '../../stats/index.js'
import type { GoldenFixture } from '../types.js'
import { makeManualFixture, writeFixtureFile } from './fixtureIo.js'

// 재생성 명령이 `import { buildFixture, writeFixtureFile }`로 소비하므로 writer를 re-export한다.
export { writeFixtureFile }

/**
 * melee_skill 골든 옮겨 적기-diff fixture 생성기 — manual 오라클.
 *
 * 직업 전투 기술 원본 식을 **독립**으로 다시 옮겨 적는다(옮겨 적기 pass 2). SUT는 server
 * `combat/meleeSkill.ts`(pass 1)이고, approve는 server `combat/meleeSkill.fixture.test.ts`가 맡는다.
 * expected는 이 파일의 오라클에서 계산한다 — server를 import하지 않는다(anti-tautology).
 * `bonusOf`는 shared lookup DATA(`bonus[64]`)라 소비해도 tautology가 아니다.
 *
 * 원본 식(circle(L) = (L+3)/4, 모든 `/`와 `* 1.5`의 int 대입은 C 절사 = Math.trunc):
 *   - 교란 성공률 command8.c:430-436
 *     `50 + Δcircle*10 + Δbonus[dex]*2`, 몬스터 MUNDED면 `−(5 + circle(대상)*2)`, `MIN(80)`,
 *     MNOCIR 또는 공격자 PBLIND면 1
 *   - 맹공 성공률 command8.c:608-614
 *     `50 + Δcircle*10 + bonus[str]*3 + Δbonus[dex]*2 (+5 BARBARIAN)`, `MIN(85)`, PBLIND면 `MIN(20)`
 *   - 차기 성공률 command8.c:1273-1280 — 맹공 식 + `class > INVINCIBLE`이면 +5
 *   - 기습 피해 command7.c:481-488 — `mdice(무기)` 뒤 THIEF `× (mrand(20,35)/10)`, 그 외 ×5
 *   - 맹공 피해 command8.c:636-660 — 무기 `mdice*1.5`, 맨손 `mdice(자기)*3` →
 *     BARBARIAN `mrand(1,100) > 50`이면 `n*1.5`, FIGHTER `mrand(1,100) > 50`이면 `n*3` →
 *     `m = MIN(hpcur, n)` → FIGHTER `n = MAX(hpcur/4, n)`
 *
 * 피해 케이스는 굴림값 `rolls`를 담는다. 오라클은 원본 굴림 순서대로 `rolls`를 소비하며(범위 밖·
 * 소진·남음은 throw), server approve는 같은 `rolls`를 스크립트 rng로 재생해 대조한다.
 *
 * ## 재생성 (수동 트리거)
 * `.js` 확장자 ESM re-export를 소비하므로 TS 로더(tsx)로 실행한다:
 * ```
 * cd packages/shared
 * node ../server/node_modules/tsx/dist/cli.mjs --eval "import { buildFixture, writeFixtureFile } from './src/oracle/generators/meleeSkillFixture.ts'; writeFixtureFile('./src/oracle/fixtures/melee_skill.json', buildFixture(() => new Date('2026-12-21T00:00:00.000Z')))"
 * ```
 */

// 원본 클래스 번호(mtype.h) — server constants를 import하지 않고 리터럴로 둔다.
const ASSASSIN = 1
const BARBARIAN = 2
const FIGHTER = 4
const THIEF = 8
const INVINCIBLE = 9

interface Dice {
  readonly ndice: number
  readonly sdice: number
  readonly pdice: number
}

/** 성공률 입력 — 공격자는 유효 능력치, 대상 MUNDED·MNOCIR는 비트 대신 boolean. */
interface ChanceInput {
  readonly op: 'circle_chance' | 'bash_chance' | 'kick_chance'
  readonly attacker: {
    readonly level: number
    readonly dexterity: number
    readonly effectiveStrength: number
    readonly class: number
    readonly blind: boolean
  }
  readonly target: {
    readonly kind: 'monster' | 'player'
    readonly level: number
    readonly dexterity: number
    readonly munded: boolean
    readonly nocir: boolean
  }
}

interface BackstabDamageInput {
  readonly op: 'backstab_damage'
  readonly dice: Dice
  readonly attackerClass: number
  readonly rolls: readonly number[]
}

interface BashDamageInput {
  readonly op: 'bash_damage'
  readonly weapon: Dice | null
  readonly selfDice: Dice
  readonly attackerClass: number
  readonly targetHp: number
  readonly rolls: readonly number[]
}

export type MeleeSkillInput = ChanceInput | BackstabDamageInput | BashDamageInput
export interface BashDamageOutput {
  readonly damage: number
  readonly ledgerAmount: number
}
export type MeleeSkillOutput = number | BashDamageOutput

/** 옮겨 적은 식 묶음 — 테스트가 식 하나를 바꿔 끼워 `+1` 음성 대조를 한다. */
export interface MeleeSkillOracle {
  readonly circleChance: (i: ChanceInput) => number
  readonly bashChance: (i: ChanceInput) => number
  readonly kickChance: (i: ChanceInput) => number
  readonly backstabDamage: (i: BackstabDamageInput) => number
  readonly bashDamage: (i: BashDamageInput) => BashDamageOutput
}

/** 원본 `(level+3)/4`. */
function circle(level: number): number {
  return Math.trunc((level + 3) / 4)
}

/** `rolls`를 원본 순서대로 꺼낸다 — `mrand(min,max)` 범위 밖·소진이면 throw, `end()`는 남으면 throw. */
function rollCursor(rolls: readonly number[]) {
  let i = 0
  return {
    mrand(min: number, max: number): number {
      const v = rolls[i]
      if (v === undefined) throw new Error(`굴림 소진: ${rolls.length}개 초과 호출`)
      if (v < min || v > max) throw new Error(`굴림 범위 밖: ${v} ∉ [${min}, ${max}]`)
      i += 1
      return v
    },
    mdice(d: Dice): number {
      let total = d.pdice
      for (let k = 0; k < d.ndice; k += 1) total += this.mrand(1, d.sdice)
      return total
    },
    end(): void {
      if (i !== rolls.length) throw new Error(`남은 굴림: ${rolls.length - i}개`)
    },
  }
}

/** 맹공·차기 공통 머리(command8.c:608-611·1273-1276). */
function strikeHead(i: ChanceInput): number {
  const a = i.attacker
  const t = i.target
  let chance =
    50 +
    (circle(a.level) - circle(t.level)) * 10 +
    bonusOf(a.effectiveStrength) * 3 +
    (bonusOf(a.dexterity) - bonusOf(t.dexterity)) * 2
  if (a.class === BARBARIAN) chance += 5
  return chance
}

/** 맹공·차기 공통 꼬리(command8.c:612-614·1278-1280). */
function strikeTail(i: ChanceInput, chance: number): number {
  const capped = Math.min(85, chance)
  return i.attacker.blind ? Math.min(20, capped) : capped
}

export const MELEE_SKILL_ORACLE: MeleeSkillOracle = {
  circleChance(i) {
    const a = i.attacker
    const t = i.target
    let chance =
      50 +
      (circle(a.level) - circle(t.level)) * 10 +
      (bonusOf(a.dexterity) - bonusOf(t.dexterity)) * 2
    if (t.kind === 'monster' && t.munded) chance -= 5 + circle(t.level) * 2
    chance = Math.min(80, chance)
    return t.nocir || a.blind ? 1 : chance
  },
  bashChance: (i) => strikeTail(i, strikeHead(i)),
  kickChance: (i) => strikeTail(i, strikeHead(i) + (i.attacker.class > INVINCIBLE ? 5 : 0)),
  backstabDamage(i) {
    const r = rollCursor(i.rolls)
    let n = r.mdice(i.dice)
    n = i.attackerClass === THIEF ? n * Math.trunc(r.mrand(20, 35) / 10) : n * 5
    r.end()
    return n
  },
  bashDamage(i) {
    const r = rollCursor(i.rolls)
    let n = i.weapon !== null ? Math.trunc(r.mdice(i.weapon) * 1.5) : r.mdice(i.selfDice) * 3
    if (i.attackerClass === BARBARIAN && r.mrand(1, 100) > 50) n = Math.trunc(n * 1.5)
    if (i.attackerClass === FIGHTER && r.mrand(1, 100) > 50) n = n * 3
    const ledgerAmount = Math.min(i.targetHp, n)
    if (i.attackerClass === FIGHTER) n = Math.max(Math.trunc(i.targetHp / 4), n)
    r.end()
    return { damage: n, ledgerAmount }
  },
}

function evaluate(oracle: MeleeSkillOracle, input: MeleeSkillInput): MeleeSkillOutput {
  switch (input.op) {
    case 'circle_chance':
      return oracle.circleChance(input)
    case 'bash_chance':
      return oracle.bashChance(input)
    case 'kick_chance':
      return oracle.kickChance(input)
    case 'backstab_damage':
      return oracle.backstabDamage(input)
    case 'bash_damage':
      return oracle.bashDamage(input)
  }
}

// --- 케이스 재료 ----------------------------------------------------------
// bonus: 3 → −3, 10 → 0, 14 → 1, 17 → 2, 20 → 3, 24 → 4. circle: L1 → 1, L5 → 2, L40 → 10.

type Attacker = ChanceInput['attacker']
type Target = ChanceInput['target']

const MID: Attacker = {
  level: 5,
  dexterity: 14,
  effectiveStrength: 17,
  class: FIGHTER,
  blind: false,
}
const HIGH: Attacker = {
  level: 40,
  dexterity: 20,
  effectiveStrength: 20,
  class: BARBARIAN,
  blind: false,
}
const LOW: Attacker = { level: 1, dexterity: 3, effectiveStrength: 3, class: FIGHTER, blind: false }
const PEER: Target = { kind: 'monster', level: 5, dexterity: 10, munded: false, nocir: false }
const WEAK: Target = { kind: 'monster', level: 1, dexterity: 10, munded: false, nocir: false }
const STRONG: Target = { kind: 'monster', level: 40, dexterity: 24, munded: false, nocir: false }

function chance(
  op: ChanceInput['op'],
  note: string,
  attacker: Attacker,
  target: Target,
): { input: MeleeSkillInput; note: string } {
  return { input: { op, attacker, target }, note }
}

const D2D4P1: Dice = { ndice: 2, sdice: 4, pdice: 1 }
const D1D5: Dice = { ndice: 1, sdice: 5, pdice: 0 }
const SELF: Dice = { ndice: 1, sdice: 6, pdice: 2 }

function backstab(note: string, attackerClass: number, rolls: number[]) {
  return { input: { op: 'backstab_damage', dice: D2D4P1, attackerClass, rolls } as const, note }
}

function bash(
  note: string,
  attackerClass: number,
  weapon: Dice | null,
  targetHp: number,
  rolls: number[],
) {
  return {
    input: { op: 'bash_damage', weapon, selfDice: SELF, attackerClass, targetHp, rolls } as const,
    note,
  }
}

const CASES: readonly { input: MeleeSkillInput; note: string }[] = [
  chance('circle_chance', 'circle base', MID, PEER),
  chance('circle_chance', 'circle cap', { ...HIGH, class: FIGHTER }, WEAK),
  chance('circle_chance', 'circle munded monster', MID, { ...PEER, munded: true }),
  chance('circle_chance', 'circle munded player', MID, { ...PEER, kind: 'player', munded: true }),
  chance(
    'circle_chance',
    'circle munded cap',
    { ...HIGH, class: FIGHTER },
    { ...WEAK, munded: true },
  ),
  chance('circle_chance', 'circle negative', LOW, STRONG),
  chance('circle_chance', 'circle nocir monster', MID, { ...PEER, nocir: true }),
  chance('circle_chance', 'circle nocir player', MID, { ...PEER, kind: 'player', nocir: true }),
  chance('circle_chance', 'circle blind', { ...MID, blind: true }, PEER),
  chance('bash_chance', 'bash fighter', MID, PEER),
  chance('bash_chance', 'bash barbarian', { ...MID, class: BARBARIAN }, PEER),
  chance('bash_chance', 'bash transcend', { ...MID, class: 10 }, PEER),
  chance('bash_chance', 'bash cap', HIGH, WEAK),
  chance('bash_chance', 'bash negative', LOW, STRONG),
  chance('bash_chance', 'bash blind', { ...MID, blind: true }, PEER),
  chance('bash_chance', 'bash blind negative', { ...LOW, blind: true }, STRONG),
  chance('kick_chance', 'kick barbarian', { ...MID, class: BARBARIAN }, PEER),
  chance('kick_chance', 'kick transcend', { ...MID, class: 10 }, PEER),
  chance('kick_chance', 'kick invincible', { ...MID, class: INVINCIBLE }, PEER),
  chance('kick_chance', 'kick cap', { ...HIGH, class: 10 }, WEAK),
  chance('kick_chance', 'kick negative', { ...LOW, class: BARBARIAN }, STRONG),
  chance('kick_chance', 'kick blind', { ...MID, class: BARBARIAN, blind: true }, PEER),
  backstab('backstab thief r20', THIEF, [3, 4, 20]),
  backstab('backstab thief r29', THIEF, [3, 4, 29]),
  backstab('backstab thief r30', THIEF, [3, 4, 30]),
  backstab('backstab thief r35', THIEF, [3, 4, 35]),
  backstab('backstab assassin', ASSASSIN, [3, 4]),
  backstab('backstab invincible', INVINCIBLE, [3, 4]),
  backstab('backstab class 12', 12, [3, 4]),
  bash('bash weapon even', INVINCIBLE, D2D4P1, 100, [3, 4]),
  bash('bash weapon odd', 10, D1D5, 100, [5]),
  bash('bash barehand', INVINCIBLE, null, 100, [4]),
  bash('bash barbarian 51', BARBARIAN, D1D5, 100, [5, 51]),
  bash('bash barbarian 50', BARBARIAN, D1D5, 100, [5, 50]),
  bash('bash barbarian ledger hp', BARBARIAN, D1D5, 5, [5, 51]),
  bash('bash fighter 51', FIGHTER, null, 100, [4, 51]),
  bash('bash fighter 50 floor', FIGHTER, null, 100, [4, 50]),
  bash('bash fighter 51 ledger hp', FIGHTER, null, 30, [4, 51]),
  bash('bash fighter low hp', FIGHTER, null, 7, [4, 50]),
]

type MeleeSkillCases = GoldenFixture<MeleeSkillInput, MeleeSkillOutput>['cases']

/** 케이스를 조립한다. `oracle`은 테스트의 `+1` 음성 대조용 주입점이다. */
export function buildCases(oracle: MeleeSkillOracle = MELEE_SKILL_ORACLE): MeleeSkillCases {
  return CASES.map(({ input, note }) => ({ input, expected: evaluate(oracle, input), note }))
}

/** 케이스를 골든 fixture로 감싼다. `generatedAt`은 주입 clock으로 결정적 스탬프. */
export function buildFixture(clock: () => Date): GoldenFixture<MeleeSkillInput, MeleeSkillOutput> {
  return makeManualFixture(
    'melee_skill',
    'command7.c:481-488·command8.c:430-436·608-614·636-660·1273-1280',
    buildCases(),
    clock,
  )
}
