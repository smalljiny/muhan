// item:bounced 본인 문구 — 착용 계열(wear·wield·hold, v27)과 아이템 사용(drink·read·zap, v28)을 action 키 표 하나에서
// 그린다. describeEquipEvent가 item:bounced를 이 함수 하나로 위임하므로 describeEvent의 위임 순서와 무관하다.
//
// 원문 줄 번호 — 착용 legacy/muhan/src/command3.c(144·757·918), 사용 magic1.c(618·423·727). 이름 바로 뒤 조사는
// 받침에 맞춰 `이/가`에서 고른다.
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'

type BounceAction = Extract<ServerEvent, { type: 'item:bounced' }>['action']

/** 두루마리 파괴 문구 — 소비(magic1.c:457·480)와 성향 튕김(:423)이 같은 원문이다. */
export function scrollCrumbledText(itemName: string): string {
  return `모든 것을 읽고 나자 ${itemName}의 형체가 먼지로 변하면서 바람과 함께 사라져 버렸습니다.`
}

// Record라 action이 늘면 키 누락이 컴파일 오류로 드러난다.
const BOUNCE_TEXT: Readonly<Record<BounceAction, (itemName: string) => string>> = {
  wear: (name) => `${withJosa(name, '이/가')} 당신 몸에서 튕겨져 나가 바닥에 떨어집니다.`, // command3.c:144
  wield: (name) => `${withJosa(name, '이/가')} 당신의 몸에서 튕겨져 나가 바닥에 떨어집니다.`, // command3.c:757
  hold: (name) => `${withJosa(name, '이/가')} 당신의 손에서 튕겨져 나가 땅에 떨어집니다.`, // command3.c:918
  drink: (name) => `${withJosa(name, '이/가')} 당신의 손안에서 타버립니다.`, // magic1.c:618
  read: scrollCrumbledText, // magic1.c:423
  zap: (name) => `${name}의 수명이 다한 듯 수증기처럼 증발해 버렸습니다.`, // magic1.c:727
}

/** item:bounced 본인 한 행. */
export function describeBounced(event: Extract<ServerEvent, { type: 'item:bounced' }>): string {
  return BOUNCE_TEXT[event.action](event.itemName)
}
