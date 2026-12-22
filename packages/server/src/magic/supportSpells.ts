import { SPELL_NO } from 'shared'
import { ASSASSIN, BARBARIAN, CLERIC, FIGHTER, PALADIN } from '../combat/constants.js'
import type { CureStatus } from '../combat/statusEffects.js'
import type { GateFailure } from './gate.js'
import { allItems, type ItemNoticeTable } from './itemNotice.js'

/**
 * supportSpells — 플레이어가 시전하는 회복·치유 8종과 저주해소·축지법의 시전 규칙 표(스펙 §3.2).
 *
 * 오라클은 주문 함수마다 게이트 순서·클래스 조건·spell_fail 적용 범위·거부 문구가 다르다(D7·D9).
 * 이 표는 그 차이를 데이터로 고정하고, 게이트 판정·대상 해석·실행 계층이 이 표만 읽게 한다.
 * 거부 문구는 오라클 print 인자에서 앞뒤 `\n`만 뺀 원문이다(D6 — 마침표 누락·오타 보존).
 *
 * 오라클 위치: vigor magic2.c:22-166, curepoison magic2.c:176-275, mend magic2.c:463-607,
 * restore magic3.c:548-661, heal magic5.c:252-353, rm_disease magic7.c:532-625,
 * room_vigor magic8.c:15-74, rm_blind magic8.c:80-172, remove_curse magic6.c:216-308,
 * teleport magic4.c:262-386.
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
  | { readonly kind: 'uncurse' }
  | { readonly kind: 'teleport' }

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

/**
 * 아이템 사전 게이트 한 단계(D11·D13 확장) — 아이템 경로에서 무작위 없이 판정하는 거부.
 * - `potionReject`: 물약이면 행에 적힌 문구로 거부한다(전회복, magic8.c:26-29).
 * - `knowledge`·`class`·`mana`: CAST 게이트와 같은 술어·같은 행 `messages` 문구로 판정한다(마나는 차감하지 않는다).
 */
export type SupportItemPreGate =
  { readonly kind: 'potionReject'; readonly message: string } | 'knowledge' | 'class' | 'mana'

/**
 * 지원 주문 통지 키(T4.4) — 클라이언트 문구 선택 키다(와이어 형태는 프로토콜 Story가 정한다).
 * - `cast`: 시전 문구 + 방 통지(+ 타인 대상 통지)
 * - `item`: 아이템 문구만, 방 통지 없음(해독 물약이면 중독이 아니었을 때의 갈래 문구)
 * - `itemAfflicted`: 해독 물약에서 중독이었을 때의 갈래 문구(magic2.c:223)
 * - `silent`: 문구 없음(효과는 적용)
 */
export type SupportNotice = 'cast' | 'item' | 'itemAfflicted' | 'silent'

/** 방·대상 통지(대상 `magic:received`·관찰자 `magic:observed`)를 보내는 통지 키인지 — `cast`만이다. */
export function supportNoticeAnnouncesToRoom(notice: SupportNotice): boolean {
  return notice === 'cast'
}

/** 아이템 경로 통지 규칙 한 칸 — `byPoison`은 시전 전 중독이면 `itemAfflicted`, 아니면 `item`이다. */
export type SupportItemNoticeRule = Exclude<SupportNotice, 'itemAfflicted'> | 'byPoison'

/**
 * 아이템 경로 통지 규칙(T4.4) — 공용 표(`itemNotice.ts`). `other`는 타인·방 대상이다. 타인 대상 물약은 물약
 * 명령에 대상 필드가 없어 도달하지 않으므로 `other.potion`은 `cast`로 채워 둔다.
 */
export type SupportItemNotice = ItemNoticeTable<SupportItemNoticeRule>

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
  /** 물약 경로면 spell_fail을 굴리지 않는다(원본 `how != POTION` 조건, D10). 회복·해독·원기회복만 true다. */
  readonly potionFailExempt: boolean
  /**
   * 비CAST 경로의 spell_fail 클래스 — 있으면 `failClasses` 대신 쓴다(D10). 회복만 있다(magic2.c:50-58: CAST는
   * 클래스 게이트가 먼저 막아 도달하지 않지만, 아이템 경로는 BARBARIAN·FIGHTER가 굴린다).
   */
  readonly itemFailClasses?: 'all' | readonly number[]
  /**
   * 아이템 사전 게이트(D11·D13 확장) — 순서가 곧 판정 순서다. 명령 핸들러가 부수효과 전에
   * `checkSupportItemPreGates`로 판정한다. CAST 경로는 읽지 않는다. 전회복만 비어 있지 않다.
   */
  readonly itemPreGates: readonly SupportItemPreGate[]
  /** 아이템 경로 통지 규칙(T4.4) — 실행기의 `supportNoticeOf`가 읽는다. */
  readonly itemNotice: SupportItemNotice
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

// 아이템 경로 통지 규칙 공통 조각(T4.4).
const ALL_CAST = allItems<SupportItemNoticeRule>('cast')
/**
 * 회복·원기회복·완치 — 자기 대상은 CAST·SCROLL만 시전 문구, POTION·WAND는 아이템 문구(magic2.c:88-98·530-540,
 * magic5.c:294-304). 타인 대상은 CAST·SCROLL·WAND 모두 시전 문구(magic2.c:152-161·595-602, magic5.c:340-348).
 */
