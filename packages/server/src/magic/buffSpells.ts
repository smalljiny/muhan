import { SPELL_NO, type BuffEffectKind } from 'shared'
import { allItems, type ItemNoticeTable } from './itemNotice.js'

/**
 * buffSpells — 플레이어가 자기 또는 같은 방 플레이어에게 거는 버프 14종의 시전 규칙 표(스펙 §3.3, 계획 PD3).
 *
 * 게이트 ⑧·대상 해석·실행 코어·클라이언트 문구 선택의 단일 출처다(`SUPPORT_SPELLS`·`DEBUFF_CAST_RULES` 선례).
 * 공격(OSPELL_GRID)·지원(SUPPORT_SPELLS)·디버프(DEBUFF_CAST_RULES) 표와 키가 겹치지 않는다.
 *
 * 오라클 위치(스펙 §3.1): light magic2.c:284-326, protection magic2.c:336-452, bless magic3.c:20-145,
 * invisibility magic3.c:407-538, detectinvis magic4.c:20-133, detectmagic magic4.c:142-253,
 * levitate magic5.c:480-568, resist_fire magic5.c:578-668, fly magic5.c:679-769,
 * resist_magic magic6.c:20-111, know_alignment magic6.c:120-207, resist_cold magic7.c:18-110,
 * breathe_water magic7.c:121-212, earth_shield magic7.c:223-313.
 *
 * 문구는 오라클 print 인자에서 앞뒤 `\n`만 뺀 원문이다 — 방한진·수생술의 "존재하지 않습니다 ." 띄어쓰기를
 * 그대로 둔다(#228 D6 선례).
 *
 * 아이템 사전 게이트(D13 확장)는 버프 계열에 없다 — 마나·습득 게이트가 모두 `how == CAST` 조건부이고(magic2.c:293·298
 * 등), 은둔법 전투 중 거부는 spell_fail 굴림 뒤 판정이라 사전 게이트가 아니고 코어(`castBuff`)가 처리한다(R10).
 * 그래서 `itemPreGates` 컬럼을 두지 않는다.
 *
 * 클래스 게이트는 없다(D3). 열네 함수 모두 마나 → 습득만 보고, 이슈가 적은 `magic/gate.ts`
 * `requiredClasses`는 원본 근거가 없어 쓰지 않는다. 게이트 순서가 14종 모두 같아 열 대신 상수
 * `BUFF_GATE_ORDER`로 둔다.
 *
 * 발광의 `notFound`는 원본에 없는 포트 신규 문구다(D21). 발광은 대상 인자를 읽지 않아(magic2.c:284-326)
 * 대상 없음 문구가 없지만, 포트는 사망 처리와의 쓰기 경합을 막으려고 HP 0 시전자의 self 분기를 거부한다.
 * 필드를 하나로 두어 대상 해석이 주문과 무관하게 `rule.messages.notFound`만 읽게 한다.
 *
 * `BuffEffectKind`(효과 종류 — 클라이언트가 문구를 고르는 키, 주문과 1:1)는 프로토콜 `buffEffectKindSchema`가
 * 단일 출처다. 이 모듈은 shared 타입을 가져와 다시 내보낸다(`DebuffEffectKind` 선례).
 */

export type { BuffEffectKind }

/**
 * 버프 통지 키(T5.3) — 클라이언트 문구 선택 키이자 실행기의 방·대상 통지 여부다(와이어 형태는 프로토콜 Story가 정한다).
 * - `cast`: 시전 문구 + 방 통지(+ 타인 대상 통지)
 * - `item`: 아이템(물약) 문구만, 방·대상 통지 없음
 * - `itemAnnounced`: 시전자 문구만 비CAST 문구이고, 방·대상 통지는 CAST와 같다
 */
export type BuffNotice = 'cast' | 'item' | 'itemAnnounced'

/** 방·대상 통지(관찰자 `magic:buffObserved`·대상 `magic:buffReceived`)를 보내는 통지 키인지 — `item`만 아니다. */
export function buffNoticeAnnouncesToRoom(notice: BuffNotice): boolean {
  return notice !== 'item'
}

