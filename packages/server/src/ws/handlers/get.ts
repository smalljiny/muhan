import type { Character, ClientCommand, ItemInstance, RoomNode, ServerEvent } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { EntryLogger } from '../../world/liveCharacterEntry.js'
import type { ResolveCharacterName } from '../../world/roomTargetResolvers.js'
import { projectRoomView } from '../../world/roomView.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { pickupMoney } from '../../economy/moneyService.js'
import { resolveGet, type GetOutcome } from '../../items/get.js'
import { MONEY } from '../../items/taxonomy.js'
import { makeErrorEvent } from '../serverEvent.js'
import { isolateCall, safeLogError } from '../isolate.js'
import type { SendToRoom } from '../roomBroadcast.js'

/**
 * item:get 핸들러 의존성 seam(전역 금지 — 인자 주입).
 *
 * `liveRegistry`는 라이브 캐릭터 단일 출처로, 조회(`get`)와 gold를 가산한 새 엔트리 교체(`register`)만
 * 쓴다. `resolveRoom`은 by-character 방 리졸버(방 위치 단일 출처는 `character.currentRoom`)다. `now`는
 * 관찰자 P-flag 합성 시점이다(`worldClock.currentTick()` 도메인). `markCharacterDirty`는 write-behind 영속화
 * seam이다. `resolveCharacterName`·`sendToRoom`은 wiring이 world:room 생산자·presence 방송기에 준 것과
 * **같은 인스턴스**다(#3). `sendToRoom`은 수신자별 실패를 삼키지만, 핸들러는 그래도 하위 단계별로 격리한다.
 * `logger`는 그 격리 로그용이다.
 */
export interface GetHandlerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly now: () => number
  readonly markCharacterDirty: MarkCharacterDirty
  readonly resolveCharacterName: ResolveCharacterName
  readonly sendToRoom: SendToRoom
  readonly logger: Pick<EntryLogger, 'error'>
}

/** `resolveGet`의 거부 outcome 종류(성공 `money`를 뺀 7종). */
type RejectKind = Exclude<GetOutcome['kind'], 'money'>

/**
 * 거부 문구 — spec §3.3 표의 문구를 그대로 옮긴다. `Record`가 outcome 누락을 컴파일에서 막는다
 * (train·study·attack 핸들러 선례).
 *
 * `guarded`만 몬스터 이름 뒤에 붙는 꼬리다 — 오라클 `%M%j`의 조사 선택 유틸이 서버에 없어 `이(가)`를
 * 병기한다(`combat:aggro` 클라이언트 표시 선례). `not-yet`·`overflow`는 포트 전용 거부이고, `overflow`는
 * 오라클 소지 상한 문구를 재사용한다.
 */
const REJECT_MESSAGES: Record<RejectKind, string> = {
  stone: '초인의 돌의 힘이 당신이 무언가를 줍는것을 방해합니다.',
  guarded: '이(가) 당신이 어떤것을 줍는 것을 방해합니다.',
  blind: '그런 건 보이지 않습니다.',
  'not-found': '그런건 여기 없어요.',
  'not-takeable': '주을 수 있는 물건이 아닙니다.',
  'not-yet': '아직 주울 수 없는 물건입니다.',
  overflow: '당신은 더이상 가질 수 없습니다.',
}

/** 거부 outcome → 사람용 문구. guarded는 몬스터 이름을 앞에 붙인다. */
function rejectMessage(outcome: Exclude<GetOutcome, { kind: 'money' }>): string {
  if (outcome.kind === 'guarded') return `${outcome.guardName}${REJECT_MESSAGES.guarded}`
  return REJECT_MESSAGES[outcome.kind]
}

/**
 * 관찰자 전송(spec §3.1 4단계) — 본인을 뺀 방 점유자에게 `item:observed` → `world:room`을 보낸다.
 * 두 하위 단계를 **각각** 격리해 앞 단계 실패와 무관하게 뒤 단계를 실행하고, 이 함수는 던지지 않는다
 * (attack 핸들러 `sendToObservers` 선례). 행위자 이름이 해석되지 않으면(`undefined`·빈 문자열)
 * `item:observed`만 생략한다(presence 방송기 관례). 방 뷰는 금화를 뺀 뒤 변환하므로 주운 금화가 없다.
 */
function sendToObservers(
  deps: Pick<GetHandlerDeps, 'sendToRoom' | 'resolveCharacterName' | 'logger'>,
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
    deps.sendToRoom(
      room,
      { type: 'item:observed', actor: { characterId: actorId, name }, itemName: item.name },
      exclude,
    )
  })

  isolateCall(logError, { ...fields, step: 'room' }, '줍기 관찰자 방 뷰 전송 실패', () => {
    deps.sendToRoom(
      room,
      { type: 'world:room', ...projectRoomView(room, deps.resolveCharacterName) },
      exclude,
    )
  })
}

