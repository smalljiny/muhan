// 추천할 대상과 그 부름말(web-client-suggestions 스펙 §3.1 「대상」). 동작의 글은 고른 대상을 부를 수 있을 때만
// 둔다.

import type { ItemUseVerb } from 'shared/protocol'

import type { InventoryState } from '../transport/inventoryState.js'
import type { RoomState } from '../transport/wsClient.js'
import {
  callableTargetText,
  callWordOf,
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

export interface SuggestionTargetSources {
  readonly room: RoomState | null
  readonly inventory: InventoryState | null
  readonly selfCharacterId: string | null
}

const USE_VERBS: Readonly<Record<ItemUseVerb, TargetVerb>> = {
  drink: '마셔',
  read: '읽어',
  zap: '사용',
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

function creatureTargets(creatures: RoomState['creatures']): readonly SuggestionTarget[] {
  const names = namesOf(creatures)
  return names.map((name, index) => ({
    kind: 'creature',
    label: numbered(name, names.slice(0, index + 1).filter((other) => other === name).length),
    callWord: callWordOf(names, index) ?? name,
    actions: actionsFor(['공격', '봐'], names, index),
  }))
}

/** 서버는 봐와 따라에서 본인도 번호에 세므로, 본인은 글을 만든 뒤에 뺀다. */
function personTargets(
  occupants: RoomState['occupants'],
  selfCharacterId: string | null,
): readonly SuggestionTarget[] {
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
            actions: actionsFor(['봐', '따라'], names, index),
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

function carriedVerbs({ useVerb }: InventoryState[number]): readonly TargetVerb[] {
  return useVerb === undefined ? ['봐', '버려'] : ['봐', USE_VERBS[useVerb], '버려']
}

/** 가려진 방은 없는 것으로 본다. */
export function visibleRoom(room: RoomState | null): RoomState | null {
  return room?.obscured === undefined ? room : null
}

/** 추천할 대상 — 몬스터, 사람, 소지품, 사물, 도망수치의 순서다. */
export function suggestionTargets({
  room,
  inventory,
  selfCharacterId,
}: SuggestionTargetSources): readonly SuggestionTarget[] {
  const visible = visibleRoom(room)
  const carried = (inventory ?? []).filter(({ equipped }) => !equipped)
  return [
    ...creatureTargets(visible?.creatures ?? []),
    ...personTargets(visible?.occupants ?? [], selfCharacterId),
    ...objectTargets('carried', carried, carriedVerbs),
    ...objectTargets('roomItem', visible?.items ?? [], () => ['봐', '주워']),
    WIMPY_TARGET,
  ].filter(({ actions }) => actions.length > 0)
}
