// 결혼·이혼·사랑말 이벤트의 로그 문구를 만드는 순수 함수(marriage-commands 스펙 §3.6·§3.7).
// describeEvent는 위임만 한다. 원문은 command11.c:1112-1339이고 문구는 shared `MARRIAGE_TEXT`가 단일 출처다.
// - 결과·통지 문구에는 `님`이 들어 있어 이름만 넘긴다.
// - 사랑말은 원본이 `%M`으로 찍어(:1265·:1271) `이름님`, 가려져 null이면 `누군가`를 넘긴다.
import {
  MARRIAGE_TEXT,
  type MarriageNotice,
  type MarriageResult,
  type ServerEvent,
} from 'shared/protocol'

type MarriageSaidEvent = Extract<ServerEvent, { type: 'marriage:said' }>

const HIDDEN_NAME = '누군가'

function describeResult(result: MarriageResult): string {
  switch (result.kind) {
    case 'proposed':
    case 'accepted':
    case 'divorced':
      return MARRIAGE_TEXT[result.kind](result.name)
    case 'proposalCancelled':
    case 'divorceRequested':
    case 'divorceCancelled':
    case 'spouseGone':
      return MARRIAGE_TEXT[result.kind]
  }
}

function describeNotice(notice: MarriageNotice): string {
  return MARRIAGE_TEXT[notice.kind](notice.name)
}

function describeSaid({ direction, name, text }: MarriageSaidEvent): string {
  const shown = name === null ? HIDDEN_NAME : `${name}님`
  return direction === 'sent'
    ? MARRIAGE_TEXT.saidSent(shown, text)
    : MARRIAGE_TEXT.saidReceived(shown, text)
}

/** 결혼·이혼·사랑말 이벤트면 표시 문구를, 아니면 undefined를 돌려준다. */
export function describeMarriageEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'marriage:result':
      return describeResult(event.result)
    case 'marriage:notice':
      return describeNotice(event.notice)
    case 'marriage:said':
      return describeSaid(event)
    default:
      return undefined
  }
}
