import { ospellOf, type OspellEntry } from 'shared'
import { SUPPORT_SPELLS, type SupportSpell } from './supportSpells.js'
import { DEBUFF_CAST_RULES, type DebuffCastRule } from './debuffSpells.js'
import { BUFF_CAST_RULES, type BuffCastRule } from './buffSpells.js'

/**
 * 주문 계열과 그 계열 표의 행. 시전 게이트 ⑥(`ws/castGates.ts`)과 아이템 주문 분류(`items/itemSpell.ts`)가
 * 같은 조회를 쓰도록 magic 계층에 둔다(items 계층이 ws 계층을 import하지 않게 한다).
 */
export type SpellFamily =
  | { readonly kind: 'offensive'; readonly row: OspellEntry }
  | { readonly kind: 'support'; readonly row: SupportSpell }
  | { readonly kind: 'debuff'; readonly row: DebuffCastRule }
  | { readonly kind: 'buff'; readonly row: BuffCastRule }

/**
 * 주문번호의 계열을 찾는다. 공격(`ospellOf`) → 지원(`SUPPORT_SPELLS`) → 디버프(`DEBUFF_CAST_RULES`) → 버프
 * (`BUFF_CAST_RULES`) 순이다(#229 D2). 네 표는 겹치지 않는다(supportSpells.test.ts·debuffSpells.test.ts·
 * buffCastGates.test.ts가 고정). 디버프는 플레이어가 몬스터에게 거는 6종(#230), 버프는 자기·같은 방 플레이어에게
 * 거는 14종이다(#229). 어느 표에도 없으면 `undefined`다 — 효과 본체가 없는 주문이다.
 */
export function spellFamilyOf(spellNo: number): SpellFamily | undefined {
  const osp = ospellOf(spellNo)
  if (osp !== undefined) return { kind: 'offensive', row: osp }
  const support = SUPPORT_SPELLS.get(spellNo)
  if (support !== undefined) return { kind: 'support', row: support }
  const debuff = DEBUFF_CAST_RULES.get(spellNo)
  if (debuff !== undefined) return { kind: 'debuff', row: debuff }
  const buff = BUFF_CAST_RULES.get(spellNo)
  if (buff !== undefined) return { kind: 'buff', row: buff }
  return undefined
}
