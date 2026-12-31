import { canCarry, type CarrierState, type ItemInstance, type RoomNode } from 'shared'
import { CARETAKER } from '../combat/constants.js'
import { F_ISSET, MGUARD, OINVIS, ONOTAK, OSCENE, PBLIND } from '../world/hexFlags.js'
import {
  resolveRoomItem,
  resolveRoomItemById,
  type RoomTargetSelector,
} from '../world/roomTargetResolvers.js'
import { isAddableAmount } from '../economy/moneyService.js'
import { MONEY } from './taxonomy.js'
import { toWeightNode } from './carryState.js'

/**
 * 방 바닥 줍기 판정 게이트 — 오라클 `command2.c:694-810 get`의 `cmnd->num == 2` 분기를 순수 함수로
 * 옮긴다(#222 spec §3.3). 상태를 바꾸지 않고 판정 결과만 돌려준다 — 금화 가산·소유 문서 변환·방 목록
 * 제거·전송은 핸들러(`ws/handlers/get.ts`)가 결과를 보고 한다.
 *
 * 게이트 순서(오라클 그대로, 앞 게이트가 이긴다):
 * 1. `stone` — `find_obj(.., "초인의 돌", cmnd->val[1])`로 사용자가 친 **같은 서수**의 돌을 찾아 value 1001이고
 *    class < CARETAKER면 거부(command2.c:727-735). id 지목은 사용자가 친 서수가 없으므로 서수 1 기준이다.
 *    `모두` 줍기도 서수 1이다 — 오라클 `parse`가 비어 있는 서수 슬롯을 `val[1]=1`로 채운다(command1.c:505-580).
 * 2. `guarded` — `first_mon`을 순회해 처음 만난 MGUARD 몬스터가 있고 class < CARETAKER면 거부
 *    (command2.c:720-725·737-740). 가시성 게이트가 없으므로 투명 경비도 방해한다.
 * 3. `blind` — 관찰자 PBLIND(command2.c:741-744).
 * 4. `not-found` — `find_obj` 실패(command2.c:757-760), 또는 선택된 아이템이 OINVIS(command2.c:762-765).
 *    대상 해석은 여기서 처음 한다 — 이름 지목은 `resolveRoomItem`, id 지목은 `resolveRoomItemById`.
 *    1~3행은 대상 해석 전이므로 경비·실명 상태에서는 없는(오래된) id도 guarded·blind로 거부된다.
 *    PDINVI 관찰자만 투명 아이템을 고를 수 있고, 고르면 여기서 거부된다.
 * 5. `not-takeable` — ONOTAK 또는 OSCENE(command2.c:767-770).
 * 6. MONEY(type 10) 분기 — #196 그대로. 이미 완료한 임무의 금화면 먼저 `quest-done`이고, 다음으로 금액 범위를 검사해
 *    - `overflow` — 포트 전용. value가 0 이상의 안전한 정수가 아니거나 `gold + value`가
 *      `Number.MAX_SAFE_INTEGER`를 넘으면 상태 변경 전에 거부한다(#196 D12). 가산 자체는 핸들러가
 *      `pickupMoney`로 한다 — `pickupMoney`는 합산 범위를 검사하지 않으므로 이 게이트가 먼저 걸러야 한다.
 *    - `money{item}` — 통과. MONEY는 인벤에 들어가지 않으므로 무게·개수를 보지 않는다(#196 D5 유지, D7).
 * 7~10행은 비-MONEY 분기다. 비-MONEY 분기는 금액(value)을 보지 않는다.
 * 7. `not-yet` — 포트 전용. `type > 14`(게시판 엔트리 등)는 저장 스키마 범위 밖이다(D10).
 * 8. `too-heavy` — 오라클 무게·개수 게이트(command2.c:772-775). `canCarry(carrier, toWeightNode(item), 'get')`
 *    — 개수 150, 무게 `maxWeight` 상한(둘 다 strict `>`). 대상의 OWTLES 내용물은 `weightOf`가 뺀다.
 * 9. `quest-done` — `questnum > 0`이고 이미 완료한 임무면 거부한다(command2.c:778-787). 처음이면 통과하고 기록·보상은
 *    핸들러가 한다. 완료 여부는 `isQuestDone` 입력으로 받는다.
 * 10. `object{item}` — 통과.
 *
 * `item`은 언제나 `room.items`의 원소 참조 그대로다. 1~3행은 `checkGetPreconditions`, 6~10행은 `judgeFloorItem`으로
 * export해 `모두` 줍기(`items/all.ts` `planGetAll`, `get_all_rom`)가 같은 판정을 재사용한다(#224).
 */

/** 오라클 `초인의 돌` 판정 이름 질의와 value 표지(command2.c:728-731). */
const STONE_QUERY = '초인의 돌'
const STONE_VALUE = 1001

/** `resolveGet` 입력 — 관찰자 flags는 호출부가 `composeCharacterFlags`로 합성해 넘긴다(리졸버 계약). */
export interface GetInput {
  readonly room: RoomNode
  /**
   * 대상 지목 — 이름(오라클 `cmnd->str[1]`·`cmnd->val[1]`, 서수 생략 시 1) 또는 개체 id. 이름 지목은
   * 돌 판정과 대상 판정이 같은 서수를 쓰고, id 지목의 돌 판정은 서수 1이다.
   */
  readonly selector: RoomTargetSelector
  /** 관찰자 P-flag hex 스냅샷. */
  readonly observerFlags: string
  /** 관찰자 class — CARETAKER(10) 이상이면 stone·guarded를 통과한다. */
  readonly observerClass: number
  /** 관찰자 현재 금화 — overflow 판정에 쓴다. */
  readonly gold: number
  /** 줍기 전 소지 상태 — 호출부가 `carryState(live, flags)`로 만든다. too-heavy 판정에 쓴다. */
  readonly carrier: CarrierState
  /** 이미 완료한 임무 번호인가 — `questnum > 0`인 물건에만 묻는다. */
  readonly isQuestDone: (questnum: number) => boolean
}

