import { z } from 'zod'
import { itemDeliverySchema } from './delivery.js'
import { healthBarSchema } from './healthBar.js'
import { occupantRefShape } from './occupantRef.js'

/**
 * 주문 결과 이벤트(magic:*).
 *
 * ## 아이템 경로 결과(#205 OQ1, v28)
 * 물약·두루마리·막대가 발동한 주문 효과는 본인 결과 `magic:cast`를 재사용하고 선택 필드 두 개를 더한다.
 * - `delivery`: 아이템 경로(scroll·potion·wand). 생략이 cast이고 cast 명시는 거부한다(표현 하나 — v27 값 유효).
 *   hit·self·failed·restored·debuffed·buffed에 둔다. mage-only에는 없다 — 원본 도술사 검사(magic1.c:899-916)는
 *   `cmnd->str[1]` 주문명 접두 비교라 아이템 경로에서 닿지 않는다.
 * - `notice`: 서버 통지 키(SupportNotice·BuffNotice·DebuffNotice)에서 `cast`를 뺀 값. 생략이 cast 문구이고
 *   delivery가 있을 때만 허용한다. restored·buffed·debuffed에 계열별 열거로 둔다. 공격(hit·self)은 원본 문구가
 *   how만으로 갈려(magic1.c:925·1003·1135) delivery로 충분하다.
 *
 * 관찰·대상 통지(magic:observed·received·buffReceived·buffObserved·debuffObserved)는 경로 필드를 싣지 않는다.
 * 서버는 다음 경우에만 이들을 보내고, 그때 원본 방 문구는 how와 무관하게 CAST와 같다(magic1.c:1138).
 * - 지원·디버프: 통지 키 `cast`. 버프: `cast`·`itemAnnounced`.
 * - 공격: delivery가 potion이 아닐 때. 물약 공격(자기 대상)은 본인 "독을 먹었습니다" 문구만 있고 관찰 통지가
 *   없다(magic1.c:925-1008).
 *
 * 소비·튕김처럼 주문 효과가 아닌 결과는 itemUseEvents.ts가 정한다.
 */

/** 지원 주문 와이어 통지 키 — 서버 SupportNotice에서 `cast`(생략)를 뺀 값(supportSpells.ts T4.4). */
export const wireSupportNoticeSchema = z.enum(['item', 'itemAfflicted', 'silent'])

/** 버프 와이어 통지 키 — 서버 BuffNotice에서 `cast`(생략)를 뺀 값(buffSpells.ts T5.3). */
export const wireBuffNoticeSchema = z.enum(['item', 'itemAnnounced'])

/**
 * 디버프 와이어 통지 키 — 서버 DebuffNotice에서 `cast`(생략)를 뺀 값(debuffSpells.ts T6.6). `silent`(백치술
 * 두루마리)는 사전 게이트가 먼저 거부해 닿지 않지만 서버 키와 일대일로 두어 배선이 빠짐없이 옮기게 한다.
 */
export const wireDebuffNoticeSchema = z.enum(['silent'])

/** notice는 아이템 경로(delivery 있음)일 때만 뜻이 있다 — cast 문구는 두 필드 모두 생략으로 나타낸다. */
function hasNoticeOnlyWithDelivery(event: {
  readonly delivery?: string | undefined
  readonly notice?: string | undefined
}): boolean {
  return event.notice === undefined || event.delivery !== undefined
}

const NOTICE_NEEDS_DELIVERY = {
  path: ['notice'],
  message: 'notice는 delivery(아이템 경로)가 있을 때만 허용한다',
}

/** magic:cast 아이템 경로 필드 — 생략이 cast다. */
const deliveryField = { delivery: itemDeliverySchema.optional() }

/**
 * 지원 주문(회복·치유) 효과 — magic:cast restored와 magic:received가 같은 형태를 싣도록 한 곳에서 정의한다.
 * kind로 효과를 가른다(표시는 클라 describeEvent가 효과별 공통 한 줄로 담당).
 * - heal: 회복·원기회복·전회복. amount는 최대 HP 상한을 적용하기 전의 굴림값이다.
 * - fullHeal: 완치. HP를 최대로 채운다.
 * - restore: 도력반. amount는 HP 회복 굴림값, manaRestored는 도력이 모두 찼는지다(오라클의 "아무 반응 없음" 분기는 false).
 * - cure: 해독·치료·개안술. status는 해제한 상태 이상이다.
 * - uncurse: 저주해소. 착용 장비의 저주를 푼다.
 * - teleport: 축지법. resisted는 대상이 저항해 옮기지 못했는지다.
 */
