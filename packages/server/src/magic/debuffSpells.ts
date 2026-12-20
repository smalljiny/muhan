import { SPELL_NO, type DebuffEffectKind, type UnveilCause } from 'shared'
import { DM, SUB_DM } from '../combat/constants.js'
import { allItems, type ItemNoticeByDelivery } from './itemNotice.js'

/**
 * debuffSpells — 플레이어가 몬스터·사람에게 거는 디버프 6종의 시전 규칙 표(스펙 §3.2, 계획 PD2).
 *
 * 오라클 주문 함수마다 게이트 순서·마나·클래스 하한·대련장 거부·탐색 순서·MUNKIL·spell_fail 위치·
 * 적대 등록이 다르다. 이 표가 게이트 판정·대상 해석·실행 계층의 단일 출처다(`SUPPORT_SPELLS` 선례).
 *
 * 오라클 위치(스펙 §3.1): befuddle magic3.c:667-810, blind magic8.c:182-291, fear magic8.c:299-423,
 * silence magic8.c:432-556, charm magic8.c:662-781, drain_exp magic7.c:423-526.
 *
 * 거부 문구는 오라클 print 인자에서 앞뒤 `\n`만 뺀 원문이다 — 마침표 누락(실명·이혼대법 마나)과
 * 띄어쓰기(공포 "존재 하지", 백치술 "않습니다 .")를 그대로 둔다(#228 D6 선례).
 *
 * `minClass`는 "그 값 이상이면 통과"다. 오라클이 `class < SUB_DM`·`class < DM`으로 거부하므로 하한 하나가
 * 의미를 그대로 담는다. 지원 주문의 "허용 클래스 나열 + INVINCIBLE↑ 우회"와 뜻이 달라 별도 필드로 둔다.
 *
 * 백치술은 마나 검사·차감이 없어 `manaCost: 0`이고, spell_fail 호출도 없어 `failRoll: 'none'`이다
 * (magic7.c:437-445 게이트 뒤 바로 loss 굴림). 이혼대법도 대상 분기에 spell_fail이 없다(magic8.c:720-777).
 */

/** 시전 게이트 단계 — 마나·습득(S_ISSET)·클래스 하한·대련장(방 RSUVIV). */
type DebuffGateStep = 'mana' | 'knowledge' | 'class' | 'arena'

/**
 * 효과 종류 — 프로토콜(shared `debuffEffectKindSchema`)이 단일 출처다. 서버 소비처가 이 모듈에서 가져올 수
 * 있게 re-export한다.
 */
export type { DebuffEffectKind }

/**
 * 아이템 사전 게이트 한 단계(D11·D13 확장) — 아이템 경로에서 무작위 없이 판정하는 거부. 순서가 곧 판정 순서다.
 * - `class`·`arena`: CAST 게이트 ⑧과 같은 술어·같은 행 `messages` 문구(원본 조건에 how가 없다).
 * - `scrollReject`: 두루마리면 행에 적힌 문구로 거부한다(백치술, magic7.c:447-450).
 */
export type DebuffItemPreGate =
  { readonly kind: 'scrollReject'; readonly message: string } | 'class' | 'arena'

/**
 * 디버프 통지 키(T6.6, 몬스터 대상) — 클라이언트 문구 선택 키이자 실행기의 방 통지 여부다(와이어 형태는 프로토콜
 * Story가 정한다).
 * - `cast`: 시전 문구 + 방 통지(+ 대상 통지)
 * - `silent`: 문구 없음(백치술 두루마리 — 원본 통지가 CAST·WAND뿐, 사전 게이트가 먼저 거부해 닿지 않는다)
 */
export type DebuffNotice = 'cast' | 'silent'

/** 방·대상 통지(관찰자 `magic:debuffObserved`)를 보내는 통지 키인지 — `silent`만 아니다. */
export function debuffNoticeAnnouncesToRoom(notice: DebuffNotice): boolean {
  return notice !== 'silent'
}

