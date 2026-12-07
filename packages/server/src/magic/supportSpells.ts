import { SPELL_NO } from 'shared'
import { ASSASSIN, BARBARIAN, CLERIC, FIGHTER, PALADIN } from '../combat/constants.js'
import type { CureStatus } from '../combat/statusEffects.js'
import type { GateFailure } from './gate.js'

/**
 * supportSpells — 플레이어가 시전하는 회복·치유 8종의 시전 규칙 표(스펙 §3.2).
 *
 * 오라클은 주문 함수마다 게이트 순서·클래스 조건·spell_fail 적용 범위·거부 문구가 다르다(D7·D9).
 * 이 표는 그 차이를 데이터로 고정하고, 게이트 판정·대상 해석·실행 계층이 이 표만 읽게 한다.
 * 거부 문구는 오라클 print 인자에서 앞뒤 `\n`만 뺀 원문이다(D6 — 마침표 누락·오타 보존).
 *
 * 오라클 위치: vigor magic2.c:22-166, curepoison magic2.c:176-275, mend magic2.c:463-607,
 * restore magic3.c:548-661, heal magic5.c:252-353, rm_disease magic7.c:532-625,
 * room_vigor magic8.c:15-74, rm_blind magic8.c:80-172.
 */

/** 시전 게이트 단계 — 마나·클래스·습득(S_ISSET). 공용 게이트 실패 사유와 같은 집합이다. */
type SupportGateStep = Exclude<GateFailure, null>

/**
 * 대상 해석 방식.
 * - `single`: 대상 없음·자기 이름이면 자기 시전, 같은 방 플레이어면 타인 시전
 * - `room`: 대상 인자를 무시하고 방 안 플레이어 전원(전회복)
 * - `restore`: 자기 시전은 CARETAKER↑만, 타인 지목은 다른 플레이어만(도력반)
 */
type SupportTargeting = 'single' | 'room' | 'restore'

/** 효과 종류 — 회복량·해제 상태는 실행 단계(castSupport)가 굴리거나 채운다. */
type SupportEffectKind =
  | { readonly kind: 'heal' }
  | { readonly kind: 'fullHeal' }
  | { readonly kind: 'restore' }
  | { readonly kind: 'cure'; readonly status: CureStatus }

/** 주문별 거부 문구. `gateOrder`에 있는 단계의 문구는 반드시 채운다. */
interface SupportSpellMessages {
  readonly mana?: string
  readonly class?: string
  readonly knowledge?: string
  /** 대상 없음 — `targeting`이 `single`·`restore`일 때만 둔다. `room`이면 키가 없다(P8). */
  readonly noTarget?: string
  /** 자기 시전 불가 — 도력반 전용(INVINCIBLE의 자기 시전 거부, magic3.c:570-573). */
  readonly selfForbidden?: string
  /** 일일 횟수 소진 — `dailyLimit`가 있는 행(완치)에만 둔다(magic5.c:283-287·330-334). */
  readonly daily?: string
}

/** 지원 주문 한 행. */
export interface SupportSpell {
  readonly spellNo: number
  /** 시전 마나 비용. 실행에 들어서면 spell_fail 실패여도 차감한다(D8). 도력반은 0이다. */
  readonly manaCost: number
  /**
   * 판정 순서이자 판정 항목 목록이다. 첫 실패에서 멈춘다.
   * 없는 단계는 판정하지 않는다 — 습득 검사 유무도 여기에 `'knowledge'` 포함 여부로 나타낸다.
   */
  readonly gateOrder: readonly SupportGateStep[]
  /**
   * 클래스 단계의 허용 클래스(P7).
   * - 미지정(`undefined`): 클래스 제한 없음 — `gateOrder`에도 `'class'`가 없다
   * - 빈 배열 `[]`: 허용 클래스 없음 — INVINCIBLE↑ 우회로만 통과한다
   * - 그 밖: 나열한 클래스 + INVINCIBLE↑가 통과한다
   */
  readonly allowedClasses?: readonly number[]
  /** spell_fail을 굴리는 클래스. `'all'`이면 모든 클래스, 빈 배열이면 굴리지 않는다. */
  readonly failClasses: 'all' | readonly number[]
  readonly targeting: SupportTargeting
  readonly effect: SupportEffectKind
  /**
   * 일일 횟수 제한 카운터 키(`Character.dailyUses`의 키). 있으면 지원 시전 경로가 대상 해석 뒤·마나 차감
   * 전에 `consumeDaily`로 판정한다(class < CARETAKER만, #232 D5·D6). 완치 행에만 있다.
   */
  readonly dailyLimit?: 'fullHeal'
  readonly messages: SupportSpellMessages
}

// 오라클 공통 문구 — 같은 원문을 여러 주문이 공유한다.
const MANA_SHORT = '당신의 도력이 부족합니다.'
/** rm_blind·room_vigor의 마나 문구는 마침표가 없다(magic8.c:93·:39). */
const MANA_SHORT_NO_PERIOD = '당신의 도력이 부족합니다'
const NOT_LEARNED_SPELL = '당신은 아직 그 주술을 터득하지 못했습니다.'
const NOT_LEARNED_INCANTATION = '당신은 아직 그런 주문을 터득하지 못했습니다.'
const CLERIC_ONLY = '이 주술은 불제자만이 사용할 수 있습니다.'

