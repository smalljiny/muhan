import type { ResolveContext } from '../combat/resolveAttack.js'
import type { Caster } from './caster.js'

/** 아이템 전달 경로 3종(scroll·potion·wand) — 테스트·분류가 경로를 순회할 때 쓰는 단일 출처. */
export const ITEM_DELIVERIES = ['scroll', 'potion', 'wand'] as const

/** 아이템 전달 경로 — CAST가 아닌 3종. ITEM_DELIVERIES에서 파생한다. */
export type ItemDelivery = (typeof ITEM_DELIVERIES)[number]

/**
 * SpellDelivery — 주문 전달 경로. 원작 `how`(CAST·SCROLL·POTION·WAND)에 대응한다.
 * `cast`만 시전자 자격 게이트·마나 차감을 거치고, 아이템 경로 3종은 둘 다 건너뛴다(G1·D2).
 */
export type SpellDelivery = 'cast' | ItemDelivery

/**
 * 경로 D의 필드 — gated는 `D extends 'cast'`로 타입 수준에서 파생한다(castContextOf의 런타임 규칙과 같다).
 * D가 유니온이면 갈래마다 분배되므로 ItemDelivery 3종은 모두 gated=false로 고정된다.
 */
type DeliveryFieldsOf<D extends SpellDelivery> = {
  readonly delivery: D
  readonly gated: D extends 'cast' ? true : false
}

/** CAST 경로 필드 — 게이트 활성(gated=true). */
export type CastDeliveryFields = DeliveryFieldsOf<'cast'>

/** 아이템 경로 필드 — 게이트 전부 우회(gated=false). */
export type ItemDeliveryFields = DeliveryFieldsOf<ItemDelivery>

/**
 * delivery와 그 파생값 gated — 판별 유니온이라 "scroll인데 gated=true" 같은 불일치 조합은 컴파일 오류다.
 * delivery는 실행 코어가 비CAST면 마나 차감을 건너뛰게 한다. gated=true면 CAST(마나·클래스·knowledge 게이트
 * 활성), gated=false면 아이템(전 게이트 우회)이다.
 */
export type DeliveryFields = CastDeliveryFields | ItemDeliveryFields

/**
 * CastContext — 시전 파이프의 실행 컨텍스트. ResolveContext(전투 해석 컨텍스트)를 그대로 확장해
 * 전달 경로 `delivery`와 거기서 파생한 `gated`를 더한다.
 *
 * ## gated가 how==CAST 게이트를 단일화하는 이유
 * 원작은 시전 진입점이 `how`(CAST vs scroll/potion/wand)에 따라 마나·클래스·knowledge 게이트를
 * 조건 분기했다. 이 포트는 게이트 분기 전체를 boolean `gated` 하나로 접는다 — 게이트 평가부(gate.ts)는
 * `if (!gated) return pass`로 아이템 경로를 단번에 우회하고(A6 §1 콘텐츠 보존), CAST 경로만
 * 세 게이트를 태운다. 실행 코어의 마나 차감과 이후 경로별 효과 분기는 `delivery`를 읽는다.
 *
 * ## delivery·gated 일관성
 * gated는 delivery에서만 파생한다. DeliveryFields가 판별 유니온이라 어긋난 조합은 타입이 막고, 생성처는
 * 모두 `castContextOf`를 거쳐 파생 규칙을 한 곳에 둔다.
 *
 * ResolveContext를 intersection으로 재사용해 rng·room·now·death seam·ledger를 중복 정의하지 않는다 —
 * 필드가 갈라지면 전투·마법이 서로 다른 컨텍스트로 표류한다.
 */
export type CastContext = ResolveContext & DeliveryFields

/**
 * 기반 컨텍스트에 delivery와 파생 gated를 더한 새 객체를 만든다(기반 객체는 바꾸지 않는다).
 * 전체 ResolveContext뿐 아니라 자기대상·버프처럼 일부 필드만 쓰는 부분 컨텍스트에도 쓴다.
 * delivery 리터럴을 넘기면 반환 타입도 해당 유니온 갈래로 좁혀진다.
 */
export function castContextOf<B extends object>(base: B, delivery: 'cast'): B & CastDeliveryFields
export function castContextOf<B extends object>(
  base: B,
  delivery: ItemDelivery,
): B & ItemDeliveryFields
export function castContextOf<B extends object>(
  base: B,
  delivery: SpellDelivery,
): B & DeliveryFields
export function castContextOf<B extends object>(
  base: B,
  delivery: SpellDelivery,
): B & DeliveryFields {
  if (delivery === 'cast') {
    const gated = true
    return { ...base, delivery, gated }
  }
  const gated = false
  return { ...base, delivery, gated }
}

/**
 * spendCastMana — 실행 코어 공통 마나 차감. CAST 경로일 때만 `caster.mpCurrent -= cost`(write-through)를 하고,
 * 아이템 경로(scroll·potion·wand)는 마나를 쓰지 않는다(G1·D2). 원본은 how==CAST일 때만 마나를 차감한다
 * (magic1.c:1086-1087 `if(how == CAST) ply_ptr->mpcur -= osp->mp`, 주문 함수마다 같은 분기).
 * 차감 시점(spell_fail 앞·뒤, 피해 뒤)은 각 코어가 오라클 순서대로 정한다.
 */
export function spendCastMana(caster: Caster, cost: number, delivery: SpellDelivery): void {
  if (delivery === 'cast') caster.mpCurrent -= cost
}
