// 상점 명령(품목·사·팔아·가치·수리) 품목·결과·관찰 이벤트의 로그 한 행 문구를 만드는 순수 함수(shop-commands
// 스펙 §3.6·플랜 P2). describeEvent.ts가 800줄 상한에 가까워 describeDoorEvent 선례대로 이 모듈로 뺐다.
// describeEvent는 위임만 한다. 원문 줄 번호는 legacy/muhan/src/command7.c(c7)·command8.c(c8)다. 판정 거부는 이
// 이벤트가 아니라 error{rule_rejected, 원문}로 온다.
//
// 변환 규칙: 원문 안쪽 `\n` 조각은 oracleText 공통 규칙대로 공백 하나로 잇는다. 이름 뒤 조사(`%j`·고정 `이`)는
// 받침 판정 유틸이 없어 문 명령 선례대로 `을(를)`·`이(가)`로 병기한다. 원문이 고정 조사로 쓴 수리 건넴 관찰의 `를`(c8:259)과
// 가치 문구의 `이라면`(c7:321)도 같은 이유로 `을(를)`·`(이)라면`으로 병기한다.
// 팔아 관찰은 lucky 플래그를 싣지 않으므로 lucky 판매 관찰(c7:275)의 두 칸 공백 대신 일반 판매(c7:281) 문구 하나로 그린다.
//
// shop:list(c7:153·156): 머리 `상품들:` 뒤에 행 `   <이름>   가격: <price>`를 줄바꿈으로 잇는다. 이름 칸은 원문
// `%-30s`대로 30칸을 채우는데, 원문은 EUC-KR 바이트로 세므로 ASCII 밖 글자를 2칸으로 센다. 넘치면 자르지 않는다.
// 개행·정렬 공백은 EventLog가 이 행에 pre-wrap으로 보존한다(character:options 선례).
// shop:result:
// - buy `당신은 <I>을(를) 샀습니다`(c7:218, 원문에 마침표가 없다)
// - sell `제가 <I>을(를) 사죠.` + (lucky면 `오늘은 기분이 좋으니 두배로 드리죠.`) + `전당포주인이 당신에게 <n>냥을
//   줍니다.`(c7:274·280, amount는 이미 두 배)
// - value pawn `상점주인이 "<I>(이)라면 <n>냥  정도는 드릴 수  있어요."라고 말합니다.`(c7:321, 두 칸 공백 원문)
//   / repair `상점주인이 "<I>을(를) 수리하는데 <n>냥이 듭니다."라고 말합니다.`(c7:327)
// - repair 건넴(c8:256) 뒤에 파손이면 파손(:265)·환불(:268), 아니면 (downgraded면 하향 대사 :278) 완료(:296)
// shop:observed: buy(c7:219) · sell(c7:281) · value(c7:330) · repair handover(c8:259) · repair broken(c8:266)
import type { ServerEvent } from 'shared/protocol'

import { oracle } from './oracleText'

type ShopListEvent = Extract<ServerEvent, { type: 'shop:list' }>
type ShopResultEvent = Extract<ServerEvent, { type: 'shop:result' }>
type ShopObservedEvent = Extract<ServerEvent, { type: 'shop:observed' }>

// 원문 `%-30s` 이름 칸 폭(EUC-KR 바이트).
const LIST_NAME_WIDTH = 30

/** 원문 EUC-KR 바이트 폭 — ASCII는 1칸, 그 밖(한글 등)은 2칸으로 센다. */
function legacyWidth(text: string): number {
  let width = 0
  for (const char of text) width += char.charCodeAt(0) < 0x80 ? 1 : 2
  return width
}

function padLegacy(text: string, width: number): string {
  return text + ' '.repeat(Math.max(0, width - legacyWidth(text)))
}

function describeShopList(event: ShopListEvent): string {
  const rows = event.items.map(
    (item) => `   ${padLegacy(item.name, LIST_NAME_WIDTH)}   가격: ${item.price}`,
  )
  return ['상품들:', ...rows].join('\n')
}

function describeRepairResult(event: ShopResultEvent): string {
  const handover = `당신은 수리점 주인에게 수리비 ${event.amount}냥을 건네주었습니다.`
  if (event.broken === true) {
    return oracle(
      handover,
      '수리점 주인이 "이런~~! 수리를 하다 부러뜨렸네. 미안하네"라고 말합니다.',
      '수리점주인이 당신에게 돈을 돌려주었습니다.',
    )
  }
  const downgrade =
    event.downgraded === true ? ['수리점 주인이 "수리가 다되었네."라고 말합니다.'] : []
  return oracle(
    handover,
    ...downgrade,
    `수리점 주인이 당신에게 ${event.item}을(를) 되돌려 줍니다.`,
    '그것은 거의 새것처럼 보입니다.',
  )
}

function describeShopResult(event: ShopResultEvent): string {
  switch (event.action) {
    case 'buy':
      return `당신은 ${event.item}을(를) 샀습니다`
    case 'sell':
      return oracle(
        `제가 ${event.item}을(를) 사죠.`,
        ...(event.lucky === true ? ['오늘은 기분이 좋으니 두배로 드리죠.'] : []),
        `전당포주인이 당신에게 ${event.amount}냥을 줍니다.`,
      )
    case 'value':
      return event.valueKind === 'pawn'
        ? `상점주인이 "${event.item}(이)라면 ${event.amount}냥  정도는 드릴 수  있어요."라고 말합니다.`
        : `상점주인이 "${event.item}을(를) 수리하는데 ${event.amount}냥이 듭니다."라고 말합니다.`
    case 'repair':
      return describeRepairResult(event)
  }
}

function describeShopObserved(event: ShopObservedEvent): string {
  const actor = `${event.actor.name}이(가)`
  switch (event.action) {
    case 'buy':
      return `${actor} ${event.item}을(를) 샀습니다.`
    case 'sell':
      return `${actor} 전당포주인에게 ${event.item}을(를) 팝니다.`
    case 'value':
      return `${actor} ${event.item}의 가치를 알아봅니다.`
    case 'repair':
      return event.phase === 'broken'
        ? '이런 주인이 실수를 했습니다.'
        : `${actor} 수리를 위해 수리점 주인에게 ${event.item}을(를) 건네주었습니다.`
  }
}

/** 상점 이벤트 한 행의 표시 문자열. undefined면 상점 이벤트가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeShopEvent(event: ServerEvent): string | undefined {
  if (event.type === 'shop:list') return describeShopList(event)
  if (event.type === 'shop:result') return describeShopResult(event)
  if (event.type === 'shop:observed') return describeShopObserved(event)
  return undefined
}
