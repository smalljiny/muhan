import type { Character, ClientCommand, ObjectInstance, RoomNode } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { pickupMoney } from '../../economy/moneyService.js'
import { resolveTake, type TakeOutcome, type TakeSource } from '../../items/take.js'
import { toContainerSelector } from '../../items/containerTarget.js'
import { toOwnedFromContained } from '../../items/containedConversion.js'
import { removeFromOwnedContainer, replaceById } from '../../items/containerContents.js'
import { takeSingleTransition } from '../../items/flagTransitions.js'
import { toOwnedObject, type ToOwnedObjectResult } from '../../items/toOwnedObject.js'
import { carryState } from '../../items/carryState.js'
import { insertByInventoryOrder } from '../../items/inventoryOrder.js'
import { MONEY } from '../../items/taxonomy.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { toInventoryItemView } from '../inventoryView.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { safeLogError } from '../isolate.js'
import { sendItemObservers } from './itemObservers.js'
import { handleTakeAll } from './takeAll.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'
import { TAKE_CONTAINER_REJECT_MESSAGES } from './itemRejectMessages.js'

/**
 * item:take 핸들러 — 컨테이너(소지 → 방 바닥 → 착용 순) 내용물 하나를 소지품(금화면 소지금)으로 옮긴다. 오라클
 * `get` 2인자 분기(command2.c:818-893)다(스펙 §3.1·§3.2·§3.3, D7·D8). `all`(`모두`·`모든X`)은 `handleTakeAll`
 * (`takeAll.ts`, 오라클 `get_all_obj`)에 맡긴다.
 *
 * 판정(컨테이너 탐색·OCONTN·내용물 해석·금화 overflow·무게/개수)은 순수 게이트 `resolveTake`(`items/take.ts`)가
 * 맡고, 핸들러는 라이브 조회·flags 합성·소지 상태 산출·결과 사상·상태 변경·마킹·전송만 한다.
 *
 * ## 처리 순서
 * narrow → 라이브 조회 → 방 해석 → 컨테이너 지목 접기 → (`all`이면 은신 해제 → flags 합성 → `handleTakeAll`) →
 * 물건 지목 확인(없으면 bad_payload) → 은신 해제(command2.c:712 — 판정 전이라 거부돼도 풀린다) → flags 합성 1회 →
 * `carryState` → `resolveTake` → 거부 문구 또는 성공 처리. 은신 해제는 712가 `get` 첫머리라 `모두` 분기(850-857)보다
 * 앞이어서 두 경로가 같다. 지목 오류는 지목 검증 단계라 풀지 않는다(넣기 핸들러 선례). `all`이면 물건 지목 접기를
 * 건너뛴다 — `{all, target}`의 target은 이름 필터다.
 *
 * ## 성공 처리 — 실패할 수 있는 준비를 끝낸 뒤에만 상태를 바꾼다
 * - 일반 물건(`takeObject`): 새 `_id`로 소유 문서를 만든다 — 바닥 컨테이너 내용물은 `toOwnedObject`, 소지·착용
 *   컨테이너 내용물은 `toOwnedFromContained`, 둘 다 단일 꺼내기 전이 `takeSingleTransition`(OPERMT→OPERM2,
 *   OTEMPP 유지, D7). 변환이 실패하면(내용물 type 15 등) 로그를 남기고 `error{internal}` — 상태 불변(줍기
 *   `pickUpObject` 선례). 그다음 컨테이너에서 빼고 인벤 순서 위치에 넣는다. 마킹은 `markObjectDirty(새 문서)` →
 *   (소유 컨테이너면) `markObjectDirtyRelocating(컨테이너)`(더하는 쪽 먼저, D8). 본인 반환 `[item:taken, inventory:added]`.
 * - 금화(`takeMoney`): `pickupMoney`로 가산하고 응답 스탯을 먼저 만든 뒤 컨테이너에서 뺀다. 마킹은
 *   `markCharacterDirty` → (소유 컨테이너면) `markObjectDirtyRelocating(컨테이너)`. 본인 반환 `[item:taken{gold}, character:stats]`.
 *   단일 꺼내기는 금화 이름도 `items`에 싣는다(§3.2).
 * - 내용물이 빠지는 컨테이너는 "지우는 쪽"이라 꼬리 이동 seam으로 마킹한다 — 같은 flush 창에 줍기·넣기로 이미
 *   대기 중인 컨테이너 키가 앞자리에 남으면 빈 컨테이너 write가 새 문서보다 먼저 나간다(`itemCommandDeps.ts` 헤더).
 *
 * 관찰자는 `item:observed{action:'take'}`만 받는다(투명 행위자는 감지 못하는 관찰자 생략, #259). 방 바닥 목록
 * 자체는 바뀌지 않아 `world:room`은 본인·관찰자 모두 보내지 않는다(§3.3).
 *
 * ## 바닥 컨테이너 내용물 — 라이브 가변 carve-out
 * `room.items`와 그 원소는 라이브 월드 그래프의 가변 객체다. 바닥 컨테이너에서 꺼낼 때는 `resolveTake`가 돌려준
 * **같은 참조**의 `contains`에서 `splice`하고 `shotscur`를 줄인다(줍기 `room.items` splice·넣기 핸들러와 같은
 * carve-out). 전제: `contains` 배열은 바닥 아이템 인스턴스마다 따로 있어야 한다 — 템플릿과 배열을 공유하면 같은
 * 템플릿의 다른 컨테이너 내용물까지 바뀐다(#225 템플릿 공유 주의). 캐릭터 문서·소지품 배열·소유 컨테이너 문서는
 * 불변 갱신으로 새로 만든다.
 *
 * 반환:
 *   - 성공 → 위 본인 이벤트 배열.
 *   - 게임 규칙 거부 → `error{rule_rejected, 오라클 문구}` 1개(id 있으면 correlationId 반향). 상태·마킹·관찰 전송 없음.
 *   - `all` 지목 → `handleTakeAll`의 반환(`takeAll.ts` 헤더).
 *   - 물건·컨테이너 지목 형태 오류(스키마 refine이 막아 라이브 도달 불가) → `error{bad_payload}`.
 *   - 라이브 미등록 actor·방 미해석·소유 문서 변환 실패 → `error{internal}`.
 */

