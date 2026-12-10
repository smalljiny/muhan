import type { Character, ClientCommand, ItemInstance, RoomNode, ServerEvent } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { EntryLogger } from '../../world/liveCharacterEntry.js'
import type { ResolveCharacterName } from '../../world/roomTargetResolvers.js'
import { createRoomViewProjector, projectRoomView } from '../../world/roomView.js'
import type { ResolveActorFlags } from '../../world/occupantVisibility.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { pickupMoney } from '../../economy/moneyService.js'
import { resolveGet, type GetOutcome } from '../../items/get.js'
import { MONEY } from '../../items/taxonomy.js'
import { carryState } from '../../items/carryState.js'
import { toOwnedObject } from '../../items/toOwnedObject.js'
import { insertById } from '../../items/inventoryOrder.js'
import type { MarkObjectDirty } from '../../save/markObjectDirty.js'
import { toInventoryItemView } from '../inventoryView.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { isolateCall, safeLogError } from '../isolate.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { actorObservedFor } from '../observerBroadcast.js'
import { toRoomTargetSelector } from '../targetSelector.js'
import type { ReleaseStealth } from '../stealthRelease.js'

/**
 * item:get 핸들러 의존성 seam(전역 금지 — 인자 주입).
 *
 * `liveRegistry`는 라이브 캐릭터 단일 출처로, 조회(`get`)와 새 엔트리 교체(`register` — 금화는 gold 가산,
 * 일반 아이템은 인벤 삽입)만 쓴다. `resolveRoom`은 by-character 방 리졸버(방 위치 단일 출처는
 * `character.currentRoom`)다. `now`는 관찰자 P-flag 합성 시점이다(`worldClock.currentTick()` 도메인).
 * `markCharacterDirty`(금화)·`markObjectDirty`(일반 아이템 소유 문서)는 write-behind 영속화 seam이다.
 * `newObjectId`는 새 소유 문서 `_id`(Mongo ObjectId 16진 문자열) 생성기다 — 테스트가 결정적 시퀀스를 넣는다.
 * `resolveCharacterName`·`resolveActorFlags`·`sendToRoom`은 wiring이 world:room 생산자·presence 방송기에 준 것과
 * **같은 인스턴스**다(#3). `sendToRoom`은 수신자별 실패를 삼키지만, 핸들러는 그래도 하위 단계별로 격리한다.
 * `logger`는 그 격리 로그용이다.
 */
export interface GetHandlerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly now: () => number
  readonly markCharacterDirty: MarkCharacterDirty
  readonly markObjectDirty: MarkObjectDirty
  readonly newObjectId: () => string
  readonly resolveCharacterName: ResolveCharacterName
  /** 방 뷰 점유자 은신·투명 판정용 캐릭터 flags 리졸버(PHIDDN·PINVIS·관찰자 PDINVI) — 본인·관찰자 방 뷰를 받는 사람 기준으로 투영한다(#247). */
  readonly resolveActorFlags: ResolveActorFlags
  readonly sendToRoom: SendToRoom
  /** 은신 해제 헬퍼(#247) — 지목 검증 뒤 판정 전에 줍는 사람의 은신을 푼다. 다른 해제 지점과 같은 참조다(#3). */
  readonly releaseStealth: ReleaseStealth
  readonly logger: Pick<EntryLogger, 'error'>
}

/** `resolveGet`의 성공 outcome. */
type SuccessOutcome = Extract<GetOutcome, { kind: 'money' | 'object' }>

/** `resolveGet`의 거부 outcome 종류(성공 `money`·`object`를 뺀 8종). */
type RejectKind = Exclude<GetOutcome['kind'], SuccessOutcome['kind']>

/**
 * 거부 문구 — spec §3.3 표의 문구를 그대로 옮긴다. `Record`가 outcome 누락을 컴파일에서 막는다
 * (train·study·attack 핸들러 선례).
 *
 * `guarded`만 몬스터 이름 뒤에 붙는 꼬리다 — 오라클 `%M%j`의 조사 선택 유틸이 서버에 없어 `이(가)`를
 * 병기한다(`combat:aggro` 클라이언트 표시 선례). `not-yet`·`overflow`는 포트 전용 거부이고, `overflow`는
 * 오라클 소지 상한 문구(`too-heavy`, command2.c:772-775)를 재사용한다.
 */
