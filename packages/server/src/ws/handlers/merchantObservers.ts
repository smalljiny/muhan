import type { RoomNode, ServerEvent } from 'shared'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedFor, type ObserverBroadcastDeps } from '../observerBroadcast.js'

/**
 * 몬스터 상점 구입 관찰자 통지 — 본인을 뺀 방 점유자에게 `merchant:observed{actor, merchant, item, amount}`
 * (스펙 §3.5, 원본 c10:581 `broadcast_rom`, `notifyShopObservers` 선례). 선택은 관찰 통지가 없다.
 *
 * - 투명(PINVIS) 행위자는 감지(PDINVI) 못 하는 관찰자에게 보내지 않는다(`actorObservedFor`).
 * - 행위자 이름이 해석되지 않으면(`undefined`·빈 문자열) 생략한다(presence 방송기 관례).
 * - 전송을 격리한다 — 던져도 삼키고 로그만 남겨 본인 응답을 막지 않는다. 수신자별 실패는 방 송신기가
 *   그 수신자만 건너뛰고 나머지에게 계속 보낸다.
 */
export function notifyMerchantObservers(
  deps: ObserverBroadcastDeps,
  room: RoomNode,
  actorId: string,
  purchase: { readonly merchant: string; readonly item: string; readonly amount: number },
): void {
  const fields = { actorId, roomId: room.roomId, step: 'merchantObserved' }
  isolateCall(safeLogError(deps.logger), fields, '몬스터 상점 관찰자 통지 전송 실패', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const event: ServerEvent = {
      type: 'merchant:observed',
      actor: { characterId: actorId, name },
      merchant: purchase.merchant,
      item: purchase.item,
      amount: purchase.amount,
    }
    deps.sendToRoom(
      room,
      actorObservedFor(deps.resolveActorFlags, event, actorId),
      new Set([actorId]),
    )
  })
}
