// 문 명령(열어·닫아·풀어·잠궈·따) 결과·관찰 이벤트의 로그 한 행 문구를 만드는 순수 함수(#272 G6·T10.2).
// describeEvent.ts가 800줄 상한에 가까워 이 모듈로 뺐다(플랜 P1). describeEvent는 위임만 한다.
// 원문 줄 번호는 legacy/muhan/src/command6.c다. 거부(인자 없음·미해석·잠김·열쇠 불일치·대기 등)는 이 이벤트가
// 아니라 error{rule_rejected, 원문}로 온다.
//
// world:doorResult(본인 결과):
// - open `당신은 <exit>쪽 출구를 열었습니다.`(404) / close `당신은 <exit>쪽 출구를 닫습니다.`(457)
// - unlock 열쇠의 use_output 문구(536-537), 비어 있으면(서버가 싣지 않으면) `## 찰칵 ##`(539)
// - lock `## 찰칵 ##`(625)
// - pick 성공 `당신은 문을 따는데 성공했습니다.`(703) / 실패 `실패하였습니다!`(709)
// world:doorObserved(같은 방 다른 점유자의 관찰): 원문 `\n%M이 …`의 앞 줄바꿈은 로그 한 행이라 뺀다. 고정 조사
// `이`는 이름의 받침에 맞춰 `이/가`에서 고른다.
// - open `<actor>이/가 <exit>쪽 출구를 열었습니다.`(405) / close `… 닫습니다.`(458)
// - unlock `… 풀었습니다.`(540) / lock `… 잠궜습니다.`(626)
// - pick attempt `<actor>이/가 <exit>쪽 출구를 따려고 합니다.`(699) / success `<actor>이/가 문을 땄습니다.`(705)
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'

type DoorResultEvent = Extract<ServerEvent, { type: 'world:doorResult' }>
type DoorObservedEvent = Extract<ServerEvent, { type: 'world:doorObserved' }>
type DoorAction = DoorResultEvent['action']

const CLICK_TEXT = '## 찰칵 ##'

// 열어·닫아·풀어·잠궈 관찰 문구의 동사(405·458·540·626). 따는 phase로 가르므로 별도로 그린다.
const OBSERVED_VERB: Readonly<Record<Exclude<DoorAction, 'pick'>, string>> = {
  open: '열었습니다.',
  close: '닫습니다.',
  unlock: '풀었습니다.',
  lock: '잠궜습니다.',
}

function describeDoorResult(event: DoorResultEvent): string {
  switch (event.action) {
    case 'open':
      return `당신은 ${event.exit}쪽 출구를 열었습니다.`
    case 'close':
      return `당신은 ${event.exit}쪽 출구를 닫습니다.`
    case 'unlock':
      return event.useOutput ?? CLICK_TEXT
    case 'lock':
      return CLICK_TEXT
    case 'pick':
      return event.succeeded ? '당신은 문을 따는데 성공했습니다.' : '실패하였습니다!'
  }
}

function describeDoorObserved(event: DoorObservedEvent): string {
  const actor = withJosa(event.actor.name, '이/가')
  if (event.action !== 'pick') {
    return `${actor} ${event.exit}쪽 출구를 ${OBSERVED_VERB[event.action]}`
  }
  return event.phase === 'success'
    ? `${actor} 문을 땄습니다.`
    : `${actor} ${event.exit}쪽 출구를 따려고 합니다.`
}

/** 문 이벤트 한 행의 표시 문자열. undefined면 문 이벤트가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeDoorEvent(event: ServerEvent): string | undefined {
  if (event.type === 'world:doorResult') return describeDoorResult(event)
  if (event.type === 'world:doorObserved') return describeDoorObserved(event)
  return undefined
}
