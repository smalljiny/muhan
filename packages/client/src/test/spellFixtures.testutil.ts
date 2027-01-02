// 배운 주문 테스트 자료 — 주문 하나와, 그 목록을 싣는 character:spells 이벤트.
import type { ServerEvent } from 'shared/protocol'

type SpellsEvent = Extract<ServerEvent, { type: 'character:spells' }>
type Spell = SpellsEvent['spells'][number]

/** 자신과 사람에게 거는 회복 주문이 기본이고, 볼 값만 바꿔 쓴다. */
export function makeSpell(patch: Partial<Spell> = {}): Spell {
  return { name: '회복', group: 'heal', manaCost: 2, targets: ['self', 'player'], ...patch }
}

export const HEAL = makeSpell()
export const FLAME = makeSpell({
  name: '화염',
  group: 'attack',
  manaCost: 5,
  targets: ['creature'],
})
export const BOLT = makeSpell({ name: '삭풍', group: 'attack', manaCost: 3, targets: ['creature'] })

export function spellsEvent(...spells: Spell[]): SpellsEvent {
  return { type: 'character:spells', spells }
}