/** 줍기 판정 결과 — 거부 9종과 성공 2종(money·object)의 판별 유니온. */
export type GetOutcome =
  | { readonly kind: 'stone' }
  | { readonly kind: 'guarded'; readonly guardName: string }
  | { readonly kind: 'blind' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'not-takeable' }
  | { readonly kind: 'not-yet' }
  | { readonly kind: 'overflow' }
  | { readonly kind: 'too-heavy' }
  | { readonly kind: 'quest-done' }
  | { readonly kind: 'money'; readonly item: ItemInstance }
  | { readonly kind: 'object'; readonly item: ItemInstance }

/** 저장 스키마 `type` 상한(0..14) — 7행 not-yet 경계(D10). */
const MAX_STORABLE_TYPE = 14

/** 사전 게이트 입력 — 방과 관찰자만 본다(대상 지목과 무관). */
export type GetPreconditionInput = Pick<GetInput, 'room' | 'observerFlags' | 'observerClass'>

/** 사전 게이트 거부 outcome(1~3행). */
export type GetPreconditionOutcome = Extract<GetOutcome, { kind: 'stone' | 'guarded' | 'blind' }>

/**
 * 1~3행 — 대상 해석 전의 방·관찰자 게이트. 걸리지 않으면 `undefined`.
 *
 * @param stoneOrdinal 초인의 돌을 찾을 서수 — 이름 지목은 그 서수, id 지목·`모두`는 1이다.
 */
export function checkGetPreconditions(
  input: GetPreconditionInput,
  stoneOrdinal: number,
): GetPreconditionOutcome | undefined {
  const { room, observerFlags, observerClass } = input
  const privileged = observerClass >= CARETAKER

  const stone = resolveRoomItem(room, STONE_QUERY, observerFlags, stoneOrdinal)
  if (stone && !privileged && stone.value === STONE_VALUE) return { kind: 'stone' }

  const guard = room.creatures.find((creature) => F_ISSET(creature.flags, MGUARD))
  if (guard && !privileged) return { kind: 'guarded', guardName: guard.name }

  if (F_ISSET(observerFlags, PBLIND)) return { kind: 'blind' }
  return undefined
}

/**
 * 4행 대상 해석 — 이름은 접두·서수 매칭, id는 완전 일치. OINVIS 게이트는 두 리졸버가 같고, 숨은 물건(OHIDDN)은
 * id 지목에서만 거른다.
 */
function resolveTarget(input: GetInput): ItemInstance | undefined {
  const { room, selector, observerFlags } = input
  if (selector.kind === 'instance') {
    return resolveRoomItemById(room, selector.instanceId, observerFlags)
  }
  return resolveRoomItem(room, selector.query, observerFlags, selector.ordinal ?? 1)
}

/** 개별 아이템 판정 outcome(6~10행). */
export type FloorItemJudgement = Extract<
  GetOutcome,
  { kind: 'overflow' | 'money' | 'not-yet' | 'too-heavy' | 'quest-done' | 'object' }
>

/**
 * 6~10행 — 대상이 정해진 뒤 아이템 하나를 판정한다(금화 금액 범위, type>14, 무게·개수, 임무 완료).
 * 가시성·ONOTAK·OSCENE(4~5행)은 보지 않는다 — 호출부가 먼저 거른다.
 *
 * @param gold 관찰자 현재 금화(overflow 판정)
 * @param carrier 판정 시점 소지 상태(too-heavy 판정)
 * @param isQuestDone 판정 시점에 이미 완료한 임무 번호인가(quest-done 판정)
 */
export function judgeFloorItem(
  item: ItemInstance,
  gold: number,
  carrier: CarrierState,
  isQuestDone: (questnum: number) => boolean,
): FloorItemJudgement {
  const questDone = item.questnum > 0 && isQuestDone(item.questnum)
  if (item.type === MONEY) {
    if (questDone) return { kind: 'quest-done' }
    if (!isAddableAmount(gold, item.value)) return { kind: 'overflow' }
    return { kind: 'money', item }
  }
  if (item.type > MAX_STORABLE_TYPE) return { kind: 'not-yet' }
  if (!canCarry(carrier, toWeightNode(item), 'get')) return { kind: 'too-heavy' }
  if (questDone) return { kind: 'quest-done' }
  return { kind: 'object', item }
}

/**
 * 방 바닥 아이템 줍기를 판정한다. 순수 함수 — `room`과 그 하위 배열·객체를 변형하지 않는다.
 */
export function resolveGet(input: GetInput): GetOutcome {
  const { selector } = input
  const stoneOrdinal = selector.kind === 'name' ? (selector.ordinal ?? 1) : 1
  const blocked = checkGetPreconditions(input, stoneOrdinal)
  if (blocked) return blocked

  const item = resolveTarget(input)
  if (!item || F_ISSET(item.flags, OINVIS)) return { kind: 'not-found' }
  if (F_ISSET(item.flags, ONOTAK) || F_ISSET(item.flags, OSCENE)) return { kind: 'not-takeable' }
  return judgeFloorItem(item, input.gold, input.carrier, input.isQuestDone)
}
