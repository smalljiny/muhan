import type { RoomNode, ServerEvent } from 'shared'
import { isolateCall, safeLogError, type IsolateLogger } from './isolate.js'

/**
 * 방 송신기 — 한 방의 점유자 전원(선택적으로 `exclude` 제외)에게 같은 이벤트 객체를 보낸다.
 * presence 방송기·라운드 통지기·공격 핸들러가 공유하는 범용 송신 경로다.
 *
 * - 수신자는 호출 시점 `[...room.occupants]` 스냅샷에서 `exclude`를 뺀 전원이다. 전송 중 재진입으로
 *   점유 집합이 바뀌어도 대상은 흔들리지 않는다. `room.occupants`는 읽기만 한다.
 * - 이벤트 객체는 한 번 만들어진 것을 모든 수신자에게 그대로 보낸다. 받는 사람별 가시성 필터는 #129 몫이다.
 * - 바인딩·소켓 유무 판단은 `sendToCharacter`가 맡는다. 송신기는 점유자를 걸러 내지 않는다.
 *
 * 예외 계약: 송신기는 **절대 예외를 밖으로 던지지 않는다**. 수신자별 전송 실패는 그 수신자만 건너뛰고
 * `{ err, characterId, roomId, eventType }`로 남긴다. 순회 자체의 예외도 최후 방어선에서 삼켜 로그를 남긴다.
 */

export interface RoomBroadcastDeps {
  /** 한 캐릭터에게 이벤트 전송. 바인딩·소켓이 없으면 조용히 건너뛰는 것은 구현의 몫. */
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  /** 전송·순회 예외를 삼킬 때 흔적을 남긴다. */
  readonly logger: IsolateLogger
}

export type SendToRoom = (
  room: RoomNode,
  event: ServerEvent,
  exclude?: ReadonlySet<string>,
) => void

export function createRoomBroadcast(deps: RoomBroadcastDeps): SendToRoom {
  // 로깅 자체의 실패도 호출자로 새지 않게 삼킨다.
  const logError = safeLogError(deps.logger)

  return (room, event, exclude) => {
    try {
      for (const characterId of [...room.occupants]) {
        if (exclude?.has(characterId) === true) continue
        isolateCall(
          logError,
          { characterId, roomId: room.roomId, eventType: event.type },
          '방 전송 실패 — 이 수신자만 건너뛴다',
          () => deps.sendToCharacter(characterId, event),
        )
      }
    } catch (err) {
      // 최후 방어선 — 수신자별 격리 밖에서 난 예외(예: 점유자 순회)도 호출자로 새지 않게 한다.
      logError({ err, roomId: room.roomId, eventType: event.type }, '방 전송 실패')
    }
  }
}