const REJECT_MESSAGES: Record<RejectKind, string> = {
  stone: '초인의 돌의 힘이 당신이 무언가를 줍는것을 방해합니다.',
  guarded: '이(가) 당신이 어떤것을 줍는 것을 방해합니다.',
  blind: '그런 건 보이지 않습니다.',
  'not-found': '그런건 여기 없어요.',
  'not-takeable': '주을 수 있는 물건이 아닙니다.',
  'not-yet': '아직 주울 수 없는 물건입니다.',
  overflow: '당신은 더이상 가질 수 없습니다.',
  'too-heavy': '당신은 더이상 가질 수 없습니다.',
}

/** 거부 outcome → 사람용 문구. guarded는 몬스터 이름을 앞에 붙인다. */
function rejectMessage(outcome: Exclude<GetOutcome, SuccessOutcome>): string {
  if (outcome.kind === 'guarded') return `${outcome.guardName}${REJECT_MESSAGES.guarded}`
  return REJECT_MESSAGES[outcome.kind]
}

/**
 * 관찰자 전송(spec §3.1 4단계) — 본인을 뺀 방 점유자에게 `item:observed` → `world:room`을 보낸다.
 * 두 하위 단계를 **각각** 격리해 앞 단계 실패와 무관하게 뒤 단계를 실행하고, 이 함수는 던지지 않는다
 * (attack 핸들러 `sendToObservers` 선례). 행위자 이름이 해석되지 않으면(`undefined`·빈 문자열)
 * `item:observed`만 생략한다(presence 방송기 관례). 방 뷰는 금화를 뺀 뒤 변환하므로 주운 금화가 없다.
 * 방 뷰는 수신자별 빌더로 투영해 관찰자마다 숨은 점유자를 뺀다(#247).
 * 줍는 사람이 투명(PINVIS)이면 `item:observed`를 투명 필터 빌더로 보내 감지 못하는 관찰자를 건너뛴다(스펙 G1, D1).
 */
function sendToObservers(
  deps: Pick<
    GetHandlerDeps,
    'sendToRoom' | 'resolveCharacterName' | 'resolveActorFlags' | 'logger'
  >,
  room: RoomNode,
  actorId: string,
  item: ItemInstance,
): void {
  const logError = safeLogError(deps.logger)
  const exclude = new Set([actorId])
  const fields = { actorId, roomId: room.roomId, itemInstanceId: item.instanceId }

  isolateCall(logError, { ...fields, step: 'observed' }, '줍기 관찰자 통지 전송 실패', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const observed: ServerEvent = {
      type: 'item:observed',
      actor: { characterId: actorId, name },
      action: 'get',
      itemNames: [item.name],
      containerName: null,
      amount: null,
    }
    // 투명 행위자는 감지 못하는 관찰자에게 보내지 않는다(#259 D1).
    deps.sendToRoom(room, actorObservedFor(deps.resolveActorFlags, observed, actorId), exclude)
  })

  isolateCall(logError, { ...fields, step: 'room' }, '줍기 관찰자 방 뷰 전송 실패', () => {
    // 관찰자 기준 방 뷰 — 숨은(PHIDDN)·관찰자가 감지하지 못하는 투명(PINVIS) 다른 점유자를 뺀다(본인은 남긴다, D8). 투영기는 전송 1회에 하나다.
    const project = createRoomViewProjector(room, deps.resolveCharacterName, deps.resolveActorFlags)
    deps.sendToRoom(room, (observerId) => ({ type: 'world:room', ...project(observerId) }), exclude)
  })
}

/** 관찰자 `observerId` 기준 방 뷰 — 숨은(PHIDDN)·관찰자가 감지하지 못하는 투명(PINVIS) 다른 점유자를 뺀다(본인은 남긴다, D8). */
function roomViewFor(
  deps: Pick<GetHandlerDeps, 'resolveCharacterName' | 'resolveActorFlags'>,
  room: RoomNode,
  observerId: string,
): ServerEvent {
  return {
    type: 'world:room',
    ...projectRoomView(room, deps.resolveCharacterName, {
      observerId,
      resolveActorFlags: deps.resolveActorFlags,
    }),
  }
}