type TakeSuccess = Extract<TakeOutcome, { kind: 'money' | 'take' }>
type RejectKind = Exclude<TakeOutcome['kind'], TakeSuccess['kind']>

/** 거부 문구 — 오라클 원문(command2.c). `overflow`는 포트 전용이라 소지 상한 문구를 재사용한다(줍기 선례). */
const REJECT_MESSAGES: Record<RejectKind, string> = {
  ...TAKE_CONTAINER_REJECT_MESSAGES,
  // command2.c:862
  'object-not-found': '그 안에 그런것은 없어요.',
  // #196 D12 — 포트 전용, command2.c:868 문구 재사용
  overflow: '당신은 더이상 가질 수 없습니다.',
  // command2.c:868
  'too-heavy': '당신은 더이상 가질 수 없습니다.',
}

/** 관찰자 통지 — 꺼내기는 방 바닥 목록이 바뀌지 않아 방 뷰를 보내지 않는다. */
function notifyTake(
  deps: ItemCommandDeps,
  room: RoomNode,
  actorId: string,
  source: TakeSource,
): void {
  sendItemObservers(
    deps,
    room,
    actorId,
    {
      action: 'take',
      itemNames: [source.content.name],
      containerName: source.container.name,
      amount: null,
      wearflag: null,
    },
    { roomView: false },
  )
}

/**
 * 컨테이너에서 내용물을 뺀다. 소유 컨테이너는 새 문서로 교체한 새 소지품과 그 문서를, 바닥 컨테이너는 제자리에서
 * 바꾸고(헤더 carve-out) 소지품을 그대로 돌려준다. 실패하지 않는다 — 준비가 끝난 뒤에만 부른다.
 */
function detachContent(
  inventory: readonly ObjectInstance[],
  source: TakeSource,
): { readonly inventory: readonly ObjectInstance[]; readonly container?: ObjectInstance } {
  if (source.location === 'floor') {
    // 라이브 가변 carve-out — 헤더 참조.
    source.container.contains.splice(source.index, 1)
    source.container.shotscur = Math.max(source.container.shotscur - 1, 0)
    return { inventory }
  }
  const container = removeFromOwnedContainer(source.container, source.index)
  return { inventory: replaceById(inventory, container), container }
}

