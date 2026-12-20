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
  const fields = { actorId, roomId: room.roomId, step: 'recallObserved', phase }
  isolateCall(safeLogError(deps.logger), fields, '귀환 관찰자 통지 전송 실패', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const event: ServerEvent = {
      type: 'world:recallObserved',
      actor: { characterId: actorId, name },
      phase,
    }
    deps.sendToRoom(
      room,
      actorObservedForFlags(deps.resolveActorFlags, event, actorId, actorFlags),
      new Set([actorId]),
    )
  })
}
