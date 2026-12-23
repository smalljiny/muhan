// 아이템 사용(마셔·먹어·읽어·zap·사용, #205 G7·T12.3)의 로그 문구 — describeEvent가 위임한다(800줄 상한 회피).
//
// 원문 변환 규칙은 oracleText.ts(`\n` 조각을 공백 하나로 잇는다)를 따른다. `%M`·`%I`·`%1i`는 이름이고 이름 바로 뒤 조사는 받침에 맞춰 `이/가`·`을/를`에서 고른다.
// 오타·띄어쓰기·마침표(감지술 물약의 앞 `.` 포함)는 원문 그대로다. `use_output`은 스키마에는 있으나
// 이 명령의 `use_output` 출력은 #272 범위 밖(열쇠만)이라 생략한다(R7).
//
// ## magic:cast 아이템 경로(delivery·notice)
// 서버는 원본이 CAST와 같은 출력을 내는 칸(`how == CAST || SCROLL || WAND` 등)에 notice를 싣지 않는다 — 그 칸은
// undefined를 돌려 호출자가 CAST 문구를 쓴다(delivery 생략 이벤트와 같다). 아이템 문구가 따로 있는 칸만 여기서 그린다.
// - 공격 self + potion: "독을 먹었습니다" 2줄(magic1.c:1004-1005) + HP 1 클램프 문구(:1011). 공격 hit·failed는 경로와
//   무관하게 CAST 문구다(:1135, 물약 공격은 대상 필드가 없어 hit가 없다).
// - 지원 notice item·itemAfflicted: 주문별 아이템 갈래 문구. silent(도력반 두루마리, magic3.c:580-602)는 문구가 없어
//   null(로그 줄 없음)이다. 효과 종류 heal은 회복·원기회복·전회복이 함께 쓰고 와이어에 주문 번호가 없어, 아이템 문구가
//   다른 회복·원기회복만 spellName으로 고른다. 원본은 주문 함수가 갈라 문구를 고르지만(magic2.c:96·538), 포트는
//   와이어에 주문 번호를 더하지 않고 이름 표로 고른다 — 원본과의 차이다. 표에 없는 heal(전회복)은 CAST 문구다.
// - 버프 notice item(A군 물약 자기 대상, `else if(how == POTION)`)·itemAnnounced(B군 비CAST 시전자 문구, 자기·타인).
// - 디버프 notice silent(백치술 두루마리 — 사전 게이트가 먼저 막아 닿지 않는다): null.
//
// ## 비효과 결과(itemUseEvents.ts)
// - item:consumed drink "당신은 %1i을 먹었습니다."(magic1.c:589·651), read 파괴 문구(:457·480).
// - item:bounced(drink :618·read :423·zap :727)는 착용 튕김과 같은 표(bounceMessages.ts)가 그린다.
// - item:observed drink "%M이 %1i을 먹었습니다."(:590·652) — describeItemEvent가 이 모듈의 함수를 부른다.
import { withJosa } from 'shared/naming'
import type { BuffEffectKind, ServerEvent, SupportEffect, WireSupportNotice } from 'shared/protocol'
import { scrollCrumbledText } from './bounceMessages'
import { oracle } from './oracleText'

type MagicCastEvent = Extract<ServerEvent, { type: 'magic:cast' }>
type RestoredCast = Extract<MagicCastEvent, { outcome: 'restored' }>
type BuffedCast = Extract<MagicCastEvent, { outcome: 'buffed' }>
type ConsumedAction = Extract<ServerEvent, { type: 'item:consumed' }>['action']

const CLAMPED_TEXT = '!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!'

/** 물약 공격 자기 대상(magic1.c:1004-1005·1011). */
function poisonPotionText(damage: number, clampedToOne: boolean): string {
  const lines = [
    oracle(
      '윽.. 당신은 독을 먹었습니다. 몸에 힘이 빠져나가는 것이 느껴집니다.',
      '으~~~ 이러면 안되는데....',
    ),
    `${damage}만큼의 체력이 떨어졌습니다.`,
  ]
  return oracle(...(clampedToOne ? [...lines, CLAMPED_TEXT] : lines))
}

/**
 * 회복·원기회복 주문 이름 — shared SPELL_CATALOG koreanName(서버 magic:cast spellName의 출처)과 같아야 한다
 * (itemUseMessages.catalog.test.ts가 대조한다). 클라 런타임은 shared 배럴(node:fs 포함)을 import하지 못한다.
 */
export const HEAL_ITEM_SPELL_NAMES = { vigor: '회복', mendWounds: '원기회복' } as const