const ROWS: readonly SupportSpell[] = [
  // 회복 — magic2.c:35-48 게이트, :118 대상 없음. BARBARIAN·FIGHTER spell_fail(:50-58)은
  // 클래스 게이트에 먼저 막혀 도달하지 않으므로 굴리지 않는다(D9).
  {
    spellNo: SPELL_NO.SVIGOR,
    manaCost: 2,
    gateOrder: ['mana', 'class', 'knowledge'],
    allowedClasses: [CLERIC, PALADIN],
    failClasses: [],
    targeting: 'single',
    effect: { kind: 'heal' },
    messages: {
      mana: MANA_SHORT,
      class: '불제자와 무사만 쓸 수 있는 마법입니다.',
      knowledge: NOT_LEARNED_SPELL,
      noTarget: '그런 사람은 존재하지 않습니다.',
    },
  },
  // 원기회복 — magic2.c:476-490 게이트(클래스 검사는 주석 처리), :491-500 spell_fail, :561 대상 없음.
  {
    spellNo: SPELL_NO.SMENDW,
    manaCost: 4,
    gateOrder: ['mana', 'knowledge'],
    failClasses: [BARBARIAN, FIGHTER, ASSASSIN],
    targeting: 'single',
    effect: { kind: 'heal' },
    messages: {
      mana: MANA_SHORT,
      knowledge: NOT_LEARNED_SPELL,
      noTarget: '그러한 사람은 존재하지 않습니다.',
    },
  },
  // 완치 — magic5.c:264-278 게이트, :325 대상 없음(원문 오타 보존). spell_fail 없음.
  // 일일 제한은 `dailyLimit`로 지원 시전 경로가 판정한다(#232, magic5.c:283-287·330-334, class < CARETAKER만).
  {
    spellNo: SPELL_NO.SFHEAL,
    manaCost: 20,
    gateOrder: ['mana', 'class', 'knowledge'],
    allowedClasses: [CLERIC, PALADIN],
    failClasses: [],
    targeting: 'single',
    effect: { kind: 'fullHeal' },
    dailyLimit: 'fullHeal',
    messages: {
      mana: MANA_SHORT,
      class: '불제자와 무사만이 이 주술을 사용할 수 있습니다.',
      knowledge: '당신은 아직 그런 주술을 터득하지 못했습니다.',
      noTarget: '그런 사람이 존재하지 습니다.',
      daily: '당신의 몸이 너무 피곤해 이 주술을 더 이상 펼칠 수 없습니다.',
    },
  },
  // 해독 — magic2.c:188-201 게이트(클래스 검사는 주석 처리), :202-208 spell_fail, :250 대상 없음.
  {
    spellNo: SPELL_NO.SCUREP,
    manaCost: 6,
    gateOrder: ['mana', 'knowledge'],
    failClasses: 'all',
    targeting: 'single',
    effect: { kind: 'cure', status: 'poison' },
    messages: {
      mana: MANA_SHORT,
      knowledge: NOT_LEARNED_SPELL,
      noTarget: '그런 것은 존재하지 않습니다.',
    },
  },
  // 치료 — magic7.c:544-558 게이트, :559-563 spell_fail, :603 대상 없음(원문 공백 보존).
  {
    spellNo: SPELL_NO.SRMDIS,
    manaCost: 12,
    gateOrder: ['mana', 'class', 'knowledge'],
    allowedClasses: [CLERIC],
    failClasses: 'all',
    targeting: 'single',
    effect: { kind: 'cure', status: 'disease' },
    messages: {
      mana: MANA_SHORT,
      class: CLERIC_ONLY,
      knowledge: NOT_LEARNED_INCANTATION,
      noTarget: '그런사람이 존재하지 않습니다 .',
    },
  },
  // 개안술 — magic8.c:92-106 게이트, :107-111 spell_fail, :150 대상 없음.
  {
    spellNo: SPELL_NO.SRMBLD,
    manaCost: 12,
    gateOrder: ['mana', 'class', 'knowledge'],
    allowedClasses: [CLERIC, PALADIN],
    failClasses: 'all',
    targeting: 'single',
    effect: { kind: 'cure', status: 'blind' },
    messages: {
      mana: MANA_SHORT_NO_PERIOD,
      class: '이 기술은 불제자와 무사만이 사용할 수 있습니다.',
      knowledge: NOT_LEARNED_INCANTATION,
      noTarget: '그런 사람이 존재하지 않습니다.',
    },
  },
  // 전회복 — magic8.c:30-41 게이트(습득→클래스→마나), :45-47 spell_fail. 대상 인자를 읽지 않아
  // 대상 없음 문구가 없다(P8).
  {
    spellNo: SPELL_NO.SRVIGO,
    manaCost: 12,
    gateOrder: ['knowledge', 'class', 'mana'],
    allowedClasses: [CLERIC],
    failClasses: 'all',
    targeting: 'room',
    effect: { kind: 'heal' },
    messages: {
      knowledge: NOT_LEARNED_INCANTATION,
      class: CLERIC_ONLY,
      mana: MANA_SHORT_NO_PERIOD,
    },
  },
  // 도력반 — magic3.c:560-564 클래스(INVINCIBLE↑ 전용, 허용 클래스 없음), :570-573 자기 시전 거부,
  // :620-624 대상 없음·자기 지목. 마나·S_ISSET·spell_fail 없음.
  {
    spellNo: SPELL_NO.SRESTO,
    manaCost: 0,
    gateOrder: ['class'],
    allowedClasses: [],
    failClasses: [],
    targeting: 'restore',
    effect: { kind: 'restore' },
    messages: {
      class: '당신은 그 주술을 사용할 능력이 없습니다.',
      noTarget: '그런 사람은 존재하지 않습니다.',
      selfForbidden: '자신에게 외울수 없습니다.',
    },
  },
]

/** 지원 주문 표 — spellNo → 시전 규칙. 공격 주문(OSPELL_GRID)과 겹치지 않는다. */
export const SUPPORT_SPELLS: ReadonlyMap<number, SupportSpell> = new Map(
  ROWS.map((row) => [row.spellNo, row]),
)
