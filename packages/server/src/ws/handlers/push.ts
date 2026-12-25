import type { ClientCommand, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { PushHandlerDeps } from '../movementCommandDeps.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { resolveCarriedObject } from '../../items/carriedTargetResolver.js'
import { resolveRoomItem } from '../../world/roomTargetResolvers.js'
import { makeErrorEvent } from '../serverEvent.js'
import { liveMissingError } from '../writeBackCaster.js'

/** 눌러 거부 원문(`special1.c:60-63`·`:101-104`·`:109-112`). 원본 끝 `\n`은 싣지 않는다(기존 원문 상수 관례). */
export const PUSH_MESSAGES = {
  noTarget: '무얼 누릅니까?',
  notFound: '그같은 물건이 없습니다.',
  notCombo: '무얼 하려고 하는데요?.',
} as const

/** 원본 `SP_COMBO`(`mtype.h:554`) — 조합 자물쇠 물건의 `special` 번호. */
export const SP_COMBO = 2

const ROOM_MISSING = '현재 방을 찾을 수 없습니다'
const COMBO_NOT_PORTED = '조합 자물쇠는 아직 지원하지 않습니다'

/**
 * `world:push{target?, ordinal?, id?}`(눌러·밀어) 명령을 오라클 `special_cmd(ply, SP_COMBO, cmnd)`
 * (`special1.c:91-117`) → `special_obj`(`special1.c:24-84`)로 연결하는 핸들러 팩토리(스펙 §3.5).
 *
 * ## 단계
 *   1. `target` 없음 → "무얼 누릅니까?"(라이브 해석보다 먼저 — 원본 `cmnd->num < 2`).
 *   2. 라이브 엔트리·현재 방 해석(없으면 `error{internal}`), flags 1회 합성.
 *   3. 지목(D14): `resolveCarriedObject`(미착용 → 착용 2단) → 없으면 `resolveRoomItem`(OINVIS 게이트).
 *      못 찾으면 "그같은 물건이 없습니다.".
 *   4. `special !== SP_COMBO` → "무얼 하려고 하는데요?.".
 *   5. SP_COMBO → 조합 자물쇠를 이식하지 않고 `logger.error` + `error{internal}`로 격리한다(D1). 실데이터에
 *      인스턴스가 없어 도달 불가이며 `world/spCombo.realData.test.ts`가 그 사실을 고정한다.
 *
 * 거부는 모두 `error{rule_rejected, 원문}`이고 명령 id를 반향한다. 문서를 바꾸지 않고, 은신·투명 해제와
 * 관찰자 통지가 없다(원본 4까지의 경로).
 */
export function createPushHandler(deps: PushHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 world:push에만 이 핸들러를 연결한다.
    if (command.type !== 'world:push') return undefined
    const { characterId } = actor

    // (1) 인자 없음.
    if (command.target === undefined) {
      return makeErrorEvent('rule_rejected', PUSH_MESSAGES.noTarget, command.id)
    }

    // (2) 라이브 엔트리 → 현재 방 → flags 1회 합성.
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return liveMissingError(command.id)
    const { character, inventory } = live
    const room = deps.tryMoveDeps.resolveRoom(character.currentRoom)
    if (room === undefined) return makeErrorEvent('internal', ROOM_MISSING, command.id)
    const flags = composeCharacterFlags(character, deps.now())

    // (3) 지목 — 소지품(미착용 → 착용) → 방 바닥.
    const target = findPushTarget(inventory, room, command.target, flags, command.ordinal ?? 1)
    if (target === undefined) {
      return makeErrorEvent('rule_rejected', PUSH_MESSAGES.notFound, command.id)
    }

    // (4) 조합 자물쇠가 아닌 물건.
    if (target.special !== SP_COMBO) {
      return makeErrorEvent('rule_rejected', PUSH_MESSAGES.notCombo, command.id)
    }

    // (5) SP_COMBO — 이식하지 않은 조합 자물쇠(D1). 데이터가 바뀌어 도달하면 로그로 드러낸다.
    deps.logger.error(
      { characterId, name: target.name, objnum: target.objnum, instanceId: target.instanceId },
      'world:push SP_COMBO 물건 지목 — 조합 자물쇠 미이식(D1)',
    )
    return makeErrorEvent('internal', COMBO_NOT_PORTED, command.id)
  }
}

/**
 * 지목된 물건의 판정·로그 입력. 방 바닥 물건(`ItemInstance`)은 템플릿 번호를 싣지 않아 `objnum`이 `null`이다.
 * `instanceId`는 소지품 `_id`·바닥 `instanceId`로, 로그에서 지목된 개체를 특정한다.
 */
interface PushTarget {
  readonly instanceId: string
  readonly name: string
  readonly special: number
  readonly objnum: number | null
}

/** D14 지목 — `resolveCarriedObject`(미착용 → 착용 2단) 뒤 `resolveRoomItem`(OINVIS 게이트). */
function findPushTarget(
  inventory: readonly ObjectInstance[],
  room: RoomNode,
  query: string,
  flags: string,
  ordinal: number,
): PushTarget | undefined {
  const pair = resolveCarriedObject(inventory, query, flags, ordinal)
  if (pair !== undefined) {
    const { _id, name, special, objnum } = pair.instance
    return { instanceId: _id, name, special, objnum: objnum ?? null }
  }
  const item = resolveRoomItem(room, query, flags, ordinal)
  if (item === undefined) return undefined
  return { instanceId: item.instanceId, name: item.name, special: item.special, objnum: null }
}
