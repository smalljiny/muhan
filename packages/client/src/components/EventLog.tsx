// 수신 ServerEvent를 수신 순서대로 표시하는 경량 로그 뷰. props 주입 방식 — WsClient를 직접 참조하지 않아
// 순수 렌더 테스트가 가능하다.
// - 기록은 WsClient가 최근 EVENT_LOG_LIMIT건으로 상한을 둔 LoggedEvent 배열이다.
// - 행 키는 WsClient가 매긴 seq다 — 상한으로 앞 항목이 빠져도 남은 행의 키가 유지된다.
// - 각 행은 메모된 EventLogRow이고 표시 문자열은 useMemo로 계산한다. 같은 마운트에서 유지되는 행은 새
//   이벤트가 덧붙어도 다시 직렬화하지 않는다. App의 entered/resumed 분기를 벗어났다가 돌아와 다시
//   마운트되는 경우는 이 보장 밖이다(전 행을 한 번 다시 계산한다).
// - 표시 문자열 규칙(world:room 요약 등)은 describeEvent를 따른다.
// - selfCharacterId(기본 null)는 각 행의 describeEvent로 넘겨 combat:aggro 표적이 자신인지 가리는 데 쓴다.
// - describeEvent가 null을 돌려준 이벤트(진입 소지품 스냅샷 등 상태 동기화 전용)는 행을 그리지 않는다.
// - character:options(설정 목록)·shop:list(상점 품목)·merchant:list(몬스터 상점 선택 목록)·info:result(비교·
//   상태·시간 결과) 등의 행 <code>에만 white-space: pre-wrap을 건다 — 여러 줄과 정렬 공백을 접지 않기 위해서다(D13·
//   shop-commands §3.6·monster-shop-purchase §3.6·info-compare-status-time §3.2). character:title·
//   character:described(칭호·묘사 확인 줄)도 연속 공백을 그대로 보이려고 건다. 전체 목록은 MULTILINE_EVENT_TYPES다.
//   다른 행은 style을 두지 않아 기존 표시(공백 접힘)가 그대로다.
// - info:result 중 action 'status'(체력 막대) 행만 <li>에 색 단계 클래스 `hp-bar-<tier>`와 같은 단계의 인라인
//   글자색(HP_BAR_TIER_COLOR)을 건다. 클라이언트에 스타일시트가 없어 클래스는 계약 훅이고 색은 인라인이
//   맡는다(계획 P5). 원본(creature.c:910-940)은 막대 안만 칠하지만 이 포트는 행 전체에 건다(스펙 §3.2).
//   다른 행의 <li>에는 클래스·style을 두지 않는다.
// - chat:said 행은 ChatSaidLine으로 화자 이름을 본문과 다른 요소로 그린다 — 본문의 머리말 흉내가 화자로 보이지 않게 한다.
import { memo, useMemo } from 'react'
import type { HpBarTier, ServerEvent } from 'shared/protocol'

import type { LoggedEvent } from '../transport/wsClient'
import { ChatSaidLine } from './ChatSaidLine'
import { describeEvent } from './describeEvent'

export interface EventLogProps {
  events: readonly LoggedEvent[]
  selfCharacterId?: string | null
}

interface EventLogRowProps {
  event: ServerEvent
  selfCharacterId: string | null
}

// 렌더마다 새 객체를 만들지 않게 모듈 상수로 둔다.
const PRESERVE_WHITESPACE = { whiteSpace: 'pre-wrap' } as const
// 개행·정렬 공백을 보존하는 행의 이벤트 타입.
const MULTILINE_EVENT_TYPES: ReadonlySet<ServerEvent['type']> = new Set([
  'character:options',
  'alias:table',
  'shop:list',
  'merchant:list',
  'info:result',
  'bank:result',
  'bank:list',
  'mail:composing',
  'mail:letters',
  'memo:delivered',
  'board:listing',
  'board:article',
  // 가려진 방(obscured)의 실명·어둠 두 줄(describeEvent).
  'world:room',
  'finger:result',
  'vote:composing',
  'group:members',
  // 대장을 바꾼 두 줄(describeGroupEvent).
  'group:followed',
  // 패거리 대화·결과·통지·목록의 여러 줄과 정렬 공백(describeFamilyEvent).
  'family:composing',
  'family:result',
  'family:listing',
  'family:notice',
  'family:newsShown',
  // 칭호·묘사 확인 줄 — 원본이 쓴 공백을 그대로 찍는다(alias.c:344·command12.c:496).
  'character:title',
  'character:described',
])
// 체력 막대 색 단계별 글자색 — 원본 display_status의 ANSI 색(creature.c:906-916)에 대응한다(계획 P5).
const HP_BAR_TIER_COLOR: Readonly<Record<HpBarTier, string>> = {
  cyan: 'darkcyan',
  green: 'green',
  yellow: 'darkgoldenrod',
  magenta: 'darkmagenta',
  red: 'red',
}
// 단계별 인라인 style도 렌더마다 새로 만들지 않게 미리 만든다.
const HP_BAR_TIER_STYLE: Readonly<Record<HpBarTier, { readonly color: string }>> = {
  cyan: { color: HP_BAR_TIER_COLOR.cyan },
  green: { color: HP_BAR_TIER_COLOR.green },
  yellow: { color: HP_BAR_TIER_COLOR.yellow },
  magenta: { color: HP_BAR_TIER_COLOR.magenta },
  red: { color: HP_BAR_TIER_COLOR.red },
}

// 체력 막대(info:result status) 행의 색 단계. 그 밖의 행은 undefined다.
function hpBarTierOf(event: ServerEvent): HpBarTier | undefined {
  return event.type === 'info:result' && event.action === 'status' ? event.tier : undefined
}

const EventLogRow = memo(function EventLogRow({ event, selfCharacterId }: EventLogRowProps) {
  const text = useMemo(() => describeEvent(event, selfCharacterId), [event, selfCharacterId])
  if (text === null) return null
  const tier = hpBarTierOf(event)
  return (
    <li
      className={tier === undefined ? undefined : `hp-bar-${tier}`}
      style={tier === undefined ? undefined : HP_BAR_TIER_STYLE[tier]}
    >
      <span>{event.type}</span>{' '}
      <code style={MULTILINE_EVENT_TYPES.has(event.type) ? PRESERVE_WHITESPACE : undefined}>
        {event.type === 'chat:said' ? <ChatSaidLine event={event} /> : text}
      </code>
    </li>
  )
})

export function EventLog({ events, selfCharacterId = null }: EventLogProps) {
  return (
    <ul aria-label="이벤트 로그">
      {events.map(({ seq, event }) => (
        <EventLogRow key={seq} event={event} selfCharacterId={selfCharacterId} />
      ))}
    </ul>
  )
}