/** 핸들러 반환 타입 — 라우터 `CommandHandler` 반환과 같다. */
type HandlerResult = ServerEvent | readonly ServerEvent[]

/**
 * 금화 성공 처리(#196 그대로) — 가산(D14) → 방 바닥에서 그 인스턴스 제거 → 라이브 교체 → 영속 마킹 →
 * 관찰자 전송 → 본인 반환. 가산을 먼저 해 만약 던지더라도 방 아이템이 사라지지 않게 한다(D12 게이트가
 * 이미 범위를 보장한다). `register`는 던지지 않는 Map 대입이라 제거 뒤에 두어도 아이템만 사라지는 경로가 없다.
 * 본인 반환의 `character:stats`는 가산 **이후** 문서에서 만든다 — 패널 금화의 단일 출처라 `item:gotGold.gold`와
 * 같은 값이어야 한다.
 */
function pickUpMoney(
  deps: GetHandlerDeps,
  live: LiveCharacter,
  room: RoomNode,
  index: number,
  item: ItemInstance,
  now: number,
): HandlerResult {
  const { goldAfter } = pickupMoney(live.character.gold, {
    objnum: 0,
    type: MONEY,
    value: item.value,
  })
  const character: Character = { ...live.character, gold: goldAfter }
  // 상태를 바꾸기 전에 응답 스탯을 만든다 — 파생(resolveHpMax 등)이 던져도 방·레지스트리가 바뀌지 않게 한다.
  const statsEvent = characterStatsEvent(character, now)
  room.items.splice(index, 1)
  deps.liveRegistry.register({ ...live, character })
  deps.markCharacterDirty(character._id, character)

  sendToObservers(deps, room, character._id, item)
  return [
    { type: 'item:gotGold', name: item.name, amount: item.value, gold: goldAfter },
    statsEvent,
    roomViewFor(deps, room, character._id),
  ]
}

/**
 * 일반 아이템 성공 처리(spec §3.2 4b·§3.4) — 실패할 수 있는 준비를 **모두** 끝낸 뒤에만 상태를 바꾼다.
 *
 * 1. 새 `_id` 생성 → `toOwnedObject`로 오라클 플래그 전이를 적용한 소유 문서를 만들고 스키마로 검증한다.
 *    최상위 게이트를 통과해도 내용물이 저장 스키마 밖(`type > 14` 등)이면 `ok: false`다 — 이때는 로그를
 *    남기고 `error{internal}`로 끝낸다. 방·인벤·마킹·전송 모두 그대로다.
 * 2. 여기까지 상태 변경이 없다. 그다음 방에서 참조로 제거 → 라이브 인벤 `_id` 정렬 위치에 삽입
 *    (`insertById`가 새 배열과 삽입 위치를 돌려준다 — 새 배열은 등록하고, 삽입 위치는 방 위치 `index`와
 *    구분해 `insertedAt`으로 받아 `inventory:added.index`로 싣는다)
 *    → `markObjectDirty(doc)` 1회. 이 세 단계는 던지지 않는다.
 * 3. 관찰자 `item:observed` → `world:room`, 본인 반환 `[item:got, inventory:added, world:room]`.
 *
 * 캐릭터 문서는 바뀌지 않으므로 `markCharacterDirty`는 부르지 않는다.
 */
function pickUpObject(
  deps: GetHandlerDeps,
  live: LiveCharacter,
  room: RoomNode,
  index: number,
  item: ItemInstance,
  correlationId: string | undefined,
): HandlerResult {
  const characterId = live.character._id
  const converted = toOwnedObject(item, characterId, deps.newObjectId())
  if (!converted.ok) {
    safeLogError(deps.logger)(
      {
        err: converted.error,
        actorId: characterId,
        roomId: room.roomId,
        itemInstanceId: item.instanceId,
      },
      '줍기 소유 문서 변환 실패',
    )
    return makeErrorEvent('internal', '주운 아이템을 소지품으로 옮길 수 없습니다', correlationId)
  }
  const { doc } = converted

  // 상태 변경은 여기서부터다 — 위 준비가 모두 성공한 뒤에만 도달한다.
  room.items.splice(index, 1)
  const { inventory, index: insertedAt } = insertById(live.inventory, doc)
  deps.liveRegistry.register({ ...live, inventory })
  deps.markObjectDirty(doc)

  sendToObservers(deps, room, characterId, item)
  return [
    { type: 'item:got', itemName: item.name },
    { type: 'inventory:added', item: toInventoryItemView(doc), index: insertedAt },
    roomViewFor(deps, room, characterId),
  ]
}

