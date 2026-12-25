import type { RoomNode, ServerEvent } from 'shared'
import { F_ISSET, PDMINV } from '../../world/hexFlags.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedForFlags, type ObserverBroadcastDeps } from '../observerBroadcast.js'

/** 귀환 관찰 통지 단계 — 출발 방 사라짐(`vanished`)·도착 방 나타남(`appeared`). */
export type RecallObservedPhase = Extract<ServerEvent, { type: 'world:recallObserved' }>['phase']

/**
 * 귀환 관찰자 통지 — 본인을 뺀 방 점유자에게 `world:recallObserved{actor, phase}`(오라클 `command1.c` 귀환의
 * 두 `broadcast_rom` — "%m님이 갑자기 사라집니다!"·"%m님이 갑자기 자욱한 연기와 함께 나타났습니다!", 스펙 §3.3).
 *
 * - 행위자 flags에 PDMINV가 있으면 보내지 않는다(원본 `if(!F_ISSET(ply_ptr,PDMINV))`, D5).
 * - 투명(PINVIS) 행위자는 감지(PDINVI) 못 하는 관찰자에게 보내지 않는다(`actorObservedForFlags`, D5). `actorFlags`는
 *   핸들러가 명령 시각으로 합성한 스냅샷이다 — 귀환은 은신·투명을 바꾸지 않으므로 두 통지가 같은 값을 쓴다.
 * - 은신(PHIDDN)은 억제하지 않는다(원본 판정 그대로, D5).
 * - 행위자 이름이 해석되지 않으면(`undefined`·빈 문자열) 생략한다(presence 방송기 관례).
 * - 전송을 격리한다 — 던져도 삼키고 로그만 남겨 재배치·본인 응답을 막지 않는다(`hide.ts` 선례).
 */
export function notifyRecallObserved(
  deps: ObserverBroadcastDeps,
  room: RoomNode,
  actorId: string,
  actorFlags: string,
  phase: RecallObservedPhase,
): void {
  if (F_ISSET(actorFlags, PDMINV)) return
  sendActorObserved(deps, room, actorId, actorFlags, {
    fields: { actorId, roomId: room.roomId, step: 'recallObserved', phase },
    failMessage: '귀환 관찰자 통지 전송 실패',
    build: (actor) => ({ type: 'world:recallObserved', actor, phase }),
  })
}

/**
 * 경계 관찰자 통지 — 본인을 뺀 방 점유자에게 `world:prepareObserved{actor}`(오라클 `command9.c:465`
 * `broadcast_rom` — "%M이 함정을 조심하며 갑니다.", 스펙 §3.4).
 *
 * - PDMINV는 억제하지 않는다(원본 :465는 PDMINV를 보지 않는다, D5).
 * - 투명(PINVIS) 행위자는 감지(PDINVI) 못 하는 관찰자에게 보내지 않는다(`actorObservedForFlags`, D5).
 * - 행위자 이름이 해석되지 않으면(`undefined`·빈 문자열) 생략하고, 전송을 격리한다(귀환 통지와 같다).
 */
export function notifyPrepareObserved(
  deps: ObserverBroadcastDeps,
  room: RoomNode,
  actorId: string,
  actorFlags: string,
): void {
  sendActorObserved(deps, room, actorId, actorFlags, {
    fields: { actorId, roomId: room.roomId, step: 'prepareObserved' },
    failMessage: '경계 관찰자 통지 전송 실패',
    build: (actor) => ({ type: 'world:prepareObserved', actor }),
  })
}

/**
 * 관찰자 통지 공통 뼈대 — 행위자 이름을 해석해(`undefined`·빈 문자열이면 생략) 이벤트를 만들고, 투명 행위자는
 * 감지 못 하는 관찰자에게서 빼고(`actorObservedForFlags`), 본인을 뺀 방 점유자에게 보낸다. 전송은 격리한다.
 */
function sendActorObserved(
  deps: ObserverBroadcastDeps,
  room: RoomNode,
  actorId: string,
  actorFlags: string,
  notice: {
    fields: Record<string, unknown>
    failMessage: string
    build: (actor: { characterId: string; name: string }) => ServerEvent
  },
): void {
  const { fields, failMessage, build } = notice
  isolateCall(safeLogError(deps.logger), fields, failMessage, () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const event = build({ characterId: actorId, name })
    deps.sendToRoom(
      room,
      actorObservedForFlags(deps.resolveActorFlags, event, actorId, actorFlags),
      new Set([actorId]),
    )
  })
}
