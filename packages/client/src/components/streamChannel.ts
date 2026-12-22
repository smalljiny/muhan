// 채널 분류·필터 — 이벤트 로그 줄을 채팅 채널 11개와 게임 줄로 나누고 끈 채널을 거르는 순수 함수
// (chat-channel-stream-filter 스펙 §3.2·§3.3).
// - 채팅 채널은 사람이 보낸 채팅과 서버 공지뿐이다. 명령 결과·방 상태·전투 등 그 밖은 'game'이고 늘 보인다(D3).
// - 타입 표는 희소 표 + 기본값 'game'이라 새 이벤트 타입이 이 파일을 건드리지 않는다. 분류 누락은
//   streamChannel.test.ts의 EXPECTED가 컴파일 오류로 드러낸다(D10·D12).
// - 다른 모듈에서는 타입만 import한다 — 클라 모듈 사이에 런타임 순환을 만들지 않는다.
import type { ServerEvent } from 'shared/protocol'

import type { LoggedEvent } from '../transport/wsClient'
import type { ChatSaidEvent } from './chatSaidParts'

/** 체크박스 순서·라벨 — 방 범위 → 개인 → 전역 → 서버 공지 순이다(D9). 채널 id의 단일 출처라 여기 없는 채널은 쓸 수 없다. */
export const CHAT_STREAM_CHANNELS = [
  { id: 'say', label: '말' },
  { id: 'pose', label: '표현' },
  { id: 'action', label: '감정표현' },
  { id: 'yell', label: '외침' },
  { id: 'tell', label: '이야기' },
  { id: 'group', label: '그룹말' },
  { id: 'family', label: '패거리말' },
  { id: 'marriage', label: '사랑말' },
  { id: 'broadcast', label: '잡담' },
  { id: 'cheer', label: '환호' },
  { id: 'notice', label: '공지' },
] as const satisfies readonly { id: string; label: string }[]

/** 사용자가 켜고 끌 수 있는 채팅 채널. */
export type ChatStreamChannel = (typeof CHAT_STREAM_CHANNELS)[number]['id']

/** 이벤트 로그 줄의 채널. 'game'은 토글이 없고 늘 보인다. */
export type StreamChannel = ChatStreamChannel | 'game'

type TypeOnlyEventType = Exclude<ServerEvent['type'], 'chat:said'>

// 키가 chat:said 채널 열거 전체라 열거가 늘면(예: 패거리말) 컴파일 오류가 난다(D10).
const SAID_CHANNEL: Readonly<Record<ChatSaidEvent['channel'], ChatStreamChannel>> = {
  say: 'say',
  yell: 'yell',
  pose: 'pose',
  broadcast: 'broadcast',
  cheer: 'cheer',
}

// chat:said를 뺀 채팅 채널 타입만 적는다. 여기 없는 타입은 'game'이다.
const CHAT_TYPE_CHANNEL: Readonly<Partial<Record<TypeOnlyEventType, ChatStreamChannel>>> = {
  // 외침의 인접 방 전파 — 같은 외침의 다른 수신자 줄이다(D4).
  'chat:yellEchoed': 'yell',
  'chat:tellSent': 'tell',
  'chat:told': 'tell',
  'group:said': 'group',
  'family:said': 'family',
  'marriage:said': 'marriage',
  'chat:acted': 'action',
  'chat:notice': 'notice',
}

/** 타입만으로 채널이 정해지는 이벤트의 채널. chat:said는 channel 값이 필요해 streamChannelOf로 본다. */
export function streamChannelOfType(type: TypeOnlyEventType): StreamChannel {
  return CHAT_TYPE_CHANNEL[type] ?? 'game'
}

/** 이벤트가 속한 채널. */
export function streamChannelOf(event: ServerEvent): StreamChannel {
  return event.type === 'chat:said' ? SAID_CHANNEL[event.channel] : streamChannelOfType(event.type)
}

/**
 * 본인이 보낸 줄인지 판정한다. 돌아온 줄이 유일한 송신 확인이라 채널을 꺼도 보여야 한다(D5).
 * 투명 화자(speakerCharacterId null)와 본인 id를 모르는 구간(selfCharacterId null)은 본인으로 보지 않는다.
 */
export function isSelfAuthored(event: ServerEvent, selfCharacterId: string | null): boolean {
  switch (event.type) {
    case 'chat:said':
      return selfCharacterId !== null && event.speakerCharacterId === selfCharacterId
    case 'chat:tellSent':
      return true
    case 'group:said':
    case 'family:said':
      return selfCharacterId !== null && event.speakerCharacterId === selfCharacterId
    case 'marriage:said':
      return event.direction === 'sent'
    case 'chat:acted':
      return event.perspective === 'actor'
    default:
      return false
  }
}

/**
 * 끈 채널의 줄을 거른다. 게임 줄과 본인이 보낸 줄은 늘 남는다.
 * 끈 채널이 없으면 입력 배열 참조를 그대로 돌려줘 기본 상태의 렌더 의미를 바꾸지 않는다.
 */
export function filterEventStream(
  events: readonly LoggedEvent[],
  hidden: ReadonlySet<ChatStreamChannel>,
  selfCharacterId: string | null,
): readonly LoggedEvent[] {
  if (hidden.size === 0) return events
  return events.filter(({ event }) => {
    const channel = streamChannelOf(event)
    return channel === 'game' || !hidden.has(channel) || isSelfAuthored(event, selfCharacterId)
  })
}