/**
 * 아이템 경로 통지 규칙(T5.3) — 공용 표(`itemNotice.ts`). 타인 대상 물약은 원본이 "자신에게만" 거부하지만 물약
 * 명령에 대상 필드가 없어 도달하지 않는다 — 군의 기본값으로 채워 둔다.
 */
export type BuffItemNotice = ItemNoticeTable<BuffNotice>

/** 버프 주문 한 행. */
export interface BuffCastRule {
  readonly spellNo: number
  /** 시전 마나 비용. spell_fail 실패와 적용 모두 이만큼 차감한다. */
  readonly manaCost: number
  /** spell_fail 굴림 여부 — 선악감지만 false(magic6.c:120-207). */
  readonly failRoll: boolean
  /** 대상 방식 — 발광만 대상 인자를 무시하고 자기에게 건다. */
  readonly targeting: 'selfOrPlayer' | 'selfOnly'
  /** 은둔법만 — 방 몬스터가 시전자를 적으로 두면 이 문구로 거부한다(마나 불변). */
  readonly inCombatReject?: string
  readonly effect: BuffEffectKind
  /** 아이템 경로 통지 규칙(T5.3) — 실행기의 `buffNoticeOf`가 읽는다. */
  readonly itemNotice: BuffItemNotice
  /** 습득 거부 문구와 대상 없음 문구. */
  readonly messages: { readonly knowledge: string; readonly notFound: string }
}

/** 게이트 ⑧ 판정 순서 — 14종 공통. 첫 실패에서 멈춘다. */
export const BUFF_GATE_ORDER = ['mana', 'knowledge'] as const

/** 마나 부족 문구 — 14종 공통 원문. */
export const BUFF_MANA_MESSAGE = '당신의 도력이 부족합니다.'

// 오라클 공통 문구 — 같은 원문을 여러 주문이 공유한다.
const KNOW_THAT_SPELL = '당신은 아직 그 주술을 터득하지 못했습니다.'
const KNOW_SUCH_SPELL = '당신은 아직 그런 주술을 터득하지 못했습니다.'
const KNOW_SUCH_INCANTATION = '당신은 아직 그런 주문을 터득하지 못했습니다.'
const NOT_FOUND_EUN = '그런 사람은 존재하지 않습니다.'
const NOT_FOUND_I = '그런 사람이 존재하지 않습니다.'
/** 방한진·수생술 — 마침표 앞 공백이 원문이다(magic7.c:79·:181). */
const NOT_FOUND_SPACED = '그런 사람이 존재하지 않습니다 .'

// 아이템 경로 통지 규칙 공통 조각(T5.3).
const ALL_CAST = allItems<BuffNotice>('cast')
const ALL_ANNOUNCED = allItems<BuffNotice>('itemAnnounced')

/**
 * A군 — 자기 대상은 `if(how == CAST || how == SCROLL || how == WAND)` 시전 문구+방, `else if(how == POTION)` 물약
 * 문구만(방 통지 없음). 타인 대상은 CAST·SCROLL·WAND 같은 블록에서 시전자·대상·방 통지.
 */
const GROUP_A_NOTICE: BuffItemNotice = {
  self: { scroll: 'cast', potion: 'item', wand: 'cast' },
  other: ALL_CAST,
}

/**
 * B군 — 자기 대상은 `broadcast_rom`이, 타인 대상은 `broadcast_rom2`·대상 print가 how 분기 **앞**에 있어 경로와
 * 무관하다. 시전자 문구만 `if(how == CAST)` / `else`로 갈린다.
 */
const GROUP_B_NOTICE: BuffItemNotice = { self: ALL_ANNOUNCED, other: ALL_ANNOUNCED }

/** 발광 — 시전 문구·방 통지가 how 분기 밖이다(magic2.c:319-322). 자기 전용이라 `other`는 도달하지 않는다. */
const LIGHT_NOTICE: BuffItemNotice = { self: ALL_CAST, other: ALL_CAST }

