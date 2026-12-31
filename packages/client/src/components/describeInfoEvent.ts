// 정보 명령(비교·상태·시간) 결과 이벤트 info:result의 로그 한 행 문구를 만드는 순수 함수
// (info-compare-status-time 스펙 §3.2·§3.3). describeMerchantEvent 선례대로 describeEvent는 위임만 한다. 원문 줄
// 번호는 legacy/muhan/src/command12.c(c12, obj_compare)·command8.c(c8, prt_time)다. 판정 거부는 이 이벤트가
// 아니라 error{rule_rejected, 원문}로 온다.
//
// 변환 규칙: 이름 뒤 조사 `%I%j "0"`(은/는)은 이름의 받침으로 고른다.
// 원문 끝의 `\n`은 로그 행 구분이 대신하고, 한 행 안의 두 줄은 `\n`으로 잇는다 — GameLog가
// 이 행에 pre-wrap을 걸어 줄바꿈·정렬 공백을 보존한다.
//
// compare(c12): 방어구 `{I}은/는 {n} 레벨부터 입을 수 있습니다.`(:47) / `{I}은/는 누구나 입을 수 있습니다.`(:50),
// 무기 `{I}은/는 {n} 레벨부터 무장할 수 있습니다.`(:71) / `{I}은/는 누구나 무장할 수 있습니다.`(:74).
// 관찰자 class ≥ INVINCIBLE이면 직업별 두 줄(:63·:65)이다 — 숫자는 순서대로 fighter·assassinThief·paladinRanger,
// 둘째 줄 others다.
// status(creature.c display_status): `{이름} : [` + `=`×cells + 공백×(15−cells) + `]`. 색 단계는 GameLog가 행에 건다.
// time(c8): `현재 시간: {오전|오후} {h}시.`(:319, `hour > 11`이면 오후, `hour % 12 === 0`이면 12) + 줄바꿈 +
// `실제 시간: {YYYY-MM-DD HH:mm:ss}.`(:327). 원문의 ctime·`(PST)` 대신 사용자 시간대 24시간제로 쓴다(스펙 §3.2, 계획 P4).
// look(봐) 결과와 관찰 통지 info:observed는 describeLookEvent에 위임한다(info-look-target 계획 P2).
// 건강(health)·정보(info) 결과는 describeStatusSheet에 위임한다(status-health-info-commands 스펙 §3.4).
// 감정(appraise) 결과는 describeAppraise에 위임한다(item-burn-appraise 스펙 §3.5).
// 도움말(help)·환영(welcome) 결과는 문서 줄 배열을 `\n`으로 이은 한 행이다(help-welcome-commands 스펙 §3.6).
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'

import { describeLookEvent } from './describeLookEvent'
import { describeAppraise } from './describeAppraise'
import { describeHealth, describeInfoSheet } from './describeStatusSheet'
import { describeWho, describeWhois } from './describeWhoEvent'
import { healthBarParts } from './healthBarParts'

type InfoResultEvent = Extract<ServerEvent, { type: 'info:result' }>
type CompareResult = Extract<InfoResultEvent, { action: 'compare' }>
type StatusResult = Extract<InfoResultEvent, { action: 'status' }>
type TimeResult = Extract<InfoResultEvent, { action: 'time' }>

function describeCompare(event: CompareResult): string {
  const subject = withJosa(event.item, '은/는')
  if (event.kind === 'armor') {
    return event.minLevel === null
      ? `${subject} 누구나 입을 수 있습니다.`
      : `${subject} ${event.minLevel} 레벨부터 입을 수 있습니다.`
  }
  const perClass = event.perClass
  if (perClass !== undefined && perClass !== null) {
    return [
      `${subject} 검사는 ${perClass.fighter}레벨, 자객 도둑은 ${perClass.assassinThief}레벨, 무사 포졸은 ${perClass.paladinRanger}레벨,`,
      `권법가 불제자 도술사는 ${perClass.others}레벨부터 사용할 수 있습니다.`,
    ].join('\n')
  }
  return event.minLevel === null
    ? `${subject} 누구나 무장할 수 있습니다.`
    : `${subject} ${event.minLevel} 레벨부터 무장할 수 있습니다.`
}

function describeStatus(event: StatusResult): string {
  const { filled, empty } = healthBarParts(event.cells)
  return `${event.name} : [${filled}${empty}]`
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

// 사용자 시간대 24시간제 `YYYY-MM-DD HH:mm:ss`.
function formatLocalDateTime(ms: number): string {
  const d = new Date(ms)
  const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
  return `${date} ${time}`
}

function describeTime(event: TimeResult): string {
  const hour = event.gameHour
  const meridiem = hour > 11 ? '오후' : '오전'
  const clockHour = hour % 12 === 0 ? 12 : hour % 12
  return [
    `현재 시간: ${meridiem} ${clockHour}시.`,
    `실제 시간: ${formatLocalDateTime(event.realTimeMs)}.`,
  ].join('\n')
}

/**
 * 정보 명령 결과 한 행의 표시 문자열. undefined면 info:result·info:observed가 아니다(호출자가 다른 규칙으로
 * 그린다). selfCharacterId는 봐 방 결과에서 관찰자 본인을 점유자 줄에서 빼는 데 쓴다.
 */
export function describeInfoEvent(
  event: ServerEvent,
  selfCharacterId: string | null = null,
): string | undefined {
  if (event.type === 'info:observed') return describeLookEvent(event, selfCharacterId)
  if (event.type !== 'info:result') return undefined
  if (event.action === 'compare') return describeCompare(event)
  if (event.action === 'appraise') return describeAppraise(event)
  if (event.action === 'status') return describeStatus(event)
  if (event.action === 'time') return describeTime(event)
  if (event.action === 'look') return describeLookEvent(event, selfCharacterId)
  if (event.action === 'help' || event.action === 'welcome') return event.lines.join('\n')
  if (event.action === 'health') return describeHealth(event)
  if (event.action === 'info') return describeInfoSheet(event)
  // 누구·사용자검색 문구는 describeWhoEvent가 맡는다.
  if (event.action === 'who') return describeWho(event)
  return describeWhois(event)
}
