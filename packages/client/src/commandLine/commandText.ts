// 버튼으로 한 일을 다시 칠 수 있는 명령 글로 적는다(web-client-command-log 스펙 §3.3). 버튼은 이 글을
// 로그에만 쓰고 프레임은 id로 지목한다. 추천 버튼은 이 글을 그대로 보낸다(web-client-suggestions 스펙 §3.1).
//   품목 표에서 고른 상품의 `사`와 받은 편지의 답장도 그렇다(web-client-log-tables 스펙 §3.3, web-client-letter-table
//   스펙 §3.2). 싸움 버튼의 기술도 이 글을 보낸다(fight-buttons 스펙 §3.1).
// - 대상은 이름의 첫 단어와 번호로 적는다. 입력줄은 공백에서 인자를 나누고 서버는 이름의 앞부분이 맞는 대상을
//   차례로 센다(matchTarget).
// - 그렇게 부를 수 있는지는 만든 글을 입력줄 해석기로 풀어 본다. 규칙을 여기 따로 두면 해석기와 어긋난다.
// - 첫 단어에 `;`가 있으면 부를 수 없다. 줄임말은 본문에 이름을 넣은 뒤 `;`로 명령을 나눈다(expandAlias).
// - 주문 이름은 확인하지 않는다. 받은 그대로 적는다.
// - 이름 목록은 부르는 쪽이 서버가 그 동사로 찾는 종류와 순서대로 넘긴다.

import type { ClientCommand, ItemEquipVerb, ItemUseVerb, ShopAction } from 'shared/protocol'

import { interpretCommandLine } from './interpretCommandLine.js'
import type { MeleeSkill } from './interpretMeleeSkillCommand.js'
import type { TurnCooldownSkill } from './interpretTurnCooldownSkillCommand.js'
import { MAP_COMMAND_TEXT } from './mapCommand.js'

/** 대상을 받는 동사와, 그 글이 풀려야 하는 명령. */
const COMMAND_TYPES = {
  공격: 'combat:attack',
  대화: 'talk:ask',
  주워: 'item:get',
  버려: 'item:drop',
  벗어: 'item:remove',
  입어: 'item:wear',
  무장: 'item:wield',
  쥐어: 'item:hold',
  마셔: 'item:drink',
  읽어: 'item:read',
  사용: 'item:use',
  봐: 'info:query',
  따라: 'group:follow',
  가: 'world:go',
  주문: 'progress:cast',
  사: 'item:shop',
  가치: 'item:shop',
  팔아: 'item:shop',
  수리: 'item:shop',
  교란: 'skill:melee',
  차기: 'skill:melee',
  혈도봉쇄: 'skill:turnCooldown',
  독살포: 'skill:turnCooldown',
  방혼술: 'skill:turnCooldown',
  흡성대법: 'skill:turnCooldown',
} as const satisfies Readonly<Record<string, ClientCommand['type']>>

export type CallableVerb = keyof typeof COMMAND_TYPES

/**
 * 싸움을 여는 기술. 이미 나와 싸우는 몬스터에게 쓰면 서버가 늘 거부한다(command7.c:383 `기습`, command8.c:529 `맹공`).
 */
type OpeningSkill = 'backstab' | 'bash'

export function isOpeningSkill(skill: MeleeSkill | TurnCooldownSkill): skill is OpeningSkill {
  return skill === 'backstab' || skill === 'bash'
}

/** 싸우는 동안 되풀이하는 기술의 와이어 이름마다 쓰는 동사. 싸움을 여는 기술은 없다. */
export const SKILL_VERBS = {
  circle: '교란',
  kick: '차기',
  magic_stop: '혈도봉쇄',
  poison_mon: '독살포',
  turn: '방혼술',
  absorb: '흡성대법',
} as const satisfies Readonly<
  Record<Exclude<MeleeSkill, OpeningSkill> | TurnCooldownSkill, CallableVerb>
>

export type SkillVerb = (typeof SKILL_VERBS)[keyof typeof SKILL_VERBS]

