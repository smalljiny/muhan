// 싸우는 동안 한 번 눌러 보내는 버튼을 정한다(fight-buttons 스펙 §3.1). `<상대> 공격`과, 마지막에 쓴 기술이나 공격
// 주문을 같은 상대에게 다시 쓰는 것으로 최대 둘이다.
// - 상대는 이미 나와 싸우는 몬스터 가운데 방에 보이는 것이다. 마지막으로 때린 것이 먼저고, 없으면 받은 차례의
//   첫째다. 그래서 상대가 죽어 다음으로 바뀌어도 새 싸움을 걸지 않는다. 다만 기술은 글로 보내므로, 서버가 보이지
//   않는 몬스터나 별칭까지 번호에 세면 다른 몬스터에게 갈 수 있다. 추천 글과 같은 한계다.
// - 쓴 것은 결과 이벤트로 안다. 어떤 길로 썼든 같고, 서버가 거부한 것은 결과가 없어 저절로 빠진다.
// - 싸움을 여는 `기습`과 `맹공`은 이미 싸우는 상대에게 쓸 수 없어 건너뛰고 그 앞의 것을 찾는다. 때린 몬스터로는 센다.
// - 마지막에 쓴 것을 지금 다시 쓸 수 없으면 둘째 버튼을 두지 않는다. 앞에 쓴 것으로 대신하면 누르던 자리에 다른
//   기술이 온다.
// - 이벤트는 최근 것부터 보고 게임에 들어오거나 이어진 때에서 멈춘다. 그 앞은 다른 캐릭터가 한 일일 수 있다.

import type { ServerEvent } from 'shared/protocol'

import type { CombatState } from '../transport/combatState.js'
import type { KnownSpells } from '../transport/knownSpellsState.js'
import type { RoomState } from '../transport/roomState.js'
import type { LoggedEvent } from '../transport/wsClient.js'
import { callableTargetText, isOpeningSkill, SKILL_VERBS, type SkillVerb } from './commandText.js'
import { creatureLabel, visibleRoom } from './suggestionTargets.js'

export type FightButton =
  /** 이 몬스터를 공격한다. */
  | { readonly kind: 'attack'; readonly label: string; readonly instanceId: string }
  /** 이 글을 친 것과 같다. 기술의 명령은 식별자를 받지 않는다. */
  | {
      readonly kind: 'skill'
      readonly label: string
      readonly verb: SkillVerb
      readonly text: string
    }
  /** 이 몬스터에게 주문을 건다. */
  | {
      readonly kind: 'spell'
      readonly label: string
      readonly spell: string
      readonly instanceId: string
    }
  /** 이 소지품을 마신다. */
  | {
      readonly kind: 'drink'
      readonly label: string
      readonly name: string
      readonly objectId: string
    }

interface FightButtonInput {
  /** 본인의 싸움 상태. 모르면 null이다. */
  readonly combat: CombatState | null
  readonly room: RoomState | null
  /** 배운 주문. 모르면 null이다. */
  readonly knownSpells: KnownSpells | null
  /** 지금 도력. 모르면 null이다. */
  readonly mana: number | null
  readonly events: readonly LoggedEvent[]
}

/** 버튼이 향하는 몬스터. */
interface Opponent {
  readonly instanceId: string
  readonly label: string
  /** 방의 몬스터 이름 전부와 그 가운데 이 몬스터의 자리. 이야기 상대도 번호에 세므로 빼지 않는다. */
  readonly names: readonly string[]
  readonly index: number
}

type LastUsed =
  | { readonly kind: 'skill'; readonly verb: SkillVerb }
  | { readonly kind: 'spell'; readonly spell: KnownSpells[number] }

/** 최근 이벤트부터 거슬러 보아 처음 찾은 것. 게임에 들어오거나 이어진 때를 만나면 멈추고, 없으면 null이다. */
function findLatest<T>(
  events: readonly LoggedEvent[],
  pick: (event: ServerEvent) => T | null,
): T | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i]?.event
    if (event === undefined) continue
    if (event.type === 'session:entered' || event.type === 'session:resumed') return null
    const found = pick(event)
    if (found !== null) return found
  }
  return null
}

/** 내가 때린 몬스터. 빗나간 것도 세고, 주문의 결과에는 식별자가 없어 세지 않는다. */
function struckCreature(event: ServerEvent): string | null {
  switch (event.type) {
    case 'combat:attacked':
      return event.targetInstanceId
    case 'skill:meleeResult':
      return event.target.kind === 'creature' ? event.target.instanceId : null
    case 'skill:turnCooldownResult':
      return event.target.instanceId
    default:
      return null
  }
}

