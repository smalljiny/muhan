// 은행 결과 이벤트의 로그 한 행 문구를 만드는 순수 함수(bank-command-wiring 스펙 §3.8). describeEvent.ts가
// 800줄 상한에 가까워 describeShopEvent 선례대로 이 모듈로 뺐다. describeEvent는 위임만 한다. 원문 줄 번호는
// legacy/muhan/src/bank.c다. 판정 거부는 이 이벤트가 아니라 error{rule_rejected, 원문}로 온다.
//
// bank:result(금화):
// - balance `당신의 잔고는 <bankGold>냥입니다.`(:124)
// - deposit `당신은 <amount>냥을 입금했습니다.\n은행의 잔고가 <bankGold>냥이 되었습니다.`(:321-322)
// - withdraw `당신은 <amount>냥을 출금했습니다.\n은행의 잔고가 <bankGold>냥이 되었습니다.`(:377-378)
// 입금·출금은 두 print 사이의 줄바꿈을 원문 그대로 둔다.
// 물품 variant(store·retrieve)는 S14가 그리기 전까지 default 폴백으로 undefined를 돌려 기본 표시를 따른다.
import type { ServerEvent } from 'shared/protocol'

type BankResultEvent = Extract<ServerEvent, { type: 'bank:result' }>

function describeBankResult(event: BankResultEvent): string | undefined {
  switch (event.action) {
    case 'balance':
      return `당신의 잔고는 ${event.bankGold}냥입니다.`
    case 'deposit':
      return `당신은 ${event.amount}냥을 입금했습니다.\n은행의 잔고가 ${event.bankGold}냥이 되었습니다.`
    case 'withdraw':
      return `당신은 ${event.amount}냥을 출금했습니다.\n은행의 잔고가 ${event.bankGold}냥이 되었습니다.`
    default:
      // 아직 그리지 않는 variant — 와이어 계약이 action을 더해도 타입 검사가 깨지지 않게 둔다.
      return undefined
  }
}

/** 은행 이벤트면 표시 문구, 아니면(또는 아직 그리지 않는 variant면) undefined. */
export function describeBankEvent(event: ServerEvent): string | undefined {
  if (event.type === 'bank:result') return describeBankResult(event)
  return undefined
}