/**
 * `item:get{target, ordinal?, id?}` 명령을 방 바닥 금화 줍기로 연결하는 핸들러 팩토리.
 *
 * 판정(초인의 돌·경비·실명·대상 해석·줍기 불가·MONEY 한정·금액 범위)은 전부 순수 게이트 `resolveGet`
 * (`items/get.ts`)이 담당한다 — 핸들러는 라이브 조회·flags 합성·결과 사상·상태 변경·전송만 한다.
 *
 * ## 거부 문구 근거
 * spec §3.3 1~7행의 문구를 `REJECT_MESSAGES`로 옮긴다. 거부는 상태를 바꾸지 않고 마킹·전송 없이
 * `error{rule_rejected, message, correlationId}` 1개로 답한다(train·study 관례). 빈 target 등 스키마
 * 위반은 라우터가 `bad_payload`로 끊어 이 핸들러에 오지 않는다(§3.3 0행).
 *
 * ## 결정 요약
 * - D5 무게·개수 게이트는 적용하지 않는다 — MONEY는 인벤에 들어가지 않는다(known-divergence).
 * - D6 `모두` 줍기는 지원하지 않는다 — 이름 질의로 처리된다.
 * - D7 OPERMT·OTEMPP 해제·영구 아이템 재생성은 하지 않는다 — 주운 MONEY는 사라진다.
 * - D8 PHIDDN 해제는 생략한다 — 영속 경로가 없어 항상 0이다.
 * - D12 금액이 저장 계약(0 이상의 안전한 정수) 밖이면 `resolveGet`이 상태 변경 **전에** `overflow`로 거부한다.
 * - D14 가산은 기존 `pickupMoney`를 재사용한다. `pickupMoney`는 합산 범위를 검사하지 않고 위반 시 던지므로
 *   D12 게이트가 먼저 걸러야 한다 — 아이템을 먼저 빼고 가산이 던지면 금화가 사라진다.
 *
 * ## 관찰자 flags는 1회만 합성한다
 * `composeCharacterFlags(live.character, now)`를 1회 불러 그 스냅샷으로 돌·대상 해석·실명 판정을 모두
 * 한다(attack·study 핸들러 선례).
 *
 * ## 방 아이템 제거 — 라이브 가변 carve-out
 * `room.items`는 라이브 월드 그래프의 가변 배열이다. 성공 시 `resolveGet`이 돌려준 **같은 참조**를
 * `splice`로 뺀다(id가 아니라 참조 동일성 — spec §3.1). creatureTick scavenge가 방 아이템을 줍는 것과 같은
 * 라이브 가변 carve-out이다. 캐릭터 문서는 불변 갱신(`{ ...character, gold }`)으로 새로 만든다.
 *
 * ## 전송 순서 (spec §3.1 소켓별 순서 계약)
 * - 본인: 핸들러 **반환**으로 `[item:gotGold, world:room]`(요청 소켓으로 나간다).
 * - 관찰자: `sendToRoom`(본인 제외)으로 `item:observed` → `world:room`.
 * 순서는 소켓마다 보장하며, 본인과 관찰자 사이의 상대 순서는 계약하지 않는다(attack 핸들러 선례).
 * 두 이벤트 모두 상태 이벤트라 correlationId를 싣지 않는다.
 *
 * ## 라이브 엔트리 교체
 * `{ ...live, character }`로 나머지 필드(인벤토리)를 그대로 옮긴다(train 핸들러 선례) — 새 엔트리를
 * 통째로 지으면 진입에서 1회 로드한 인벤이 조용히 사라진다.
 *
 * 반환:
 *   - 성공 → `[item:gotGold{name, amount, gold}, world:room]`.
 *   - 게임 규칙 거부 → `error{rule_rejected, message}` 1개(id 있으면 correlationId 반향).
 *   - 라이브 미등록 actor·방 미해석 → `error{internal}`(조립 오류 — 게임 규칙 거부와 구분).
 */
export function createGetHandler(deps: GetHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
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

    // (4) 판정 일체를 순수 게이트에 위임한다. 관찰자 flags는 여기서 1회만 합성한다.
    const outcome = resolveGet({
      room,
      query: command.target,
      ordinal: command.ordinal,
      observerFlags: composeCharacterFlags(live.character, deps.now()),
      observerClass: live.character.class,
      gold: live.character.gold,
    })
    if (outcome.kind !== 'money') {
      return makeErrorEvent('rule_rejected', rejectMessage(outcome), command.id)
    }

    // (5) 성공 — 가산(D14) → 방 바닥에서 그 인스턴스 제거 → 라이브 교체 → 영속 마킹. 가산을 먼저 해
    //     만약 던지더라도 방 아이템이 사라지지 않게 한다(D12 게이트가 이미 범위를 보장한다).
    //     `register`는 던지지 않는 Map 대입이라 제거 뒤에 두어도 아이템만 사라지는 경로가 없다.
    const { item } = outcome
    // 참조 동일성으로 위치를 찾는다. 게이트가 같은 틱에 room.items 원소를 돌려주므로 -1은 불변식 위반이며,
    // 그대로 splice(-1, 1)하면 엉뚱한 마지막 아이템이 사라지므로 상태를 바꾸기 전에 막는다.
    const index = room.items.indexOf(item)
    if (index < 0) {
      return makeErrorEvent('internal', '주울 아이템을 방에서 찾을 수 없습니다', command.id)
    }
    const { goldAfter } = pickupMoney(live.character.gold, {
      objnum: 0,
      type: MONEY,
      value: item.value,
    })
    room.items.splice(index, 1)
    const character: Character = { ...live.character, gold: goldAfter }
    deps.liveRegistry.register({ ...live, character })
    deps.markCharacterDirty(actor.characterId, character)

    // (6) 관찰자 전송 — 하위 단계별 격리, 던지지 않는다.
    sendToObservers(deps, room, actor.characterId, item)

    // (7) 본인 반환.
    return [
      { type: 'item:gotGold', name: item.name, amount: item.value, gold: goldAfter },
      { type: 'world:room', ...projectRoomView(room, deps.resolveCharacterName) },
    ]
  }
}
