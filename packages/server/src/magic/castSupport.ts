import type { SupportEffect } from 'shared'
import { spendCastMana, type SpellDelivery } from './castContext.js'
import type { Caster } from './caster.js'
import { SpellDispatch } from './dispatch.js'
import {
  registerInstantEffects,
  type HealContext,
  type HealOutcome,
  type InstantEffectHandler,
} from './instantEffects.js'
import { spellFail } from './spellFail.js'
import type { SupportSpell } from './supportSpells.js'

/**
 * castSupport — 플레이어 지원 주문(회복·치유 8종과 저주해소·축지법)의 순수 실행(스펙 §3.2).
 *
 * 순서는 오라클 주문 함수와 같다.
 *   1. `caster.mpCurrent -= manaCost` — 실행에 들어서면 spell_fail 실패여도 차감한다(D8). 도력반은 0이다.
 *      마나 차감은 `spendCastMana`(castContext.ts)가 CAST 경로에서만 한다.
 *      Caster의 mpCurrent는 라이브 소스에 write-through 되는 유일한 가변 필드다(castOffensive.ts 선례).
 *   2. `failClasses`가 `'all'`이거나 시전자 class를 포함하면 spell_fail을 굴린다(D9). 실패면 `failed`.
 *      아이템 경로는 물약 면제·`itemFailClasses`를 따른다(D10, `rollsFail`).
 *      INVINCIBLE·class 0 등 chance 테이블 밖 클래스는 spellFail이 굴림 없이 성공으로 판정한다.
 *   3. 효과를 굴린다. 회복 계열은 instantEffects의 report 디스패치를 그대로 거친다. 해제 계열은 굴림 없이
 *      표의 status를 돌려준다. 저주해소와 축지법도 굴림 없이 `uncurse`·`teleport`를 돌려준다. 축지법의 저항과
 *      목적지는 실행기가 판정하므로 여기서는 늘 `resisted: false`다.
 *      대상 반영(hp·mp·statusEffects write)은 소비처(applySupportEffect)가 맡는다.
 *
 * selfCast는 원기회복의 INVINCIBLE 보너스 적용 여부를 가른다(D12). 요청에 항상 명시해 넘긴다 — 미지정은
 * 몬스터 자기치유 호환을 위해 true로 읽히므로, 타인 시전이 실수로 보너스를 받지 않게 한다.
 */

/** castSupport 결과 — spell_fail 실패 또는 대상에 반영할 효과. */
export type SupportCastResult =
  { readonly kind: 'failed' } | { readonly kind: 'restored'; readonly effect: SupportEffect }

/** 회복 report 디스패치 — 모듈 로드 시 1회 등록한다(crtSpell.ts 선례, 다른 dispatch 인스턴스와 공유 금지). */
const healDispatch = new SpellDispatch<InstantEffectHandler>()
registerInstantEffects(healDispatch)

/**
 * spell_fail 적용 대상인지 — `'all'`이면 모든 클래스, 배열이면 포함 여부(D9).
 * 아이템 경로(D10): 물약이면 `potionFailExempt` 행은 굴리지 않고(magic2.c:51·202·493 `how != POTION`),
 * 비CAST면 `itemFailClasses ?? failClasses`를 쓴다(회복 magic2.c:50-58).
 */
function rollsFail(spell: SupportSpell, cls: number, delivery: SpellDelivery): boolean {
  if (delivery === 'potion' && spell.potionFailExempt) return false
  const classes =
    delivery === 'cast' ? spell.failClasses : (spell.itemFailClasses ?? spell.failClasses)
  return classes === 'all' || classes.includes(cls)
}

/**
 * HealOutcome → SupportEffect 사상. 완치(toFull)는 fullHeal, 마나 회복 보고가 있으면 restore, 그 외 heal.
 * 결과 모양은 HealOutcome이 정한다. 표의 effect.kind는 cure 여부를 가를 때만 읽고, 회복 계열의 세부
 * kind(heal·fullHeal·restore)는 런타임에 대조하지 않는다 — 표와 디스패치의 대응은 테스트가 고정한다.
 * 전회복은 신앙 보너스가 음수면 굴림이 음수일 수 있어 0으로 하한을 둔다(D13). 다른 회복식은 이미
 * MAX(1)을 적용하거나(회복·원기회복) 주사위 합이라(도력반) 음수가 나오지 않으므로 같은 하한이 무해하다.
 */
function toSupportEffect(heal: HealOutcome): SupportEffect {
  if (heal.toFull) return { kind: 'fullHeal' }
  const amount = Math.max(0, heal.healed)
  if (heal.restoredMana !== undefined) {
    return { kind: 'restore', amount, manaRestored: heal.restoredMana }
  }
  return { kind: 'heal', amount }
}

/**
 * 지원 주문을 실행한다.
 *
 * @param caster 시전자 — mpCurrent는 라이브 소스에 write-through 된다(toCaster).
 * @param pietyBonus bonusOf(piety) 사전 계산값 — Caster 계약이 piety를 노출하지 않는다.
 * @param spell SUPPORT_SPELLS 행.
 * @param ctx 회복식이 읽는 rng·room(P6)과 마나 차감·spell_fail·회복식을 가르는 delivery(HealContext).
 * @param selfCast 자기 시전 여부(D12 — 원기회복 INVINCIBLE 보너스).
 */
export function castSupport(
  caster: Caster,
  pietyBonus: number,
  spell: SupportSpell,
  ctx: HealContext,
  selfCast: boolean,
): SupportCastResult {
  spendCastMana(caster, spell.manaCost, ctx.delivery)

  if (
    rollsFail(spell, caster.class, ctx.delivery) &&
    spellFail(caster.class, caster.level, caster.intBonus, ctx.rng)
  ) {
    return { kind: 'failed' }
  }

  if (spell.effect.kind === 'cure') {
    return { kind: 'restored', effect: { kind: 'cure', status: spell.effect.status } }
  }
  if (spell.effect.kind === 'uncurse') {
    return { kind: 'restored', effect: { kind: 'uncurse' } }
  }
  if (spell.effect.kind === 'teleport') {
    return { kind: 'restored', effect: { kind: 'teleport', resisted: false } }
  }

  // 회복 계열 — report 디스패치로 굴린다. 표와 디스패치가 어긋나면 프로그래밍 오류로 던진다.
  const handler = healDispatch.resolve(spell.spellNo)
  if (handler === undefined) {
    throw new Error(`지원 주문 ${spell.spellNo}의 회복 핸들러가 등록되지 않았다`)
  }
  const outcome = handler({ caster, pietyBonus, ctx, selfCast })
  if (outcome.kind !== 'heal') {
    throw new Error(`지원 주문 ${spell.spellNo}의 핸들러가 회복 결과를 내지 않았다`)
  }
  return { kind: 'restored', effect: toSupportEffect(outcome.heal) }
}
