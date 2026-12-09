/**
 * 방 입·퇴장 통지(presence) 문맥 타입과 `announce` 판정 순수 함수.
 *
 * 원본 근거 (`legacy/muhan/src`):
 * - 이동 퇴장 — `command2.c` `move()`: `"%M이 %s쪽으로 갔습니다."`를 출발 방의 다른 플레이어에게
 *   보내며, 이동자가 DM 투명(`PDMINV`)이면 보내지 않는다.
 * - 도착 — `room.c` `add_ply_rom()`: `"%M%j 도착하였습니다."`를 도착 방의 다른 플레이어에게 보내며,
 *   이동자가 DM 투명(`PDMINV`) 또는 은신(`PHIDDN`)이면 보내지 않는다. 이동 도착과 접속 진입이 같은
 *   함수를 지나므로 `moved-in`과 `entered`는 같은 규칙을 따른다.
 * - 접속 종료 — `player.c` `uninit_ply()`: 방 메시지가 없다. 그래서 `exited`는 항상 억제한다.
 *
 * 이동 퇴장은 은신(`PHIDDN`)을 억제하지 않고 도착만 억제한다. 원본 그대로의 비대칭이다(as-shipped).
 *
 * 판정은 두 단계다.
 * - **전달 여부(`isPresenceListed`)** — 숨은 주체(`PHIDDN`)의 등장(`moved-in`·`entered`)과 종료(`exited`)는
 *   이벤트 자체를 보내지 않는다. 이벤트가 `subject`(characterId·name)를 싣고 클라이언트는 `announce`와
 *   무관하게 그 사람을 점유자 목록에 넣으므로, `announce`만 false로 보내면 숨은 사람의 이름이 샌다(#247 PD1).
 *   종료는 원본 `uninit_ply()`가 방에 알리지 않고, 숨은 사람은 관찰자 목록에 이미 없으므로(`concealed`·
 *   방 뷰 필터) 보낼 이유가 없다. 출발(`moved-out`)은 원본 `move()`대로 PHIDDN과 무관하게 보내고,
 *   은신 전이(`concealed`·`revealed`)도 보낸다.
 * - **문장 여부(`isPresenceAnnounced`)** — 전달하는 이벤트의 원본 메시지 표시 여부. `PDMINV` 억제는
 *   이벤트를 막지 않고 `announce`만 false로 만든다(PDMINV 목록 필터는 #129 몫).
 *
 * 은신 전이(`concealed`·`revealed`)는 같은 방에서 숨어 성공·은신 해제로 관찰자 목록이 바뀌는 델타다.
 * 원본에 목록 변화 문장이 없으므로 `announce`는 항상 false다.
 *
 * 만료(`hidden.until < now`)는 PHIDDN을 끄지만 그 순간 전이 델타를 보내지 않는다. 만료된 `hidden`이 남은
 * 캐릭터가 해제 지점 명령을 실행하면 해제 헬퍼(`ws/stealthRelease.ts`)가 `hidden`을 정리하며 `revealed`를
 * 보내 관찰자 목록에 복귀시킨다. 행동 없는 순수 만료는 관찰자의 다음 `world:room`까지 목록 반영이 늦다.
 * 판정은 주체 플래그만 보고 수신자를 받지 않는다 — 받는 사람별 가시성은 이 모듈의 범위가 아니다.
 */
import type { ExitEdge, RoomNode } from 'shared'
import { F_ISSET, PDMINV, PHIDDN } from './hexFlags.js'
// type-only import라 tryMove.ts와의 순환은 컴파일 시 지워진다.
import type { MoveActor, MoveMode } from './tryMove.js'

/** 점유 변화 종류 — `world:presence` 이벤트의 `change`와 같은 값. */
export type PresenceChange =
  'moved-out' | 'moved-in' | 'entered' | 'exited' | PresenceVisibilityChange

/** 은신 전이 변화 — 같은 방에서 숨어 성공(`concealed`)·은신 해제(`revealed`). */
export type PresenceVisibilityChange = 'concealed' | 'revealed'

/** 퇴장 방송 문맥 — 이동 퇴장(모드·사용 출구 포함) 또는 세션 종료로 인한 점유 해제. */
export type PresenceLeaveContext =
  | { readonly change: 'moved-out'; readonly mode: MoveMode; readonly exit: ExitEdge }
  | { readonly change: 'exited' }

/** 도착 방송 문맥 — 이동 도착(모드·사용 출구 포함) 또는 접속 진입으로 인한 점유. */
export type PresenceJoinContext =
  | { readonly change: 'moved-in'; readonly mode: MoveMode; readonly exit: ExitEdge }
  | { readonly change: 'entered' }

/**
 * 이동자 플래그(hex string)와 변화 종류로 원본 메시지 표시 여부(`announce`)를 판정한다.
 *
 * | change | false가 되는 조건 |
 * |---|---|
 * | moved-out | PDMINV |
 * | moved-in, entered | PDMINV 또는 PHIDDN |
 * | exited, concealed, revealed | 항상 |
 */
export function isPresenceAnnounced(flags: string, change: PresenceChange): boolean {
  switch (change) {
    case 'moved-out':
      return !F_ISSET(flags, PDMINV)
    case 'moved-in':
    case 'entered':
      return !F_ISSET(flags, PDMINV) && !F_ISSET(flags, PHIDDN)
    case 'exited':
    case 'concealed':
    case 'revealed':
      return false
  }
}

/**
 * 주체 플래그(hex string)와 변화 종류로 이벤트를 다른 관찰자에게 보낼지 판정한다.
 *
 * | change | false가 되는 조건 |
 * |---|---|
 * | moved-in, entered, exited | PHIDDN |
 * | moved-out, concealed, revealed | 없음 |
 */
export function isPresenceListed(flags: string, change: PresenceChange): boolean {
  switch (change) {
    case 'moved-in':
    case 'entered':
    case 'exited':
      return !F_ISSET(flags, PHIDDN)
    case 'moved-out':
    case 'concealed':
    case 'revealed':
      return true
  }
}

/** 전송이 연결되지 않은 호출자의 기본 퇴장 방송 — no-op. */
export const noopBroadcastLeave = (
  _room: RoomNode,
  _actor: MoveActor,
  _ctx: PresenceLeaveContext,
): void => {}

/** 전송이 연결되지 않은 호출자의 기본 도착 방송 — no-op. */
export const noopBroadcastJoin = (
  _room: RoomNode,
  _actor: MoveActor,
  _ctx: PresenceJoinContext,
): void => {}
