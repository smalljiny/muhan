import type { ServerEvent } from 'shared/protocol'

/** 이벤트 타입마다 그 타입의 이벤트 하나를 요구하는 표. 타입이 늘면 빠진 키가 컴파일 오류로 드러난다. */
export type ServerEventSampleMap = {
  readonly [T in ServerEvent['type']]: Extract<ServerEvent, { type: T }>
}
