import type { RoomNode, ServerEvent } from 'shared'
import { isolateCall, safeLogError, type IsolateLogger } from './isolate.js'

/**
 * 방 송신기 — 한 방의 점유자 전원(선택적으로 `exclude` 제외)에게 같은 이벤트 객체를 보낸다.
 * presence 방송기·라운드 통지기·공격 핸들러가 공유하는 범용 송신 경로다.
 *
 * - 수신자는 호출 시점 `[...room.occupants]` 스냅샷에서 `exclude`를 뺀 전원이다. 전송 중 재진입으로
 *   점유 집합이 바뀌어도 대상은 흔들리지 않는다. `room.occupants`는 읽기만 한다.
 * - `event`가 이벤트 객체면 그 하나를 모든 수신자에게 그대로 보낸다. 수신자마다 페이로드가 다른 경로
 *   (관찰자별 `world:room` 점유자 은신 필터, #247)는 `(recipientId) => ServerEvent` 빌더를 넘긴다 —
 *   빌더는 exclude를 거친 수신자마다 한 번, 그 수신자의 격리 안에서 호출된다(새 송신 경로를 만들지 않는다).
 *   빌더가 `undefined`를 돌려주면 그 수신자를 **로그 없이** 건너뛴다 — 수신자별 가시성 판정(presence 투명
 *   필터 등, #229 PD6)이 "이 수신자에게는 보내지 않음"을 표시하는 정상 경로다. 빌더가 던진 경우만 실패로 남긴다.
 *   `world:room` 빌더는 전송마다 `createRoomViewProjector`(world/roomView.ts)를 1회 만들어 관찰자 무관 판정을
 *   수신자끼리 재사용한다 — 수신자마다 `projectRoomView`를 새로 부르면 점유자 플래그 합성이 O(N²)이 된다.
 * - 바인딩·소켓 유무 판단은 `sendToCharacter`가 맡는다. 송신기는 점유자를 걸러 내지 않는다.
 *
 * 예외 계약: 송신기는 **절대 예외를 밖으로 던지지 않는다**. 수신자별 빌드·전송 실패는 그 수신자만 건너뛰고
 * `{ err, characterId, roomId, eventType }`로 남긴다(`eventType`은 빌드된 이벤트의 type, 빌드 자체가
 * 실패하면 `'per-recipient'`). 순회 자체의 예외도 최후 방어선에서 삼켜 로그를 남긴다.
 */

export interface RoomBroadcastDeps {
  /** 한 캐릭터에게 이벤트 전송. 바인딩·소켓이 없으면 조용히 건너뛰는 것은 구현의 몫. */
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  /** 전송·순회 예외를 삼킬 때 흔적을 남긴다. */
  readonly logger: IsolateLogger
}

/**
 * 수신자별 이벤트 빌더 — 받는 캐릭터 id로 그 수신자에게 보낼 이벤트를 만든다.
 * `undefined`는 그 수신자를 로그 없이 건너뛴다는 표지다.
 */
export type RecipientEventBuilder = (recipientId: string) => ServerEvent | undefined

/** 빌더 경로에서 빌드 전(또는 빌드 실패)의 로그 `eventType` 표지. */
const PER_RECIPIENT_EVENT_TYPE = 'per-recipient'

export type SendToRoom = (
  room: RoomNode,
  event: ServerEvent | RecipientEventBuilder,
  exclude?: ReadonlySet<string>,
) => void

export function createRoomBroadcast(deps: RoomBroadcastDeps): SendToRoom {
  // 로깅 자체의 실패도 호출자로 새지 않게 삼킨다.
  const logError = safeLogError(deps.logger)

  /**
   * 수신자 한 명의 이벤트를 만든다. undefined면 이 수신자만 건너뛴다 — 빌더가 건너뛰기를 표시했거나(무로그),
   * 빌더가 던졌다(로그).
   */
  function buildFor(
    room: RoomNode,
    event: ServerEvent | RecipientEventBuilder,
    characterId: string,
  ): ServerEvent | undefined {
    if (typeof event !== 'function') return event
    let built: ServerEvent | undefined
    isolateCall(
      logError,
      { characterId, roomId: room.roomId, eventType: PER_RECIPIENT_EVENT_TYPE },
      '방 전송 이벤트 빌드 실패 — 이 수신자만 건너뛴다',
      () => {
        built = event(characterId)
      },
    )
    return built
  }

  return (room, event, exclude) => {
    try {
      for (const characterId of [...room.occupants]) {
        if (exclude?.has(characterId) === true) continue
        const built = buildFor(room, event, characterId)
        if (built === undefined) continue
        isolateCall(
          logError,
          { characterId, roomId: room.roomId, eventType: built.type },
          '방 전송 실패 — 이 수신자만 건너뛴다',
          () => deps.sendToCharacter(characterId, built),
        )
      }
    } catch (err) {
      // 최후 방어선 — 수신자별 격리 밖에서 난 예외(예: 점유자 순회)도 호출자로 새지 않게 한다.
      const eventType = typeof event === 'function' ? PER_RECIPIENT_EVENT_TYPE : event.type
      logError({ err, roomId: room.roomId, eventType }, '방 전송 실패')
    }
  }
}
