import type { RoomNode } from 'shared'
import { hasFlag } from '../world/door.js'
import { RSUVIV } from '../world/moveGates.js'
import type { BUFF_GATE_ORDER, BuffCastRule } from './buffSpells.js'
import type { Caster } from './caster.js'
import type { DebuffCastRule } from './debuffSpells.js'
import { passesClassGate, passesKnowledgeGate, passesManaGate } from './gate.js'
import type { SupportSpell } from './supportSpells.js'

/**
 * 지원·디버프·버프 주문의 한 단계 판정(순수). 플레이어 게이트(CAST ⑧·아이템 사전 게이트)와 몬스터 대화 주문이
 * 같은 술어를 쓴다. 단계 순회와 거부 문구는 호출부 몫이다.
 */

/** 지원 주문의 한 단계를 통과하는지 판정한다. */
export function passesSupportStep(
  caster: Caster,
  spell: SupportSpell,
  step: SupportSpell['gateOrder'][number],
): boolean {
  switch (step) {
    case 'mana':
      return passesManaGate(caster.mpCurrent, spell.manaCost)
    case 'class':
      return passesClassGate(caster.class, spell.allowedClasses)
    case 'knowledge':
      return passesKnowledgeGate(caster, spell.spellNo)
  }
}

/** 클래스 하한 — `class >= minClass`면 통과(`class < SUB_DM`·`class < DM` 거부의 이식). */
function passesMinClass(caster: Caster, rule: DebuffCastRule): boolean {
  if (rule.minClass === undefined) {
    throw new Error(`DEBUFF_CAST_RULES ${rule.spellNo}: class 단계에 minClass가 없다`)
  }
  return caster.class >= rule.minClass
}

/** 디버프 주문의 한 단계를 통과하는지 판정한다. 대련장 단계만 방의 플래그를 읽는다. */
export function passesDebuffStep(
  caster: Caster,
  rule: DebuffCastRule,
  room: Pick<RoomNode, 'flags'>,
  step: DebuffCastRule['gateOrder'][number],
): boolean {
  switch (step) {
    case 'mana':
      return passesManaGate(caster.mpCurrent, rule.manaCost)
    case 'knowledge':
      return passesKnowledgeGate(caster, rule.spellNo)
    case 'class':
      return passesMinClass(caster, rule)
    case 'arena':
      return !hasFlag(room.flags, RSUVIV)
  }
}

/** 버프 주문의 한 단계를 통과하는지 판정한다. */
export function passesBuffStep(
  caster: Caster,
  rule: BuffCastRule,
  step: (typeof BUFF_GATE_ORDER)[number],
): boolean {
  switch (step) {
    case 'mana':
      return passesManaGate(caster.mpCurrent, rule.manaCost)
    case 'knowledge':
      return passesKnowledgeGate(caster, rule.spellNo)
  }
}