/**
 * `<대상> <동사>`로 적는 동사. 출구와 주문은 글의 모양이 달라 따로 만든다. 기술은 부를 수 있을 때만 적으므로 이름
 * 전체로 물러나는 글(targetCommandText)에 쓰지 않는다.
 */
export type TargetVerb = Exclude<CallableVerb, '가' | '주문' | SkillVerb>

/** 착용하는 명령의 종류마다 쓰는 동사. */
export const ITEM_EQUIP_VERBS: Readonly<Record<ItemEquipVerb, TargetVerb>> = {
  wear: '입어',
  wield: '무장',
  hold: '쥐어',
}

/** 소지품의 종류마다 쓰는 동사. */
export const ITEM_USE_VERBS: Readonly<Record<ItemUseVerb, TargetVerb>> = {
  drink: '마셔',
  read: '읽어',
  zap: '사용',
}

/** 대상을 받는 상점 명령의 action마다 쓰는 동사. */
export const SHOP_VERBS: Readonly<Record<Exclude<ShopAction, 'list'>, TargetVerb>> = {
  buy: '사',
  sell: '팔아',
  value: '가치',
  repair: '수리',
}

/** 대상도 값도 없는 조작의 글. */
export const PLAIN_COMMAND_TEXT = {
  train: '수련',
  flee: '도망',
  hide: '숨어',
  upDmg: '잠력격발',
  options: '설정',
  help: '도움말',
  clearWimpy: '도망수치 해제',
  map: MAP_COMMAND_TEXT,
  /** 버튼은 고른 편지만 지우지만, 이 글을 치면 받은 편지를 모두 지운다. */
  deleteLetters: '편지삭제',
} as const

/** 글을 풀면 그 동사의 명령이 같은 이름과 번호로 나오는지. */
export function callsTarget(
  text: string,
  verb: CallableVerb,
  word: string,
  ordinal: number,
): boolean {
  const result = interpretCommandLine(text)
  if (result.kind !== 'command' || result.command.type !== COMMAND_TYPES[verb]) return false
  // info:query는 상태, 비교 같은 다른 동사도 쓴다.
  if (result.command.type === 'info:query' && result.command.action !== 'look') return false
  // 상점의 동사는 여럿이 같은 종류의 명령을 쓴다. 품목은 대상이 없다.
  if (result.command.type === 'item:shop') {
    const { action } = result.command
    if (action === 'list' || SHOP_VERBS[action] !== verb) return false
  }
  // 이름의 뒷말이 물어볼 말로 읽히면 기본 대화가 아니다.
  if (result.command.type === 'talk:ask' && result.command.keyword !== undefined) return false
  // 기술은 여럿이 같은 종류의 명령을 쓴다.
  if (result.command.type === 'skill:melee' || result.command.type === 'skill:turnCooldown') {
    const { skill } = result.command
    if (isOpeningSkill(skill) || SKILL_VERBS[skill] !== verb) return false
  }
  const fields: Readonly<Record<string, unknown>> = result.command
  const [name, number] =
    verb === '가' ? [fields.exit, fields.exitOrdinal] : [fields.target, fields.ordinal]
  // 해석기는 번호 1을 싣지 않는다.
  return name === word && (number ?? 1) === ordinal
}

function lineOf(verb: CallableVerb, target: string, spell: string | undefined): string {
  return spell === undefined ? `${target} ${verb}` : `${spell} ${target} ${verb}`
}

/** 번호 1은 적지 않는다. */
export function numbered(text: string, ordinal: number): string {
  return ordinal === 1 ? text : `${text} ${String(ordinal)}`
}

/** 이름의 첫 단어와, 그 단어로 시작하는 이름을 센 번호. 목록에 없는 자리거나 첫 단어가 비면 null이다. */
function calledBy(
  names: readonly string[],
  index: number,
): { readonly word: string; readonly ordinal: number } | null {
  const word = names[index]?.split(' ')[0]
  if (word === undefined || word === '') return null
  return {
    word,
    ordinal: names.slice(0, index + 1).filter((name) => name.startsWith(word)).length,
  }
}

/** 대상을 부르는 첫 단어와 번호(`해적 2`). 목록에 없는 자리거나 첫 단어가 비면 null이다. */
export function callWordOf(names: readonly string[], index: number): string | null {
  const called = calledBy(names, index)
  return called === null ? null : numbered(called.word, called.ordinal)
}