export const supportEffectSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('heal'), amount: z.int().min(0) }),
  z.strictObject({ kind: z.literal('fullHeal') }),
  z.strictObject({
    kind: z.literal('restore'),
    amount: z.int().min(0),
    manaRestored: z.boolean(),
  }),
  z.strictObject({ kind: z.literal('cure'), status: z.enum(['poison', 'disease', 'blind']) }),
  z.strictObject({ kind: z.literal('uncurse') }),
  z.strictObject({ kind: z.literal('teleport'), resisted: z.boolean() }),
])

/**
 * 디버프 효과 종류 — magic:cast debuffed와 magic:debuffObserved가 같이 쓴다. 혼동(befuddle)·실명(blind)·
 * 이혼대법(charm)·백치술(drainExp)·공포(fear)·봉합구(silence) 여섯 가지다.
 */
export const debuffEffectKindSchema = z.enum([
  'befuddle',
  'blind',
  'charm',
  'drainExp',
  'fear',
  'silence',
])

/** 자기 대상 — magic:cast restored와 magic:observed가 같이 쓴다. */
const selfTargetSchema = z.strictObject({ kind: z.literal('self') })

/** 같은 방 플레이어 대상(이름) — magic:cast restored와 magic:observed가 같이 쓴다. */
const playerTargetSchema = z.strictObject({ kind: z.literal('player'), name: z.string().min(1) })

/**
 * 지원 주문 시전 대상 — magic:cast restored의 target. self는 자기 시전, player는 같은 방 플레이어(이름),
 * room은 방 안 전원(전회복)이다. 몬스터 대상은 지원 주문에 없다.
 */
const supportTargetSchema = z.discriminatedUnion('kind', [
  selfTargetSchema,
  playerTargetSchema,
  z.strictObject({ kind: z.literal('room') }),
])

/** 저주해소·축지법은 방 전체 대상이 없고, 축지법 저항은 다른 플레이어를 대상으로 할 때만 있다. */
function isSupportEffectTargetAllowed(event: {
  readonly effect: z.infer<typeof supportEffectSchema>
  readonly target: { readonly kind: 'self' | 'player' | 'room' }
}): boolean {
  const { effect, target } = event
  if (effect.kind === 'teleport' && effect.resisted) return target.kind === 'player'
  if (effect.kind === 'teleport' || effect.kind === 'uncurse') return target.kind !== 'room'
  return true
}

const SUPPORT_EFFECT_TARGET = {
  path: ['target'],
  message: 'uncurse·teleport는 room 대상을, teleport 저항은 player가 아닌 대상을 허용하지 않는다',
}

/**
 * 버프 효과 종류(#229) — magic:cast buffed·magic:buffReceived·magic:buffObserved가 같이 쓴다. 클라이언트는 이 값으로
 * 주문별 원문을 고른다(한글 주문명 분기 금지, D14). 서버 규칙 표의 effect 열과 같은 14종이다.
 */
export const buffEffectKindSchema = z.enum([
  'light',
  'protection',
  'bless',
  'invisibility',
  'detectInvisible',
  'detectMagic',
  'levitate',
  'resistFire',
  'fly',
  'resistMagic',
  'knowAlignment',
  'resistCold',
  'breatheWater',
  'earthShield',
])

/** 버프 시전 대상 — 자기 또는 같은 방 플레이어(이름). 방 전체·몬스터 대상은 버프에 없다. */
const buffTargetSchema = z.discriminatedUnion('kind', [selfTargetSchema, playerTargetSchema])

/**
 * 발광은 자기 시전만 있다(원본 light는 대상을 읽지 않는다, magic2.c:284-326) — 와이어에 올 수 없는 조합
 * "발광 + player 대상"을 막는 판정. magic:cast buffed와 magic:buffObserved가 같이 쓴다.
 */
function isLightSelfOnly(event: {
  readonly effect: z.infer<typeof buffEffectKindSchema>
  readonly target: { readonly kind: 'self' | 'player' }
}): boolean {
  return event.effect !== 'light' || event.target.kind === 'self'
}

const LIGHT_SELF_ONLY = { path: ['target'], message: '발광(light)은 self 대상만 허용한다' }

