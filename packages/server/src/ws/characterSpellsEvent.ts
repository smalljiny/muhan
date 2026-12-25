import { SPELL_CATALOG, isKnown, type CharacterSpellsEvent } from 'shared'
import type { BuffCastRule } from '../magic/buffSpells.js'
import { spellFamilyOf, type SpellFamily } from '../magic/spellFamily.js'
import type { SupportSpell } from '../magic/supportSpells.js'

type ListedSpell = CharacterSpellsEvent['spells'][number]
/** 이름을 뺀 나머지 — 시전 판정의 표에서 읽는 값이다. */
type SpellListing = Omit<ListedSpell, 'name'>

/**
 * 배운 주문의 비트마스크(`Character.spells`)로 `character:spells` 이벤트를 만든다(known-spells-event 스펙 §3.2).
 * 입력을 변형하지 않는 순수 함수다.
 *
 * 주문 번호 순서로 싣고, 시전 판정의 표(`spellFamilyOf`)에 행이 없는 주문은 뺀다 — 효과가 없어 걸면 늘 거절된다(D3).
 * 도력과 대상은 그 표에서만 읽는다. 직업, 남은 도력, 하루 횟수처럼 때에 따라 바뀌는 조건으로는 거르지 않는다(D6).
 */
export function characterSpellsEvent(spells: readonly number[]): CharacterSpellsEvent {
  return {
    type: 'character:spells',
    // 주문 표는 주문 번호 순서로 놓여 있다.
    spells: SPELL_CATALOG.flatMap(({ spellNo, koreanName }) => {
      if (!isKnown(spells, spellNo)) return []
      const family = spellFamilyOf(spellNo)
      return family === undefined ? [] : [{ name: koreanName, ...listingOf(family) }]
    }),
  }
}

function listingOf(family: SpellFamily): SpellListing {
  switch (family.kind) {
    // 공격 주문은 자신에게도 걸리지만 다치기만 하므로 자신을 싣지 않는다(D4).
    case 'offensive':
      return { group: 'attack', manaCost: family.row.mp, targets: ['creature', 'player'] }
    case 'debuff':
      return { group: 'attack', manaCost: family.row.manaCost, targets: ['creature', 'player'] }
    case 'support':
      return {
        // 축지법은 지원 표에 있지만 치유가 아니라 이동이다.
        group: family.row.effect.kind === 'teleport' ? 'aid' : 'heal',
        manaCost: family.row.manaCost,
        targets: supportTargets(family.row.targeting),
      }
    case 'buff':
      return {
        group: 'aid',
        manaCost: family.row.manaCost,
        targets: buffTargets(family.row.targeting),
      }
  }
}

function supportTargets(targeting: SupportSpell['targeting']): ListedSpell['targets'] {
  switch (targeting) {
    case 'single':
      return ['self', 'player']
    // 대상을 지목하지 않고 걸면 방 안의 사람 모두에게 듣는다.
    case 'room':
      return ['self']
    // 도력반을 자신에게 거는 것은 운영자 등급만 된다(D5).
    case 'restore':
      return ['player']
  }
}

function buffTargets(targeting: BuffCastRule['targeting']): ListedSpell['targets'] {
  switch (targeting) {
    case 'selfOrPlayer':
      return ['self', 'player']
    case 'selfOnly':
      return ['self']
  }
}