/** 금화 꺼내기 — 가산·응답 스탯을 먼저 만든 뒤 컨테이너에서 빼고 등록·마킹한다. */
function takeMoney(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  source: TakeSource,
  now: number,
): HandlerResult {
  const { goldAfter } = pickupMoney(live.character.gold, {
    objnum: 0,
    type: MONEY,
    value: source.content.value,
  })
  const character: Character = { ...live.character, gold: goldAfter }
  // 상태를 바꾸기 전에 응답 스탯을 만든다 — 파생이 던져도 컨테이너·레지스트리가 바뀌지 않게 한다.
  const statsEvent = characterStatsEvent(character, now)

  const detached = detachContent(live.inventory, source)
  deps.liveRegistry.register({ ...live, character, inventory: [...detached.inventory] })
  // 더하는 쪽(캐릭터 소지금) 먼저, 빠지는 쪽(컨테이너)은 꼬리 이동으로 나중(D8).
  deps.markCharacterDirty(character._id, character)
  if (detached.container !== undefined) deps.markObjectDirtyRelocating(detached.container)

  notifyTake(deps, room, character._id, source)
  return [
    {
      type: 'item:taken',
      items: [source.content.name],
      containerName: source.container.name,
      gold: goldAfter,
    },
    statsEvent,
  ]
}

/** 내용물 → 새 소유 문서(단일 꺼내기 전이). 바닥·소유 컨테이너가 변환 함수만 다르다. */
function convertContent(source: TakeSource, characterId: string, id: string): ToOwnedObjectResult {
  return source.location === 'floor'
    ? toOwnedObject(source.content, characterId, id, takeSingleTransition)
    : toOwnedFromContained(source.content, characterId, id, takeSingleTransition)
}

/** 일반 물건 꺼내기 — 변환 성공 뒤에만 컨테이너에서 빼고 소지품에 넣는다. */
function takeObject(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  source: TakeSource,
  correlationId: string | undefined,
): HandlerResult {
  const characterId = live.character._id
  const converted = convertContent(source, characterId, deps.newObjectId())
  if (!converted.ok) {
    safeLogError(deps.logger)(
      { err: converted.error, actorId: characterId, roomId: room.roomId },
      '꺼내기 소유 문서 변환 실패',
    )
    return makeErrorEvent('internal', '꺼낸 아이템을 소지품으로 옮길 수 없습니다', correlationId)
  }
  const { doc } = converted

  // 상태 변경은 여기서부터다 — 위 준비가 모두 성공한 뒤에만 도달한다.
  const detached = detachContent(live.inventory, source)
  const { inventory, index } = insertByInventoryOrder(detached.inventory, doc)
  deps.liveRegistry.register({ ...live, inventory })
  // 더하는 쪽(새 문서) 먼저, 빠지는 쪽(컨테이너)은 꼬리 이동으로 나중(D8).
  deps.markObjectDirty(doc)
  if (detached.container !== undefined) deps.markObjectDirtyRelocating(detached.container)

  notifyTake(deps, room, characterId, source)
  return [
    { type: 'item:taken', items: [doc.name], containerName: source.container.name, gold: null },
    { type: 'inventory:added', item: toInventoryItemView(doc), index },
  ]
}

/** `item:take{컨테이너 1형태, target(+ordinal) | all}` 명령 핸들러 팩토리. */
export function createTakeHandler(deps: ItemCommandDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    if (command.type !== 'item:take') return undefined

    const scope = resolveLiveScope(deps, actor.characterId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope

    const containerSelector = toContainerSelector(command)
    if (containerSelector === undefined) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }
    // `모두` 꺼내기 — 물건 지목 접기 전에 갈라 {all, target}의 target을 이름 필터로 넘긴다. 은신은 판정 전에 푼다(712).
    if (command.all === true) {
      const current = deps.releaseStealth(actor.characterId) ?? live
      const now = deps.now()
      const flags = composeCharacterFlags(current.character, now)
      return handleTakeAll(deps, current, room, command, containerSelector, flags, now)
    }
    if (command.target === undefined) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }

    // 은신 해제(command2.c:712) — 판정 전이라 거부돼도 풀린다. 이후 단계는 해제된 엔트리를 쓴다.
    const current = deps.releaseStealth(actor.characterId) ?? live
    const now = deps.now()
    const flags = composeCharacterFlags(current.character, now)
    const outcome = resolveTake({
      inventory: current.inventory,
      room,
      container: containerSelector,
      object: { query: command.target, ordinal: command.ordinal },
      observerFlags: flags,
      gold: current.character.gold,
      carrier: carryState(current, flags),
    })
    if (outcome.kind === 'money') return takeMoney(deps, current, room, outcome.source, now)
    if (outcome.kind === 'take') return takeObject(deps, current, room, outcome.source, command.id)
    return makeErrorEvent('rule_rejected', REJECT_MESSAGES[outcome.kind], command.id)
  }
}
