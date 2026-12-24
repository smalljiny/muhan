import type { ClientCommand, ItemInstance, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { resolvePut, type PutOutcome } from '../../items/put.js'
import { toContainerSelector } from '../../items/containerTarget.js'
import { toContainedObject } from '../../items/containedConversion.js'
import { addToOwnedContainer, replaceById } from '../../items/containerContents.js'
import { floorInstanceIdOf, toFloorItem } from '../../items/toFloorItem.js'
import { insertFloorItem } from '../../world/nameOrder.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { sendItemObservers } from './itemObservers.js'
import { handlePutAll } from './putAll.js'
import {
  isStorableObject,
  resolveLiveScope,
  toDropSelector,
  withoutObject,
  type HandlerResult,
} from './itemHandlerCommon.js'
import {
  PUT_CONTAINER_REJECT_MESSAGES,
  PUT_STORE_FAILED_MESSAGE,
  QUEST_EVENT_REJECT_MESSAGES,
} from './itemRejectMessages.js'

/**
 * item:put 핸들러 — 미착용 소지품 하나를 컨테이너(소지 → 방 바닥 → 착용 순)에 넣는다. 오라클 `drop` 2인자 분기
 * (command2.c:1344-1438)다(스펙 §3.1·§3.2·§3.3, D5·D6·D8·D10). `all`(`모두`·`모든X`)은 `handlePutAll`
 * (`putAll.ts`, 오라클 `drop_all_obj`)로 넘긴다.
 *
 * 판정(컨테이너 탐색·OCONTN·물건 해석·자기 자신·퀘스트·ONEWEV·용량·중첩·OCNDES)은 순수 게이트 `resolvePut`
 * (`items/put.ts`)이 맡고, 핸들러는 라이브 조회·flags 합성·결과 사상·상태 변경·마킹·전송만 한다.
 *
 * ## 처리 순서
 * narrow → 라이브 조회 → 방 해석 → 컨테이너 지목 접기 → (`all`이면 은신 해제 → flags 합성 → `handlePutAll`) →
 * 물건 지목 접기(없으면 bad_payload) → 은신 해제 → flags 합성 1회 → `resolvePut` → 거부 문구 또는 성공 처리.
 * 넣기는 오라클 `drop` 함수 경로라 1278의 은신 해제가 판정보다 앞서고 거부돼도 풀린다 — `모두` 분기(1377-1384)도
 * 1278 뒤라 같다. 지목 오류는 지목 검증 단계라 풀지 않는다(버리기 핸들러 선례). `all`이면 물건 지목 접기를
 * 건너뛴다 — `{all, target}`의 target은 이름 필터다.
 *
 * ## 성공 처리
 * - 소지·착용 컨테이너(`putIntoOwned`): 컨테이너에 `toContainedObject(물건)`을 붙이고 `shotscur+1` 한 새 문서를
 *   먼저 만들어 저장 스키마로 검증한다(실패면 로그 후 `error{internal}`, 상태 불변). 그다음 물건을 소지품에서 빼고
 *   컨테이너를 새 문서로 교체한다(새 배열 `register`). 마킹은 `markObjectDirty(컨테이너)` →
 *   `markObjectDeleted(물건)`(더하는 쪽 먼저, D8).
 * - 바닥 컨테이너(`putIntoFloor`): 물건을 소지품에서 빼고, `room.items`의 그 컨테이너 객체에 `drop:<_id>` 바닥
 *   아이템을 붙이고 `shotscur+1` 한다(아래 carve-out). 바닥은 비영속이라 `markObjectDeleted(물건)` 1회뿐이다.
 * - OCNDES(`destroyInContainer`): 물건을 소지품에서 빼고 없앤다. 컨테이너는 내용물·`shotscur` 모두 그대로라
 *   마킹하지 않고 `markObjectDeleted(물건)` 1회뿐이다(D10).
 *
 * 본인 반환은 `[inventory:removed, item:put]`이고 관찰자는 `item:observed{action:'put'}`만 받는다(OCNDES도 사라진
 * 물건 이름으로 — 오라클 1421 방 문구). 방 바닥 목록 자체는 바뀌지 않아 `world:room`은 본인·관찰자 모두 보내지
 * 않는다(§3.3).
 *
 * ## 바닥 컨테이너 내용물 — 라이브 가변 carve-out
 * `room.items`와 그 원소는 라이브 월드 그래프의 가변 객체다. 바닥 컨테이너에 넣을 때는 `resolvePut`이 돌려준
 * **같은 참조**의 `contains`·`shotscur`를 제자리에서 바꾼다(줍기 핸들러 `room.items` splice와 같은 carve-out,
 * creatureTick scavenge 선례). 캐릭터 문서·소지품 배열·소유 컨테이너 문서는 불변 갱신으로 새로 만든다.
 *
 * 반환:
 *   - 성공 → 위 본인 이벤트 배열.
 *   - 게임 규칙 거부 → `error{rule_rejected, 오라클 문구}` 1개(id 있으면 correlationId 반향). 상태·마킹·관찰 전송 없음.
 *   - `all` 지목 → `handlePutAll`의 반환(`putAll.ts` 헤더).
 *   - 물건·컨테이너 지목 형태 오류(스키마 refine이 막아 라이브 도달 불가) → `error{bad_payload}`.
 *   - 라이브 미등록 actor·방 미해석 → `error{internal}`(조립 오류). 새 컨테이너 문서 검증 실패 → `error{internal}`.
 */

type PutSuccess = Extract<PutOutcome, { kind: 'destroy' | 'put' }>
type RejectKind = Exclude<PutOutcome['kind'], PutSuccess['kind']>

/** 거부 문구 — 오라클 원문(command2.c). `full`은 컨테이너 이름을 치환한다(`%I`). */
const REJECT_MESSAGES: Record<Exclude<RejectKind, 'full'>, string> = {
  ...PUT_CONTAINER_REJECT_MESSAGES,
  ...QUEST_EVENT_REJECT_MESSAGES,
  // command2.c:1390
  'object-not-found': '당신은 그런것을 갖고 있지 않습니다.',
  // command2.c:1395
  self: '그것을 그것 자신한테는 넣을수 없습니다.',
  // command2.c:1414 — 원본은 문구만 내고 넣는다(버그). 포트는 거부한다(D5).
  nested: '담을수 있는 물건 안에 담을 수 있는 물건은 넣을 수 없습니다.',
}

/** command2.c:1409 `"%I안에 더이상 넣을 수 없습니다."`. */
function fullMessage(containerName: string): string {
  return `${containerName}안에 더이상 넣을 수 없습니다.`
}

/** 거부 outcome → 사람용 문구. */
function rejectMessage(outcome: Extract<PutOutcome, { kind: RejectKind }>): string {
  return outcome.kind === 'full'
    ? fullMessage(outcome.containerName)
    : REJECT_MESSAGES[outcome.kind]
}

/** 넣기 결과 이벤트 쌍 — 제거 델타가 결과보다 먼저다(§3.2). */
function putEvents(
  object: ObjectInstance,
  containerName: string,
  destroyed: boolean,
): ServerEvent[] {
  const names = [object.name]
  return [
    { type: 'inventory:removed', ids: [object._id] },
    destroyed
      ? { type: 'item:put', items: [], containerName, destroyed: names }
      : { type: 'item:put', items: names, containerName, destroyed: [] },
  ]
}

/** 관찰자 통지 — 넣기는 방 바닥 목록이 바뀌지 않아 방 뷰를 보내지 않는다. */
function notifyPut(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  object: ObjectInstance,
  containerName: string,
): void {
  sendItemObservers(
    deps,
    room,
    live.character._id,
    { action: 'put', itemNames: [object.name], containerName, amount: null, wearflag: null },
    { roomView: false },
  )
}

/** 소지·착용 컨테이너에 넣기 — 준비 단계에서 만들고 검증한 새 컨테이너 문서로 상태를 바꾼다. */
function putIntoOwned(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  nextContainer: ObjectInstance,
  object: ObjectInstance,
): void {
  const inventory = replaceById(withoutObject(live.inventory, object), nextContainer)

  deps.liveRegistry.register({ ...live, inventory })
  // 더하는 쪽(컨테이너 갱신) 먼저, 지우는 쪽(툼스톤) 나중(D8).
  deps.markObjectDirty(nextContainer)
  deps.markObjectDeleted(object._id)
}

/** 바닥 컨테이너에 넣기 — 바닥 아이템을 먼저 만든 뒤(순수) 소지품 교체·제자리 변경을 한다. */
function putIntoFloor(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  container: ItemInstance,
  object: ObjectInstance,
): void {
  // 넣기 전 `_id`로 instanceId를 만든다(D6) — 내용물은 `drop:<_id>:<경로>`.
  const floor = toFloorItem(object, floorInstanceIdOf(object._id))

  deps.liveRegistry.register({ ...live, inventory: withoutObject(live.inventory, object) })
  // 라이브 가변 carve-out — 헤더 참조.
  insertFloorItem(container.contains, floor)
  container.shotscur += 1
  deps.markObjectDeleted(object._id)
}

/** OCNDES 컨테이너 — 물건만 없앤다. 컨테이너는 그대로라 마킹하지 않는다(D10). */
function destroyInContainer(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  object: ObjectInstance,
): void {
  deps.liveRegistry.register({ ...live, inventory: withoutObject(live.inventory, object) })
  deps.markObjectDeleted(object._id)
}

/**
 * 성공 outcome을 위치·소멸 여부로 갈라 상태를 바꾸고 본인 이벤트를 돌려준다. 소지·착용 컨테이너는 새 문서를 먼저
 * 만들어 저장 스키마로 검증하고, 통과하지 못하면 상태를 바꾸지 않고 `error{internal}`로 끝낸다.
 */
function applyPut(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  outcome: PutSuccess,
  correlationId: string | undefined,
): HandlerResult {
  const { target, object } = outcome
  const containerName = target.container.name
  const destroyed = outcome.kind === 'destroy'

  if (destroyed) destroyInContainer(deps, live, object)
  else if (target.location === 'floor') putIntoFloor(deps, live, target.container, object)
  else {
    const nextContainer = addToOwnedContainer(target.container, toContainedObject(object))
    const context = { actorId: live.character._id, roomId: room.roomId }
    if (!isStorableObject(deps.logger, nextContainer, context)) {
      return makeErrorEvent('internal', PUT_STORE_FAILED_MESSAGE, correlationId)
    }
    putIntoOwned(deps, live, nextContainer, object)
  }

  notifyPut(deps, live, room, object, containerName)
  return putEvents(object, containerName, destroyed)
}

/** `item:put{물건 objectId | target(+ordinal) | all, 컨테이너 1형태}` 명령 핸들러 팩토리. */
export function createPutHandler(deps: ItemCommandDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    if (command.type !== 'item:put') return undefined

    const scope = resolveLiveScope(deps, actor.characterId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope

    const containerSelector = toContainerSelector(command)
    if (containerSelector === undefined) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }
    // `모두` 넣기 — 물건 지목 접기 전에 갈라 {all, target}이 이름 지목으로 접히지 않게 한다. 은신은 판정 전에 푼다(1278).
    if (command.all === true) {
      const current = deps.releaseStealth(actor.characterId) ?? live
      const flags = composeCharacterFlags(current.character, deps.now())
      return handlePutAll(deps, current, room, command, containerSelector, flags)
    }
    const objectSelector = toDropSelector(command)
    if (objectSelector === undefined) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }

    // 은신 해제(command2.c:1278) — 판정 전이라 거부돼도 풀린다. 이후 단계는 해제된 엔트리를 쓴다.
    const current = deps.releaseStealth(actor.characterId) ?? live
    const outcome = resolvePut({
      inventory: current.inventory,
      room,
      object: objectSelector,
      container: containerSelector,
      observerFlags: composeCharacterFlags(current.character, deps.now()),
      observerClass: current.character.class,
    })
    if (outcome.kind !== 'destroy' && outcome.kind !== 'put') {
      return makeErrorEvent('rule_rejected', rejectMessage(outcome), command.id)
    }
    return applyPut(deps, current, room, outcome, command.id)
  }
}