// 주문 시전 본인 결과 — progress:cast가 시전 판정까지 간 경우 **본인에게만** 1회 발생시킨다(핸들러 반환).
// outcome으로 결과 형태를 가른다(오라클 magic1.c 문구에 대응 — 표시는 클라 describeEvent 담당).
// - hit: 몬스터 대상 시전. targetName은 대상 표시 이름, damage는 준 피해, killed는 이번 시전으로 처치했는지.
//   targetHealth는 맞은 뒤 대상의 체력 막대다(v95). 명중에만 있는 갈래라 null이 없다.
// - self: 자기대상 시전. damage는 준 피해, clampedToOne은 HP가 1에서 멈췄는지(자기대상은 사망이 없다).
// - failed: 주문 실패(magic8.c spell_fail). mage-only: 도술사 전용 주문(tier5)을 다른 클래스가 시전.
// - restored: 지원 주문(회복·치유) 성공. target은 자기·플레이어·방 전체, effect는 supportEffectSchema다.
//   지원 주문의 spell_fail도 failed를 그대로 쓴다.
// damage에 하한을 두지 않는 것은 combat:attacked 선례다(값 범위 해석은 주문 규칙).
// 같은 type 리터럴을 공유하는 outcome별 strictObject를 outcome 판별 유니언으로 묶어 바깥 type 유니언에
// 중첩한다 — outcome에 속하지 않는 필드는 strict가 거부한다.
// correlationId는 싣지 않는다 — 상태 이벤트라 거부만 error로 상관 키를 반향한다(combat:attacked 선례).
export const magicCastEventSchema = z.discriminatedUnion('outcome', [
  z.strictObject({
    type: z.literal('magic:cast'),
    outcome: z.literal('hit'),
    spellName: z.string().min(1),
    targetName: z.string().min(1),
    damage: z.int(),
    killed: z.boolean(),
    targetHealth: healthBarSchema,
    ...deliveryField,
  }),
  z.strictObject({
    type: z.literal('magic:cast'),
    outcome: z.literal('self'),
    spellName: z.string().min(1),
    damage: z.int(),
    clampedToOne: z.boolean(),
    ...deliveryField,
  }),
  z.strictObject({
    type: z.literal('magic:cast'),
    outcome: z.literal('failed'),
    spellName: z.string().min(1),
    ...deliveryField,
  }),
  z.strictObject({
    type: z.literal('magic:cast'),
    outcome: z.literal('mage-only'),
    spellName: z.string().min(1),
  }),
  z
    .strictObject({
      type: z.literal('magic:cast'),
      outcome: z.literal('restored'),
      spellName: z.string().min(1),
      target: supportTargetSchema,
      effect: supportEffectSchema,
      ...deliveryField,
      notice: wireSupportNoticeSchema.optional(),
    })
    .refine(hasNoticeOnlyWithDelivery, NOTICE_NEEDS_DELIVERY)
    .refine(isSupportEffectTargetAllowed, SUPPORT_EFFECT_TARGET),
  // - debuffed: 디버프 주문이 몬스터 대상에 걸렸거나(resisted:false) 대상이 반탄했다(resisted:true).
  //   반탄은 공포(MPERMT 면역)·이혼대법(레벨·MNOCHA)에만 있어 그 밖 effect의 resisted:true는 거부한다.
  //   백치술 손실량은 싣지 않는다 — 오라클은 손실량을 대상에게만 출력한다(magic7.c:508-517).
  //   디버프의 spell_fail은 기존 failed를 그대로 쓴다.
  z
    .strictObject({
      type: z.literal('magic:cast'),
      outcome: z.literal('debuffed'),
      spellName: z.string().min(1),
      targetName: z.string().min(1),
      effect: debuffEffectKindSchema,
      resisted: z.boolean(),
      ...deliveryField,
      notice: wireDebuffNoticeSchema.optional(),
    })
    .refine((e) => !e.resisted || e.effect === 'fear' || e.effect === 'charm', {
      path: ['resisted'],
      message: 'resisted:true는 effect가 fear·charm일 때만 허용한다',
    })
    .refine(hasNoticeOnlyWithDelivery, NOTICE_NEEDS_DELIVERY),
  // - buffed: 버프 주문 적용(#229). target은 자기·같은 방 플레이어, effect는 buffEffectKindSchema, extended는
  //   방 RPMEXT로 지속시간이 늘었는지다(클라이언트가 RPMEXT 원문 줄을 붙인다). 발광은 self만 허용한다.
  //   버프의 spell_fail은 기존 failed를, 마나·은둔법 전투 거부는 error{rule_rejected}를 쓴다.
  z
    .strictObject({
      type: z.literal('magic:cast'),
      outcome: z.literal('buffed'),
      spellName: z.string().min(1),
      target: buffTargetSchema,
      effect: buffEffectKindSchema,
      extended: z.boolean(),
      ...deliveryField,
      notice: wireBuffNoticeSchema.optional(),
    })
    .refine(isLightSelfOnly, LIGHT_SELF_ONLY)
    .refine(hasNoticeOnlyWithDelivery, NOTICE_NEEDS_DELIVERY),
])
// 지원 주문 대상 통지 — 타인 시전의 대상, 그리고 전회복에서 시전자를 뺀 방 안 플레이어 각자에게 1건씩
// 발생시킨다. actor는 시전자(occupantRefShape), effect는 magic:cast restored와 같은 supportEffectSchema다.
// actor가 null이면 시전자가 그 수신자에게 투명하다는 뜻이다 — 원본처럼 "누군가"로 그린다(#229 D20, v24).
// correlationId는 싣지 않는다 — 다른 사람이 일으킨 상태 통지라 수신자의 요청과 짝지을 것이 없다.
export const magicReceivedEventSchema = z.strictObject({
  type: z.literal('magic:received'),
  actor: z.strictObject(occupantRefShape).nullable(),
  spellName: z.string().min(1),
  effect: supportEffectSchema,
})
// 주문 시전 관찰자 통지 — 같은 방의 **본인을 뺀** 점유자 전원에게 1건씩 발생시킨다(item:observed 선례).
// hit·self 결과에만 보낸다 — failed·mage-only는 오라클도 시전자에게만 출력한다. actor는 occupantRefShape다.
// 지원 주문은 restored 결과 중 자기 시전·타인 시전에만 보낸다(전회복은 magic:received가 대신한다).
// target은 세 형태만 허용한다.
// - {kind:'self'}: 자기대상. killed를 싣지 않는다(HP 1에서 멈춰 사망이 없다).
// - {kind:'creature', name}: 몬스터 대상. killed 필수.
// - {kind:'player', name}: 지원 주문의 타인 시전 대상. killed를 싣지 않는다(회복·치유라 사망이 없다).
// killed의 유무가 바깥 객체 필드라 target.kind만으로는 판별 유니언을 만들 수 없다 — Zod 4의 바깥 type
// discriminatedUnion은 같은 type 리터럴을 가진 두 strictObject(또는 plain union)를 멤버로 받지 않는다.
// 그래서 target만 kind 판별 유니언으로 두고, "creature이면 killed 필수, self·player이면 killed 금지"는 refine으로
// 강제한다. 추론 타입은 killed?: boolean으로 느슨하므로, 정확한 판별 타입 MagicObservedEvent와 같은 판정을
// 쓰는 타입 가드 isWellFormedMagicObserved를 함께 export한다(파일 끝).
// correlationId는 싣지 않는다 — 다른 사람이 일으킨 상태 통지라 수신자의 요청과 짝지을 것이 없다.
export const magicObservedEventSchema = z
  .strictObject({
    type: z.literal('magic:observed'),
    actor: z.strictObject(occupantRefShape),
    spellName: z.string().min(1),
    target: z.discriminatedUnion('kind', [
      selfTargetSchema,
      z.strictObject({ kind: z.literal('creature'), name: z.string().min(1) }),
      playerTargetSchema,
    ]),
    killed: z.boolean().optional(),
  })
  .refine(hasConsistentKilled, {
    path: ['killed'],
    message: 'killed는 target.kind가 creature일 때만 필수이고 self·player일 때는 금지한다',
  })