/**
 * 아이템 경로 통지 규칙(T6.6) — 몬스터(타인) 대상 칸만 둔다. 포트에는 자기 대상 디버프가 없어(D3) 실행기가 언제나
 * 타인 칸을 읽는다. 원본 자기 대상 분기는 물약이면 물약 문구만, 두루마리·막대는 시전 문구+방이다(magic3.c:721,
 * magic8.c:229·350·488·708, magic7.c:462).
 */
export type DebuffItemNotice = ItemNoticeByDelivery<DebuffNotice>

/**
 * 혼동·실명·공포·봉합구·이혼대법 통지 — `how == CAST || SCROLL || WAND`다(magic3.c:793, magic8.c:274·406·539·758).
 * 타인 대상 물약은 앞에서 "자신에게만" 거부라 닿지 않아 `cast`로 채운다.
 */
const STD_ITEM_NOTICE: DebuffItemNotice = allItems('cast')

/**
 * 백치술 통지 — `how == CAST || how == WAND`뿐이다(magic7.c:508). 두루마리는 사전 게이트(:447-450)가 먼저 거부해
 * 닿지 않지만 원본 분기대로 `silent`로 둔다. 타인 대상 물약은 :486 거부라 닿지 않는다.
 */
const DRAIN_ITEM_NOTICE: DebuffItemNotice = { scroll: 'silent', potion: 'cast', wand: 'cast' }

/** 백치술 거부 원문 — CAST class < DM(magic7.c:443)과 두루마리(:448)가 같은 문구다. */
const CANNOT_RECITE = '그런 주문을 외울수 없습니다.'

/** 주문별 거부 문구. `gateOrder`에 있는 단계의 문구만 둔다. `notFound`는 대상 없음 문구다. */
interface DebuffCastMessages {
  readonly mana?: string
  readonly knowledge: string
  readonly class?: string
  readonly arena?: string
  readonly notFound: string
}

/** 디버프 주문 한 행. */
export interface DebuffCastRule {
  readonly spellNo: number
  /** 시전 마나 비용. 백치술은 마나 검사·차감이 없어 0이다. */
  readonly manaCost: number
  /** 판정 순서이자 판정 항목 목록이다. 첫 실패에서 멈춘다. */
  readonly gateOrder: readonly DebuffGateStep[]
  /** 'class' 단계의 하한 — class >= minClass면 통과. 지원 주문의 "나열 + INVINCIBLE↑"과 의미가 달라 별도 필드다. */
  readonly minClass?: number
  /**
   * spell_fail 위치.
   * - `beforeEffect`: 효과 굴림보다 먼저(혼동·실명)
   * - `afterEffect`: 효과 굴림(dur) 뒤(공포·봉합구)
   * - `none`: 굴리지 않는다(이혼대법·백치술)
   */
  readonly failRoll: 'beforeEffect' | 'afterEffect' | 'none'
  /** 대상 탐색 순서 — 몬스터 먼저(`creatureFirst`) 또는 사람 먼저(`playerFirst`). */
  readonly lookup: 'creatureFirst' | 'playerFirst'
  /** MUNKIL 거부 문구 종류. 없으면 MUNKIL을 보지 않는다(이혼대법·백치술). */
  readonly munkil?: 'harm' | 'spell'
  /** 효과가 걸리면 대상 몬스터의 적대 목록에 시전자를 올린다(add_enm_crt). */
  readonly enmity: boolean
  readonly effect: DebuffEffectKind
  /**
   * 시전자의 투명(PINVIS)을 ⑧ 통과 직후·대상 탐색 전에 푼다(#229, 스펙 §3.8). 오라클은 혼동(magic3.c:691)·
   * 실명(magic8.c:209)·공포(:321)·봉합구(:459)만 풀고 이혼대법·백치술은 풀지 않는다(D9).
   */
  readonly revealsInvisible: boolean
  /**
   * 아이템 사전 게이트(D11·D13 확장) — 명령 핸들러가 부수효과 전에 `checkDebuffItemPreGates`로 판정한다. CAST
   * 경로(`checkDebuffGates` ⑧)는 읽지 않는다.
   */
  readonly itemPreGates: readonly DebuffItemPreGate[]
  /** 아이템 경로 통지 규칙(T6.6) — 실행기가 읽는다. */
  readonly itemNotice: DebuffItemNotice
  readonly messages: DebuffCastMessages
}

