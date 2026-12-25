import type { Caster } from '../magic/caster.js'
import type { ItemDelivery } from '../magic/castContext.js'
import { passesSupportStep } from '../magic/castSteps.js'
import type { SupportSpell } from '../magic/supportSpells.js'
import { supportMessage } from './castGates.js'
import { ITEM_PRE_GATE_PASS, rejectItemPreGate, type ItemPreGateResult } from './itemPreGates.js'

/**
 * 지원 주문 아이템 사전 게이트(D11·D13 확장) — 행의 `itemPreGates`를 순서대로 판정해 첫 거부 문구를 돌려준다.
 *
 * 명령 핸들러(마셔·읽어·zap·사용)가 분류·대상 해석 직후, 부수효과(대기 기록·은신 해제·튕김·명령 단계 spell_fail)
 * 전에 부른다. 거부면 아이템을 소비하지 않는다. CAST 경로는 이 함수를 부르지 않는다(`checkSupportGates`가 맡는다).
 *
 * 순수 함수다 — rng를 받지 않고, 마나는 읽기만 한다(원본 room_vigor도 아이템 경로에서는 차감하지 않는다,
 * magic8.c:42-43 `if(how == CAST)`). 습득·직업·마나 술어와 문구는 CAST 게이트 ⑧과 같다(`passesSupportStep`·
 * 같은 행 `messages`). 물약 거부 칸은 물약일 때만 걸리고 그 밖의 경로는 건너뛴다.
 */
export function checkSupportItemPreGates(
  spell: SupportSpell,
  delivery: ItemDelivery,
  caster: Caster,
): ItemPreGateResult {
  for (const step of spell.itemPreGates) {
    if (typeof step === 'object') {
      if (delivery === 'potion') return rejectItemPreGate(step.message)
    } else if (!passesSupportStep(caster, spell, step)) {
      return rejectItemPreGate(supportMessage(spell, step))
    }
  }
  return ITEM_PRE_GATE_PASS
}
