import type { ClientCommand, ObjectInstance, RoomNode } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { planRemoveAll, resolveRemove, type RemoveRejectCode } from '../../items/equip.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, toDropSelector, type HandlerResult } from './itemHandlerCommon.js'
import { commitEquipChange } from './equipCommon.js'
import { REMOVE_REJECT_MESSAGES } from './equipMessages.js'

/**
 * item:remove 핸들러 — 착용품 하나(`remove_obj`, command3.c:487-555) 또는 저주 아닌 착용품 전부(`remove_all`,
 * 564-597)를 벗는다(스펙 §3.1·§3.2·§3.3·§3.7, D9·D12·D13·D17).
 *
 * 판정(지목·저주·`모두` 계획)은 순수 함수 `resolveRemove`·`planRemoveAll`(`items/equip.ts`)이, 상태 변경은 공용
 * 조각(`equipCommon.ts`)이 맡는다. 핸들러는 라이브 조회·flags 합성·결과 사상만 한다.
 *
 * ## 처리 순서
 * narrow → 라이브 조회 → (`all`이면 은신 해제 → `planRemoveAll` — 지목 접기 앞) → 지목 접기(없으면 bad_payload) →
 * 은신 해제(command3.c:504, 판정 전이라 거부돼도 풀린다) → flags 1회 합성 → `resolveRemove` → 결과 사상.
 *
 * ## 결과 사상(§3.2 본인 반환 순서 표)
 * - 벗김(단일·`모두`) → 본인 `[inventory:updated, item:unequipped{슬롯 순서 이름}]`, 관찰자 `item:observed{remove}`
 *   1회. 문서마다 `objectDirty`, 등록 전투상태 재조립 1회(D12). 벗은 문서는 소지품 같은 위치에 남는다(§3.7).
 * - 거부(미착용·저주·`모두` 빈 결과) → `error{rule_rejected, 원문}` 1개(상관 키 반향). 문구는
 *   `REMOVE_REJECT_MESSAGES` 표만 쓴다.
 */

/** 거부 코드 → `error{rule_rejected}`. 벗기 원문은 이름·입력을 보간하지 않는다(D17). */
function rejectEvent(code: RemoveRejectCode, correlationId: string | undefined): HandlerResult {
  return makeErrorEvent('rule_rejected', REMOVE_REJECT_MESSAGES[code]({}), correlationId)
}

/**
 * 벗긴 문서들을 반영한다 — 상태 변경 조각(저장 전 검증·등록·재조립 1회·마킹) 뒤 관찰 통지 한 번과 본인 반환.
 * `changed`는 슬롯 순서이고 비어 있지 않다. `current`는 은신 해제 반환 엔트리다.
 */
function applyRemoved(
  deps: ItemCommandDeps,
  current: LiveCharacter,
  room: RoomNode,
  changed: readonly ObjectInstance[],
  correlationId: string | undefined,
): HandlerResult {
  const itemNames = changed.map((doc) => doc.name)
  const observed = { action: 'remove', itemNames, wearflag: null } as const
  const change = commitEquipChange(deps, current, room, changed, observed, correlationId)
  if (!change.ok) return change.error
  return [change.updated, { type: 'item:unequipped', items: itemNames }]
}

/** `item:remove{objectId | target(+ordinal) | all}` 명령 핸들러 팩토리. */
export function createRemoveHandler(deps: ItemCommandDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    if (command.type !== 'item:remove') return undefined

    const scope = resolveLiveScope(deps, actor.characterId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope

    // `모두` 벗기 — 지목 접기 전에 가른다(toDropSelector는 id·이름이 없으면 undefined라 all을 접을 수 없다).
    if (command.all === true) {
      // 은신 해제(command3.c:504는 `모두` 분기보다 앞이다) — 빈 결과여도 풀린다.
      const current = deps.releaseStealth(actor.characterId) ?? live
      const changed = planRemoveAll(current.inventory)
      if (changed.length === 0) return rejectEvent('nothing-worn', command.id)
      return applyRemoved(deps, current, room, changed, command.id)
    }
    const selector = toDropSelector(command)
    if (selector === undefined) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }

    // 은신 해제 — 판정 전이라 거부돼도 풀린다. 이후 단계는 해제된 엔트리를 쓴다.
    const current = deps.releaseStealth(actor.characterId) ?? live
    const resolution = resolveRemove({
      inventory: current.inventory,
      selector,
      observerFlags: composeCharacterFlags(current.character, deps.now()),
    })
    if (resolution.kind === 'rejected') return rejectEvent(resolution.code, command.id)
    return applyRemoved(deps, current, room, [resolution.object], command.id)
  }
}
