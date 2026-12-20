import type { CreatureInstance } from 'shared'
import type { Combatant } from '../combat/combatant.js'
import { F_SET, MBEFUD, MCHARM } from '../world/hexFlags.js'
import { spendCastMana } from './castContext.js'
import type { Caster } from './caster.js'
import {
  registerDebuffs,
  type DebuffEffectContext,
  type DebuffEffectHandler,
  type DebuffOutcome,
} from './debuffEffects.js'
import type { DebuffCastRule } from './debuffSpells.js'
import { SpellDispatch } from './dispatch.js'
import { spellFail } from './spellFail.js'

/**
 * castDebuff — 플레이어가 몬스터·사람에게 거는 디버프 6종의 순수 실행 코어(스펙 §3.5, 계획 PD3).
 *
 * 유일한 부작용은 시전자 `mpCurrent` write-through다(castSupport 선례). 대상 몬스터는 바꾸지 않는다 —
 * 효과 핸들러(debuffEffects)가 pure-report라 결과만 돌려주고, 반영은 `applyDebuffToCreature`가 맡는다.
 * 원장(ledger)·사망 seam을 쓰지 않으므로 처치 없는 시전이 빈 원장 캐시를 만들지 않는다.
 *
 * ## failRoll별 순서 (스펙 §3.5 표)
 * | failRoll | 순서 |
 * |---|---|
 * | beforeEffect(혼동·실명) | 마나 차감 → spell_fail → 실패면 failed → 효과 핸들러 → applied |
 * | afterEffect(공포·봉합구) | 마나 차감 → 효과 핸들러(dur 굴림·면역 판정) → spell_fail → 실패면 failed → 핸들러 applied:false면 resisted, 아니면 applied |
 * | none(이혼대법·백치술) | 마나 차감(백치술 0) → 효과 핸들러 → applied:false면 resisted, 아니면 applied |
 *
 * spell_fail 위치(failRoll)는 전달 경로와 무관하다 — 원본 혼동·실명·공포·봉합구의 spell_fail에 how 조건이 없다
 * (magic3.c:699, magic8.c:215·337·475). 경로가 가르는 것은 마나 차감과 효과 핸들러의 dur·loss 식뿐이다(T6.1).
 *
 * 결과 판정은 세 failRoll 모두 "spell_fail 실패 → failed, 핸들러 applied:false → resisted, 그 밖 → applied"로
 * 통일한다. 혼동·실명 핸들러는 몬스터 대상에서 applied:false를 내지 않으므로 표와 관찰 결과가 같다.
 *
 * - D8: 공포는 오라클이 dur을 굴린 뒤 spell_fail을 부른다(magic8.c:329 → :337). 핸들러를 spell_fail보다
 *   먼저 불러 굴림 순서를 지킨다. 핸들러가 pure-report라 spell_fail 실패 때 결과를 버려도 상태가 남지 않는다.
 * - D9: 실패·반탄·면역에도 마나는 이미 차감돼 있다(magic3.c:700-701, magic8.c:216-217·330·743).
 *   단 표의 마나 차감은 `spendCastMana`(castContext.ts)가 CAST 경로에서만 한다.
 *   대기시간을 거는 일은 호출부가 applied일 때만 한다(magic1.c:104-112).
 * - spell_fail은 기존 `spellFail`이다. chance 표 밖 클래스(INVINCIBLE·CARETAKER·SUB_DM·DM)는 굴리지 않고
 *   성공한다(magic.md D6) — 그래서 SUB_DM↑ 전용인 실명·봉합구는 사실상 실패하지 않는다.
 *
 * ## 원본과 다른 점 — 대상 해석이 앞선다 (스펙 §3.10 첫 항목, #228 D10 승계)
 * 원본 혼동·실명·공포·봉합구는 모두 대상 탐색 전에 spell_fail을 굴리고, 실명·공포·봉합구는 마나도 탐색 전에
 * 잃는다(혼동은 spell_fail 실패 때만). 공포는 dur까지 탐색 전에 굴린다(magic8.c:328-336). 이혼대법·백치술은
 * dur·loss를 탐색 전에 굴린다(magic8.c:688-690, magic7.c:483-484). 포트는 부작용 없는 대상 해석을 먼저
 * 끝낸 뒤 이 함수를 부르므로, 대상 거부는 마나·굴림을 쓰지 않고 이혼대법 dur·백치술 loss도 대상 해석
 * 뒤에 굴린다. 대상이 정해진 뒤의 굴림 순서는 오라클과 같다(골든 fixture `debuff_cast.json`이 고정).
 */

/**
 * castDebuff 실행 옵션 — 효과 컨텍스트(굴림·경로·아이템 주사위)에 사람 대상 백치술의 피해자 경험치를 더한다
 * (pvp-spell-debuff-opening T5.4). 몬스터 대상은 `targetExperience`를 쓰지 않는다.
 */
export type DebuffCastOptions = DebuffEffectContext & { readonly targetExperience?: number }

