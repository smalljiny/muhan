import type { DoorAction, RoomNode, ServerEvent } from 'shared'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedFor, type ObserverBroadcastDeps } from '../observerBroadcast.js'

/** 따기 통지 단계 — 굴림 전 시도(`attempt`, 항상)와 성공(`success`). 그 밖의 action은 단계가 없다. */
export type DoorObservedPhase = 'attempt' | 'success'

/**
 * 문 명령 관찰자 통지 — 본인을 뺀 방 점유자에게 `world:doorObserved{action, actor, exit[, phase]}`
 * (오라클 `broadcast_rom(fd, …, "%M이 %s쪽 출구를 …")`, 스펙 §3.4).
 *
 * - 투명(PINVIS) 행위자는 감지(PDINVI) 못 하는 관찰자에게 보내지 않는다(D10, `actorObservedFor` #259 선례). 행위자
 *   flags는 송신 시점 값이라 은신 해제 뒤의 상태다.
 * - 행위자 이름이 해석되지 않으면(`undefined`·빈 문자열) 생략한다(presence 방송기 관례).
 * - 전송을 격리한다 — 던져도 삼키고 로그만 남겨 본인 응답을 막지 않는다(`hide.ts` 선례).
 *
 * 따 핸들러(`doorPick.ts`)도 같은 헬퍼를 쓰도록 명령 핸들러와 분리해 둔다(핸들러끼리 서로 import하지 않는다).
 */
export function notifyDoorObservers(
  deps: ObserverBroadcastDeps,
  room: RoomNode,
  actorId: string,
  observed: {
    readonly action: DoorAction
    readonly exit: string
    readonly phase?: DoorObservedPhase
  },
): void {
  const fields = { actorId, roomId: room.roomId, step: 'doorObserved' }
  isolateCall(safeLogError(deps.logger), fields, '문 명령 관찰자 통지 전송 실패', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const event: ServerEvent = {
      type: 'world:doorObserved',
      action: observed.action,
      actor: { characterId: actorId, name },
      exit: observed.exit,
      ...(observed.phase === undefined ? {} : { phase: observed.phase }),
    }
    deps.sendToRoom(
      room,
      actorObservedFor(deps.resolveActorFlags, event, actorId),
      new Set([actorId]),
    )
  })
}
