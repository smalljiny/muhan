import {
  SPELL_CATALOG,
  SPELL_NO,
  type CreatureInstance,
  type OspellEntry,
  type SpellEntry,
} from 'shared'
import { BUFF_GATE_ORDER, type BuffCastRule } from '../magic/buffSpells.js'
import type { Caster } from '../magic/caster.js'
import type { DebuffCastRule } from '../magic/debuffSpells.js'
import { passesClassGate, passesKnowledgeGate, passesManaGate } from '../magic/gate.js'
import { spellFamilyOf } from '../magic/spellFamily.js'
import type { SupportSpell } from '../magic/supportSpells.js'
import { eucKrByteLength } from '../world/eucKrByteLength.js'
import { canCreatureSee } from './talkActions.js'

/**
 * 키워드 응답 뒤 몬스터 주문 행동의 순수 계획 — 원본 `talk_action` case 3(command8.c:928-968)의 판정 순서를
 * 옮긴다(monster-talk-cast §1.1.2·§3.2~§3.5). 상태를 바꾸지 않는다 — MP 차감·효과·전송은 실행기 몫이다.
 */

/** 대화 주문 행동으로 실행하는 29종 — 실데이터 31종에서 미이식 축지법·저주해소를 뺀다(D2·D5). */
export const TALK_CAST_SPELLS: ReadonlySet<number> = new Set([
  // 공격 7종
  SPELL_NO.SRUMBL,
  SPELL_NO.SSHOCK,
  SPELL_NO.SLGHTN,
  SPELL_NO.SBURST,
  SPELL_NO.SICEBL,
  SPELL_NO.STHUND,
  SPELL_NO.SFLFIL,
  // 지원 5종
  SPELL_NO.SVIGOR,
  SPELL_NO.SMENDW,
  SPELL_NO.SCUREP,
  SPELL_NO.SRMDIS,
  SPELL_NO.SRMBLD,
  // 디버프 3종
  SPELL_NO.SBEFUD,
  SPELL_NO.SBLIND,
  SPELL_NO.SFEARS,
  // 버프 14종(발광 포함)
  SPELL_NO.SLIGHT,
  SPELL_NO.SPROTE,
  SPELL_NO.SBLESS,
  SPELL_NO.SINVIS,
  SPELL_NO.SDINVI,
  SPELL_NO.SDMAGI,
  SPELL_NO.SLEVIT,
  SPELL_NO.SRFIRE,
  SPELL_NO.SFLYSP,
  SPELL_NO.SRMAGI,
  SPELL_NO.SKNOWA,
  SPELL_NO.SRCOLD,
  SPELL_NO.SBRWAT,
  SPELL_NO.SSSHLD,
])

/**
 * MP가 그대로여도 사과하지 않는 주문(D7). 도력반은 원본이 의도한 면제다. 권풍술은 원본 버그다 — 964행이
 * `ospell` 인덱스 8(권풍술)로 `spllist[8]`(도력반)을 읽는다.
 */
export const APOLOGY_EXEMPT: ReadonlySet<number> = new Set([SPELL_NO.SRESTO, SPELL_NO.SSHOCK])

/** 공격 주문이 플레이어를 찾는 이름의 최소 EUC-KR 바이트(magic1.c:1026 뒤 사람 탐색). */
const OFFENSIVE_NAME_MIN_BYTES = 2

/**
 * 이름이 짧으면 플레이어를 못 찾는 디버프의 최소 EUC-KR 바이트(magic3.c:751, magic8.c:377). 원본 공포는 대상을
 * 찾기 전에 도력을 빼지만(:330), 포트는 대상 해석이 먼저라 도력이 그대로다(castDebuff.ts 머리 주석과 같은 차이).
 */
const DEBUFF_NAME_MIN_BYTES: ReadonlyMap<number, number> = new Map([
  [SPELL_NO.SBEFUD, 3],
  [SPELL_NO.SFEARS, 3],
])

