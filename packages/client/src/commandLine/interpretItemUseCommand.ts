// 오라클 drink(magic1.c:496-)·readscroll(:352-)·zap(:673-)·use(command9.c:482-)의 입력란 인자 해석(#205 G7·T12.1).
// 첫 인자(str[1])는 아이템 지목, 둘째 인자(str[2])는 주문 대상이다(원본 주문 함수가 cmnd->str[2]로 대상을 찾는다).
// 물약(drink)은 대상을 받지 않아 둘째 이후 인자를 버린다(스펙 §3.3). 인자가 없으면 지목 없이 보내 서버가 원본
// 1단계 "인자 없음" 문구를 돌려준다. 인자 없는 읽어의 게시판 분기(:364-373, 동사 서수 > 1)는 게시판 읽기
// (interpretBoardRead)로 보낸다(room-bulletin-boards). 게이트·대상 해석은 전부 서버가 맡는다.
//
// 와이어가 받지 못하는 서수는 보내지 않는다(#264 D6 선례).
// - 아이템 서수: 명령별 원문 지목 실패 문구로 로컬 거부한다(drink :532, readscroll :401, zap :711, use :507).
// - 주문 대상 서수: 원본 find_crt는 서수 0·음수·초과에서 대상을 찾지 못해 주문별 "대상 없음" 문구를 낸다. 클라는
//   아이템에 담긴 주문을 모르므로, 원본의 주문별 문구 대신 공격 주문 대상 없음 원문(magic1.c:1036)으로 거부한다
//   — 원본과의 차이다(회복·버프 주문이 담긴 아이템에서도 공격 주문 문구가 나온다).

import type { ClientCommand } from 'shared/protocol'
import { ALL_WORD, toArgNameForm, toNameForm, truncateTarget } from './argForms.js'
import { interpretBoardRead } from './interpretBoardCommand.js'
import type { ParsedArg, ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 아이템 사용 거부의 원문(앞뒤 `\n`만 뺀다 — readscroll :401의 앞 공백은 원문이다). */
export const ITEM_USE_LOCAL_REJECT = {
  drinkNotFound: '그런것은 존재하지 않습니다.',
  readNotFound: ' 그런것이 존재하지 않습니다.',
  zapNotFound: '그런것이 존재하지 않습니다.',
  useNothing: '무엇을 사용하시려구요?',
  castTargetNotFound: '그런 것은 여기에 존재하지 않습니다.',
} as const

/** 아이템 사용 동사의 오라클 함수 이름 — 동사 표(oracleVerbTable)의 handler 값. */
export type ItemUseHandler = 'drink' | 'readscroll' | 'zap' | 'use'

type ItemUseCommandType = 'item:drink' | 'item:read' | 'item:zap' | 'item:use'

/** 동사별 와이어 타입·주문 대상 수용 여부·아이템 지목 실패 문구·`모두` 명령(없으면 null, 착용 동사 선례). */
type ItemUseVerbSpec = {
  readonly type: ItemUseCommandType
  readonly takesCastTarget: boolean
  readonly notFound: string
  readonly allCommand: ClientCommand | null
}

// 키가 고정된 handler 리터럴 유니온이라 사용자 입력으로 조회되지 않는다.
const VERB_SPECS: Readonly<Record<ItemUseHandler, ItemUseVerbSpec>> = {
  drink: {
    type: 'item:drink',
    takesCastTarget: false,
    notFound: ITEM_USE_LOCAL_REJECT.drinkNotFound,
    allCommand: null,
  },
  readscroll: {
    type: 'item:read',
    takesCastTarget: true,
    notFound: ITEM_USE_LOCAL_REJECT.readNotFound,
    allCommand: null,
  },
  zap: {
    type: 'item:zap',
    takesCastTarget: true,
    notFound: ITEM_USE_LOCAL_REJECT.zapNotFound,
    allCommand: null,
  },
  // 원본 use는 `모두`를 정확 비교해 wear로 넘긴다(command9.c:498) — 서버는 all로만 받는다.
  use: {
    type: 'item:use',
    takesCastTarget: true,
    notFound: ITEM_USE_LOCAL_REJECT.useNothing,
    allCommand: { type: 'item:use', all: true },
  },
}

type CastTargetForm = { castTarget: string; castOrdinal?: number }

/** 주문 대상 — 인자가 없으면 빈 객체, 서수가 범위 밖이면 null. */
function toCastTargetForm(
  arg: ParsedArg | undefined,
): CastTargetForm | Record<string, never> | null {
  if (arg === undefined) return {}
  const nameForm = toArgNameForm(arg)
  if (nameForm === null) return null
  return nameForm.ordinal === undefined
    ? { castTarget: nameForm.target }
    : { castTarget: nameForm.target, castOrdinal: nameForm.ordinal }
}

/** 아이템 지목과 (받는 동사면) 주문 대상을 붙인 명령. */
function interpretTargeted(
  spec: ItemUseVerbSpec,
  first: ParsedArg,
  second: ParsedArg | undefined,
): CommandLineInterpretation {
  const name = truncateTarget(first.word)
  if (spec.allCommand && name === ALL_WORD) return command(spec.allCommand)
  const item = toNameForm(name, first.ordinal)
  if (item === null) return reject(spec.notFound)
  if (!spec.takesCastTarget) return command({ type: spec.type, ...item })
  const castTarget = toCastTargetForm(second)
  if (castTarget === null) return reject(ITEM_USE_LOCAL_REJECT.castTargetNotFound)
  return command({ type: spec.type, ...item, ...castTarget })
}

/** 아이템 사용 동사의 인자를 와이어 명령 또는 원문 거부 문구로 푼다. 동사 값(verbValue)은 게시판 분기만 본다. */
export function interpretItemUseCommand(
  handler: ItemUseHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  const spec = VERB_SPECS[handler]
  const [first, second] = parsed.args
  // magic1.c:364 — 인자 없는 `<번호> 읽어`(번호 > 1)는 게시판 읽기다.
  if (handler === 'readscroll' && !first && parsed.verbValue > 1) {
    return interpretBoardRead(parsed.verbValue)
  }
  return first ? interpretTargeted(spec, first, second) : command({ type: spec.type })
}
