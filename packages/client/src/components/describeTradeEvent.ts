// 교환 이벤트의 로그 한 행 문구를 만드는 순수 함수(item-trade-command 스펙 §3.7).
// describeEvent.ts가 800줄 상한에 가까워 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// 문구는 서버 거부 문구와 같은 원문 표(TRADE_TEXT)에서 가져온다. 원본은 줄마다 `\n`으로 바꾸지만 교환 이벤트는
// EventLog pre-wrap 대상이 아니라 한 행에 공백으로 잇는다(태워·소각 선례). 대사의 큰따옴표가 두 줄에 걸쳐
// 있어 줄 순서를 바꾸면 안 된다.
import { TRADE_TEXT, type ServerEvent } from 'shared/protocol'

/** 교환 이벤트 한 행의 표시 문자열. undefined면 교환 이벤트가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeTradeEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'item:traded': {
      const { traderName, itemName, rewardName } = event
      const lines =
        rewardName === null
          ? [TRADE_TEXT.thanksNoReward(traderName, itemName), TRADE_TEXT.nothingToGive]
          : [
              TRADE_TEXT.thanks(traderName, itemName),
              TRADE_TEXT.repay(rewardName),
              TRADE_TEXT.gives(traderName, rewardName),
            ]
      return lines.join(' ')
    }
    case 'item:tradeObserved':
      return TRADE_TEXT.observed(event.actor.name, event.traderName, event.itemName)
    default:
      return undefined
  }
}
