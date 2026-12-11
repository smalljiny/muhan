import type { ClientCommand, RoomNode } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import { composeCharacterFlags } from '../../character/flags.js'
import type { DropSelector } from '../../items/drop.js'
import { planWearAll, resolveWear, type WearResolution } from '../../items/equip.js'
import { toWearActor } from '../../items/wearActor.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, toDropSelector, type HandlerResult } from './itemHandlerCommon.js'
import { burnObject, commitEquipChange, OBSERVED_ONLY, sendEquipObserved } from './equipCommon.js'
import { WEAR_REJECT_MESSAGES, type RejectMessageContext } from './equipMessages.js'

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

/** 거부 결과의 원문 — 이름 지목 실패는 사용자가 친 인자를, 그 밖은 대상·점유물 이름을 보간한다. */
function rejectMessage(
  resolution: Extract<WearResolution, { kind: 'rejected' }>,
  selector: DropSelector,
): string {
  const ctx: RejectMessageContext = {
    input: selector.kind === 'name' ? selector.query : undefined,
    itemName: 'target' in resolution ? resolution.target.name : undefined,
    occupantName: 'occupant' in resolution ? resolution.occupant.name : undefined,
  }
  return WEAR_REJECT_MESSAGES[resolution.code](ctx)
}

/** 판정 결과를 상태 변경·이벤트로 사상한다. `current`는 은신 해제 반환 엔트리다. */
function applyWearResolution(
  deps: ItemCommandDeps,
  current: LiveCharacter,
  room: RoomNode,
  resolution: WearResolution,
  command: { readonly id?: string; readonly selector: DropSelector },
): HandlerResult {
  const actorId = current.character._id
  switch (resolution.kind) {
    case 'rejected':
      return makeErrorEvent(
        'rule_rejected',
        rejectMessage(resolution, command.selector),
        command.id,
      )
    case 'burned': {
      const removed = burnObject(deps, current, resolution.target)
      return [removed, { type: 'item:burned', action: 'wear', itemName: resolution.target.name }]
    }
    case 'bounced': {
      const itemName = resolution.target.name
      sendEquipObserved(
        deps,
        room,
        actorId,
        { action: 'bounce', itemNames: [itemName], wearflag: null },
        OBSERVED_ONLY,
      )
      return { type: 'item:bounced', action: 'wear', itemName }
    }
    case 'equipped': {
      const { name, wearflag } = resolution.target
      const observed = { action: 'wear', itemNames: [name], wearflag } as const
      const change = commitEquipChange(
        deps,
        current,
        room,
        [resolution.object],
        observed,
        command.id,
      )
      if (!change.ok) return change.error
      return [change.updated, { type: 'item:equipped', action: 'wear', items: [name], wearflag }]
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
  const changed = planWearAll({
    inventory: current.inventory,
    observerFlags: composeCharacterFlags(current.character, deps.now()),
    actor: toWearActor(current.character),
  })
  if (changed.length === 0) {
    const message = WEAR_REJECT_MESSAGES['nothing-to-wear']({})
    return makeErrorEvent('rule_rejected', message, correlationId)
  }
  const itemNames = changed.map((doc) => doc.name)
  const observed = { action: 'wear', itemNames, wearflag: null } as const
  const change = commitEquipChange(deps, current, scope.room, changed, observed, correlationId)
  if (!change.ok) return change.error
  return [
    change.updated,
    { type: 'item:equipped', action: 'wear', items: itemNames, wearflag: null },
  ]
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
    const resolution = resolveWear({
      inventory: current.inventory,
      selector,
      observerFlags: composeCharacterFlags(current.character, deps.now()),
      actor: toWearActor(current.character),
    })
    return applyWearResolution(deps, current, room, resolution, { id: command.id, selector })
  }
}
