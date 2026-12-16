import { SPELL_NO, spellByNo } from 'shared'
import { describe, expect, it } from 'vitest'

import { HEAL_ITEM_SPELL_NAMES } from './itemUseMessages'

// 회복·원기회복 아이템 문구 표의 키는 서버 magic:cast spellName의 출처(shared SPELL_CATALOG koreanName)와 같아야 한다.
// 클라 런타임은 shared 배럴(node:fs 포함)을 import하지 못해 이름 표를 따로 두므로, 카탈로그 이름이 바뀌면 여기서 드러난다.
describe('HEAL_ITEM_SPELL_NAMES', () => {
  it('회복(SVIGOR)·원기회복(SMENDW)의 카탈로그 koreanName과 같다', () => {
    expect(HEAL_ITEM_SPELL_NAMES).toEqual({
      vigor: spellByNo(SPELL_NO.SVIGOR)?.koreanName,
      mendWounds: spellByNo(SPELL_NO.SMENDW)?.koreanName,
    })
  })
})
