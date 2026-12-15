import type { RoomNode, ServerEvent, ServerEventPayload } from 'shared'
import { createRoomViewProjector, projectRoomView } from '../../world/roomView.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedFor, type ObserverBroadcastDeps } from '../observerBroadcast.js'

/**
 * 아이템 명령(줍기·버리기·넣기·꺼내기) 공용 관찰자 통지 헬퍼(D13).
 *
 * 줍기 핸들러가 갖고 있던 관찰자 전송·본인 방 뷰를 일반화해 네 핸들러가 같은 규칙을 쓴다 — 이름 미해석이면
 * 관찰 통지만 생략(presence 방송기 관례), 투명 행위자는 감지 못하는 관찰자를 건너뜀(#259 D1), 두 하위 단계는
 * 각각 격리(attack 핸들러 `sendToObservers` 선례).
 */

/** `item:observed`에서 판별자와 행위자 참조를 뺀 내용 — 행위자 참조는 헬퍼가 이름을 해석해 붙인다. */
export type ItemObservedPayload = Omit<ServerEventPayload<'item:observed'>, 'actor'>

/** 관찰자 전송 의존 — 방 송신기·이름 리졸버·flags 리졸버·격리 로거. 핸들러 deps의 부분집합이다. */
export type ItemObserverDeps = ObserverBroadcastDeps

/** 관찰자 전송 선택 — `roomView`가 거짓이면 방 바닥이 바뀌지 않은 명령(제물·넣기·꺼내기)이라 방 뷰를 보내지 않는다. */
export interface ItemObserverOptions {
  readonly roomView: boolean
}

/**
 * 본인을 뺀 방 점유자에게 `item:observed` → (`roomView`면) `world:room`을 보낸다. 이 함수는 던지지 않는다.
 *
 * 두 하위 단계를 **각각** 격리해 앞 단계 실패와 무관하게 뒤 단계를 실행한다. 로그 `step`은 `observed`·`room`이다.
 * 행위자 이름이 해석되지 않으면(`undefined`·빈 문자열) `item:observed`만 생략한다. 방 뷰는 수신자별 투영기로
 * 관찰자마다 숨은(PHIDDN)·감지 못하는 투명(PINVIS) 다른 점유자를 뺀다(#247, 본인은 남긴다 — D8).
 */
export function sendItemObservers(
  deps: ItemObserverDeps,
  room: RoomNode,
  actorId: string,
  observed: ItemObservedPayload,
  options: ItemObserverOptions,
): void {
  const logError = safeLogError(deps.logger)
  const exclude = new Set([actorId])
  const fields = { actorId, roomId: room.roomId, action: observed.action }

  isolateCall(logError, { ...fields, step: 'observed' }, '아이템 관찰자 통지 전송 실패', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const event: ServerEvent = {
      type: 'item:observed',
      actor: { characterId: actorId, name },
      ...observed,
    }
    // 투명 행위자는 감지 못하는 관찰자에게 보내지 않는다(#259 D1).
    deps.sendToRoom(room, actorObservedFor(deps.resolveActorFlags, event, actorId), exclude)
  })

  if (!options.roomView) return
  sendObserverRoomView(deps, room, actorId, observed.action)
}

/**
 * 본인을 뺀 방 점유자에게 관찰자 기준 `world:room`만 보낸다(격리, 로그 `step` `room`). 이 함수는 던지지 않는다.
 * 관찰 문구 없이 방 바닥만 바뀐 명령(아이템 사용 성향 튕김 — 원본 방 문구 없음)이 직접 부른다.
 */
export function sendObserverRoomView(
  deps: ItemObserverDeps,
  room: RoomNode,
  actorId: string,
  action: string,
): void {
  const logError = safeLogError(deps.logger)
  const fields = { actorId, roomId: room.roomId, action, step: 'room' }
  isolateCall(logError, fields, '아이템 관찰자 방 뷰 전송 실패', () => {
    // 투영기는 전송 1회에 하나다.
    const project = createRoomViewProjector(room, deps.resolveCharacterName, deps.resolveActorFlags)
    deps.sendToRoom(
      room,
      (observerId) => ({ type: 'world:room', ...project(observerId) }),
      new Set([actorId]),
    )
  })
}

/** 관찰자 `observerId` 기준 방 뷰 — 숨은(PHIDDN)·관찰자가 감지하지 못하는 투명(PINVIS) 다른 점유자를 뺀다(본인은 남긴다, D8). */
export function roomViewFor(
  deps: Pick<ItemObserverDeps, 'resolveCharacterName' | 'resolveActorFlags'>,
  room: RoomNode,
  observerId: string,
): ServerEvent {
  return {
    type: 'world:room',
    ...projectRoomView(room, deps.resolveCharacterName, {
      observerId,
      resolveActorFlags: deps.resolveActorFlags,
    }),
  }
}
