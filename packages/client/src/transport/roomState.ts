import type { ServerEventPayload } from 'shared/protocol'

/**
 * 방 서브상태 — world:room 페이로드(`ServerEventPayload`)에서 전송 메타 refresh를 뺀 형태다. 서버의 `RoomView`와 같은
 * shared 계약 파생이라 와이어 계약이 바뀌면 양쪽이 함께 타입 에러로 드러난다.
 */
export type RoomState = Omit<ServerEventPayload<'world:room'>, 'refresh'>