/**
 * `item:get{target?, ordinal?, instanceId?, id?}` 명령을 방 바닥 줍기(금화·일반 아이템)로 연결하는 핸들러 팩토리.
 *
 * 판정(초인의 돌·경비·실명·대상 해석·줍기 불가·금화 금액 범위·종류·무게·개수·퀘스트)은 전부 순수 게이트
 * `resolveGet`(`items/get.ts`)이 담당한다 — 핸들러는 라이브 조회·flags 합성·소지 상태 산출·결과 사상·
 * 상태 변경·전송만 한다.
 *
 * ## 거부 문구 근거
 * spec §3.3의 문구를 `REJECT_MESSAGES`로 옮긴다. 거부는 상태를 바꾸지 않고 마킹·전송 없이
 * `error{rule_rejected, message, correlationId}` 1개로 답한다(train·study 관례). 빈 target 등 스키마
 * 위반은 라우터가 `bad_payload`로 끊어 이 핸들러에 오지 않는다(§3.3 0행).
 *
 * ## 결정 요약
 * - #222 D7 MONEY는 무게·개수를 보지 않는다(#196 D5 유지) — MONEY는 인벤에 들어가지 않는다.
 *   일반 아이템만 `carryState(live, flags)`로 산출한 소지 상태로 무게·개수를 판정한다.
 * - #222 D5 퀘스트 아이템(`questnum > 0`)·D10 `type > 14`는 `not-yet`으로 거부한다(포트 전용).
 * - #222 D6 일반 아이템은 OTEMPP·OPERMT·OHIDDN 플래그 전이만 한다(`toOwnedObject`) — 방 영구 아이템
 *   재생성은 다루지 않는다. 주운 MONEY는 사라진다.
 * - #196 D6 `모두` 줍기는 지원하지 않는다 — 이름 질의로 처리된다.
 * - #247 은신 해제 — 오라클은 인자 검사(command2.c:705) 뒤 `F_CLR(PHIDDN)`(712)을 하고 판정한다. 포트도 지목
 *   검증 뒤·flags 합성 전에 `releaseStealth`로 풀어 판정 거부여도 풀리고, 지목이 없으면(bad_payload) 풀지 않는다.
 *   이후 단계는 해제 헬퍼가 돌려준 엔트리를 쓴다 — 옛 `live`로 되쓰면 hidden이 되살아난다.
 * - #196 D12·D14 금액 범위 밖이면 `resolveGet`이 상태 변경 **전에** `overflow`로 거부하고, 가산은
 *   `pickupMoney`를 재사용한다.
 *
 * ## 관찰자 flags는 1회만 합성한다
 * `composeCharacterFlags(live.character, now)`를 1회 불러 그 스냅샷으로 돌·대상 해석·실명 판정과 소지
 * 상태(PPROTE) 산출을 모두 한다(attack·study 핸들러 선례).
 *
 * ## 방 아이템 제거 — 라이브 가변 carve-out
 * `room.items`는 라이브 월드 그래프의 가변 배열이다. 성공 시 `resolveGet`이 돌려준 **같은 참조**를
 * `splice`로 뺀다(id가 아니라 참조 동일성 — spec §3.1). creatureTick scavenge가 방 아이템을 줍는 것과 같은
 * 라이브 가변 carve-out이다. 캐릭터 문서·인벤 배열은 불변 갱신으로 새로 만든다.
 *
 * ## 전송 순서 (spec §3.5 소켓별 순서 계약)
 * - 본인: 핸들러 **반환**으로 금화 `[item:gotGold, character:stats, world:room]`, 일반 아이템
 *   `[item:got, inventory:added, world:room]`(요청 소켓으로 나간다).
 * - 관찰자: `sendToRoom`(본인 제외)으로 `item:observed` → `world:room`.
 * 순서는 소켓마다 보장하며, 본인과 관찰자 사이의 상대 순서는 계약하지 않는다(attack 핸들러 선례).
 * 모두 상태 이벤트라 correlationId를 싣지 않는다.
 *
 * ## 라이브 엔트리 교체
 * `{ ...live, character }`·`{ ...live, inventory }`로 나머지 필드를 그대로 옮긴다(train 핸들러 선례) —
 * 새 엔트리를 통째로 지으면 진입에서 1회 로드한 인벤이나 캐릭터 문서가 조용히 사라진다.
 *
 * 반환:
 *   - 성공 → 위 본인 이벤트 배열.
 *   - 게임 규칙 거부 → `error{rule_rejected, message}` 1개(id 있으면 correlationId 반향).
 *   - `all` 지목(`모두` 줍기, 아직 미연결) → `error{rule_rejected}`("아직 지원하지 않는 명령입니다.") — 상태 불변.
 *   - 지목 필드가 없거나 둘 다 있음(스키마 refine이 막아 라이브 도달 불가) → `error{bad_payload}`.
 *   - 라이브 미등록 actor·방 미해석·참조 위치 불일치·소유 문서 변환 실패 → `error{internal}`
 *     (조립·데이터 오류 — 게임 규칙 거부와 구분).
 */