// 회복·원기회복 아이템 갈래 — 같은 효과 종류(heal)를 쓰므로 주문 이름으로 고른다.
const HEAL_ITEM_TEXT: ReadonlyMap<string, string> = new Map([
  [HEAL_ITEM_SPELL_NAMES.vigor, '당신의 체력이 향상되었습니다.'], // magic2.c:96
  [HEAL_ITEM_SPELL_NAMES.mendWounds, '몸의 체력이 많이 회복되었습니다.'], // magic2.c:538
])

const FULL_HEAL_ITEM_TEXT = oracle(
  '갑자기 몸이 펴지면서 몸의 체력이 최고의 상태로 올라갑니다.', // magic5.c:302
  '"이야~~얍.. 힘이 넘친다."',
)

// 해제 효과 아이템 갈래 — 치료·개안술은 원본 비트 AND 조건(magic7.c:577, magic8.c:124)이 늘 거짓이라 기본 갈래다.
const CURE_ITEM_TEXT: Readonly<Record<Extract<SupportEffect, { kind: 'cure' }>['status'], string>> =
  {
    poison: '해독에 실패하셨습니다.', // magic2.c:226
    disease: '당신의 병이 해소되어 몸이 거뜬해집니다.', // magic7.c:580
    blind: '약을 먹자 당신 눈에 걸린 주술이 스르르 풀리는 것을 느낍니다.', // magic8.c:127
  }
const CURE_POISON_AFFLICTED_TEXT = '독기운이 중화되는 것을 느낄 수 있습니다.' // magic2.c:224

/** 지원 주문 notice item의 효과별 문구. 아이템 문구가 없는 조합이면 undefined(CAST 문구). */
function supportItemText(spellName: string, effect: SupportEffect): string | undefined {
  switch (effect.kind) {
    case 'heal':
      return HEAL_ITEM_TEXT.get(spellName)
    case 'fullHeal':
      return FULL_HEAL_ITEM_TEXT
    case 'cure':
      return CURE_ITEM_TEXT[effect.status]
    case 'restore':
      // magic3.c:588 / :601
      return effect.manaRestored
        ? '온몸에 진동이 일어나면서 도력이 충만합니다.'
        : '도력 회복에 실패했습니다!!'
    case 'uncurse':
      return oracle('물건안에 담겨있던 성스러운 기운이 당신의', '저주를 풀어줍니다.') // magic6.c:257
    case 'teleport':
      return undefined
  }
}

function describeRestoredItem(
  event: RestoredCast,
  notice: WireSupportNotice,
): string | null | undefined {
  switch (notice) {
    case 'silent':
      return null
    case 'itemAfflicted':
      return CURE_POISON_AFFLICTED_TEXT
    case 'item':
      return supportItemText(event.spellName, event.effect)
  }
}

type GroupAKind = 'protection' | 'bless' | 'invisibility' | 'detectInvisible' | 'detectMagic'

// A군 물약 자기 대상 문구 — `else if(how == POTION)` 갈래.
const BUFF_POTION_TEXT: Readonly<Record<GroupAKind, string>> = {
  protection: '빛의 수호령들이 당신 주위를 둘러싸며 방어의 진을 형성했습니다.', // magic2.c:396
  bless: '하늘에서 천수광이 내려와 성스런 기운들로 몸을 휘감습니다.', // magic3.c:84
  invisibility: '당신의 몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기 사라졌습니다.', // magic3.c:478
  detectInvisible: '.갑자기 두눈에 푸른광안이 떠오르며 숨어있는 자들을 볼수 있게 되었습니다.', // magic4.c:77
  detectMagic: oracle('갑자기 두눈에 은빛광안이 떠오르며 주술에 관한 안목이', '넓어졌습니다.'), // magic4.c:197
}

type GroupBKind = Exclude<BuffEffectKind, GroupAKind | 'light'>

/** B군 비CAST 시전자 문구 — self는 자기 대상, other는 타인 대상(인자는 대상 이름). */
interface ItemAnnouncedWording {
  readonly self: string
  readonly other: (target: string) => string
}