/** 일반 행 — 대상 방식 `selfOrPlayer`, spell_fail 있음. */
function row(
  spellNo: number,
  manaCost: number,
  effect: BuffEffectKind,
  knowledge: string,
  notFound: string,
  itemNotice: BuffItemNotice,
): BuffCastRule {
  return {
    spellNo,
    manaCost,
    failRoll: true,
    targeting: 'selfOrPlayer',
    effect,
    itemNotice,
    messages: { knowledge, notFound },
  }
}

const ROWS: readonly BuffCastRule[] = [
  // 발광 — magic2.c:293 마나, :298-301 습득, :302-306 spell_fail. 대상 인자 무시. notFound는 포트 문구(D21).
  // 통지: RPMEXT 문구만 CAST(:308-310), 시전 문구·방 통지는 경로 무관(:319-322).
  {
    ...row(
      SPELL_NO.SLIGHT,
      5,
      'light',
      KNOW_THAT_SPELL,
      '지금은 주문을 외울 수 없습니다.',
      LIGHT_NOTICE,
    ),
    targeting: 'selfOnly',
  },
  // 수호진 — magic2.c:350 마나, :355-358 습득, :360-364 spell_fail, :412-415 없음.
  // A군 통지: 자기 :389-397, 타인 :437-446.
  row(SPELL_NO.SPROTE, 10, 'protection', KNOW_THAT_SPELL, NOT_FOUND_EUN, GROUP_A_NOTICE),
  // 성현진 — magic3.c:34 마나, :40-44 습득, :45-49 spell_fail, :102-105 없음.
  // A군 통지: 자기 :75-84, 타인 :129-138.
  row(SPELL_NO.SBLESS, 10, 'bless', KNOW_SUCH_SPELL, NOT_FOUND_I, GROUP_A_NOTICE),
  // 은둔법 — magic3.c:422 마나, :428-432 습득, :433-437 spell_fail, :439-447 전투 중 거부, :498-501 없음.
  // 전투 중 거부는 how 조건이 없고 spell_fail 굴림 뒤라 무작위 없는 사전 판정(D13 확장)이 아니다 — 아이템 경로도
  // 코어(castBuff)가 거부하고 아이템은 소비하지 않는다(R10). A군 통지: 자기 :469-478, 타인 :521-531.
  {
    ...row(SPELL_NO.SINVIS, 15, 'invisibility', KNOW_THAT_SPELL, NOT_FOUND_EUN, GROUP_A_NOTICE),
    inCombatReject: '지금 싸우고 있잖아요..!!.',
  },
  // 은둔감지술 — magic4.c:34 마나, :40-43 습득, :44-48 spell_fail, :96-99 없음.
  // A군 통지: 자기 :70-78, 타인 :119-127.
  row(SPELL_NO.SDINVI, 10, 'detectInvisible', KNOW_SUCH_SPELL, NOT_FOUND_I, GROUP_A_NOTICE),
  // 주문감지술 — magic4.c:156 마나, :161-164 습득, :165-169 spell_fail, :216-219 없음.
  // A군 통지: 자기 :190-198, 타인 :239-247.
  row(SPELL_NO.SDMAGI, 10, 'detectMagic', KNOW_SUCH_SPELL, NOT_FOUND_I, GROUP_A_NOTICE),
  // 부양술 — magic5.c:492 마나, :497-500 습득, :501-505 spell_fail, :538-541 없음.
  // B군 확인(magic5.c:507-566): 자기 방 통지 :510 how 앞, 시전자 :512-526 CAST/else. 타인 방·대상 통지 :545-547
  // how 앞, 시전자 :549-563 CAST/else. 예외 없음(CAST 타인 시전자 문구가 "걸 수 없습니다"인 것은 원문 그대로).
  row(SPELL_NO.SLEVIT, 10, 'levitate', KNOW_SUCH_SPELL, NOT_FOUND_EUN, GROUP_B_NOTICE),
  // 방열진 — magic5.c:590 마나, :595-598 습득, :599-603 spell_fail, :636-639 없음.
  // B군 확인(magic5.c:607-668): 자기 방 :608 how 앞, 시전자 :610-624. 타인 방·대상 :643-646 how 앞, 시전자
  // :648-664. 예외 없음.
  row(SPELL_NO.SRFIRE, 12, 'resistFire', KNOW_SUCH_SPELL, NOT_FOUND_I, GROUP_B_NOTICE),
  // 비상술 — magic5.c:691 마나, :696-699 습득, :700-704 spell_fail, :737-740 없음.
  // B군 확인(magic5.c:708-769): 자기 방 :709 how 앞, 시전자 :711-725. 타인 방·대상 :744-747 how 앞, 시전자
  // :749-765. 예외 없음.
  row(SPELL_NO.SFLYSP, 15, 'fly', KNOW_SUCH_SPELL, NOT_FOUND_I, GROUP_B_NOTICE),
  // 보마진 — magic6.c:32 마나, :37-40 습득, :41-45 spell_fail, :78-81 없음.
  // B군 확인(magic6.c:49-111): 자기 방 :50 how 앞, 시전자 :52-64. 타인 방·대상 :85-88 how 앞, 시전자 :90-105.
  // 예외 없음.
  row(SPELL_NO.SRMAGI, 12, 'resistMagic', KNOW_SUCH_INCANTATION, NOT_FOUND_EUN, GROUP_B_NOTICE),
  // 선악감지 — magic6.c:132 마나, :137-140 습득, spell_fail 없음, :173-176 없음.
  // B군 확인(magic6.c:142-205): 자기 방 :145 how 앞, 시전자 :147-159(CAST·비CAST 문구가 같은 원문). 타인
  // 방·대상 :180-184 how 앞, 시전자 :186-201. 예외 없음.
  {
    ...row(SPELL_NO.SKNOWA, 6, 'knowAlignment', KNOW_SUCH_INCANTATION, NOT_FOUND_I, GROUP_B_NOTICE),
    failRoll: false,
  },
  // 방한진 — magic7.c:30 마나, :35-38 습득, :39-43 spell_fail, :78-81 없음(공백 원문).
  // B군 확인(magic7.c:49-110): 자기 방 :50 how 앞, 시전자 :52-64. 타인 방·대상 :85-88 how 앞, 시전자 :90-104.
  // 예외 없음.
  row(SPELL_NO.SRCOLD, 12, 'resistCold', KNOW_SUCH_INCANTATION, NOT_FOUND_SPACED, GROUP_B_NOTICE),
  // 수생술 — magic7.c:133 마나, :138-141 습득, :142-146 spell_fail, :180-183 없음(공백 원문).
  // B군 확인(magic7.c:151-212): 자기 방 :152 how 앞, 시전자 :154-166. 타인 방·대상 :187-190 how 앞, 시전자
  // :192-206. 예외 없음.
  row(SPELL_NO.SBRWAT, 12, 'breatheWater', KNOW_SUCH_INCANTATION, NOT_FOUND_SPACED, GROUP_B_NOTICE),
  // 지방호 — magic7.c:235 마나, :240-243 습득, :244-248 spell_fail, :281-284 없음.
  // B군 확인(magic7.c:252-313): 자기 방 :253 how 앞, 시전자 :255-267. 타인 방·대상 :288-291 how 앞, 시전자
  // :293-307. 예외 없음.
  row(SPELL_NO.SSSHLD, 12, 'earthShield', KNOW_SUCH_INCANTATION, NOT_FOUND_I, GROUP_B_NOTICE),
]

/** 버프 시전 규칙 표 — spellNo → 시전 규칙. */
export const BUFF_CAST_RULES: ReadonlyMap<number, BuffCastRule> = new Map(
  ROWS.map((rule) => [rule.spellNo, rule]),
)
