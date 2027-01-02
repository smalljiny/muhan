// 입력줄의 글에 이어서 칠 말을 정한다(web-client-suggestions 스펙 §3.1). 표의 줄을 위에서부터 보아 처음 맞는 것을
// 쓴다. 배운 주문의 줄은 web-client-spell-drawer 스펙 §3.2의 표다.
// 모르는 명령을 보낸 뒤에는 표 대신 고쳐 쓴 글과 `도움말`을 보인다(web-client-unknown-command 스펙 §3.3).
// 상점, 은행, 우체국, 게시판이 있는 방이면 빈 입력줄에 그 시설의 명령도 둔다(docs/specs/transport-shell.md 「시설의 명령」).
// 우체국에서 다른 줄에 맞지 않는 한 단어를 쓰면 받는 사람의 이름으로 보고 `말`, `잡담` 앞에 `편지보내기`를 둔다. 그런
// 사람이 있는지는 서버가 답한다.
// 이름 버튼은 상한까지만 둔다. 잘린 이름이 있는지는 추천과 함께 정해 moreFor로 알린다(suggestion-button-cues 스펙 §3.2).

import type { InventoryState } from '../transport/inventoryState.js'
import type { KnownSpells } from '../transport/knownSpellsState.js'
import type { RoomState } from '../transport/roomState.js'
import type { CastTarget } from '../transport/wsClient.js'
import { commandCorrections } from './commandCorrections.js'
import { callableExitText, setWimpyCommandText, type ProductCall } from './commandText.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { MAP_COMMAND_TEXT } from './mapCommand.js'
import { ORACLE_VERB_TABLE } from './oracleVerbTable.js'
import {
  mailActions,
  spellTargets,
  suggestionTargets,
  visibleRoom,
  type SpellTarget,
  type SuggestionTarget,
  type TargetAction,
} from './suggestionTargets.js'

export interface SuggestionInput {
  readonly text: string
  readonly room: RoomState | null
  readonly inventory: InventoryState | null
  readonly selfCharacterId: string | null
  /** 배운 주문. 모르면 null이다. */
  readonly knownSpells: KnownSpells | null
}

export type Suggestion =
  /**
   * 입력줄을 이 글로 바꾼다. 이름 버튼의 글은 이어 쓸 수 있게 공백으로 끝나고, 고쳐 쓴 글은 그대로 보낼 수 있게
   * 공백으로 끝나지 않는다.
   */
  | { readonly kind: 'fill'; readonly label: string; readonly text: string }
  /** 이 글을 친 것과 같다. chat은 말과 잡담이고, tell은 `<이름>에게 이야기`에만 있다. */
  | {
      readonly kind: 'run'
      readonly label: string
      readonly text: string
      readonly chat: boolean
      readonly tell?: true
    }
  /** 이 대상에게 주문을 건다. 이름의 앞부분이 같은 다른 대상에게 걸리지 않게 id로 지목한다. */
  | {
      readonly kind: 'cast'
      readonly label: string
      readonly spell: string
      readonly target: CastTarget
    }

/** 방에 있는 한 사람에게 보내는 이야기. */
export type TellSuggestion = Extract<Suggestion, { kind: 'run' }> & { readonly tell: true }

export interface Suggestions {
  readonly items: readonly Suggestion[]
  /** 버튼 뒤의 짧은 안내. */
  readonly hint: string | null
}

/** 잘린 이름이 있는 곳. `room`은 빈 입력줄에서 방의 대상이, `names`는 이름을 치는 중에 맞는 이름이 더 있다. */
type MoreNames = 'room' | 'names'

/** 추천과, 거기서 잘린 이름이 있는지. 둘이 어긋나지 않게 한 갈래에서 함께 정한다. */
interface Decision {
  readonly suggestions: Suggestions
  /** 잘린 이름이 없으면 null이다. */
  readonly more: MoreNames | null
}