const BUFF_ANNOUNCED_TEXT: Readonly<Record<GroupBKind, ItemAnnouncedWording>> = {
  levitate: {
    self: '당신의 몸이 공중으로 살짝 떠오릅니다.', // magic5.c:523
    other: (t) => `${withJosa(t, '이/가')} 떠다니기 시작합니다.`, // magic5.c:561
  },
  resistFire: {
    self: oracle('갑자기 오행중 수의 수호령들이 나타나 당신주위에', '진을 형성합니다.'), // magic5.c:621
    other: (t) => oracle(`오행중 수의 수호령들이 나타나 ${t}의 주위에`, '진을 형성합니다.'), // :661
  },
  fly: {
    self: '당신의 몸이 하늘로 떠오르며 날수 있습니다!', // magic5.c:722
    other: (t) => `${t}의 몸이 하늘로 떠오르며 날기 시작합니다.`, // magic5.c:762
  },
  resistMagic: {
    self: oracle('갑자기 땅속에서 오행중 금의 수호령들이 올라와', '보마진을 형성합니다.'), // magic6.c:63
    other: (t) => oracle(`땅속에서 금의 수호령들이 올라와 ${t}의 주위에`, '보마진을 형성합니다.'), // :103
  },
  knowAlignment: {
    self: '당신은 선악을 감지할 수 있는 식별력이 높아졌습니다.', // magic6.c:158
    other: (t) => `${withJosa(t, '이/가')} 선악을 감지할 수 있는 식별력이 높아졌습니다.`, // magic6.c:199
  },
  resistCold: {
    self: oracle('당신의 주위에 오행중 화의 수호령들이 진을 형성하며', '주위를 둘러쌉니다.'), // magic7.c:63
    other: (t) => oracle(`${t}의 주위에 화의 수호령들이 진을 형성하며`, '주위를 둘러쌉니다.'), // :103
  },
  breatheWater: {
    self: oracle(
      '당신의 가슴이 평소보다 두배나 커져 물속에서 오랫동안',
      '견딜수 있을 것 같습니다.',
    ), // magic7.c:165
    other: (t) =>
      oracle(`${t}의 가슴이 평소보다 두배 커져 물속에서`, '오랫동안 견딜수 있을 것 같습니다.'), // :205
  },
  earthShield: {
    self: oracle('땅에서 오행중 토의 수호령들이 올라와 당신주위에', '진을 형성합니다.'), // magic7.c:266
    other: (t) => oracle(`땅에서 오행중 토의 수호령들이 올라와 ${t}의`, '주위에 진을 형성합니다.'), // :306
  },
}

function isGroupA(effect: BuffEffectKind): effect is GroupAKind {
  return Object.hasOwn(BUFF_POTION_TEXT, effect)
}

function isGroupB(effect: BuffEffectKind): effect is GroupBKind {
  return Object.hasOwn(BUFF_ANNOUNCED_TEXT, effect)
}

function describeBuffedItem(event: BuffedCast): string | undefined {
  const { effect, target, notice } = event
  if (notice === 'item') {
    return target.kind === 'self' && isGroupA(effect) ? BUFF_POTION_TEXT[effect] : undefined
  }
  if (notice !== 'itemAnnounced' || !isGroupB(effect)) return undefined
  const wording = BUFF_ANNOUNCED_TEXT[effect]
  return target.kind === 'self' ? wording.self : wording.other(target.name)
}

/**
 * magic:cast 아이템 경로 문구. 문자열은 아이템 문구, null은 로그 줄 없음(silent), undefined는 CAST 문구를 쓰라는
 * 뜻이다(delivery 생략·notice 생략·아이템 문구가 없는 조합).
 */
export function describeItemDeliveryCast(event: MagicCastEvent): string | null | undefined {
  switch (event.outcome) {
    case 'self':
      return event.delivery === 'potion'
        ? poisonPotionText(event.damage, event.clampedToOne)
        : undefined
    case 'restored':
      return event.notice === undefined ? undefined : describeRestoredItem(event, event.notice)
    case 'buffed':
      return describeBuffedItem(event)
    case 'debuffed':
      return event.notice === 'silent' ? null : undefined
    case 'hit':
    case 'failed':
    case 'mage-only':
      return undefined
  }
}

/** 방 소비 문구(magic1.c:590·652) — item:observed drink. names는 이미 묶은 이름 목록이다. */
export function drankObservedText(actor: string, names: string): string {
  return `${withJosa(actor, '이/가')} ${withJosa(names, '을/를')} 먹었습니다.`
}

// 소비 본인 문구. Record라 action이 늘면 키 누락이 컴파일 오류로 드러난다.
const CONSUMED_TEXT: Readonly<Record<ConsumedAction, (itemName: string) => string>> = {
  drink: (name) => `당신은 ${withJosa(name, '을/를')} 먹었습니다.`, // magic1.c:589·651
  read: scrollCrumbledText, // magic1.c:457·480
}

/**
 * 아이템 사용 소비(item:consumed) 한 행. undefined면 소비 이벤트가 아니다(호출자가 다른 규칙으로 그린다 —
 * 사용 튕김은 착용 튕김과 같은 bounceMessages.ts 표가 그린다).
 */
export function describeItemUseEvent(event: ServerEvent): string | undefined {
  return event.type === 'item:consumed' ? CONSUMED_TEXT[event.action](event.itemName) : undefined
}