/** 실행할 주문 갈래 — 실행기가 부를 코어와 그 표 행. 발광은 시전자 자신에게 걸려 버프와 나눈다. */
export type TalkCastBranch =
  | { readonly kind: 'offensive'; readonly spellNo: number; readonly osp: OspellEntry }
  | { readonly kind: 'support'; readonly spell: SupportSpell }
  | { readonly kind: 'buff'; readonly rule: BuffCastRule }
  | { readonly kind: 'light'; readonly rule: BuffCastRule }
  | { readonly kind: 'debuff'; readonly rule: DebuffCastRule }

/**
 * 주문 행동 계획.
 *
 * - `none`: 등록되지 않은 주문 이름 — 사과도 없다(command8.c:947-948).
 * - `unported`: 카탈로그에는 있으나 실행하지 않는 주문 — 행동도 사과도 없다(D5).
 * - `refused`: 적대 플레이어에게 비공격 주문을 거부한다(:956-959).
 * - `blocked`: 대상을 못 찾거나 게이트에 막힌다. 코어를 부르지 않아 MP가 그대로다.
 * - `execute`: 코어를 부른다.
 */
export type TalkCastPlan =
  | { readonly kind: 'none' }
  | { readonly kind: 'unported'; readonly spellNo: number }
  | { readonly kind: 'refused' }
  | { readonly kind: 'blocked'; readonly spellNo: number; readonly reason: 'target' | 'gate' }
  | {
      readonly kind: 'execute'
      readonly spellNo: number
      readonly spellName: string
      readonly branch: TalkCastBranch
    }

/** `planTalkCast` 입력. `playerFlags`는 합성한 P-flag hex다. */
export interface TalkCastInput {
  /** 대화 자원의 주문 이름. */
  readonly spellName: string
  readonly creature: Pick<CreatureInstance, 'flags' | 'enemies'>
  /** 몬스터를 감싼 시전자 — 읽기만 한다. */
  readonly caster: Caster
  readonly playerId: string
  readonly playerName: string
  readonly playerFlags: string
  readonly playerClass: number
}

/** 주문 이름 완전 일치 조회 — 원본 `strcmp`(command8.c:940). 접두 일치는 받지 않는다. */
function findSpell(spellName: string): SpellEntry | undefined {
  return SPELL_CATALOG.find(({ koreanName }) => koreanName === spellName)
}

/** 주문번호의 실행 갈래. `TALK_CAST_SPELLS`의 주문은 모두 계열 표에 있으므로 없으면 표 조립 오류다. */
function branchOf(spellNo: number): TalkCastBranch {
  const family = spellFamilyOf(spellNo)
  if (family === undefined) throw new Error(`대화 주문 ${spellNo}: 계열 표에 없다`)
  switch (family.kind) {
    case 'offensive':
      return { kind: 'offensive', spellNo, osp: family.row }
    case 'support':
      return { kind: 'support', spell: family.row }
    case 'debuff':
      return { kind: 'debuff', rule: family.row }
    case 'buff':
      return { kind: family.row.targeting === 'selfOnly' ? 'light' : 'buff', rule: family.row }
  }
}

/** 갈래가 요구하는 이름의 최소 바이트. 0이면 이름 길이를 보지 않는다. */
function minNameBytes(branch: TalkCastBranch): number {
  if (branch.kind === 'offensive') return OFFENSIVE_NAME_MIN_BYTES
  if (branch.kind === 'debuff') return DEBUFF_NAME_MIN_BYTES.get(branch.rule.spellNo) ?? 0
  return 0
}

/** 몬스터가 대화한 플레이어를 주문 대상으로 찾는가(§3.4). 발광은 대상 인자를 읽지 않는다(magic2.c:284-326). */
function findsTarget(input: TalkCastInput, branch: TalkCastBranch): boolean {
  if (branch.kind === 'light') return true
  const { creature, playerFlags, playerClass, playerName } = input
  if (!canCreatureSee({ creatureFlags: creature.flags, playerFlags, playerClass })) return false
  return eucKrByteLength(playerName) >= minNameBytes(branch)
}

