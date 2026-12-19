// 오라클 selection·purchase(command10.c:484-650)의 입력란 인자 해석(monster-shop-purchase 스펙 §3.6·D6·플랜 P7).
// 첫 인자(str[1])는 몬스터, 구입의 둘째 인자(str[2])는 물건이다. 선택은 둘째 이후 인자를, 구입은 셋째 이후
// 인자를 버린다. 이름은 toArgNameForm 규칙(32자 자르기·서수 1 생략)을 따른다. 인자가 비면 해당 필드를 싣지
// 않아 서버가 원문 사용법으로 거부하게 한다.
//
// 와이어가 받지 못하는 서수(0·음수·100 이상)는 보내지 않고 원문으로 로컬 거부한다(문 명령 P6·방 상점 선례).
// - 선택: 몬스터 서수 → "그런 사람은 없습니다."(몬스터 지목 실패).
// - 구입: 몬스터·물건 인자가 모두 있을 때 어느 서수든 → "그것은 여기 없습니다."(D6). 원본의 물건 지목 실패
//   문구는 몬스터 이름이 들어간 대사라 클라이언트가 만들 수 없어 몬스터 지목 실패 문구 하나로 쓴다.
// - 구입에 물건 인자가 없으면 몬스터 서수가 범위 밖이어도 거부하지 않고 서수만 빼고 보낸다(P7) — 원본은 인자
//   개수 검사(c10:511)가 몬스터 해석(c10:516)보다 먼저다.

import type { ClientCommand } from 'shared/protocol'
import { toArgNameForm, truncateTarget } from './argForms.js'
import type { ParsedArg, ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 몬스터 상점 명령 거부의 원문. */
export const MERCHANT_LOCAL_REJECT = {
  merchantNotFound: '그런 사람은 없습니다.',
  itemNotFound: '그것은 여기 없습니다.',
} as const

/** 몬스터 상점 동사의 오라클 함수 이름 — 동사 표(oracleVerbTable)의 handler 값. */
export type MerchantHandler = 'selection' | 'purchase'

type MerchantCommand = Extract<ClientCommand, { type: 'item:merchant' }>
type MerchantForm = { merchant: string; merchantOrdinal?: number }

/** 몬스터 지목 — 서수가 범위 밖이면 null. */
function toMerchantForm(arg: ParsedArg): MerchantForm | null {
  const nameForm = toArgNameForm(arg)
  if (nameForm === null) return null
  return nameForm.ordinal === undefined
    ? { merchant: nameForm.target }
    : { merchant: nameForm.target, merchantOrdinal: nameForm.ordinal }
}

/** 선택 — 몬스터만 본다. */
function interpretSelection(first: ParsedArg | undefined): CommandLineInterpretation {
  const base: MerchantCommand = { type: 'item:merchant', action: 'list' }
  if (first === undefined) return command(base)
  const merchant = toMerchantForm(first)
  if (merchant === null) return reject(MERCHANT_LOCAL_REJECT.merchantNotFound)
  return command({ ...base, ...merchant })
}

/** 구입 — 물건 인자가 없으면 몬스터 서수를 검사하지 않는다(P7). */
function interpretPurchase(
  first: ParsedArg | undefined,
  second: ParsedArg | undefined,
): CommandLineInterpretation {
  const base: MerchantCommand = { type: 'item:merchant', action: 'buy' }
  if (first === undefined) return command(base)
  const merchant = toMerchantForm(first)
  if (second === undefined) {
    return command({ ...base, ...(merchant ?? { merchant: truncateTarget(first.word) }) })
  }
  const item = toArgNameForm(second)
  if (merchant === null || item === null) return reject(MERCHANT_LOCAL_REJECT.itemNotFound)
  return command({ ...base, ...merchant, ...item })
}

/** 몬스터 상점 동사의 인자를 item:merchant 명령 또는 원문 거부 문구로 푼다. 동사 값(verbValue)은 쓰지 않는다. */
export function interpretMerchantCommand(
  handler: MerchantHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  const [first, second] = parsed.args
  return handler === 'selection' ? interpretSelection(first) : interpretPurchase(first, second)
}
