import type { BankObservedEvent, RoomNode, ServerEvent } from 'shared'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedFor, type ObserverBroadcastDeps } from '../observerBroadcast.js'

/** 관찰 통지 action — 보관(store)·받아(retrieve). 목록·금화 명령은 관찰 통지가 없다(D17). */
export type BankObservedAction = BankObservedEvent['action']

/**
 * 은행 물품 명령 관찰자 통지 — 본인을 뺀 방 점유자에게 `bank:observed{action, actor, items}`(스펙 §3.2, 오라클
 * bank.c:181·:252·:475·:583 `broadcast_rom`). 규칙은 상점 관찰(`notifyShopObservers`)과 같다.
 *
 * - 투명(PINVIS) 행위자는 감지(PDINVI) 못 하는 관찰자에게 보내지 않는다(`actorObservedFor`). 은행 명령은 은신을
 *   풀지 않으므로 행위자 flags는 명령 전 그대로다(D17).
 * - 행위자 이름이 해석되지 않거나(`undefined`·빈 문자열) 옮긴 물건 이름이 없으면 생략한다.
 * - 전송을 격리한다 — 던져도 삼키고 로그만 남겨 본인 결과를 막지 않는다.
 */
export function notifyBankObservers(
  deps: ObserverBroadcastDeps,
  room: RoomNode,
  actorId: string,
  observed: { readonly action: BankObservedAction; readonly items: readonly string[] },
): void {
  if (observed.items.length === 0) return
  const fields = { actorId, roomId: room.roomId, step: 'bankObserved' }
  isolateCall(safeLogError(deps.logger), fields, '은행 명령 관찰자 통지 전송 실패', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const event: ServerEvent = {
      type: 'bank:observed',
      action: observed.action,
      actor: { characterId: actorId, name },
      items: [...observed.items],
    }
    deps.sendToRoom(
      room,
      actorObservedFor(deps.resolveActorFlags, event, actorId),
      new Set([actorId]),
    )
  })
}
