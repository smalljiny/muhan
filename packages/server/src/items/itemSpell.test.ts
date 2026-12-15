import { describe, it, expect } from 'vitest'
import { SPELL_NO, ospellOf } from 'shared'
import { spellFamilyOf } from '../magic/spellFamily.js'
import { SUPPORT_SPELLS } from '../magic/supportSpells.js'
import { DEBUFF_CAST_RULES } from '../magic/debuffSpells.js'
import { BUFF_CAST_RULES } from '../magic/buffSpells.js'
import { classifyItemSpell, UNPORTED_ITEM_SPELLS } from './itemSpell.js'

/**
 * 아이템 주문 분류 테스트 — magicpower(주문번호 + 1)를 6개 kind로 나눈다(D1·D4·D5).
 */

const magicpowerFor = (spellNo: number): number => spellNo + 1

const UNPORTED = [
  ['축지법', SPELL_NO.STELEP],
  ['빙의', SPELL_NO.SENCHA],
  ['귀환', SPELL_NO.SRECAL],
  ['소환', SPELL_NO.SSUMMO],
  ['추적', SPELL_NO.STRACK],
  ['저주해소', SPELL_NO.SREMOV],
  ['천리안', SPELL_NO.SLOCAT],
  ['전송', SPELL_NO.STRANO],
] as const

describe('classifyItemSpell', () => {
  describe('none — 담긴 주문 없음', () => {
    it.each([0, -1, -100])('magicpower %i는 none이다', (magicpower) => {
      expect(classifyItemSpell(magicpower)).toEqual({ kind: 'none' })
    })
  })

  describe('unported — 미이식 8종', () => {
    it.each(UNPORTED)('%s(%i)은 unported다', (_name, spellNo) => {
      expect(classifyItemSpell(magicpowerFor(spellNo))).toEqual({ kind: 'unported', spellNo })
    })

    it('미이식 집합은 정확히 8종이다', () => {
      expect([...UNPORTED_ITEM_SPELLS].sort((a, b) => a - b)).toEqual(
        UNPORTED.map(([, n]) => n).sort((a, b) => a - b),
      )
    })

    it('UNPORTED_ITEM_SPELLS의 모든 원소에서 spellFamilyOf가 undefined다', () => {
      // 후속 토픽이 효과를 이식해 계열 표에 넣으면 이 집합에서도 빼야 한다.
      for (const spellNo of UNPORTED_ITEM_SPELLS) {
        expect(spellFamilyOf(spellNo), `spellNo ${spellNo}`).toBeUndefined()
      }
    })

    it('네 표 어디에도 없는 범위 밖 주문(56)도 unported다', () => {
      expect(classifyItemSpell(magicpowerFor(56))).toEqual({ kind: 'unported', spellNo: 56 })
    })
  })

  describe('계열 4종 — 표 행을 함께 돌려준다', () => {
    it.each([
      ['offensive', SPELL_NO.SHURTS, ospellOf(SPELL_NO.SHURTS)],
      ['support', SPELL_NO.SVIGOR, SUPPORT_SPELLS.get(SPELL_NO.SVIGOR)],
      ['debuff', SPELL_NO.SBLIND, DEBUFF_CAST_RULES.get(SPELL_NO.SBLIND)],
      ['buff', SPELL_NO.SBLESS, BUFF_CAST_RULES.get(SPELL_NO.SBLESS)],
    ] as const)('%s 대표 주문(%i)', (kind, spellNo, row) => {
      expect(row).toBeDefined()
      expect(classifyItemSpell(magicpowerFor(spellNo))).toEqual({ kind, spellNo, row })
    })
  })

  it('주문 0~55는 계열 48종과 unported 8종으로 빠짐없이 나뉜다', () => {
    const kinds = Array.from({ length: 56 }, (_, n) => classifyItemSpell(magicpowerFor(n)).kind)
    const unported = kinds.filter((k) => k === 'unported')
    expect(unported).toHaveLength(8)
    expect(kinds.filter((k) => k !== 'unported' && k !== 'none')).toHaveLength(48)
  })
})
