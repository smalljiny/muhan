import {
  RENAME_REMEMBER_TEXT as TEXT,
  cleanGivenNameText,
  type ClientCommand,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { replaceById } from '../../items/containerContents.js'
import { resolveUnwornTarget } from '../../items/drop.js'
import {
  judgeRemember,
  judgeRename,
  rememberRoom,
  renameObject,
} from '../../items/renameRemember.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { ActorContext } from '../actorContext.js'
import { toInventoryItemView } from '../inventoryView.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedFor } from '../observerBroadcast.js'
import type { RenameRememberHandlerDeps } from '../renameRememberDeps.js'
import type { CommandHandler } from '../commandHandler.js'
import { makeErrorEvent } from '../serverEvent.js'
import { isStorableObject, resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'

/**
 * `item:rename{target, ordinal?, name, id?}`·`item:remember{target, ordinal?, id?}` — 미착용 소지품 하나의 이름을
 * 바꾸거나(원본 `chg_name`, command8.c:1021-1103) 빈 초인의 돌에 지금 방을 새긴다(원본 `moon_set`,
 * command8.c:1105-1147). item-rename-stone-memory 스펙 §3.3·§3.4.
 *
 * ## 처리 순서(두 명령 공통 틀)
 * 0. narrow → `now` 1회 → `resolveLiveScope`(라이브·방 없으면 `error{internal}`).
 * 1. `resolveUnwornTarget` 없음 → "그런 물건은 없어요."(:1055-1063·:1120-1125)
 * 2~3. 명명: OCNAME 없음 거부(:1073-1077) → 빈 이름이면 응답 없음(:1086-1089, D6). 이름은 이어진 결합 문자를
 *      셋까지만 남긴 값으로 판정하고 새긴다(stacked-marks-limit 스펙 §3.2).
 *      기억: 광장 거부(:1127-1130) → 빈 돌이 아니면 거부(:1132-1135).
 * 4. 바뀐 새 문서(`renameObject`·`rememberRoom`) → `isStorableObject` 실패면 로그 + `error{internal}`, 상태 불변.
 * 5. 한 동기 블록: `register`(제자리 교체 `replaceById`) → `markObjectDirty`(바뀐 문서) 1회(§3.5).
 * 6. 관찰자 통지 — 본인 제외, 투명 행위자를 못 보는 관찰자 건너뜀, 이름이 해석되지 않으면 생략, 격리 전송
 *    (:1100·:1137-1138, D14). 은신(PHIDDN)은 풀지 않고 `world:room`도 보내지 않는다.
 * 7. 본인 `[inventory:updated{items:[view]}, item:renamed | item:remembered]`(:1096-1098·:1139-1140).
 *
 * 거부는 원문 `error{rule_rejected}` 1건이고 상태·마킹·방 전송이 없다.
 */

type RenameCommand = Extract<ClientCommand, { type: 'item:rename' }>
type RememberCommand = Extract<ClientCommand, { type: 'item:remember' }>
type TargetCommand = RenameCommand | RememberCommand

/** 저장 스키마 검증 실패 때 본인에게 보내는 내부 오류 문구. */
const RENAME_INTERNAL_MESSAGE = '이름을 바꾼 물건을 저장할 수 없습니다'
const REMEMBER_INTERNAL_MESSAGE = '장소를 기억시킨 물건을 저장할 수 없습니다'

/** 단계 0~1을 통과한 지목 — 라이브 엔트리·방·찾은 물건. */
interface Targeted {
  readonly actorId: string
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly object: ObjectInstance
}

/** 성공 처리 입력 — 바뀐 문서와 관찰·본인 이벤트 종류. */
interface Change {
  readonly updated: ObjectInstance
  readonly observedType: 'item:renameObserved' | 'item:rememberObserved'
  readonly selfType: 'item:renamed' | 'item:remembered'
}

const ruleRejected = (message: string, command: TargetCommand): ServerEvent =>
  makeErrorEvent('rule_rejected', message, command.id)

/** 단계 0~1 — 라이브·방을 찾고 미착용 소지품에서 지목 물건을 해석한다. 실패면 응답할 error 이벤트. */
function locate(
  deps: RenameRememberHandlerDeps,
  command: TargetCommand,
  actorId: string,
):
  | { readonly ok: true; readonly target: Targeted }
  | { readonly ok: false; readonly error: ServerEvent } {
  const now = deps.now()
  const scope = resolveLiveScope(deps, actorId, command.id)
  if (!scope.ok) return { ok: false, error: scope.error }
  const { live, room } = scope
  const query =
    command.ordinal === undefined
      ? { kind: 'name' as const, query: command.target }
      : { kind: 'name' as const, query: command.target, ordinal: command.ordinal }
  const object = resolveUnwornTarget(
    live.inventory,
    query,
    composeCharacterFlags(live.character, now),
  )
  if (object === undefined) return { ok: false, error: ruleRejected(TEXT.noSuchObject, command) }
  return { ok: true, target: { actorId, live, room, object } }
}

/** 단계 4~7 — 저장 검증 → 등록·마킹 → 관찰자 통지 → 본인 응답. */
function commit(
  deps: RenameRememberHandlerDeps,
  command: TargetCommand,
  target: Targeted,
  change: Change,
  internalMessage: string,
): HandlerResult {
  const { actorId, live, room } = target
  const { updated } = change
  const context = { actorId, roomId: room.roomId }
  if (!isStorableObject(deps.logger, updated, context, internalMessage)) {
    return makeErrorEvent('internal', internalMessage, command.id)
  }

  deps.liveRegistry.register({ ...live, inventory: replaceById(live.inventory, updated) })
  deps.markObjectDirty(updated)

  notifyObservers(deps, target, change.observedType)
  return [
    { type: 'inventory:updated', items: [toInventoryItemView(updated)] },
    { type: change.selfType },
  ]
}

/** 단계 6 — 본인을 뺀 관찰자 통지(격리). 행위자 이름이 해석되지 않으면 생략한다(presence 방송기 관례). */
function notifyObservers(
  deps: RenameRememberHandlerDeps,
  target: Targeted,
  type: Change['observedType'],
): void {
  const { actorId, room } = target
  const fields = { actorId, roomId: room.roomId, step: type }
  isolateCall(
    safeLogError(deps.logger),
    fields,
    '명명·기억 관찰자 통지 전송 실패 — 건너뛴다',
    () => {
      const name = deps.resolveCharacterName(actorId)
      if (name === undefined || name === '') return
      const observed: ServerEvent = { type, actor: { characterId: actorId, name } }
      // 투명 행위자는 감지 못하는 관찰자에게 보내지 않는다(#259 D1).
      deps.sendToRoom(
        room,
        actorObservedFor(deps.resolveActorFlags, observed, actorId),
        new Set([actorId]),
      )
    },
  )
}

/** item:rename — 단계 2~3 판정 뒤 성공 처리. 빈 이름은 응답 없음(`undefined`). */
function runRename(
  deps: RenameRememberHandlerDeps,
  command: RenameCommand,
  actorId: string,
): HandlerResult | undefined {
  const located = locate(deps, command, actorId)
  if (!located.ok) return located.error
  const { target } = located
  const name = cleanGivenNameText(command.name)
  const judged = judgeRename(target.object, name)
  if (judged === 'not-nameable') return ruleRejected(TEXT.notRenamable, command)
  if (judged === 'silent') return undefined
  const change: Change = {
    updated: renameObject(target.object, name),
    observedType: 'item:renameObserved',
    selfType: 'item:renamed',
  }
  return commit(deps, command, target, change, RENAME_INTERNAL_MESSAGE)
}

/** item:remember — 단계 2~3 판정 뒤 성공 처리. */
function runRemember(
  deps: RenameRememberHandlerDeps,
  command: RememberCommand,
  actorId: string,
): HandlerResult {
  const located = locate(deps, command, actorId)
  if (!located.ok) return located.error
  const { target } = located
  const judged = judgeRemember(target.object, target.room.roomId)
  if (judged === 'plaza') return ruleRejected(TEXT.plazaBarred, command)
  if (judged === 'already') return ruleRejected(TEXT.alreadyRemembered, command)
  const change: Change = {
    updated: rememberRoom(target.object, target.room),
    observedType: 'item:rememberObserved',
    selfType: 'item:remembered',
  }
  return commit(deps, command, target, change, REMEMBER_INTERNAL_MESSAGE)
}

/** `item:rename`·`item:remember` 핸들러 팩토리 — 한 팩토리가 `type`으로 가른다(forge 선례). */
export function createRenameRememberHandler(deps: RenameRememberHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 두 타입에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    switch (command.type) {
      case 'item:rename':
        return runRename(deps, command, actor.characterId)
      case 'item:remember':
        return runRemember(deps, command, actor.characterId)
      default:
        return undefined
    }
  }
}
