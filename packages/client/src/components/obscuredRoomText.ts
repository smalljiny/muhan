// 어둠·실명으로 가려진 방(roomView.obscured)의 원문 문구 — 원본 display_rom(room.c:542,544)을 그대로 옮긴다
// (room-view-visibility-filter 스펙 D10). 방 패널(RoomPanel)·봐 로그(describeLookEvent)·world:room 로그
// 줄(describeEvent) 세 표시 지점이 obscuredRoomLines 하나를 같이 써서 문구가 갈라지지 않게 한다.
import type { ServerEvent } from 'shared/protocol'

/** 가림 표지 — 와이어 roomViewShape의 obscured 값. */
export type Obscured = NonNullable<Extract<ServerEvent, { type: 'world:room' }>['obscured']>

/** room.c:542 — 실명일 때만 찍는 첫 줄. */
export const BLIND_ROOM_TEXT = '당신은 눈이 멀어 아무것도 볼 수 없습니다.'
/** room.c:544 — 가려지면 늘 찍는 줄(실명이면 둘째 줄). */
export const DARK_ROOM_TEXT = '너무 어두워서 볼 수가 없습니다.'

const BLIND_LINES: readonly string[] = [BLIND_ROOM_TEXT, DARK_ROOM_TEXT]
const DARK_LINES: readonly string[] = [DARK_ROOM_TEXT]

/** 가림 표지별 표시 줄 — blind면 두 줄, dark면 한 줄. */
export function obscuredRoomLines(obscured: Obscured): readonly string[] {
  return obscured === 'blind' ? BLIND_LINES : DARK_LINES
}