/** castDebuff 결과 — spell_fail 실패, 면역·반탄, 또는 대상에 반영할 효과. */
export type DebuffCastResult =
  | { readonly kind: 'failed' }
  | { readonly kind: 'resisted' }
  | { readonly kind: 'applied'; readonly outcome: DebuffOutcome }

/** 디버프 효과 디스패치 — 모듈 로드 시 1회 등록한다(castSupport healDispatch 선례, 다른 인스턴스와 공유 금지). */
const debuffDispatch = new SpellDispatch<DebuffEffectHandler>()
registerDebuffs(debuffDispatch)

/** 효과 핸들러를 꺼낸다. 표와 디스패치가 어긋나면 프로그래밍 오류로 던진다(마나를 건드리기 전). */
function handlerFor(rule: DebuffCastRule): DebuffEffectHandler {
  const handler = debuffDispatch.resolve(rule.spellNo)
  if (handler === undefined) {
    throw new Error(`디버프 주문 ${rule.spellNo}의 효과 핸들러가 등록되지 않았다`)
  }
  return handler
}

/** 핸들러 보고를 결과로 사상한다 — applied:false는 면역·반탄(resisted). */
function toResult(outcome: DebuffOutcome): DebuffCastResult {
  return outcome.applied ? { kind: 'applied', outcome } : { kind: 'resisted' }
}

/**
 * 디버프를 실행한다. 게이트 ⑧·대상 해석은 호출부가 먼저 끝냈다고 가정한다.
 *
 * @param caster 시전자 — mpCurrent는 라이브 소스에 write-through 된다(toCaster).
 * @param rule DEBUFF_CAST_RULES 행(마나·failRoll).
 * @param target 해석된 대상(Combatant — 몬스터 또는 사람). 이 함수는 대상을 바꾸지 않는다.
 * @param options 굴림 seam(spell_fail·dur·loss가 오라클 순서대로 소비), 마나 차감·dur·loss 식을 가르는 전달 경로,
 *   막대 백치술의 아이템 주사위(`itemDice`), 사람 대상 백치술의 피해자 경험치(`targetExperience`).
 */
export function castDebuff(
  caster: Caster,
  rule: DebuffCastRule,
  target: Combatant,
  options: DebuffCastOptions,
): DebuffCastResult {
  const handler = handlerFor(rule)
  const { targetExperience, ...ctx } = options
  const { rng } = ctx
  const extra = targetExperience === undefined ? {} : { targetExperience }
  const runEffect = (): DebuffOutcome => handler({ caster, target, ctx, ...extra })
  const fails = (): boolean => spellFail(caster.class, caster.level, caster.intBonus, rng)

  spendCastMana(caster, rule.manaCost, ctx.delivery)

  switch (rule.failRoll) {
    case 'beforeEffect':
      if (fails()) return { kind: 'failed' }
      return toResult(runEffect())
    case 'afterEffect': {
      const outcome = runEffect()
      if (fails()) return { kind: 'failed' }
      return toResult(outcome)
    }
    case 'none':
      return toResult(runEffect())
  }
}

/**
 * applyDebuffToCreature — `applied` 결과를 라이브 몬스터 인스턴스에 in-place로 쓴다(스펙 §3.6, 계획 PD3).
 *
 * 몬스터 HP·적대 목록을 in-place로 바꾸는 전투 코어와 같은 모델이다(worldGraph 라이브 가변 예외).
 * - flag가 있으면 `flags = F_SET(flags, flag)`로 새 문자열을 재대입한다(hex 문자열 불변 규약).
 * - MBEFUD면 `befuddledUntil = now + dur`, MCHARM이면 `charmedUntil = now + dur` — autonomic이 같은
 *   월드 틱으로 만료를 비교한다. 같은 효과를 다시 걸면 flag는 그대로, 타이머는 새 값으로 덮어쓴다
 *   (오라클 LT 재설정과 같다).
 * - expLoss가 있으면 `experience = (experience ?? 0) - expLoss`. 핸들러가 MIN(loss, exp)로 자르므로
 *   0 미만이 되지 않는다.
 *
 * 쓰지 않는 값(D6): 공포·봉합구 dur(오라클 몬스터 LT_FEARS·LT_SILNC는 아무도 읽지 않고 대응 필드도 없다),
 * 혼동의 몬스터 LT_SPELL=MIN(9,dur)(몬스터 crt_spell이 읽지 않는다), 백치술 `lower_prof`(MMAGIO 숙련 시전
 * 확률이 미이식이라 소비처가 없다). 몬스터는 저장 대상이 아니라 저장 마킹도 하지 않는다.
 */
export function applyDebuffToCreature(
  creature: CreatureInstance,
  outcome: DebuffOutcome,
  now: number,
): void {
  const { flag, dur, expLoss } = outcome
  if (flag !== undefined) {
    creature.flags = F_SET(creature.flags, flag)
    if (flag === MBEFUD && dur !== undefined) creature.befuddledUntil = now + dur
    if (flag === MCHARM && dur !== undefined) creature.charmedUntil = now + dur
  }
  if (expLoss !== undefined) {
    creature.experience = (creature.experience ?? 0) - expLoss
  }
}
