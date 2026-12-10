import type { Character, ClientCommand, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { resolveDrop, type DropOutcome, type DropSelector } from '../../items/drop.js'
import { floorInstanceIdOf, toFloorItem } from '../../items/toFloorItem.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { roomViewFor, sendItemObservers, type ItemObservedPayload } from './itemObservers.js'

/**
 * item:drop 핸들러 — 미착용 소지품 하나를 방 바닥에 버린다(제물 방이면 없애고 보상한다). 오라클 `drop`
 * (command2.c:1260-1342) 1인자 일반 분기다(스펙 §3.1·§3.2·§3.3, D8·D9·D12).
 *
 * 판정(대상 해석·퀘스트·ONEWEV·내용물 잠금·제물 방)은 순수 게이트 `resolveDrop`(`items/drop.ts`)이 맡고,
 * 핸들러는 라이브 조회·flags 합성·결과 사상·상태 변경·마킹·전송만 한다.
 *
 * ## 처리 순서
 * narrow → 라이브 조회 → 방 해석 → `all` 가드 → 지목 접기(없으면 bad_payload) → 은신 해제 → flags 합성 1회 →
 * `resolveDrop` → 거부 문구 또는 성공 처리. 은신은 오라클 1278처럼 판정 전에 풀어 거부돼도 풀린다. `all`·지목
 * 없음은 지목 검증 단계라 풀지 않는다(줍기 핸들러 선례).
 *
 * ## 성공 처리
 * - 일반(`dropObject`): 소지품에서 빼고(새 배열 `register`) `room.items` 끝에 `drop:<_id>` 바닥 아이템을 붙인다
 *   (처치 드롭 선례, 라이브 가변 carve-out). `markObjectDeleted(_id)` 1회. 본인
 *   `[inventory:removed, item:dropped, world:room]`, 관찰자 `item:observed{drop}` → `world:room`.
 * - 제물(`sacrificeObject`, RDUMPR): 물건을 없애고 gold+10·exp+2(1336-1340). 마킹은 `markCharacterDirty` →
 *   `markObjectDeleted`(더하는 쪽 먼저, D8). 본인 `[inventory:removed, item:dropped{sacrificed}, character:stats]`,
 *   관찰자 `item:observed{drop}`만(바닥이 바뀌지 않아 `world:room` 없음). 오라클 방 문구(1332)가 제물 처리 전에
 *   나가므로 관찰 통지는 제물 방에서도 보낸다(D9).
 *
 * 반환:
 *   - 성공 → 위 본인 이벤트 배열.
 *   - 게임 규칙 거부 → `error{rule_rejected, 오라클 문구}` 1개(id 있으면 correlationId 반향). 상태·마킹·관찰 전송 없음.
 *   - `all` 지목(`모두` 버리기, 아직 미연결) → `error{rule_rejected}`("아직 지원하지 않는 명령입니다.") — 상태 불변.
 *   - 지목 필드가 없거나 둘 다 있음(스키마 refine이 막아 라이브 도달 불가) → `error{bad_payload}`.
 *   - 라이브 미등록 actor·방 미해석 → `error{internal}`(조립 오류).
 */

/** 핸들러 반환 타입 — 라우터 `CommandHandler` 반환과 같다. */
type HandlerResult = ServerEvent | readonly ServerEvent[]

type DropSuccess = Extract<DropOutcome, { kind: 'drop' }>
type RejectKind = Exclude<DropOutcome['kind'], DropSuccess['kind']>

/** 거부 문구 — 오라클 원문(command2.c). `Record`가 outcome 누락을 컴파일에서 막는다. */
const REJECT_MESSAGES: Record<RejectKind, string> = {
  // command2.c:1300
  'not-found': '당신은 그런것을 갖고 있지 않습니다.',
  // command2.c:1306
  quest: '임무 아이템은 버리지 못합니다.',
  // command2.c:1310
  event: '이벤트 아이템은 버리지 못합니다.',
  // command2.c:1317
  'contents-quest': '임무 아이템이 들어있으면 버리지 못합니다.',
  // command2.c:1321
  'contents-event': '이벤트 아이템이 들어있으면 버리지 못합니다.',
}

/** `모두` 버리기 임시 거부 문구 — 실제 경로는 후속 작업이 연결한다. */
const UNSUPPORTED_MESSAGE = '아직 지원하지 않는 명령입니다.'

/** 제물 보상(command2.c:1338-1339). */
const SACRIFICE_GOLD = 10
const SACRIFICE_EXPERIENCE = 2

/**
 * 제물 보상 가산 — 결과가 `Number.MAX_SAFE_INTEGER`를 넘지 않게 상한에서 멈춘다. 오라클(long 가산)에는 없는
 * 경로이고, 저장 스키마의 정수 계약(`z.int()`)과 JSON 왕복 정밀도를 지키기 위한 포트 방어선이다.
 */
function addCapped(value: number, amount: number): number {
  return Math.min(value + amount, Number.MAX_SAFE_INTEGER)
}

/**
 * 와이어 지목 필드(`objectId`·`target`+`ordinal`)를 소지품 selector로 접는다. 둘 다 없거나 둘 다 있으면 undefined.
 * 넣기 핸들러의 넣을 물건 지목도 같은 형태라 공유한다.
 */
export function toDropSelector(fields: {
  readonly objectId?: string
  readonly target?: string
  readonly ordinal?: number
}): DropSelector | undefined {
  const { objectId, target, ordinal } = fields
  if (ordinal !== undefined && target === undefined) return undefined
  if (target !== undefined && objectId === undefined) {
    return ordinal === undefined
      ? { kind: 'name', query: target }
      : { kind: 'name', query: target, ordinal }
  }
  if (objectId !== undefined && target === undefined) return { kind: 'object', objectId }
  return undefined
}

/** 버린 물건의 관찰 통지 내용. */
function droppedObserved(object: ObjectInstance): ItemObservedPayload {
  return { action: 'drop', itemNames: [object.name], containerName: null, amount: null }
}

/** 소지품에서 그 참조를 뺀 새 배열. */
function withoutObject(
  inventory: readonly ObjectInstance[],
  object: ObjectInstance,
): ObjectInstance[] {
  return inventory.filter((instance) => instance !== object)
}

/** 일반 방 버리기 — 바닥 아이템을 먼저 만든 뒤(순수) 상태를 바꾼다. */
function dropObject(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  object: ObjectInstance,
): HandlerResult {
  const characterId = live.character._id
  const floor = toFloorItem(object, floorInstanceIdOf(object._id))

  // 상태 변경은 여기서부터다 — 아래 단계는 던지지 않는다.
  deps.liveRegistry.register({ ...live, inventory: withoutObject(live.inventory, object) })
  room.items.push(floor)
  deps.markObjectDeleted(object._id)

  sendItemObservers(deps, room, characterId, droppedObserved(object), { roomView: true })
  return [
    { type: 'inventory:removed', ids: [object._id] },
    { type: 'item:dropped', items: [object.name], sacrificed: false },
    roomViewFor(deps, room, characterId),
  ]
}

/** 제물 방 버리기(RDUMPR) — 물건을 없애고 금화·경험치를 더한다. 바닥은 바뀌지 않는다. */
function sacrificeObject(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  object: ObjectInstance,
  now: number,
): HandlerResult {
  const character: Character = {
    ...live.character,
    gold: addCapped(live.character.gold, SACRIFICE_GOLD),
    experience: addCapped(live.character.experience, SACRIFICE_EXPERIENCE),
  }
  // 상태를 바꾸기 전에 응답 스탯을 만든다 — 파생(resolveHpMax 등)이 던져도 레지스트리가 바뀌지 않게 한다.
  const statsEvent = characterStatsEvent(character, now)

  deps.liveRegistry.register({
    ...live,
    character,
    inventory: withoutObject(live.inventory, object),
  })
  // 더하는 쪽(캐릭터 보상) 먼저, 지우는 쪽(툼스톤) 나중(D8).
  deps.markCharacterDirty(character._id, character)
  deps.markObjectDeleted(object._id)

  sendItemObservers(deps, room, character._id, droppedObserved(object), { roomView: false })
  return [
    { type: 'inventory:removed', ids: [object._id] },
    { type: 'item:dropped', items: [object.name], sacrificed: true },
    statsEvent,
  ]
}

/** `item:drop{objectId | target(+ordinal) | all}` 명령 핸들러 팩토리. */
export function createDropHandler(deps: ItemCommandDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    if (command.type !== 'item:drop') return undefined

    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) {
      return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
    }
    const room = deps.resolveRoom(actor.characterId)
    if (room === undefined) {
      return makeErrorEvent('internal', '현재 방을 찾을 수 없습니다', command.id)
    }

    // `모두` 버리기는 아직 처리하지 않는다 — 지목 접기 전에 끊어 {all, target}이 이름 지목으로 접히지 않게 한다.
    if (command.all === true) {
      return makeErrorEvent('rule_rejected', UNSUPPORTED_MESSAGE, command.id)
    }
    const selector = toDropSelector(command)
    if (selector === undefined) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }

    // 은신 해제(command2.c:1278) — 판정 전이라 거부돼도 풀린다. 이후 단계는 해제된 엔트리를 쓴다.
    const current = deps.releaseStealth(actor.characterId) ?? live
    const now = deps.now()
    const outcome = resolveDrop({
      inventory: current.inventory,
      selector,
      observerFlags: composeCharacterFlags(current.character, now),
      observerClass: current.character.class,
      roomFlags: room.flags,
    })
    if (outcome.kind !== 'drop') {
      return makeErrorEvent('rule_rejected', REJECT_MESSAGES[outcome.kind], command.id)
    }
    return outcome.sacrifice
      ? sacrificeObject(deps, current, room, outcome.object, now)
      : dropObject(deps, current, room, outcome.object)
  }
}
