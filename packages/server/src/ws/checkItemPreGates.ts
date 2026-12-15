import type { RoomNode } from 'shared'
import type { ItemDelivery } from '../magic/castContext.js'
import type { Caster } from '../magic/caster.js'
import type { SpellFamily } from '../magic/spellFamily.js'
import { checkDebuffItemPreGates } from './debuffCastGates.js'
import { ITEM_PRE_GATE_PASS, type ItemPreGateResult } from './itemPreGates.js'
import { checkSupportItemPreGates } from './supportItemPreGates.js'

/**
 * 통합 아이템 사전 게이트(D11·D13 확장) — 명령 핸들러(마셔·읽어·zap·사용)가 분류(`classifyItemSpell`)·대상 해석
 * 직후, 부수효과(대기 기록·은신 해제·튕김·명령 단계 spell_fail) 전에 계열과 무관하게 한 번 부른다. 거부면 원본
 * 문구로 응답하고 아이템을 소비하지 않는다. CAST 경로는 부르지 않는다(계열별 게이트 ⑧이 맡는다).
 *
 * 계열(`family.kind`)과 행(`family.row`)은 판별 유니온 하나로 받는다 — 계열과 행이 어긋난 조합을 타입이 막는다.
 * - 지원: `checkSupportItemPreGates`(전회복 물약 거부·습득·직업·마나).
 * - 디버프: `checkDebuffItemPreGates`(실명·봉합구 직업, 이혼대법 대련장, 백치술 두루마리).
 * - 공격: 항상 통과. 마나·습득·tier5 도술사 검사가 모두 CAST 한정이라(magic1.c:1086, castOffensive.ts) how 무관
 *   사전 거부가 없다.
 * - 버프: 항상 통과. 버프 표에는 `itemPreGates` 컬럼이 없다(마나·습득이 모두 `how == CAST` 조건부, buffSpells.ts).
 *
 * 순수 함수다 — rng를 받지 않고 시전자·방을 읽기만 한다.
 */
export function checkItemPreGates(
  family: SpellFamily,
  delivery: ItemDelivery,
  caster: Caster,
  room: Pick<RoomNode, 'flags'>,
): ItemPreGateResult {
  switch (family.kind) {
    case 'support':
      return checkSupportItemPreGates(family.row, delivery, caster)
    case 'debuff':
      return checkDebuffItemPreGates(family.row, delivery, caster, room)
    case 'offensive':
    case 'buff':
      return ITEM_PRE_GATE_PASS
  }
}
