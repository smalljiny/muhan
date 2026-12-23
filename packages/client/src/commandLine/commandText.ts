// 버튼과 폼으로 한 일을 다시 칠 수 있는 명령 글로 적는다(web-client-command-log 스펙 §3.3). 로그에만 쓰고, 보내는
// 프레임은 지금처럼 id로 지목한다.
// - 대상은 이름의 첫 단어와 번호로 적는다. 입력줄은 공백에서 인자를 나누고 서버는 이름의 앞부분이 맞는 대상을
//   차례로 센다(matchTarget).
// - 그렇게 부를 수 있는지는 만든 글을 입력줄 해석기로 풀어 본다. 규칙을 여기 따로 두면 해석기와 어긋난다.
// - 주문 이름과 말은 확인하지 않는다. 폼에 친 그대로 적는다.
// - 이름 목록은 부르는 쪽이 서버가 그 동사로 찾는 종류와 순서대로 넘긴다.

import type { ClientCommand } from 'shared/protocol'

import { interpretCommandLine } from './interpretCommandLine.js'

/** 대상을 받는 동사와, 그 글이 풀려야 하는 명령. */
const COMMAND_TYPES = {
  공격: 'combat:attack',
  주워: 'item:get',
  버려: 'item:drop',
  벗어: 'item:remove',
  마셔: 'item:drink',
  읽어: 'item:read',
  사용: 'item:use',
  가: 'world:go',
  주문: 'progress:cast',
} as const satisfies Readonly<Record<string, ClientCommand['type']>>

export type CallableVerb = keyof typeof COMMAND_TYPES
/** `<대상> <동사>`로 적는 동사. 출구와 주문은 글의 모양이 달라 따로 만든다. */
export type TargetVerb = Exclude<CallableVerb, '가' | '주문'>

/** 대상도 값도 없는 조작의 글. */
export const PLAIN_COMMAND_TEXT = {
  train: '수련',
  listInventory: '소지품',
  flee: '도망',
  hide: '숨어',
  upDmg: '잠력격발',
  clearWimpy: '도망수치 해제',
} as const

/** 글을 풀면 그 동사의 명령이 같은 이름과 번호로 나오는지. */
function callsTarget(text: string, verb: CallableVerb, word: string, ordinal: number): boolean {
  const result = interpretCommandLine(text)
  if (result.kind !== 'command' || result.command.type !== COMMAND_TYPES[verb]) return false
  const fields: Readonly<Record<string, unknown>> = result.command
  const [name, number] =
    verb === '가' ? [fields.exit, fields.exitOrdinal] : [fields.target, fields.ordinal]
  // 해석기는 번호 1을 싣지 않는다.
  return name === word && (number ?? 1) === ordinal
}

function lineOf(verb: CallableVerb, target: string, spell: string | undefined): string {
  return spell === undefined ? `${target} ${verb}` : `${spell} ${target} ${verb}`
}

/** 첫 단어와 번호로 적은 글. 그 글로 대상을 부를 수 없거나 목록에 없는 자리면 null이다. */
export function callableTargetText(
  verb: CallableVerb,
  names: readonly string[],
  index: number,
  spell?: string,
): string | null {
  const word = names[index]?.split(' ')[0]
  if (word === undefined) return null
  const ordinal = names.slice(0, index + 1).filter((name) => name.startsWith(word)).length
  const text = lineOf(verb, ordinal === 1 ? word : `${word} ${String(ordinal)}`, spell)
  return callsTarget(text, verb, word, ordinal) ? text : null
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

/** 출구 — 이름만 쳐도 그 방향으로 가면 이름 그대로, 아니면 `<대상> 가`. 목록에 없는 자리면 null이다. */
export function exitCommandText(names: readonly string[], index: number): string | null {
  const name = names[index]
  if (name === undefined) return null
  const result = interpretCommandLine(name)
  const isDirection =
    result.kind === 'command' &&
    result.command.type === 'world:move' &&
    result.command.direction === name
  return isDirection ? name : textOrWholeName('가', names, index)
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

/** 도망수치 설정 — 값이 없으면 값 없이 적는다. */
export function setWimpyCommandText(value?: number): string {
  return value === undefined ? '도망수치 설정' : `도망수치 ${String(value)} 설정`
}

/** 말 — 다시 쳐도 말이 되는지는 확인하지 않는다. */
export function sayCommandText(text: string): string {
  return `${text} 말`
}
