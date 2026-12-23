// 은행 결과 이벤트의 로그 한 행 문구를 만드는 순수 함수(bank-command-wiring 스펙 §3.8). describeEvent.ts가
// 800줄 상한에 가까워 describeShopEvent 선례대로 이 모듈로 뺐다. describeEvent는 위임만 한다. 원문 줄 번호는
// legacy/muhan/src/bank.c다. 판정 거부는 이 이벤트가 아니라 error{rule_rejected, 원문}로 온다.
//
// bank:result(금화):
// - balance `당신의 잔고는 <bankGold>냥입니다.`(:124)
// - deposit `당신은 <amount>냥을 입금했습니다.\n은행의 잔고가 <bankGold>냥이 되었습니다.`(:321-322)
// - withdraw `당신은 <amount>냥을 출금했습니다.\n은행의 잔고가 <bankGold>냥이 되었습니다.`(:377-378)
// 입금·출금은 두 print 사이의 줄바꿈을 원문 그대로 둔다.
//
// 물품(스펙 §3.8 물품 부분, D15): 한 결과에 대응하는 print 출력을 바이트 그대로(줄바꿈·띄어쓰기 포함, 사이에
// 아무것도 넣지 않고) 이어 붙인 뒤 로그 한 행의 앞뒤 줄바꿈만 뺀다. `%1i`는 이름을 ", "로 이은 것이고
// (get_all_bank의 obj_str 연결), 이름 뒤 조사(`%j`)는 받침에 맞춰 `을/를`·`이/가`에서 고른다.
// 원문이 "이"로 고정한 관찰 받아도 같다.
// - bank:list — 계좌 없음 `보관하고 있는 물건이 없습니다.`(:79), 계좌 있음 `당신의 이름이 새겨진 보관함입니다.\n`
//   (:88) 뒤에 `보관품의 목록 : <이름들>.\n`(:91) 또는 비었으면 `보관하고 있는 물건이 없습니다.`(:92)
// - store — (failed면 `더이상 물건을 보관시킬 수 없습니다.`(:470)) + `당신은 %1i%j 보관시켰습니다.\n`(:180·474,
//   옮긴 것이 없으면 생략 :472)
// - retrieve — 금화마다 `\n당신은 이제 N냥을 가지고 있습니다.`(:556, 루프 안이라 가장 앞) + (failed면
//   `가지고 있는 물건이 너무 무거워 들 수가 없습니다.\n`(:576)) + `당신은 %1i%j 받았습니다.`(:251·582, 받은 물건이
//   없으면 생략 :580) + 사라진 물건마다 `\n%I%j 사라졌습니다.`(:261)
// - bank:observed — store `\n%M%j %1i%j 보관시켰습니다.`(:181·475), retrieve `\n%M이 %1i%j 받았습니다.`(:252·583)
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'

type BankResultEvent = Extract<ServerEvent, { type: 'bank:result' }>
type BankListEvent = Extract<ServerEvent, { type: 'bank:list' }>
type BankObservedEvent = Extract<ServerEvent, { type: 'bank:observed' }>
type StoreResultEvent = Extract<BankResultEvent, { action: 'store' }>
type RetrieveResultEvent = Extract<BankResultEvent, { action: 'retrieve' }>

const EMPTY_VAULT = '보관하고 있는 물건이 없습니다.'
const VAULT_HEADER = '당신의 이름이 새겨진 보관함입니다.\n'
const STORE_FULL = '더이상 물건을 보관시킬 수 없습니다.'
const RETRIEVE_HEAVY = '가지고 있는 물건이 너무 무거워 들 수가 없습니다.\n'

/** 로그 한 행의 앞뒤 줄바꿈을 뺀다 — 행 경계가 원문 앞뒤 `\n`을 대신한다. */
function trimNewlines(text: string): string {
  return text.replace(/^\n+|\n+$/g, '')
}

/** 원문 `%1i` — 물건 이름 목록을 ", "로 잇는다. */
function joinNames(items: readonly string[]): string {
  return items.join(', ')
}

function describeBankList(event: BankListEvent): string {
  if (!event.hasAccount) return EMPTY_VAULT
  const body = event.items.length > 0 ? `보관품의 목록 : ${joinNames(event.items)}.\n` : EMPTY_VAULT
  return trimNewlines(VAULT_HEADER + body)
}

function describeStoreResult(event: StoreResultEvent): string {
  const full = event.failed === true ? STORE_FULL : ''
  const stored =
    event.items.length > 0
      ? `당신은 ${withJosa(joinNames(event.items), '을/를')} 보관시켰습니다.\n`
      : ''
  return trimNewlines(full + stored)
}

function describeRetrieveResult(event: RetrieveResultEvent): string {
  const gold = (event.goldNow ?? [])
    .map((amount) => `\n당신은 이제 ${amount}냥을 가지고 있습니다.`)
    .join('')
  const heavy = event.failed === true ? RETRIEVE_HEAVY : ''
  const received =
    event.items.length > 0 ? `당신은 ${withJosa(joinNames(event.items), '을/를')} 받았습니다.` : ''
  const vanished = (event.vanished ?? [])
    .map((name) => `\n${withJosa(name, '이/가')} 사라졌습니다.`)
    .join('')
  return trimNewlines(gold + heavy + received + vanished)
}

function describeBankObserved(event: BankObservedEvent): string {
  const items = joinNames(event.items)
  return event.action === 'store'
    ? trimNewlines(
        `\n${withJosa(event.actor.name, '이/가')} ${withJosa(items, '을/를')} 보관시켰습니다.`,
      )
    : trimNewlines(
        `\n${withJosa(event.actor.name, '이/가')} ${withJosa(items, '을/를')} 받았습니다.`,
      )
}

function describeBankResult(event: BankResultEvent): string {
  switch (event.action) {
    case 'balance':
      return `당신의 잔고는 ${event.bankGold}냥입니다.`
    case 'deposit':
      return `당신은 ${event.amount}냥을 입금했습니다.\n은행의 잔고가 ${event.bankGold}냥이 되었습니다.`
    case 'withdraw':
      return `당신은 ${event.amount}냥을 출금했습니다.\n은행의 잔고가 ${event.bankGold}냥이 되었습니다.`
    case 'store':
      return describeStoreResult(event)
    case 'retrieve':
      return describeRetrieveResult(event)
  }
}

/** 은행 이벤트면 표시 문구, 아니면 undefined. */
export function describeBankEvent(event: ServerEvent): string | undefined {
  if (event.type === 'bank:result') return describeBankResult(event)
  if (event.type === 'bank:list') return describeBankList(event)
  if (event.type === 'bank:observed') return describeBankObserved(event)
  return undefined
}
