import type { RoomNode, ServerEvent } from 'shared'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedFor, type ObserverBroadcastDeps } from '../observerBroadcast.js'

/** `shop:observed` 이벤트 타입 — 와이어 스키마에서 파생한다. */
type ShopObservedEvent = Extract<ServerEvent, { type: 'shop:observed' }>

/** 관찰 통지 action — 품목(list)은 관찰 통지가 없다. */
export type ShopObservedAction = ShopObservedEvent['action']

/** 수리 통지 단계 — 건네는 장면(`handover`)과 파손(`broken`). 수리에서만 싣는다. */
export type ShopObservedPhase = NonNullable<ShopObservedEvent['phase']>

/**
 * 상점 명령 관찰자 통지 — 본인을 뺀 방 점유자에게 `shop:observed{action, actor, item[, phase]}`(스펙 §3.2,
 * `notifyDoorObservers` 선례).
 *
 * - 투명(PINVIS) 행위자는 감지(PDINVI) 못 하는 관찰자에게 보내지 않는다(`actorObservedFor`). 행위자 flags는
 *   송신 시점 값이라 은신 해제 뒤의 상태다.
 * - 행위자 이름이 해석되지 않으면(`undefined`·빈 문자열) 생략한다(presence 방송기 관례).
 * - 전송을 격리한다 — 던져도 삼키고 로그만 남겨 본인 응답을 막지 않는다. 수신자별 실패는 방 송신기가
 *   그 수신자만 건너뛰고 나머지에게 계속 보낸다.
 */
export function notifyShopObservers(
  deps: ObserverBroadcastDeps,
  room: RoomNode,
  actorId: string,
  observed: {
    readonly action: ShopObservedAction
    readonly item: string
    readonly phase?: ShopObservedPhase
  },
): void {
  const fields = { actorId, roomId: room.roomId, step: 'shopObserved' }
  isolateCall(safeLogError(deps.logger), fields, '상점 명령 관찰자 통지 전송 실패', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const event: ServerEvent = {
      type: 'shop:observed',
      action: observed.action,
      actor: { characterId: actorId, name },
      item: observed.item,
      ...(observed.phase === undefined ? {} : { phase: observed.phase }),
    }
    deps.sendToRoom(
      room,
      actorObservedFor(deps.resolveActorFlags, event, actorId),
      new Set([actorId]),
    )
  })
}