// 디버프 시전 관찰자 통지 — 같은 방의 본인을 뺀 점유자 전원에게 1건씩 발생시킨다. 디버프 적용 전부와
// 이혼대법 반탄에만 보낸다(D11 — 공포 반탄·spell_fail은 오라클도 시전자에게만 출력한다). 그래서 resisted:true는
// charm만 허용한다. magic:observed의 creature·killed refine을 건드리지 않으려고 별도 이벤트로 둔다(D11).
// correlationId는 싣지 않는다 — 다른 사람이 일으킨 상태 통지라 수신자의 요청과 짝지을 것이 없다.
export const magicDebuffObservedEventSchema = z
  .strictObject({
    type: z.literal('magic:debuffObserved'),
    actor: z.strictObject(occupantRefShape),
    spellName: z.string().min(1),
    effect: debuffEffectKindSchema,
    targetName: z.string().min(1),
    resisted: z.boolean(),
  })
  .refine((e) => !e.resisted || e.effect === 'charm', {
    path: ['resisted'],
    message: 'resisted:true는 effect가 charm일 때만 허용한다',
  })
// 버프 대상 통지(#229) — 타인 시전의 대상 1명에게만 발생시킨다. RPMEXT 줄은 시전자에게만 나가므로 싣지 않는다.
// actor가 null이면 시전자가 그 수신자에게 투명하다는 뜻이다(D20, magic:received와 같다).
// correlationId는 싣지 않는다 — 다른 사람이 일으킨 상태 통지라 수신자의 요청과 짝지을 것이 없다.
export const magicBuffReceivedEventSchema = z.strictObject({
  type: z.literal('magic:buffReceived'),
  actor: z.strictObject(occupantRefShape).nullable(),
  spellName: z.string().min(1),
  effect: buffEffectKindSchema,
})
// 버프 관찰자 통지(#229) — 시전자와 대상(타인 시전)을 뺀 같은 방 점유자 각자에게 1건씩 발생시킨다. 시전자나
// 대상이 투명하게 보이는 관찰자는 송신에서 빼므로 actor는 가리지 않는다(null 불가). magic:observed의 killed
// refine을 건드리지 않으려고 별도 이벤트로 둔다(magic:debuffObserved 선례). 발광은 self만 허용한다.
// correlationId는 싣지 않는다 — 다른 사람이 일으킨 상태 통지라 수신자의 요청과 짝지을 것이 없다.
export const magicBuffObservedEventSchema = z
  .strictObject({
    type: z.literal('magic:buffObserved'),
    actor: z.strictObject(occupantRefShape),
    spellName: z.string().min(1),
    effect: buffEffectKindSchema,
    target: buffTargetSchema,
  })
  .refine(isLightSelfOnly, LIGHT_SELF_ONLY)

