// 오라클 방 상점 명령 품목(list)·사(buy)·팔아(sell)·가치/가격(value)·수리(repair)의 입력란 인자 해석
// (shop-commands 스펙 §3.6). 품목은 인자를 버린다. 그 밖은 첫 인자(str[1])만 물건 지목으로 풀고(32자 자르기·
// 서수 1 생략) 둘째 이후 인자는 버린다. 인자가 없으면 target 없이 보내 서버가 "무엇을 …" 원문을 돌려주게 한다.
//
// 와이어가 받지 못하는 서수(0·음수·100 이상)는 보내지 않고 원문으로 로컬 거부한다(문 명령 P6 선례).
// - 사: "그런 물건은 팔지 않습니다." — 창고 물건 지목 실패.
// - 팔아·가치·수리: "당신은 그런 물건을 갖고 있지 않습니다." — 소지품 지목 실패.
// 원본과의 차이(플랜 P5): 로컬 거부는 서버로 가지 않으므로 지목 앞의 서버 단계를 건너뛴다(문 명령 R7과 같은 종류).
// - 팔아·가치의 은신 해제(서버는 물건을 찾기 전에 해제한다).
// - 방 게이트 — 상점이 아닌 방에서 `칼 0 사`는 원본의 "여기는 상점이 아닙니다." 대신 지목 실패 문구가 된다.

import type { ClientCommand } from 'shared/protocol'
import { toArgNameForm } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 상점 명령 거부의 원문. */
export const SHOP_LOCAL_REJECT = {
  buyNotFound: '그런 물건은 팔지 않습니다.',
  notCarried: '당신은 그런 물건을 갖고 있지 않습니다.',
} as const

type ShopCommand = Extract<ClientCommand, { type: 'item:shop' }>

/** 상점 동사의 오라클 함수 이름 — 동사 표(oracleVerbTable)의 handler 값이자 와이어 action 그대로다. */
type ShopHandler = ShopCommand['action']

/** 상점 동사의 인자를 item:shop 명령 또는 원문 거부 문구로 푼다. 동사 값(verbValue)은 쓰지 않는다. */
export function interpretShopCommand(
  handler: ShopHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  const base: ShopCommand = { type: 'item:shop', action: handler }
  const [first] = parsed.args
  if (handler === 'list' || first === undefined) return command(base)
  const nameForm = toArgNameForm(first)
  if (nameForm === null) {
    return reject(handler === 'buy' ? SHOP_LOCAL_REJECT.buyNotFound : SHOP_LOCAL_REJECT.notCarried)
  }
  return command({ ...base, ...nameForm })
}
