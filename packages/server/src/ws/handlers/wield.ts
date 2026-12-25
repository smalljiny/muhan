import type { ClientCommand, RoomNode } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import { resolveReady, type ReadyResolution } from '../../items/equip.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, toDropSelector, type HandlerResult } from './itemHandlerCommon.js'
import {
  bounceToFloor,
  burnedEvents,
  commitEquipped,
  rejectContext,
  toEquipJudgeBase,
} from './equipCommon.js'
import { READY_REJECT_MESSAGES } from './equipMessages.js'

/**
 * item:wield 핸들러 — 미착용 무기 하나를 오라클 `ready`(command3.c:691-851) 순서·문구로 WIELD 칸에 든다(스펙 §3.1·§3.2·
 * §3.3, D5·D6·D10·D12·D13·D17). `모두` 분기가 없어 `모두`도 이름으로 다룬다(D10).
 *
 * 판정(지목·게이트·점유물·귀속 소유)은 순수 함수 `resolveReady`(`items/equip.ts`)가, 상태 변경은 공용 조각
 * (`equipCommon.ts`)이 맡는다. 핸들러는 라이브 조회·flags 합성·결과 사상만 한다.
 *
 * ## 처리 순서
 * narrow → 라이브 조회 → 지목 접기(없으면 bad_payload) → 은신 해제(command3.c:707, 판정 전이라 거부돼도 풀린다) →
 * flags 1회 합성·착용 액터 → `resolveReady` → 결과 사상.
 *
 * ## 결과 사상(§3.2 본인 반환 순서 표)
 * - 무장 → 본인 `[inventory:updated, item:equipped{wield, [이름], wearflag:null}]`, 관찰자 `item:observed{wield}`.
 *   `objectDirty` 1회, 등록 전투상태 재조립 1회(D12 — 새 `weapon`이 무기 주사위를 싣는다).
 * - 소각 → 본인 `[inventory:removed, item:burned{wield}]`, 관찰자 없음(오라클 방 문구 없음). `objectDeleted` 1회.
 * - 튕김 → 본인 `[inventory:removed, item:bounced{wield}, world:room]`, 관찰자 `item:observed{bounce}` → `world:room`.
 *   무기는 방 바닥 끝으로 간다(D6). `objectDeleted` 1회, 재조립 없음.
 * - 거부 → `error{rule_rejected, 원문}` 1개(상관 키 반향). 문구는 `READY_REJECT_MESSAGES` 표만 쓴다.
 */

/** 판정 결과를 상태 변경·이벤트로 사상한다. `current`는 은신 해제 반환 엔트리다. */
function applyReadyResolution(
  deps: ItemCommandDeps,
  current: LiveCharacter,
  room: RoomNode,
  resolution: ReadyResolution,
  correlationId: string | undefined,
): HandlerResult {
  switch (resolution.kind) {
    case 'rejected': {
      const message = READY_REJECT_MESSAGES[resolution.code](rejectContext(resolution))
      return makeErrorEvent('rule_rejected', message, correlationId)
    }
    case 'burned':
      return burnedEvents(deps, current, resolution.target, 'wield')
    case 'bounced':
      return bounceToFloor(deps, current, room, resolution.target, 'wield')
    case 'equipped': {
      const head = { action: 'wield', wearflag: null } as const
      return commitEquipped(deps, current, room, [resolution.object], head, correlationId)
    }
  }
}

/** `item:wield{objectId | target(+ordinal)}` 명령 핸들러 팩토리. */
export function createWieldHandler(deps: ItemCommandDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    if (command.type !== 'item:wield') return undefined

    const scope = resolveLiveScope(deps, actor.characterId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope

    const selector = toDropSelector(command)
    if (selector === undefined) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }

    // 은신 해제(command3.c:707) — 판정 전이라 거부돼도 풀린다. 이후 단계는 해제된 엔트리를 쓴다.
    const current = deps.releaseStealth(actor.characterId) ?? live
    const resolution = resolveReady({
      ...toEquipJudgeBase(current, deps.now()),
      selector,
      actorName: current.character.name,
    })
    return applyReadyResolution(deps, current, room, resolution, command.id)
  }
}