const BLANK_NAME_LIMIT = 3
const MATCHED_NAME_LIMIT = 5
const TELL_HINT = '할 말을 이어 쓰면 이야기로 보냅니다'
const SPEECH_HINT = '이 문장을 어디에 말할까요?'
const CORRECTION_HINT = '이 명령인가요?'

const NO_CAST_TARGET_HINT = '걸 수 있는 상대가 없습니다'

const NOTHING: Suggestions = { items: [], hint: null }

function run(label: string, text: string): Extract<Suggestion, { kind: 'run' }> {
  return { kind: 'run', label, text, chat: false }
}

const HELP = run('도움말', '도움말')

/** 시설마다 대상 없이 쓰는 명령. 전당포와 수리점의 명령은 모두 대상이 있어야 해서 없다. */
const SERVICE_COMMANDS: Readonly<Record<RoomState['services'][number], readonly string[]>> = {
  shop: ['품목'],
  bank: ['잔액', '보관물'],
  post: ['편지받기'],
  board: ['게시판', '써'],
  pawn: [],
  repair: [],
}

type Pickable = SuggestionTarget | SpellTarget

interface NameButtons {
  readonly buttons: readonly Suggestion[]
  /** 상한을 넘어 잘린 버튼이 있는지. */
  readonly cut: boolean
}

/** 이름 버튼. 이름과 부름말이 모두 같은 것은 하나로 센다. */
function nameButtons(targets: readonly Pickable[], limit: number): NameButtons {
  const distinct = targets.filter(
    ({ label, callWord }, index) =>
      targets.findIndex((other) => other.label === label && other.callWord === callWord) === index,
  )
  return {
    buttons: distinct
      .slice(0, limit)
      .map(({ label, callWord }) => ({ kind: 'fill', label, text: `${callWord} ` })),
    cut: distinct.length > limit,
  }
}

/** 시설의 명령은 `도움말` 앞에 둔다. 뒤에 두면 좁은 화면에서 줄 끝에 걸려 잘린다. */
function forBlank(targets: readonly SuggestionTarget[], services: RoomState['services']): Decision {
  const commands = services.flatMap((service) => SERVICE_COMMANDS[service])
  const inRoom = targets.filter(({ kind }) => kind !== 'carried' && kind !== 'wimpy')
  const { buttons, cut } = nameButtons(inRoom, BLANK_NAME_LIMIT)
  return {
    suggestions: {
      items: [
        run('봐', '봐'),
        run('소지품', '소지품'),
        ...commands.map((text) => run(text, text)),
        HELP,
        ...buttons,
      ],
      hint: null,
    },
    more: cut ? 'room' : null,
  }
}

function forSpeech(text: string): Suggestions {
  return {
    items: ['말', '잡담'].map((label) => ({
      kind: 'run',
      label,
      text: `${text} ${label}`,
      chat: true,
    })),
    hint: SPEECH_HINT,
  }
}

interface Picked {
  readonly targets: readonly Pickable[]
  /** 부름말 뒤의 글. */
  readonly rest: string
}

/** 글의 앞에 온 부름말. 글이 부름말과 같거나 부름말 뒤에 공백이 오는 것 가운데 가장 긴 것이고, 없으면 null이다. */
export function longestCalled(words: readonly string[], text: string): string | null {
  return words
    .filter((word) => `${text} `.startsWith(`${word} `))
    .reduce<string | null>(
      (best, word) => (best === null || word.length > best.length ? word : best),
      null,
    )
}

/**
 * 글이 고른 대상. 이름 버튼이 채운 부름말은 늘 그 대상을 골라야 하므로 부름말과 같은지를 먼저 보고, `늙은 해적`이
 * `늙은`과 나머지로 갈리지 않게 이름과 같은지를 그다음에 본다.
 */