/** 첫 단어와 번호로 적은 글. 그 글로 대상을 부를 수 없거나 목록에 없는 자리면 null이다. */
export function callableTargetText(
  verb: CallableVerb,
  names: readonly string[],
  index: number,
  spell?: string,
): string | null {
  const called = calledBy(names, index)
  if (called === null || called.word.includes(';')) return null
  const { word, ordinal } = called
  const text = lineOf(verb, numbered(word, ordinal), spell)
  return callsTarget(text, verb, word, ordinal) ? text : null
}

/** 품목의 상품을 부르는 말과 사는 글. */
export interface ProductCall {
  readonly callWord: string
  /** `<부름말> 사`. */
  readonly buyText: string
}

/** 품목에서 고른 상품을 부르고 사는 글. 그 글로 살 수 없는 이름이거나 목록에 없는 자리면 null이다. */
export function productCall(names: readonly string[], index: number): ProductCall | null {
  const callWord = callWordOf(names, index)
  const buyText = callableTargetText('사', names, index)
  return callWord === null || buyText === null ? null : { callWord, buyText }
}

/** 부를 수 있으면 그 글, 아니면 이름 전체를 그대로 적은 글. 목록에 없는 자리면 null이다. */
function textOrWholeName(
  verb: CallableVerb,
  names: readonly string[],
  index: number,
  spell?: string,
): string | null {
  const name = names[index]
  if (name === undefined) return null
  return callableTargetText(verb, names, index, spell) ?? lineOf(verb, name, spell)
}

/** `<대상> <동사>`. `names[index]`가 고른 대상이고, 목록에 없는 자리(-1 등)면 null이다. */
export function targetCommandText(
  verb: TargetVerb,
  names: readonly string[],
  index: number,
): string | null {
  return textOrWholeName(verb, names, index)
}

/** 출구 — 이름만 쳐도 그 방향으로 가면 이름 그대로, 아니면 `<대상> 가`. 부를 수 없거나 목록에 없는 자리면 null이다. */
export function callableExitText(names: readonly string[], index: number): string | null {
  const name = names[index]
  if (name === undefined) return null
  const result = interpretCommandLine(name)
  const isDirection =
    result.kind === 'command' &&
    result.command.type === 'world:move' &&
    result.command.direction === name
  return isDirection ? name : callableTargetText('가', names, index)
}

/** 출구 — 부를 수 없으면 이름 전체로 적는다. 목록에 없는 자리면 null이다. */
export function exitCommandText(names: readonly string[], index: number): string | null {
  return callableExitText(names, index) ?? textOrWholeName('가', names, index)
}

/** 주문 — 자신에게 쓰면 대상을 넘기지 않는다. 대상이 목록에 없는 자리면 null이다. */
export function castCommandText(spell: string): string
export function castCommandText(
  spell: string,
  target: { readonly names: readonly string[]; readonly index: number },
): string | null
export function castCommandText(
  spell: string,
  target?: { readonly names: readonly string[]; readonly index: number },
): string | null {
  if (target === undefined) return `${spell} 주문`
  return textOrWholeName('주문', target.names, target.index, spell)
}

/**
 * 이 사람에게 편지를 쓰는 글. 받은 편지의 `답장 쓰기`와 우체국의 추천 `편지보내기`가 쓴다. 풀었을 때 받는 사람이 그
 * 사람이 아니면 null이다. 해석기가 영문을 소문자로 바꾸고 서버가 되돌려 찾으므로 대소문자의 차이는 같은 이름으로 본다.
 */
export function mailCommandText(name: string): string | null {
  if (name.includes(';')) return null
  const text = `${name} 편지보내기`
  const result = interpretCommandLine(text)
  if (result.kind !== 'command' || result.command.type !== 'mail:compose') return null
  return result.command.recipient?.toLowerCase() === name.toLowerCase() ? text : null
}

/** 도망수치를 값으로 설정하는 글. */
export function setWimpyCommandText(value: number): string {
  return `도망수치 ${String(value)} 설정`
}
