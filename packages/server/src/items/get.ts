import type { ItemInstance, RoomNode } from 'shared'
import { CARETAKER } from '../combat/constants.js'
import { F_ISSET, MGUARD, OINVIS, ONOTAK, OSCENE, PBLIND } from '../world/hexFlags.js'
import { resolveRoomItem } from '../world/roomTargetResolvers.js'
import { MONEY } from './taxonomy.js'

/**
 * 방 바닥 줍기 판정 게이트 — 오라클 `command2.c:694-810 get`의 `cmnd->num == 2` 분기를 순수 함수로
 * 옮긴다(spec §3.3 1~8행). 상태를 바꾸지 않고 판정 결과만 돌려준다 — 금화 가산·방 목록 제거·전송은
 * 핸들러(`ws/handlers/get.ts`)가 결과를 보고 한다.
 *
 * 게이트 순서(오라클 그대로, 앞 게이트가 이긴다):
 * 1. `stone` — `find_obj(.., "초인의 돌", cmnd->val[1])`로 사용자가 친 **같은 서수**의 돌을 찾아 value 1001이고
 *    class < CARETAKER면 거부(command2.c:727-735).
 * 2. `guarded` — `first_mon`을 순회해 처음 만난 MGUARD 몬스터가 있고 class < CARETAKER면 거부
 *    (command2.c:720-725·737-740). 가시성 게이트가 없으므로 투명 경비도 방해한다.
 * 3. `blind` — 관찰자 PBLIND(command2.c:741-744).
 * 4. `not-found` — `find_obj` 실패(command2.c:757-760), 또는 선택된 아이템이 OINVIS(command2.c:762-765).
 *    PDINVI 관찰자만 투명 아이템을 고를 수 있고, 고르면 여기서 거부된다.
 * 5. `not-takeable` — ONOTAK 또는 OSCENE(command2.c:767-770).
 * 6. `not-yet` — 포트 전용. MONEY(type 10)가 아니거나 type이 없으면 아직 줍지 못한다(D1).
 * 7. `overflow` — 포트 전용. value가 0 이상의 안전한 정수가 아니거나 `gold + value`가
 *    `Number.MAX_SAFE_INTEGER`를 넘으면 상태 변경 전에 거부한다(D12). 가산 자체는 핸들러가 `pickupMoney`로
 *    한다(D14) — `pickupMoney`는 합산 범위를 검사하지 않으므로 이 게이트가 먼저 걸러야 한다.
 * 8. `money{item}` — 통과. `item`은 `room.items`의 원소 참조 그대로다.
 *
 * 오라클의 무게·개수 게이트(command2.c:772-775)는 적용하지 않는다(D5 known-divergence). `모두` 줍기
 * (`get_all_rom`)도 지원하지 않아 이름 질의로 처리된다(D6).
 */

/** 오라클 `초인의 돌` 판정 이름 질의와 value 표지(command2.c:728-731). */
const STONE_QUERY = '초인의 돌'
const STONE_VALUE = 1001

/** `resolveGet` 입력 — 관찰자 flags는 호출부가 `composeCharacterFlags`로 합성해 넘긴다(리졸버 계약). */
export interface GetInput {
  readonly room: RoomNode
  /** 사용자가 친 이름 접두(오라클 `cmnd->str[1]`). */
  readonly query: string
  /** 1-base 서수(오라클 `cmnd->val[1]`). 생략 시 1. 돌 판정과 대상 판정이 같은 값을 쓴다. */
  readonly ordinal?: number
  /** 관찰자 P-flag hex 스냅샷. */
  readonly observerFlags: string
  /** 관찰자 class — CARETAKER(10) 이상이면 stone·guarded를 통과한다. */
  readonly observerClass: number
  /** 관찰자 현재 금화 — overflow 판정에 쓴다. */
  readonly gold: number
}

/** 줍기 판정 결과 — 거부 7종과 성공 1종의 판별 유니온. */
export type GetOutcome =
  | { readonly kind: 'stone' }
  | { readonly kind: 'guarded'; readonly guardName: string }
  | { readonly kind: 'blind' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'not-takeable' }
  | { readonly kind: 'not-yet' }
  | { readonly kind: 'overflow' }
  | { readonly kind: 'money'; readonly item: ItemInstance }

/** 1~3행 — 대상 해석 전의 방·관찰자 게이트. 걸리지 않으면 `undefined`. */
function checkPreconditions(input: GetInput, ordinal: number): GetOutcome | undefined {
  const { room, observerFlags, observerClass } = input
  const privileged = observerClass >= CARETAKER

  const stone = resolveRoomItem(room, STONE_QUERY, observerFlags, ordinal)
  if (stone && !privileged && stone.value === STONE_VALUE) return { kind: 'stone' }

  const guard = room.creatures.find((creature) => F_ISSET(creature.flags, MGUARD))
  if (guard && !privileged) return { kind: 'guarded', guardName: guard.name }

  if (F_ISSET(observerFlags, PBLIND)) return { kind: 'blind' }
  return undefined
}

/**
 * 7행 — 가산 결과가 저장 계약(0 이상의 안전한 정수) 안에 머무는지. `pickupMoney`가 gold·value를
 * 모두 0 이상 정수로 단언하므로 두 입력을 같은 기준으로 먼저 거른다.
 */
function isNonNegativeSafeInt(n: number): boolean {
  return Number.isSafeInteger(n) && n >= 0
}

function isAddableAmount(gold: number, value: number): boolean {
  return (
    isNonNegativeSafeInt(gold) &&
    isNonNegativeSafeInt(value) &&
    gold + value <= Number.MAX_SAFE_INTEGER
  )
}

/**
 * 방 바닥 아이템 줍기를 판정한다. 순수 함수 — `room`과 그 하위 배열·객체를 변형하지 않는다.
 */
export function resolveGet(input: GetInput): GetOutcome {
  const ordinal = input.ordinal ?? 1
  const blocked = checkPreconditions(input, ordinal)
  if (blocked) return blocked

  const item = resolveRoomItem(input.room, input.query, input.observerFlags, ordinal)
  if (!item || F_ISSET(item.flags, OINVIS)) return { kind: 'not-found' }
  if (F_ISSET(item.flags, ONOTAK) || F_ISSET(item.flags, OSCENE)) return { kind: 'not-takeable' }
  if (item.type !== MONEY) return { kind: 'not-yet' }
  if (!isAddableAmount(input.gold, item.value)) return { kind: 'overflow' }
  return { kind: 'money', item }
}