function pickTargets(targets: readonly Pickable[], text: string): Picked | null {
  const calledBy = (word: string) => targets.filter(({ callWord }) => callWord === word)
  const called = calledBy(text)
  if (called.length > 0) return { targets: called, rest: '' }
  const named = targets.filter(({ label }) => label === text)
  if (named.length > 0) return { targets: named, rest: '' }
  const longest = longestCalled(
    targets.map(({ callWord }) => callWord),
    text,
  )
  if (longest === null) return null
  return { targets: calledBy(longest), rest: text.slice(longest.length).trim() }
}

/** 도망수치의 정수 — 입력줄이 그 값으로 읽는 글만. 범위 밖은 거부되고, 1은 값이 없는 것으로 읽힌다. */
function wimpyValueActions(value: number): readonly TargetAction[] {
  const text = setWimpyCommandText(value)
  const result = interpretCommandLine(text)
  const isRead =
    result.kind === 'command' &&
    result.command.type === 'character:setOption' &&
    result.command.value === value
  return isRead ? [{ label: `${String(value)} 설정`, text }] : []
}

/** 정수 하나, 또는 그 뒤에 `설정`을 치는 중. */
const WIMPY_VALUE = /^(-?\d+)(?: +설정?)?$/

function matchingActions(
  { kind, actions }: SuggestionTarget,
  rest: string,
): readonly TargetAction[] {
  const value = kind === 'wimpy' ? WIMPY_VALUE.exec(rest)?.[1] : undefined
  const valueActions = value === undefined ? [] : wimpyValueActions(Number(value))
  if (valueActions.length > 0) return valueActions
  return actions.filter(({ label }) => label.startsWith(rest))
}

/** 이야기는 첫 공백 앞만 대상으로 읽는다. 이름에 공백이 있으면 그 단어를 쓰는 다른 사람에게 갈 수 있다. */
function canTell(name: string): boolean {
  const result = interpretCommandLine(`${name} 말 이야기`)
  return (
    result.kind === 'command' &&
    result.command.type === 'chat:tell' &&
    result.command.target === name
  )
}

/** 고른 주문을 나머지로 시작하는 대상에게 거는 버튼과 그 안내. 보일 것이 없으면 null이다. */
function forSpell(spell: SpellTarget, rest: string): Suggestions | null {
  const items = spell.actions
    .filter(({ label }) => label.startsWith(rest))
    .map((action): Suggestion => ({ kind: 'cast', ...action }))
  if (items.length > 0) return { items, hint: `도력 ${String(spell.manaCost)}` }
  return rest === '' ? { items, hint: NO_CAST_TARGET_HINT } : null
}

/**
 * 맞는 동작. 고른 주문의 버튼은 다른 동작 뒤에 두고, 그때 안내는 주문의 것이다. 사람에게 동작이 아닌 글을 이어
 * 썼으면 이야기(할 수 있는 사람이면), 말, 잡담도 둔다. 이름인지 문장의 첫 단어인지는 쓴 사람만 안다. 보일 것이
 * 없으면 null이다.
 */
function forPicked({ targets: picked, rest }: Picked, typed: string): Suggestions | null {
  const targets = picked.filter((target) => target.kind !== 'spell')
  const spell = picked.find((target) => target.kind === 'spell')
  const casts = spell === undefined ? null : forSpell(spell, rest)
  const merged = targets.flatMap((target) => matchingActions(target, rest))
  const actions = [
    ...merged
      .filter(({ text }, index) => merged.findIndex((other) => other.text === text) === index)
      .map(({ label, text }) => run(label, text)),
    ...(casts?.items ?? []),
  ]
  const people = targets.filter(({ kind }) => kind === 'person')
  const receiver = people.find(({ callWord }) => canTell(callWord))?.callWord
  const isSentence =
    people.length > 0 && rest !== '' && !actions.some(({ label }) => label === rest)
  if (!isSentence) {
    if (casts !== null) return { items: actions, hint: casts.hint }
    if (actions.length === 0) return null
    return { items: actions, hint: receiver !== undefined && rest === '' ? TELL_HINT : null }
  }
  const speech = forSpeech(typed)
  if (receiver === undefined) {
    return { items: [...actions, ...speech.items], hint: casts?.hint ?? speech.hint }
  }
  return {
    items: [
      ...actions,
      // 쓰던 상대가 나가 다른 사람이 골라졌으면 이름에서 드러난다. 안내는 좁은 화면에서 잘려 이름을 거기 두지 않는다.
      { ...run(`${receiver}에게 이야기`, `${receiver} ${rest} 이야기`), tell: true },
      ...speech.items,
    ],
    hint: casts?.hint ?? null,
  }
}

