// 오라클 trade(command10.c:664-790)의 입력란 인자 해석(item-trade-command 스펙 §3.6·D12).
// SOV — 마지막 단어가 동사이고 앞 두 인자만 읽는다(원본 str[1]·str[2]). 셋째 이후 인자와 동사 값은 버린다.
// 인자 부족과 와이어가 받지 못하는 서수(0·음수·100 이상)만 원본 문구로 로컬 거부한다. 원본에 전체 지목·금화
// 갈래가 없어 `모두`·냥 형식도 이름으로 보낸다.

import { TRADE_TEXT } from 'shared/protocol'

import { toArgNameForm } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 교환 거부 문구 — 서버와 같은 원문 표를 참조한다(스펙 §3.3 단일 출처). */
export const TRADE_LOCAL_REJECT = {
  noArgs: TRADE_TEXT.noArgs,
  usage: TRADE_TEXT.usage,
  notHere: TRADE_TEXT.notHere,
  notCarried: TRADE_TEXT.notCarried,
} as const

/** 교환 동사의 인자를 `item:trade` 또는 원본 거부 문구로 푼다. 원본 순서대로 몬스터를 아이템보다 먼저 본다. */
export function interpretTradeCommand(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [itemArg, traderArg] = parsed.args
  if (!itemArg) return reject(TRADE_LOCAL_REJECT.noArgs)
  if (!traderArg) return reject(TRADE_LOCAL_REJECT.usage)
  const trader = toArgNameForm(traderArg)
  if (!trader) return reject(TRADE_LOCAL_REJECT.notHere)
  const item = toArgNameForm(itemArg)
  if (!item) return reject(TRADE_LOCAL_REJECT.notCarried)
  const traderOrdinal = trader.ordinal === undefined ? {} : { traderOrdinal: trader.ordinal }
  return command({ type: 'item:trade', ...item, trader: trader.target, ...traderOrdinal })
}
