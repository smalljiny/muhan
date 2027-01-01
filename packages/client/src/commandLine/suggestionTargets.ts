// 추천할 대상과 그 부름말(web-client-suggestions 스펙 §3.1 「대상」). 동작의 글은 고른 대상을 부를 수 있을 때만
// 둔다. 우체국에서는 사람에게 `편지보내기`도 둔다. 받는 사람은 이름 전체로 찾으므로 글에 번호가 없다.
// 배운 주문은 글이 아니라 id로 걸므로 따로 만든다(web-client-spell-drawer 스펙 §3.2).

import type { InventoryState } from '../transport/inventoryState.js'
import type { KnownSpells } from '../transport/knownSpellsState.js'
import type { RoomState } from '../transport/roomState.js'
import type { CastTarget } from '../transport/wsClient.js'
import {
  callableTargetText,
  callWordOf,
  ITEM_EQUIP_VERBS,
  ITEM_USE_VERBS,
  mailCommandText,
  numbered,
  PLAIN_COMMAND_TEXT,
  setWimpyCommandText,
  type TargetVerb,
} from './commandText.js'

export type SuggestionTargetKind = 'creature' | 'person' | 'carried' | 'roomItem' | 'wimpy'

export interface TargetAction {
  readonly label: string
  readonly text: string
}

export interface SuggestionTarget {
  readonly kind: SuggestionTargetKind
  /** 버튼의 이름. */
  readonly label: string
  /** 입력줄에 채워 이 대상을 고르는 글. */
  readonly callWord: string
  /** 비어 있지 않다. */
  readonly actions: readonly TargetAction[]
}

interface CastAction {
  readonly label: string
  readonly spell: string
  readonly target: CastTarget
}

/** 배운 주문. 이름이 곧 부름말이다. */
export interface SpellTarget {
  readonly kind: 'spell'
  readonly label: string
  readonly callWord: string
  readonly manaCost: number
  /** 걸 수 있는 대상마다 하나. 지금 걸 대상이 없으면 비어 있다. */
  readonly actions: readonly CastAction[]
}

interface SpellTargetSources {
  readonly room: RoomState | null
  readonly selfCharacterId: string | null
  /** 모르면 null이다. */
  readonly knownSpells: KnownSpells | null
}

export interface SuggestionTargetSources {
  readonly room: RoomState | null
  readonly inventory: InventoryState | null
  readonly selfCharacterId: string | null
}

const WIMPY_NAME = '도망수치'

const WIMPY_TARGET: SuggestionTarget = {
  kind: 'wimpy',
  label: WIMPY_NAME,
  callWord: WIMPY_NAME,
  actions: [
    ...[50, 100, 150].map((value) => ({
      label: `${String(value)} 설정`,
      text: setWimpyCommandText(value),
    })),
    { label: '해제', text: PLAIN_COMMAND_TEXT.clearWimpy },
  ],
}

function namesOf(list: readonly { readonly name: string }[]): readonly string[] {
  return list.map(({ name }) => name)
}

/** 부를 수 있는 동작만, 받은 동사의 순서로. */
function actionsFor(
  verbs: readonly TargetVerb[],
  names: readonly string[],
  index: number,
): readonly TargetAction[] {
  return verbs.flatMap((verb) => {
    const text = callableTargetText(verb, names, index)
    return text === null ? [] : [{ label: verb, text }]
  })
}

/** 몬스터의 이름. 같은 이름은 둘째부터 번호를 붙인다. */
export function creatureLabel(names: readonly string[], index: number): string {
  const name = names[index] ?? ''
  return numbered(name, names.slice(0, index + 1).filter((other) => other === name).length)
}

/** 몬스터와 이야기 상대(`unkillable`). 서버가 둘을 함께 세므로 번호도 나누지 않은 목록에서 센다. */
function creatureTargets(creatures: RoomState['creatures']): readonly SuggestionTarget[] {
  const names = namesOf(creatures)
  return creatures.map(({ name, unkillable }, index) => ({
    kind: 'creature',
    label: creatureLabel(names, index),
    callWord: callWordOf(names, index) ?? name,
    actions: actionsFor([unkillable ? '대화' : '공격', '봐'], names, index),
  }))
}

/** 우체국이면 이 이름에게 편지를 쓰는 동작. 글로 부를 수 없는 이름이면 없다. 가려진 방은 null로 넘긴다. */
export function mailActions(room: RoomState | null, name: string): readonly TargetAction[] {
  const text = room?.services.includes('post') ? mailCommandText(name) : null
  return text === null ? [] : [{ label: '편지보내기', text }]
}

/**
 * 서버는 봐와 따라에서 본인도 번호에 세므로, 본인은 글을 만든 뒤에 뺀다. 우체국이면 그 뒤에 편지보내기를 둔다.
 * `Narae`처럼 영문 대문자가 든 이름은 봐와 따라로 부를 수 없어 우체국에서만 대상이 된다.
 */