/** 부를 수 있는 출구와, 이 글로 시작하는 이름. 어느 것도 맞지 않으면 null이다. */
function forNames(
  targets: readonly Pickable[],
  exits: readonly string[],
  text: string,
): Decision | null {
  const go = callableExitText(exits, exits.indexOf(text))
  const matched = targets.filter(({ label }) => label.startsWith(text))
  if (go === null && matched.length === 0) return null
  const { buttons, cut } = nameButtons(matched, MATCHED_NAME_LIMIT)
  return {
    suggestions: { items: [...(go === null ? [] : [run('가', go)]), ...buttons], hint: null },
    more: cut ? 'names' : null,
  }
}

/** 품목 표에서 고른 상품의 추천. 상점의 상품임이 분명하므로 이름이 같은 다른 대상의 동작은 보이지 않는다. */
export function productSuggestions({ buyText }: Pick<ProductCall, 'buyText'>): Suggestions {
  return { items: [run('사', buyText)], hint: null }
}

/** 모르는 명령을 보낸 뒤의 추천. 고쳐 쓴 글은 엉뚱한 일을 할 수 있어 채우기만 한다. */
export function unknownCommandSuggestions(line: string): Suggestions {
  const corrections = commandCorrections(line)
  return {
    items: [...corrections.map((text): Suggestion => ({ kind: 'fill', label: text, text })), HELP],
    hint: corrections.length > 0 ? CORRECTION_HINT : null,
  }
}

/** 이름이 잘리지 않는 추천. */
function whole(suggestions: Suggestions): Decision {
  return { suggestions, more: null }
}

function decide({ text, ...sources }: SuggestionInput): Decision {
  const typed = text.trim()
  if (typed.startsWith('!')) return whole(NOTHING)
  const others = suggestionTargets(sources)
  const room = visibleRoom(sources.room)
  if (typed === '') return forBlank(others, room?.services ?? [])
  const targets = [...others, ...spellTargets(sources)]
  const picked = pickTargets(targets, typed)
  if (picked !== null) return whole(forPicked(picked, typed) ?? forSpeech(typed))
  const names = forNames(targets, room?.exits ?? [], typed)
  if (names !== null) return names
  // 한 단어의 동사는 그대로 보내면 되는 명령이다. 여러 단어면 동사로 끝나는 문장일 수 있다.
  const isCommand =
    typed === MAP_COMMAND_TEXT || ORACLE_VERB_TABLE.some(({ verb }) => verb === typed)
  if (isCommand) return whole(NOTHING)
  const speech = forSpeech(typed)
  // 해석기는 일반 공백에서만 나누므로, 전각 공백 등이 든 두 단어는 여기서 거른다.
  const mails = /\s/.test(typed)
    ? []
    : mailActions(room, typed).map(({ label, text: line }) => run(label, line))
  return whole({ ...speech, items: [...mails, ...speech.items] })
}

export function suggestionsFor(input: SuggestionInput): Suggestions {
  return decide(input).suggestions
}

/** 같은 입력의 추천에서 상한에 잘린 이름이 있는지. 없으면 null이다. */
export function moreFor(input: SuggestionInput): MoreNames | null {
  return decide(input).more
}

/** 추천에 있는 이야기. 하나를 넘지 않고, 없으면 null이다. */
export function tellSuggestion({ items }: Suggestions): TellSuggestion | null {
  const isTell = (item: Suggestion): item is TellSuggestion =>
    item.kind === 'run' && item.tell === true
  return items.find(isTell) ?? null
}