const HEAL_NOTICE: SupportItemNotice = {
  self: { scroll: 'cast', potion: 'item', wand: 'item' },
  other: ALL_CAST,
}
/**
 * 치료·개안술·저주해소 — 자기 대상은 CAST·SCROLL·WAND 시전 문구, POTION 아이템 문구(magic7.c:571-580, magic8.c:118-127,
 * magic6.c:250-257).
 * 원본 물약 갈래 조건 `how == POTION & F_ISSET(...)`은 비트 AND라(magic7.c:577, magic8.c:124) `1 & 0x02`·`1 & 0x04`가
 * 항상 0이다 — 상태와 무관하게 기본(else) 문구만 나오므로 `byPoison` 같은 상태 갈래를 두지 않는다.
 */
const CURE_NOTICE: SupportItemNotice = {
  self: { scroll: 'cast', potion: 'item', wand: 'cast' },
  other: ALL_CAST,
}

const ROWS: readonly SupportSpell[] = [
  // 회복 — magic2.c:35-48 게이트, :118 대상 없음. BARBARIAN·FIGHTER spell_fail(:50-58)은 CAST에서
  // 클래스 게이트에 먼저 막혀 도달하지 않으므로 굴리지 않는다(D9). 아이템 경로는 게이트가 없어 굴린다(D10).
  {
    spellNo: SPELL_NO.SVIGOR,
    manaCost: 2,
    gateOrder: ['mana', 'class', 'knowledge'],
    allowedClasses: [CLERIC, PALADIN],
    failClasses: [],
    potionFailExempt: true,
    itemFailClasses: [BARBARIAN, FIGHTER],
    itemPreGates: [],
    itemNotice: HEAL_NOTICE,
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
    potionFailExempt: true,
    itemPreGates: [],
    itemNotice: HEAL_NOTICE,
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
    potionFailExempt: false,
    itemPreGates: [],
    itemNotice: HEAL_NOTICE,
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
    potionFailExempt: true,
    itemPreGates: [],
    // 자기 대상 물약만 중독 여부로 갈린다(magic2.c:216-226, 조건이 `&&`라 실제로 갈린다).
    itemNotice: { self: { scroll: 'cast', potion: 'byPoison', wand: 'cast' }, other: ALL_CAST },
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
    potionFailExempt: false,
    itemPreGates: [],
    itemNotice: CURE_NOTICE,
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
    potionFailExempt: false,
    itemPreGates: [],
    itemNotice: CURE_NOTICE,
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
    potionFailExempt: false,
    // 물약 거부(:26-29) → 습득(:30) → 직업(:34) → 마나 12(:38). 습득·마나 조건 `(how != WAND || how != SCROLL)`은
    // 항상 참이고 직업 조건에는 how가 없어 아이템에도 걸린다. 비불제자의 원본 `return(PROMPT)`(성공으로 처리돼
    // 아이템이 소비되는 버그)는 소비 없는 거부로 바꾼다(D13 확장, 사용자 결정).
    itemPreGates: [
      { kind: 'potionReject', message: '주문이 실패했습니다.' },
      'knowledge',
      'class',
      'mana',
    ],
    // 경로 무관 시전 문구 + 방 + 대상(magic8.c:51-66).
    itemNotice: { self: ALL_CAST, other: ALL_CAST },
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
    potionFailExempt: false,
    itemPreGates: [],
    // CAST·WAND 시전 문구, POTION 아이템 문구, SCROLL 문구 없음(magic3.c:580-602 자기, :632-655 타인).
    itemNotice: {
      self: { scroll: 'silent', potion: 'item', wand: 'cast' },
      other: { scroll: 'silent', potion: 'cast', wand: 'cast' },
    },
    targeting: 'restore',
    effect: { kind: 'restore' },
    messages: {
      class: '당신은 그 주술을 사용할 능력이 없습니다.',
      noTarget: '그런 사람은 존재하지 않습니다.',
      selfForbidden: '자신에게 외울수 없습니다.',
    },
  },
  // 저주해소 — magic6.c:228-236 게이트(클래스 검사 없음), :237-241 spell_fail(경로 무관), :280 대상 없음.
  {
    spellNo: SPELL_NO.SREMOV,
    manaCost: 18,
    gateOrder: ['mana', 'knowledge'],
    failClasses: 'all',
    potionFailExempt: false,
    itemPreGates: [],
    itemNotice: CURE_NOTICE,
    targeting: 'single',
    effect: { kind: 'uncurse' },
    messages: {
      mana: MANA_SHORT,
      knowledge: NOT_LEARNED_INCANTATION,
      noTarget: '그런 사람이 존재하지 않습니다.',
    },
  },
  // 축지법 — magic4.c:278-286 게이트(클래스 검사 없음), :287-291 spell_fail(경로 무관), :336-339 대상 없음.
  // 자기 시전의 방 통지(:300)가 경로를 보지 않아 모든 경로가 시전 문구다(D9).
  {
    spellNo: SPELL_NO.STELEP,
    manaCost: 20,
    gateOrder: ['mana', 'knowledge'],
    failClasses: 'all',
    potionFailExempt: false,
    itemPreGates: [],
    itemNotice: { self: ALL_CAST, other: ALL_CAST },
    targeting: 'single',
    effect: { kind: 'teleport' },
    messages: {
      mana: MANA_SHORT,
      knowledge: '당신은 아직 그런 주술을 터득하지 못했습니다.',
      noTarget: '그런 사람이 존재하지 않습니다.',
    },
  },
]

/** 지원 주문 표 — spellNo → 시전 규칙. 공격 주문(OSPELL_GRID)과 겹치지 않는다. */
export const SUPPORT_SPELLS: ReadonlyMap<number, SupportSpell> = new Map(
  ROWS.map((row) => [row.spellNo, row]),
)
