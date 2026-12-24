import type { ClientCommand, RoomNode } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import { resolveHold, type HoldResolution } from '../../items/equip.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, toDropSelector, type HandlerResult } from './itemHandlerCommon.js'
import { bounceToFloor, commitEquipped, rejectContext, toEquipJudgeBase } from './equipCommon.js'
import { HOLD_REJECT_MESSAGES } from './equipMessages.js'

/**
 * item:hold 핸들러 — 미착용 물건 하나를 오라클 `hold`(command3.c:860-951) 순서·문구로 HELD 칸(slot 16)에 둔다(스펙
 * §3.1·§3.2·§3.3, D5·D6·D12·D13·D17). WIELD 무기도 쥘 수 있다. `모두` 분기가 없어 `모두`도 이름으로 다룬다(D10).
 *
 * 판정(지목·게이트)은 순수 함수 `resolveHold`(`items/equip.ts`)가, 상태 변경은 공용 조각(`equipCommon.ts`)이 맡는다.
 * 핸들러는 라이브 조회·flags 합성·결과 사상만 한다.
 *
 * ## 처리 순서
 * narrow → 라이브 조회 → 지목 접기(없으면 bad_payload) → 은신 해제(command3.c:875, 판정 전이라 거부돼도 풀린다) →
 * flags 1회 합성·착용 액터 → `resolveHold` → 결과 사상.
 *
 * ## 결과 사상(§3.2 본인 반환 순서 표)
 * - 쥠 → 본인 `[inventory:updated, item:equipped{hold, [이름], wearflag:null}]`, 관찰자 `item:observed{hold}`.
 *   `objectDirty` 1회, 등록 전투상태 재조립 1회(D12, §3.7 장비 반영 시점 divergence).
 * - 튕김 → 본인 `[inventory:removed, item:bounced{hold}, world:room]`, 관찰자 `item:observed{bounce}` → `world:room`.
 *   물건은 방 바닥 끝으로 간다(D6). `objectDeleted` 1회, 재조립 없음.
 * - 거부 → `error{rule_rejected, 원문}` 1개(상관 키 반향). 문구는 `HOLD_REJECT_MESSAGES` 표만 쓴다.
 * - 소각 없음 — holdGate에 소각 코드가 없다.
 */

/** 판정 결과를 상태 변경·이벤트로 사상한다. `current`는 은신 해제 반환 엔트리다. */
function applyHoldResolution(
  deps: ItemCommandDeps,
  current: LiveCharacter,
  room: RoomNode,
  resolution: HoldResolution,
  correlationId: string | undefined,
): HandlerResult {
  switch (resolution.kind) {
    case 'rejected': {
      const message = HOLD_REJECT_MESSAGES[resolution.code](rejectContext(resolution))
      return makeErrorEvent('rule_rejected', message, correlationId)
    }
    case 'bounced':
      return bounceToFloor(deps, current, room, resolution.target, 'hold')
    case 'equipped': {
      const head = { action: 'hold', wearflag: null } as const
      return commitEquipped(deps, current, room, [resolution.object], head, correlationId)
    }
  }
}

/** `item:hold{objectId | target(+ordinal)}` 명령 핸들러 팩토리. */
export function createHoldHandler(deps: ItemCommandDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    if (command.type !== 'item:hold') return undefined

    const scope = resolveLiveScope(deps, actor.characterId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope

    const selector = toDropSelector(command)
    if (selector === undefined) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }

    // 은신 해제(command3.c:875) — 판정 전이라 거부돼도 풀린다. 이후 단계는 해제된 엔트리를 쓴다.
    const current = deps.releaseStealth(actor.characterId) ?? live
    const resolution = resolveHold({ ...toEquipJudgeBase(current, deps.now()), selector })
    return applyHoldResolution(deps, current, room, resolution, command.id)
  }
}
