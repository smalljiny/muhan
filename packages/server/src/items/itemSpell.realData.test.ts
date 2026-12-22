import { describe, it, expect } from 'vitest'
import { SPELL_NO } from 'shared'
import { F_ISSET, OSPECI } from '../world/hexFlags.js'
import { loadObjectTemplates, type ObjectTemplate } from './objectTemplate.js'
import { POTION, SCROLL, WAND } from './taxonomy.js'
import { classifyItemSpell } from './itemSpell.js'

/**
 * 아이템 주문 분류 실데이터 가드 — 기준 데이터(`objects.json`)의 물약·두루마리·막대가 스펙 D1·D5의 수치대로
 * 분류되는지 고정한다. 데이터나 주문 표가 바뀌면 이 테스트가 먼저 깨져야 한다.
 */

const templates = [...loadObjectTemplates().values()]
const itemsOf = (type: number): ObjectTemplate[] => templates.filter((t) => t.type === type)
const usable = [...itemsOf(POTION), ...itemsOf(SCROLL), ...itemsOf(WAND)]

function countByKind(items: readonly ObjectTemplate[]): Record<string, number> {
  return items.reduce<Record<string, number>>((acc, t) => {
    const { kind } = classifyItemSpell(t.magicpower)
    return { ...acc, [kind]: (acc[kind] ?? 0) + 1 }
  }, {})
}

describe('아이템 주문 분류 — 실데이터', () => {
  it('물약 76·두루마리 53·막대 37개다', () => {
    expect(itemsOf(POTION)).toHaveLength(76)
    expect(itemsOf(SCROLL)).toHaveLength(53)
    expect(itemsOf(WAND)).toHaveLength(37)
  })

  it('미이식 주문을 담은 아이템은 16개다', () => {
    expect(usable.filter((t) => classifyItemSpell(t.magicpower).kind === 'unported')).toHaveLength(
      16,
    )
  })

  it('OSPECI 물약은 5개이고 pdice가 1~5를 하나씩 쓴다', () => {
    const special = itemsOf(POTION).filter((t) => F_ISSET(t.flags, OSPECI))
    expect(special.map((t) => t.pdice).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5])
  })

  it('OSPECI 물약에 pdice 6(PPOISN, magic1.c:583-585)은 없다 — 마셔 명령은 그 분기를 이식하지 않는다(D6)', () => {
    const special = templates.filter((t) => F_ISSET(t.flags, OSPECI))
    expect(special.filter((t) => t.pdice === 6)).toEqual([])
    // OSPECI는 물약에만 쓰인다 — 다른 타입이면 마셔 4단계(POTION 아님)가 먼저 거부해 특수 분기에 닿지 않는다.
    expect(special.every((t) => t.type === POTION)).toBe(true)
  })

  it('계열별 아이템 수', () => {
    expect(countByKind(usable)).toMatchInlineSnapshot(`
      {
        "buff": 33,
        "debuff": 9,
        "none": 7,
        "offensive": 51,
        "support": 50,
        "unported": 16,
      }
    `)
  })

  it.each([
    ['실명지전', SCROLL, 'debuff', SPELL_NO.SBLIND],
    ['경로 지팡이', WAND, 'debuff', SPELL_NO.SSILNC],
    ['이혼대법전', SCROLL, 'debuff', SPELL_NO.SCHARM],
    ['전회복지', SCROLL, 'support', SPELL_NO.SRVIGO],
    ['목탁', WAND, 'support', SPELL_NO.SRVIGO],
  ] as const)(
    '사전 게이트 대상 %s(type %i)는 %s 계열 주문 %i로 분류된다',
    (name, type, kind, spellNo) => {
      const found = itemsOf(type).filter((t) => t.name === name)
      expect(found).toHaveLength(1)
      const classified = classifyItemSpell(found[0]?.magicpower ?? 0)
      expect(classified.kind).toBe(kind)
      expect(classified).toMatchObject({ spellNo })
    },
  )
})