// 오라클 공통 문구 — 같은 원문을 여러 주문이 공유한다.
const MANA_SHORT = '당신의 도력이 부족합니다.'
/** 실명·이혼대법의 마나 문구는 마침표가 없다(magic8.c:195·:675). */
const MANA_SHORT_NO_PERIOD = '당신의 도력이 부족합니다'
const NOT_LEARNED_INCANTATION = '당신은 아직 그런 주문을 터득하지 못했습니다.'
const NOT_FOUND = '그런 사람이 존재하지 않습니다.'

const ROWS: readonly DebuffCastRule[] = [
  // 혼동 — magic3.c:679-689 게이트, :699-703 spell_fail(탐색 전), :742-757 몬스터 → 사람,
  // :759-764 MUNKIL "해칠수 없습니다", :803-804 적대.
  {
    spellNo: SPELL_NO.SBEFUD,
    manaCost: 10,
    gateOrder: ['mana', 'knowledge'],
    failRoll: 'beforeEffect',
    lookup: 'creatureFirst',
    munkil: 'harm',
    enmity: true,
    effect: 'befuddle',
    revealsInvisible: true,
    itemPreGates: [],
    itemNotice: STD_ITEM_NOTICE,
    messages: {
      mana: MANA_SHORT,
      knowledge: '당신은 아직 그 주술을 터득하지 못했습니다.',
      notFound: NOT_FOUND,
    },
  },
  // 실명 — magic8.c:194-207 게이트, :215-219 spell_fail(탐색 전), :247-261 몬스터 → 사람,
  // :263-267 MUNKIL, :284-285 적대.
  {
    spellNo: SPELL_NO.SBLIND,
    manaCost: 15,
    gateOrder: ['mana', 'knowledge', 'class'],
    minClass: SUB_DM,
    failRoll: 'beforeEffect',
    lookup: 'creatureFirst',
    munkil: 'spell',
    enmity: true,
    effect: 'blind',
    revealsInvisible: true,
    // magic8.c:204 `class < SUB_DM`에 how 조건이 없다 — 아이템 경로에도 걸린다(D13 확장).
    itemPreGates: ['class'],
    itemNotice: STD_ITEM_NOTICE,
    messages: {
      mana: MANA_SHORT_NO_PERIOD,
      knowledge: NOT_LEARNED_INCANTATION,
      class: '당신은 사용할 권한이 없는 주문입니다.',
      notFound: NOT_FOUND,
    },
  },
  // 공포 — magic8.c:311-319 게이트, :328-339 dur 굴림 뒤 spell_fail, :368-382 몬스터 → 사람
  // (없음 문구 띄어쓰기 원문), :384-388 MUNKIL, :416-417 적대(MPERMT 면역은 그 전에 return).
  {
    spellNo: SPELL_NO.SFEARS,
    manaCost: 15,
    gateOrder: ['mana', 'knowledge'],
    failRoll: 'afterEffect',
    lookup: 'creatureFirst',
    munkil: 'spell',
    enmity: true,
    effect: 'fear',
    revealsInvisible: true,
    itemPreGates: [],
    itemNotice: STD_ITEM_NOTICE,
    messages: {
      mana: MANA_SHORT,
      knowledge: NOT_LEARNED_INCANTATION,
      notFound: '그런 사람이 존재 하지 않습니다.',
    },
  },
  // 봉합구 — magic8.c:444-457 게이트, :466-477 dur 3600·차감 뒤 spell_fail, :506-520 몬스터 → 사람,
  // :522-526 MUNKIL, :549-550 적대.
  {
    spellNo: SPELL_NO.SSILNC,
    manaCost: 12,
    gateOrder: ['mana', 'knowledge', 'class'],
    minClass: SUB_DM,
    failRoll: 'afterEffect',
    lookup: 'creatureFirst',
    munkil: 'spell',
    enmity: true,
    effect: 'silence',
    revealsInvisible: true,
    // magic8.c:454 `class < SUB_DM`에 how 조건이 없다 — 아이템 경로에도 걸린다(D13 확장).
    itemPreGates: ['class'],
    itemNotice: STD_ITEM_NOTICE,
    messages: {
      mana: MANA_SHORT,
      knowledge: NOT_LEARNED_INCANTATION,
      class: '그 주문을 펼치기엔 당신의 능력이 부족합니다.',
      notFound: NOT_FOUND,
    },
  },
  // 이혼대법 — magic8.c:674-687 게이트(대련장 포함), spell_fail 없음, :727-740 사람 → 몬스터,
  // MUNKIL 검사 없음, add_enm_crt 없음.
  {
    spellNo: SPELL_NO.SCHARM,
    manaCost: 15,
    gateOrder: ['mana', 'knowledge', 'arena'],
    failRoll: 'none',
    lookup: 'playerFirst',
    enmity: false,
    effect: 'charm',
    revealsInvisible: false,
    // magic8.c:684 대련장(RSUVIV) 거부에 how 조건이 없다 — 아이템 경로에도 걸린다(D13 확장).
    itemPreGates: ['arena'],
    itemNotice: STD_ITEM_NOTICE,
    messages: {
      mana: MANA_SHORT_NO_PERIOD,
      knowledge: NOT_LEARNED_INCANTATION,
      arena: '대련장에서는 이 주문을 사용할 수 없습니다.',
      notFound: NOT_FOUND,
    },
  },
  // 백치술 — magic7.c:437-445 게이트(마나 없음), spell_fail 없음, :491-504 사람 → 몬스터
  // (없음 문구 공백·마침표 원문), MUNKIL 검사 없음, add_enm_crt 없음.
  {
    spellNo: SPELL_NO.SDREXP,
    manaCost: 0,
    gateOrder: ['knowledge', 'class'],
    minClass: DM,
    failRoll: 'none',
    lookup: 'playerFirst',
    enmity: false,
    effect: 'drainExp',
    revealsInvisible: false,
    // magic7.c:447-450 두루마리 거부(D11). class<DM(:442)은 CAST만이라 아이템 사전 게이트가 아니다.
    itemPreGates: [{ kind: 'scrollReject', message: CANNOT_RECITE }],
    itemNotice: DRAIN_ITEM_NOTICE,
    messages: {
      knowledge: NOT_LEARNED_INCANTATION,
      class: CANNOT_RECITE,
      notFound: '그런 사람이 존재하지 않습니다 .',
    },
  },
]

/**
 * 투명 해제 원인 — `revealsInvisible` 행(혼동·실명·공포·봉합구)만 effect가 곧 cause다. 그 밖은 풀지 않는다(D9).
 * CAST 래퍼(⑧ 직후)와 아이템 경로 실행기(실행 직전)가 같은 규칙을 쓴다.
 */
export function debuffUnveilCauseOf(rule: DebuffCastRule): UnveilCause | undefined {
  if (!rule.revealsInvisible) return undefined
  switch (rule.effect) {
    case 'befuddle':
    case 'blind':
    case 'fear':
    case 'silence':
      return rule.effect
    case 'charm':
    case 'drainExp':
      return undefined
  }
}

/** 디버프 시전 규칙 표 — spellNo → 시전 규칙. 공격(OSPELL_GRID)·지원(SUPPORT_SPELLS) 표와 겹치지 않는다. */
export const DEBUFF_CAST_RULES: ReadonlyMap<number, DebuffCastRule> = new Map(
  ROWS.map((row) => [row.spellNo, row]),
)
