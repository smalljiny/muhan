import { describe, it, expect } from 'vitest'
import { OSPELL_GRID, SPELL_NO, type RoomNode } from 'shared'
import { MAGE } from '../combat/constants.js'
import { BUFF_CAST_RULES } from '../magic/buffSpells.js'
import { ITEM_DELIVERIES } from '../magic/castContext.js'
import { DEBUFF_CAST_RULES } from '../magic/debuffSpells.js'
import { makeCaster, makeRoom } from '../magic/offensiveSpell.testutil.js'
import { spellFamilyOf, type SpellFamily } from '../magic/spellFamily.js'
import { SUPPORT_SPELLS } from '../magic/supportSpells.js'
import { setFlag } from '../world/door.js'
import { RSUVIV } from '../world/moveGates.js'
import { checkItemPreGates } from './checkItemPreGates.js'
import { checkDebuffItemPreGates } from './debuffCastGates.js'
import { checkSupportItemPreGates } from './supportItemPreGates.js'

/**
 * 통합 아이템 사전 게이트(D13 확장) — 명령 핸들러가 분류(`classifyItemSpell`) 결과의 계열·행으로 한 번 부른다.
 * 지원·디버프는 계열 판정에 위임하고, 공격·버프는 표에 사전 게이트가 없어 항상 통과한다(공격은 마나·습득·tier5
 * 검사가 모두 CAST 한정, 버프는 `itemPreGates` 컬럼 자체가 없다 — buffSpells.ts 헤더).
 */

function familyOf(spellNo: number): SpellFamily {
  const family = spellFamilyOf(spellNo)
  if (family === undefined) throw new Error(`계열 없는 주문: ${spellNo}`)
  return family
}

/** 최약 시전자 — 마나 0·미습득·MAGE. CAST 전용 게이트였다면 모두 걸린다. */
const LOWLY = makeCaster({ class: MAGE, mpCurrent: 0, knows: () => false })

function arenaRoom(): RoomNode {
  const flags = [0, 0, 0, 0, 0, 0, 0, 0]
  setFlag(flags, RSUVIV)
  return makeRoom(flags)
}

describe('checkItemPreGates — 계열별 위임', () => {
  describe.each(ITEM_DELIVERIES)('%s', (delivery) => {
    it('공격 주문은 항상 통과한다', () => {
      for (const osp of OSPELL_GRID) {
        expect(checkItemPreGates(familyOf(osp.spellNo), delivery, LOWLY, arenaRoom())).toEqual({
          ok: true,
        })
      }
    })

    it('버프 주문은 항상 통과한다', () => {
      for (const spellNo of BUFF_CAST_RULES.keys()) {
        expect(checkItemPreGates(familyOf(spellNo), delivery, LOWLY, arenaRoom())).toEqual({
          ok: true,
        })
      }
    })

    it('지원 주문은 checkSupportItemPreGates와 같은 결과다', () => {
      for (const [spellNo, spell] of SUPPORT_SPELLS) {
        expect(checkItemPreGates(familyOf(spellNo), delivery, LOWLY, makeRoom())).toEqual(
          checkSupportItemPreGates(spell, delivery, LOWLY),
        )
      }
    })

    it('디버프 주문은 checkDebuffItemPreGates와 같은 결과다(방 플래그 포함)', () => {
      for (const room of [makeRoom(), arenaRoom()]) {
        for (const [spellNo, rule] of DEBUFF_CAST_RULES) {
          expect(checkItemPreGates(familyOf(spellNo), delivery, LOWLY, room)).toEqual(
            checkDebuffItemPreGates(rule, delivery, LOWLY, room),
          )
        }
      }
    })
  })

  it('대표 거부 — 전회복 물약·실명 직업·이혼대법 대련장·백치술 두루마리', () => {
    expect(checkItemPreGates(familyOf(SPELL_NO.SRVIGO), 'potion', LOWLY, makeRoom())).toEqual({
      ok: false,
      message: '주문이 실패했습니다.',
    })
    expect(checkItemPreGates(familyOf(SPELL_NO.SBLIND), 'wand', LOWLY, makeRoom())).toEqual({
      ok: false,
      message: '당신은 사용할 권한이 없는 주문입니다.',
    })
    expect(checkItemPreGates(familyOf(SPELL_NO.SCHARM), 'scroll', LOWLY, arenaRoom())).toEqual({
      ok: false,
      message: '대련장에서는 이 주문을 사용할 수 없습니다.',
    })
    expect(checkItemPreGates(familyOf(SPELL_NO.SDREXP), 'scroll', LOWLY, makeRoom())).toEqual({
      ok: false,
      message: '그런 주문을 외울수 없습니다.',
    })
  })
})