export type SupportEffect = z.infer<typeof supportEffectSchema>
export type SupportTarget = z.infer<typeof supportTargetSchema>
export type DebuffEffectKind = z.infer<typeof debuffEffectKindSchema>
export type BuffEffectKind = z.infer<typeof buffEffectKindSchema>
export type WireSupportNotice = z.infer<typeof wireSupportNoticeSchema>
export type WireBuffNotice = z.infer<typeof wireBuffNoticeSchema>
export type WireDebuffNotice = z.infer<typeof wireDebuffNoticeSchema>

/** 서버 이벤트 중 magic:observed 멤버의 스키마 추론 타입. */
type WireMagicObserved = z.infer<typeof magicObservedEventSchema>

/**
 * magic:observed의 정확한 판별 타입 — 스키마 추론 타입(killed?: boolean)을 target.kind별로 좁힌 형태다.
 * self·player 분기는 killed가 없고(never), creature 분기는 killed가 필수다. 스키마 refine이 이 불변식을 강제하므로
 * 와이어를 통과한 값은 isWellFormedMagicObserved로 이 타입으로 좁힐 수 있다.
 */
export type MagicObservedEvent = Omit<WireMagicObserved, 'target' | 'killed'> &
  (
    | { target: { kind: 'self' }; killed?: never }
    | { target: { kind: 'creature'; name: string }; killed: boolean }
    | { target: { kind: 'player'; name: string }; killed?: never }
  )

/** magic:observed 스키마 refine과 타입 가드가 공유하는 판정 — killed는 creature일 때만, 그리고 반드시 있다. */
function hasConsistentKilled(event: {
  readonly target: { readonly kind: 'self' | 'creature' | 'player' }
  readonly killed?: boolean | undefined
}): boolean {
  return (event.target.kind === 'creature') === (event.killed !== undefined)
}

/** 스키마 추론 magic:observed 값을 정확한 판별 타입 MagicObservedEvent로 좁힌다(스키마 refine과 같은 판정). */
export function isWellFormedMagicObserved(event: WireMagicObserved): event is MagicObservedEvent {
  return hasConsistentKilled(event)
}
