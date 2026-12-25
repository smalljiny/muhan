import type { ClientCommand, RoomNode } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { DropSelector } from '../../items/drop.js'
import { planWearAll, resolveWear, type WearResolution } from '../../items/equip.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, toDropSelector, type HandlerResult } from './itemHandlerCommon.js'
import {
  burnedEvents,
  commitEquipped,
  OBSERVED_ONLY,
  rejectContext,
  sendEquipObserved,
  toEquipJudgeBase,
} from './equipCommon.js'
import { WEAR_REJECT_MESSAGES } from './equipMessages.js'

/**
 * item:wear 핸들러 — 미착용 소지품 하나를 오라클 `wear`(command3.c:21-278) 순서·문구로 입는다(스펙 §3.1·§3.2·§3.3,
 * D5·D6·D12·D13·D17). `all`이면 미착용 소지품 중 입을 수 있는 것을 전부 입는다(`wear_all`, 287-477, D19).
 *
 * 판정(지목·게이트·점유물·`모두` 계획)은 순수 함수 `resolveWear`·`planWearAll`(`items/equip.ts`)이, 상태 변경은 공용 조각
 * (`equipCommon.ts`)이 맡는다. 핸들러는 라이브 조회·flags 합성·결과 사상만 한다.
 *
 * ## 처리 순서
 * narrow → 라이브 조회 → (`all`이면 은신 해제 → `planWearAll` — 지목 접기 앞) → 지목 접기(없으면 bad_payload) → 은신 해제
 * (command3.c:38, 판정 전이라 거부돼도 풀린다) → flags 1회 합성·착용 액터 → `resolveWear` → 결과 사상.
 *
 * ## 결과 사상(§3.2 본인 반환 순서 표)
 * - 착용 → 본인 `[inventory:updated, item:equipped{wear, [이름], wearflag}]`, 관찰자 `item:observed{wear, wearflag}`.
 *   `objectDirty` 1회, 등록 전투상태 재조립 1회(D12).
 * - 소각 → 본인 `[inventory:removed, item:burned{wear}]`, 관찰자 없음(오라클 방 문구 없음). `objectDeleted` 1회.
 * - 튕김 → 본인 `[item:bounced{wear}]`, 관찰자 `item:observed{bounce}`. 상태·마킹 불변(D6 — 원본은 소지품에 다시 넣는다).
 * - `모두` 착용 → 본인 `[inventory:updated{입은 것 전부}, item:equipped{wear, 소지품 순서 이름, wearflag:null}]`, 관찰자
 *   `item:observed{wear, wearflag:null}` 1회. 문서마다 `objectDirty`(소지품 순서), 재조립 1회. 건너뛴 후보는 그대로다.
 * - 거부(`모두` 빈 결과 포함) → `error{rule_rejected, 원문}` 1개(상관 키 반향). 문구는 `WEAR_REJECT_MESSAGES` 표만 쓴다.
 */

/** 판정 결과를 상태 변경·이벤트로 사상한다. `current`는 은신 해제 반환 엔트리다. */
function applyWearResolution(
  deps: ItemCommandDeps,
  current: LiveCharacter,
  room: RoomNode,
  resolution: WearResolution,
  command: { readonly id?: string; readonly selector: DropSelector },
): HandlerResult {
  switch (resolution.kind) {
    case 'rejected': {
      // 이름 지목 실패만 사용자가 친 인자를 보간한다.
      const input = command.selector.kind === 'name' ? command.selector.query : undefined
      const message = WEAR_REJECT_MESSAGES[resolution.code](rejectContext(resolution, input))
      return makeErrorEvent('rule_rejected', message, command.id)
    }
    case 'burned':
      return burnedEvents(deps, current, resolution.target, 'wear')
    case 'bounced': {
      const itemName = resolution.target.name
      const observed = { action: 'bounce', itemNames: [itemName], wearflag: null } as const
      sendEquipObserved(deps, room, current.character._id, observed, OBSERVED_ONLY)
      return { type: 'item:bounced', action: 'wear', itemName }
    }
    case 'equipped': {
      const head = { action: 'wear', wearflag: resolution.target.wearflag } as const
      return commitEquipped(deps, current, room, [resolution.object], head, command.id)
    }
  }
}

/**
 * `모두` 착용 — 은신 해제(command3.c:38은 `모두` 분기보다 앞이다, 빈 결과여도 풀린다) → flags 1회 합성 →
 * `planWearAll` → 빈 계획이면 `nothing-to-wear`, 아니면 입은 문서 전부를 한 번에 반영한다(재조립 1회).
 */
function wearAll(
  deps: ItemCommandDeps,
  actor: ActorContext,
  scope: { readonly live: LiveCharacter; readonly room: RoomNode },
  correlationId: string | undefined,
): HandlerResult {
  const current = deps.releaseStealth(actor.characterId) ?? scope.live
  const changed = planWearAll(toEquipJudgeBase(current, deps.now()))
  if (changed.length === 0) {
    const message = WEAR_REJECT_MESSAGES['nothing-to-wear']({})
    return makeErrorEvent('rule_rejected', message, correlationId)
  }
  const head = { action: 'wear', wearflag: null } as const
  return commitEquipped(deps, current, scope.room, changed, head, correlationId)
}

/** `item:wear{objectId | target(+ordinal) | all}` 명령 핸들러 팩토리. */
export function createWearHandler(deps: ItemCommandDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    if (command.type !== 'item:wear') return undefined

    const scope = resolveLiveScope(deps, actor.characterId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope

    // `모두` 착용 — 지목 접기 전에 가른다(toDropSelector는 id·이름이 없으면 undefined라 all을 접을 수 없다).
    if (command.all === true) return wearAll(deps, actor, { live, room }, command.id)
    const selector = toDropSelector(command)
    if (selector === undefined) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }

    // 은신 해제(command3.c:38) — 판정 전이라 거부돼도 풀린다. 이후 단계는 해제된 엔트리를 쓴다.
    const current = deps.releaseStealth(actor.characterId) ?? live
    const resolution = resolveWear({ ...toEquipJudgeBase(current, deps.now()), selector })
    return applyWearResolution(deps, current, room, resolution, { id: command.id, selector })
  }
}