function personTargets(
  room: RoomState | null,
  selfCharacterId: string | null,
): readonly SuggestionTarget[] {
  const occupants = room?.occupants ?? []
  const names = namesOf(occupants)
  return occupants.flatMap(({ characterId, name }, index) =>
    characterId === selfCharacterId
      ? []
      : [
          {
            kind: 'person',
            label: name,
            // 이야기는 번호 없이 정확한 이름을 받는다.
            callWord: name,
            actions: [...actionsFor(['봐', '따라'], names, index), ...mailActions(room, name)],
          },
        ],
  )
}

/** 소지품과 사물 — 같은 이름은 첫 하나만 둔다. */
function objectTargets<T extends { readonly name: string }>(
  kind: 'carried' | 'roomItem',
  objects: readonly T[],
  verbsOf: (object: T) => readonly TargetVerb[],
): readonly SuggestionTarget[] {
  const names = namesOf(objects)
  return objects.flatMap((object, index) =>
    names.indexOf(object.name) < index
      ? []
      : [
          {
            kind,
            label: object.name,
            callWord: callWordOf(names, index) ?? object.name,
            actions: actionsFor(verbsOf(object), names, index),
          },
        ],
  )
}

function carriedVerbs({ equipVerb, useVerb }: InventoryState[number]): readonly TargetVerb[] {
  return [
    '봐',
    ...(equipVerb === undefined ? [] : [ITEM_EQUIP_VERBS[equipVerb]]),
    ...(useVerb === undefined ? [] : [ITEM_USE_VERBS[useVerb]]),
    '버려',
  ]
}

/** 가려진 방은 없는 것으로 본다. */
export function visibleRoom(room: RoomState | null): RoomState | null {
  return room?.obscured === undefined ? room : null
}

/** 추천할 대상 — 몬스터(이야기 상대도 섞여 있다), 사람, 소지품, 사물, 도망수치의 순서다. */
export function suggestionTargets({
  room,
  inventory,
  selfCharacterId,
}: SuggestionTargetSources): readonly SuggestionTarget[] {
  const visible = visibleRoom(room)
  const carried = (inventory ?? []).filter(({ equipped }) => !equipped)
  return [
    ...creatureTargets(visible?.creatures ?? []),
    ...personTargets(visible, selfCharacterId),
    ...objectTargets('carried', carried, carriedVerbs),
    ...objectTargets('roomItem', visible?.items ?? [], () => ['봐', '주워']),
    WIMPY_TARGET,
  ].filter(({ actions }) => actions.length > 0)
}

interface CastReceiver {
  readonly name: string
  readonly target: CastTarget
}

const SELF_NAME = '나'

/** 화면에서 자신의 버튼과 같아 보이는 이름인지. 자모를 풀어 쓴 글자를 모으고 앞뒤 공백을 뗀다. */
function looksLikeSelf(name: string): boolean {
  return name.normalize('NFC').trim() === SELF_NAME
}

/**
 * 주문을 걸 수 있는 모두 — 몬스터, 자신, 본인을 뺀 사람의 순서다. 이야기 상대는 번호를 센 뒤에 뺀다. 그래야 번호가
 * 그 몬스터의 이름 버튼과 같다.
 */
function castReceivers({
  room,
  selfCharacterId,
}: Omit<SpellTargetSources, 'knownSpells'>): readonly CastReceiver[] {
  const { creatures = [], occupants = [] } = visibleRoom(room) ?? {}
  const names = namesOf(creatures)
  return [
    ...creatures.flatMap(({ instanceId, unkillable }, index): readonly CastReceiver[] =>
      unkillable
        ? []
        : [{ name: creatureLabel(names, index), target: { kind: 'creature', instanceId } }],
    ),
    { name: SELF_NAME, target: { kind: 'self' } },
    ...occupants
      .filter(({ characterId }) => characterId !== selfCharacterId)
      .map(({ characterId, name }): CastReceiver => ({
        name,
        target: { kind: 'player', characterId },
      })),
  ]
}

/**
 * 주문 버튼에 적는 대상의 이름. 남이 지은 이름으로 다른 대상처럼 보이지 않게 사람이라고 적는다. 몬스터에게도 걸 수
 * 있는 주문이면 이름을 견주지 않고 늘 적고, 아니면 자신처럼 보이는 이름에만 적는다.
 */
function receiverLabel(
  { name, target }: CastReceiver,
  targets: KnownSpells[number]['targets'],
): string {
  const isMarked = target.kind === 'player' && (targets.includes('creature') || looksLikeSelf(name))
  return isMarked ? `${name}(사람)` : name
}

/** 배운 주문과, 주문마다 걸 수 있는 대상. 받은 차례 그대로다. */
export function spellTargets({
  knownSpells,
  ...sources
}: SpellTargetSources): readonly SpellTarget[] {
  const receivers = castReceivers(sources)
  return (knownSpells ?? []).map(({ name: spell, manaCost, targets }) => ({
    kind: 'spell',
    label: spell,
    callWord: spell,
    manaCost,
    actions: receivers
      .filter(({ target }) => targets.includes(target.kind))
      .map((receiver) => ({
        label: `${receiverLabel(receiver, targets)}에게 주문`,
        spell,
        target: receiver.target,
      })),
  }))
}
