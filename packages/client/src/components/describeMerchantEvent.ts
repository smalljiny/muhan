// 몬스터 상점 명령(선택·구입) 선택 목록·구입 결과·관찰 이벤트의 로그 한 행 문구를 만드는 순수 함수
// (monster-shop-purchase 스펙 §3.5·§3.6). describeShopEvent 선례대로 describeEvent는 위임만 한다. 원문 줄
// 번호는 legacy/muhan/src/command10.c(c10)다. 판정 거부는 이 이벤트가 아니라 error{rule_rejected, 원문}로 온다.
//
// 변환 규칙: 원문 안쪽 `\n` 조각은 oracleText 공통 규칙대로 공백 하나로 잇는다. 이름 뒤 조사(`%j`·고정 조사)는
// 이름의 받침에 맞춰 `이/가`·`을/를`에서 고른다.
//
// merchant:list(c10 selection): 머리 `{M}의 물건들:` 뒤에 행 `{n}) {이름}    {가격}냥` 또는 매진 칸
// `{n}) 매진.`을 줄바꿈으로 잇는다. n은 매진 칸을 포함한 슬롯 순서(1부터)다. 이름 칸은 원문 `%-22s`대로
// EUC-KR 바이트 폭 22를 채우고 넘치면 자르지 않는다. 원문 끝의 빈 줄(`print(fd,"\n")`)은 로그 행 구분이 대신한다.
// 개행·정렬 공백은 GameLog가 이 행에 pre-wrap으로 보존한다(character:options 선례).
// merchant:result(c10 purchase): `당신은 {m}에게 {amt}냥을 줍니다.` + `{M}이/가 "고맙습니다. 여기 {I}이/가
// 있습니다."라고 말합니다.`
// merchant:observed: `{M}이/가 {m}에게 {I}을/를 구입할 돈 {amt}냥을 줍니다.`(M=행위자, m=몬스터)
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'

import { padLegacy } from './legacyPad'
import { oracle } from './oracleText'

type MerchantListEvent = Extract<ServerEvent, { type: 'merchant:list' }>
type MerchantResultEvent = Extract<ServerEvent, { type: 'merchant:result' }>
type MerchantObservedEvent = Extract<ServerEvent, { type: 'merchant:observed' }>

// 원문 `%-22s` 이름 칸 폭(EUC-KR 바이트).
const LIST_NAME_WIDTH = 22

function describeMerchantList(event: MerchantListEvent): string {
  const rows = event.items.map((item, index) =>
    item === null
      ? `${index + 1}) 매진.`
      : `${index + 1}) ${padLegacy(item.name, LIST_NAME_WIDTH)}    ${item.price}냥`,
  )
  return [`${event.merchant}의 물건들:`, ...rows].join('\n')
}

function describeMerchantResult(event: MerchantResultEvent): string {
  return oracle(
    `당신은 ${event.merchant}에게 ${event.amount}냥을 줍니다.`,
    `${withJosa(event.merchant, '이/가')} "고맙습니다. 여기 ${withJosa(event.item, '이/가')} 있습니다."라고 말합니다.`,
  )
}

function describeMerchantObserved(event: MerchantObservedEvent): string {
  return `${withJosa(event.actor.name, '이/가')} ${event.merchant}에게 ${withJosa(event.item, '을/를')} 구입할 돈 ${event.amount}냥을 줍니다.`
}

/** 몬스터 상점 이벤트 한 행의 표시 문자열. undefined면 몬스터 상점 이벤트가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeMerchantEvent(event: ServerEvent): string | undefined {
  if (event.type === 'merchant:list') return describeMerchantList(event)
  if (event.type === 'merchant:result') return describeMerchantResult(event)
  if (event.type === 'merchant:observed') return describeMerchantObserved(event)
  return undefined
}