function passesSupportGates(caster: Caster, spell: SupportSpell): boolean {
  return spell.gateOrder.every((step) => {
    switch (step) {
      case 'mana':
        return passesManaGate(caster.mpCurrent, spell.manaCost)
      case 'class':
        return passesClassGate(caster.class, spell.allowedClasses)
      case 'knowledge':
        return passesKnowledgeGate(caster, spell.spellNo)
    }
  })
}

function passesMinClass(caster: Caster, { spellNo, minClass }: DebuffCastRule): boolean {
  if (minClass === undefined) throw new Error(`대화 주문 ${spellNo}: class 단계에 minClass가 없다`)
  return caster.class >= minClass
}

function passesDebuffGates(caster: Caster, rule: DebuffCastRule): boolean {
  return rule.gateOrder.every((step) => {
    switch (step) {
      case 'mana':
        return passesManaGate(caster.mpCurrent, rule.manaCost)
      case 'class':
        return passesMinClass(caster, rule)
      case 'knowledge':
        return passesKnowledgeGate(caster, rule.spellNo)
      case 'arena':
        // 혼동·실명·공포 행에는 없는 단계다. 방을 받지 않으므로 조용히 통과시키지 않는다.
        throw new Error(`대화 주문 ${rule.spellNo}: 대련장 게이트를 판정할 수 없다`)
    }
  })
}

function passesBuffGates(caster: Caster, rule: BuffCastRule): boolean {
  return BUFF_GATE_ORDER.every((step) => {
    switch (step) {
      case 'mana':
        return passesManaGate(caster.mpCurrent, rule.manaCost)
      case 'knowledge':
        return passesKnowledgeGate(caster, rule.spellNo)
    }
  })
}

/** 갈래별 시전 게이트(§1.1.3). 공격의 마법사 전용 검사는 MP 차감 뒤라 코어 몫이다. */
function passesGates(caster: Caster, branch: TalkCastBranch): boolean {
  switch (branch.kind) {
    case 'offensive':
      return (
        passesManaGate(caster.mpCurrent, branch.osp.mp) &&
        passesKnowledgeGate(caster, branch.spellNo)
      )
    case 'support':
      return passesSupportGates(caster, branch.spell)
    case 'debuff':
      return passesDebuffGates(caster, branch.rule)
    case 'buff':
    case 'light':
      return passesBuffGates(caster, branch.rule)
  }
}

/**
 * 몬스터 주문 행동을 계획한다(순수). 앞 판정이 이긴다.
 *
 * 1. 이름 조회(command8.c:938-948) → 2. 미이식(D5) → 3. 비공격의 적대 거부(:956-959, 공격은 검사하지 않는다
 *    :950-955) → 4. 대상(§3.4) → 5. 시전 게이트 → 6. 실행(:960-961).
 */
export function planTalkCast(input: TalkCastInput): TalkCastPlan {
  const { creature, caster, playerId } = input
  const spell = findSpell(input.spellName)
  if (spell === undefined) return { kind: 'none' }
  const { spellNo, koreanName: spellName } = spell
  if (!TALK_CAST_SPELLS.has(spellNo)) return { kind: 'unported', spellNo }

  const branch = branchOf(spellNo)
  if (branch.kind !== 'offensive' && creature.enemies.includes(playerId)) return { kind: 'refused' }
  if (!findsTarget(input, branch)) return { kind: 'blocked', spellNo, reason: 'target' }
  if (!passesGates(caster, branch)) return { kind: 'blocked', spellNo, reason: 'gate' }
  return { kind: 'execute', spellNo, spellName, branch }
}

/** 시전 뒤 사과하는가 — 시전 전후 몬스터 MP가 같고 면제 주문이 아닐 때다(command8.c:964-967). */
export function shouldApologize(spellNo: number, mpBefore: number, mpAfter: number): boolean {
  return mpBefore === mpAfter && !APOLOGY_EXEMPT.has(spellNo)
}