export function createGetHandler(deps: GetHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // (1) defensive narrow — router는 item:get type에만 이 핸들러를 연결한다.
    if (command.type !== 'item:get') return undefined

    // (2) 라이브 캐릭터 단일 출처 조회. 미등록 actor는 조립 오류다.
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) {
      return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
    }

    // (3) 현재 방 해석(by-character). 세션 액터는 항상 방 안에 있으므로 미해석은 조립 오류다.
    const room = deps.resolveRoom(actor.characterId)
    if (room === undefined) {
      return makeErrorEvent('internal', '현재 방을 찾을 수 없습니다', command.id)
    }

    // (4a) `모두` 줍기는 아직 처리하지 않는다 — 지목 접기 전에 끊는다. 접기에 맡기면 {all, target}이 이름
    //      지목으로 접혀 단일 줍기가 된다. 지목 검증 단계라 은신을 풀지 않는다.
    if (command.all === true) {
      return makeErrorEvent('rule_rejected', '아직 지원하지 않는 명령입니다.', command.id)
    }

    // (4) 지목 필드를 이름·id selector로 접는다. 스키마 refine이 "정확히 하나"를 강제하므로 undefined는
    //     라이브 도달 불가인 방어선이다 — 어느 한쪽을 임의로 고르지 않고 bad_payload로 끊는다.
    const selector = toRoomTargetSelector(command)
    if (selector === undefined) {
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
    }

    // (5) 은신 해제(#247, command2.c:712) — 지목 검증 뒤·판정 전. 이후 단계는 해제된 엔트리(`current`)를 쓴다.
    //     undefined(미연결 등)면 명령을 끊지 않고 조회한 엔트리로 폴백한다.
    const current = deps.releaseStealth(actor.characterId) ?? live

    // (6) 판정 일체를 순수 게이트에 위임한다. 관찰자 flags는 여기서 1회만 합성한다. `now`도 1회만 읽어
    //     금화 성공 응답의 `character:stats`(유효 최대치)에 같은 시점을 쓴다.
    const now = deps.now()
    const flags = composeCharacterFlags(current.character, now)
    const outcome = resolveGet({
      room,
      selector,
      observerFlags: flags,
      observerClass: current.character.class,
      gold: current.character.gold,
      carrier: carryState(current, flags),
    })
    if (outcome.kind !== 'money' && outcome.kind !== 'object') {
      return makeErrorEvent('rule_rejected', rejectMessage(outcome), command.id)
    }

    // (7) 참조 동일성으로 위치를 찾는다. 게이트가 같은 틱에 room.items 원소를 돌려주므로 -1은 불변식
    //     위반이며, 그대로 splice(-1, 1)하면 엉뚱한 마지막 아이템이 사라지므로 상태를 바꾸기 전에 막는다.
    const index = room.items.indexOf(outcome.item)
    if (index < 0) {
      return makeErrorEvent('internal', '주울 아이템을 방에서 찾을 수 없습니다', command.id)
    }

    // (8) 성공 분기 — 상태 변경·마킹·관찰자 전송·본인 반환.
    if (outcome.kind === 'money') return pickUpMoney(deps, current, room, index, outcome.item, now)
    return pickUpObject(deps, current, room, index, outcome.item, command.id)
  }
}
