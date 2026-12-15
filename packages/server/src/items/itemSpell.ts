import { SPELL_NO } from 'shared'
import { spellFamilyOf, type SpellFamily } from '../magic/spellFamily.js'

/**
 * 효과 본체가 아직 없는 미이식 주문 8종(D5) — 축지법·빙의·귀환·소환·추적·저주해소·천리안·전송.
 * 후속 토픽이 효과를 이식하면 여기서 빼고 해당 계열 표에 더한다.
 */
export const UNPORTED_ITEM_SPELLS: ReadonlySet<number> = new Set([
  SPELL_NO.STELEP,
  SPELL_NO.SENCHA,
  SPELL_NO.SRECAL,
  SPELL_NO.SSUMMO,
  SPELL_NO.STRACK,
  SPELL_NO.SREMOV,
  SPELL_NO.SLOCAT,
  SPELL_NO.STRANO,
])

/**
 * 아이템 주문 분류 결과. 계열이면 계열 kind·주문번호와 함께 계열 표 행을 싣는다(실행기·사전 게이트 입력).
 */
export type ItemSpellClass =
  | { readonly kind: 'none' }
  | { readonly kind: 'unported'; readonly spellNo: number }
  | (SpellFamily & { readonly spellNo: number })

/**
 * 아이템(물약·두루마리·막대)에 담긴 주문을 분류한다(순수). 원본 drink·readscroll·zap처럼 주문번호는
 * `magicpower - 1`이다.
 *
 * - `magicpower < 1` → `'none'`(담긴 주문 없음).
 * - 미이식 8종(`UNPORTED_ITEM_SPELLS`) → `'unported'`.
 * - 그 밖에 시전 게이트 ⑥과 같은 표(`spellFamilyOf`)에 없는 주문도 `'unported'` — 효과 본체가 없는 주문은
 *   부수효과 전에 거부해야 하기 때문이다.
 * - 계열이면 계열 kind(`offensive`·`support`·`debuff`·`buff`)와 표 행.
 *
 * 명령 8단계(주문 분류, 첫 부수효과 바로 앞)는 `'unported'`만 거부하고 소비하지 않는다(D4·D5). `'none'`은
 * 8단계에서 거부하지 않는다 — 마셔 6단계·읽어/zap 11단계가 원본 문구로 거부한다.
 */
export function classifyItemSpell(magicpower: number): ItemSpellClass {
  if (magicpower < 1) return { kind: 'none' }
  const spellNo = magicpower - 1
  if (UNPORTED_ITEM_SPELLS.has(spellNo)) return { kind: 'unported', spellNo }
  const family = spellFamilyOf(spellNo)
  if (family === undefined) return { kind: 'unported', spellNo }
  return { ...family, spellNo }
}