function opponentOf(
  { opponentIds }: CombatState,
  room: RoomState | null,
  events: readonly LoggedEvent[],
): Opponent | null {
  const creatures = visibleRoom(room)?.creatures ?? []
  const candidates = opponentIds.filter((id) =>
    creatures.some(({ instanceId, unkillable }) => instanceId === id && !unkillable),
  )
  const [first] = candidates
  if (first === undefined) return null
  const struck = findLatest(events, struckCreature)
  const instanceId = struck !== null && candidates.includes(struck) ? struck : first
  const names = creatures.map(({ name }) => name)
  const index = creatures.findIndex((creature) => creature.instanceId === instanceId)
  return { instanceId, label: creatureLabel(names, index), names, index }
}

/** 몬스터에게 거는, 배운 공격 주문. */
function attackSpell(knownSpells: KnownSpells | null, spellName: string): LastUsed | null {
  const spell = knownSpells?.find(
    ({ name, group, targets }) =>
      name === spellName && group === 'attack' && targets.includes('creature'),
  )
  return spell === undefined ? null : { kind: 'spell', spell }
}

/** 이 이벤트로 알게 된, 다시 쓸 기술이나 주문. 싸움을 여는 기술과 아이템으로 건 주문은 세지 않는다. */
function usedIn(event: ServerEvent, knownSpells: KnownSpells | null): LastUsed | null {
  switch (event.type) {
    case 'skill:meleeResult':
      return isOpeningSkill(event.skill) ? null : { kind: 'skill', verb: SKILL_VERBS[event.skill] }
    case 'skill:turnCooldownResult':
      return { kind: 'skill', verb: SKILL_VERBS[event.skill] }
    case 'magic:cast': {
      const isAttack =
        event.outcome === 'hit' || event.outcome === 'failed' || event.outcome === 'debuffed'
      if (!isAttack || event.delivery !== undefined) return null
      return attackSpell(knownSpells, event.spellName)
    }
    default:
      return null
  }
}

/** 마지막에 쓴 것을 상대에게 다시 쓰는 버튼. 도력이 모자라거나 상대를 부를 수 없으면 null이다. */
function repeatButton(
  used: LastUsed,
  { instanceId, label, names, index }: Opponent,
  mana: number | null,
): FightButton | null {
  if (used.kind === 'spell') {
    const { name: spell, manaCost } = used.spell
    if (mana !== null && mana < manaCost) return null
    return { kind: 'spell', label: `${label}에게 ${spell}`, spell, instanceId }
  }
  const { verb } = used
  const text = callableTargetText(verb, names, index)
  return text === null ? null : { kind: 'skill', label: `${label} ${verb}`, verb, text }
}

/** 도망할 수 없는 것이 확실한지. 싸움 상태를 모르면 거짓이다. */
export function cannotFlee(combat: CombatState | null): boolean {
  return combat !== null && !combat.fighting
}

/** `공격` 버튼의 키. */
export const ATTACK_KEY = JSON.stringify(['fight', 'attack'])

/**
 * 버튼을 가르는 값. 상대는 넣지 않아, 상대만 바뀌면 같은 버튼이다. 약도 이름만 넣어, 이름이 같은 다음 병으로 넘어가도
 * 같은 버튼이다. 추천 줄의 다른 키와 겹치지 않게 앞에 `fight`를 둔다.
 */
export function fightKeyOf(button: FightButton): string {
  switch (button.kind) {
    case 'attack':
      return ATTACK_KEY
    case 'skill':
      return JSON.stringify(['fight', button.kind, button.verb])
    case 'spell':
      return JSON.stringify(['fight', button.kind, button.spell])
    case 'drink':
      return JSON.stringify(['fight', button.kind, button.name])
  }
}

/** 싸움 버튼. 싸우는 중이 아니거나 모르거나 보이는 상대가 없으면 비어 있다. */
export function fightButtonsFor({
  combat,
  room,
  knownSpells,
  mana,
  events,
}: FightButtonInput): readonly FightButton[] {
  if (combat?.fighting !== true) return []
  const opponent = opponentOf(combat, room, events)
  if (opponent === null) return []
  const { instanceId, label } = opponent
  const attack: FightButton = { kind: 'attack', label: `${label} 공격`, instanceId }
  const used = findLatest(events, (event) => usedIn(event, knownSpells))
  const repeat = used === null ? null : repeatButton(used, opponent, mana)
  return repeat === null ? [attack] : [attack, repeat]
}
