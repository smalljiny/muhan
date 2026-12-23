import type { RoomNode, ServerEvent } from 'shared'
import { isolateCall, safeLogError } from './isolate.js'
import { actorObservedForFlags } from './observerBroadcast.js'
import type { SearchTrackHandlerDeps } from './searchTrackDeps.js'

/** 관찰 이벤트의 행위자 표기(`occupantRef`). */
type ObservedActor = { readonly characterId: string; readonly name: string }

/**
 * 검색·추적 공용 관찰자 통지 — 본인을 뺀 방 전원에게 `build(actor)` 이벤트를 보낸다. 행위자가 투명하면 PDINVI
 * 없는 관찰자를 건너뛴다(D11, `hide.ts` 선례). 이름 미해석이면 보내지 않고, 송신 실패는 격리한다.
 */
export function notifySearchTrackObservers(
  deps: SearchTrackHandlerDeps,
  room: RoomNode,
  actorId: string,
  actorFlags: string,
  log: { readonly step: string; readonly message: string },
  build: (actor: ObservedActor) => ServerEvent,
): void {
  const logFields = { actorId, roomId: room.roomId, step: log.step }
  isolateCall(safeLogError(deps.logger), logFields, log.message, () => {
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
