import type { RoomNode } from 'shared'

/** 로그 필드용 방 번호 — 읽기 자체가 던져도 로그를 남길 수 있게 격리한다. */
export function readRoomId(room: RoomNode): number | undefined {
  try {
    return room.roomId
  } catch {
    return undefined
  }
}
