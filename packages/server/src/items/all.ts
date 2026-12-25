import {
  matchesTargetName,
  weightOf,
  type CarrierState,
  type ItemInstance,
  type ObjectInstance,
} from 'shared'
import { DM } from '../combat/constants.js'
import { hasFlag } from '../world/door.js'
import {
  F_ISSET,
  OCONTN,
  OHIDDN,
  OINVIS,
  ONOTAK,
  OSCENE,
  OWTLES,
  PDINVI,
} from '../world/hexFlags.js'
import { RDUMPR } from '../world/roomFlags.js'
import { toWeightNode } from './carryState.js'
import { SACRIFICE_GOLD } from './drop.js'
import { OEVENT, ONEWEV } from './flags.js'
import {
  checkGetPreconditions,
  judgeFloorItem,
  type GetInput,
  type GetPreconditionOutcome,
} from './get.js'

/**
 * `모두` 판정 — 순수 함수만 둔다. 상태 변경·마킹·전송은 핸들러가 결과를 보고 한다(스펙 §3.3 `모두`).
 *
 * ## `모두` 줍기 — `planGetAll` (오라클 `get_all_rom`, command2.c:909-1030)
 * 1. 사전 게이트 — 단일 줍기와 같은 초인의 돌·MGUARD·실명(`checkGetPreconditions`, 718-744). `모두` 분기보다
 *    앞이라 걸리면 전체 거부다. 돌은 서수 1로 찾는다(`parse`가 빈 서수 슬롯을 1로 채운다) — 돌이 둘이면 첫 돌만 본다.
 * 2. 대상 고정 — 바닥 순서대로 OSCENE·ONOTAK·OHIDDN을 빼고 OINVIS는 PDINVI 관찰자만 남긴다(935-937). 이름 필터
 *    (`모든X`의 X)가 있으면 단일 지목과 같은 접두 규칙(`matchesTargetName`)으로 거른다.
 * 3. 순서대로 개별 판정(`judgeFloorItem`, 단일 줍기 6~10행) — 앞 성공이 바꾼 소지 상태·금화로 매번 다시 본다.
 *    - 일반 물건 성공: 개수 +1(+OCONTN이면 `shotscur`), 무게 +`weightOf`(OWTLES면 0) — `carryState` 미착용 규칙.
 *    - 금화 성공: 금화만 늘린다(#196 D5 — 금화는 무게·개수를 보지 않는다, §3.7 divergence).
 *    - `too-heavy`는 건너뛰고 안내 대상으로 센다(오라클 `heavy++; continue` — 중단하지 않는다).
 *    - `quest-done`(이미 완료한 임무)도 `too-heavy`와 같이 센다(오라클 958-962). 이번 회차에 고른 번호도 완료로 보아
 *      같은 번호의 둘째 물건을 건너뛴다.
 *    - 포트 `not-yet`(type>14)·금화 `overflow`는 안내 없이 건너뛴다(§3.2 표).
 * 4. 결과 — 성공이 있으면 `taken`(바닥 순서, `room.items` 원소 참조), 없으면 무게·개수 실패 유무로 `all-failed`
 *    ("너무 무거워" 안내) 또는 `empty`("여기에는 아무것도 없습니다." — 대상이 없거나 안내 없는 건너뛰기뿐).
 *
 * 오라클의 임무 완수 기록·보상(963-980)은 핸들러(`ws/handlers/getAll.ts`)가 실제로 줍는 물건으로 한다.
 *
 * 오라클과 다른 점(스펙 §3.7 divergence):
 * - `모든X` — 오라클은 936-938 자격 검사를 순회 중인 `op`에만 걸고, 941 `find_obj`가 돌려준 다음 매치 물건에는
 *   OSCENE·ONOTAK·OHIDDN을 보지 않아 장면물·줍기 불가 물건을 줍고 숨김까지 푼다(969). 포트는 제외를 먼저 하고
 *   이름으로 거른다 — 제외 아이템은 이름 필터로도 고르지 않는다.
 * - 개수 누적 — 오라클은 시작 때 `count_inv`로 한 번 세고 성공마다 `cnt++`만 한다(923·970). 포트는 컨테이너를
 *   주우면 `1 + shotscur`를 더해 150개 경계에서 오라클보다 엄격하다(단일 줍기의 소지 개수 규칙과 맞춘다).
 * - 변환 실패(스키마 밖 내용물) 항목도 판정 누적에는 들어가 있어, 뒤 항목이 too-heavy로 건너뛰어질 수 있다.
 *   상태 변경 전에 준비를 끝내므로 원자성은 지킨다.
 *
 * ## `모두` 버리기 — `planDropAll` (오라클 `drop_all_rom`, command2.c:1492-1574)
 * 1. 사전 검사 — `check_event_obj`(object.c:13-36, 호출 1510). 미착용 소지품(`first_obj`, 착용품 `ready[]`는 밖)과 그 내용물
 *    한 단계에 OEVENT 또는 questnum이 하나라도 있으면 `event-locked`로 전체 거부한다. 가시성·이름 필터·class와
 *    무관하다(DM 예외 없음, D12). 손자 내용물은 보지 않는다.
 * 2. 대상 — 미착용 소지품을 소지품 순서대로, PDINVI 관찰자가 아니면 OINVIS를 빼고(1517) 이름 필터(`모든X`의 X)를
 *    `matchesTargetName`으로 거른다. 오라클 `모든X`는 `find_obj`(같은 가시성 게이트 + `EQUAL`)로 다음 매치를 찾아
 *    전진하므로 "보이는 것 중 이름이 맞는 것 전부"와 같다.
 * 3. 순회 건너뛰기 — questnum·ONEWEV는 class < DM일 때 안내 없이 건너뛴다(1531-1532). questnum은 1의 사전
 *    검사가 이미 전체 거부하므로 실제로는 ONEWEV만 걸린다(오라클 조건을 그대로 둔다). 내용물의 ONEWEV는 보지 않는다.
 * 4. 결과 — 고른 것이 없으면 `empty`("당신은 아무것도 가지고 있지 않습니다."), 있으면 `drop{objects, sacrifice,
 *    sacrificeGold}`. 방이 RDUMPR이면 `sacrificeGold = 10 × 개수`(1550, 경험치 없음), 아니면 0.
 *
 * 오라클과 다른 점:
 * - 결과 문구의 같은 이름 묶음(`obj_str(last_obj, n)` — "장검 2개")은 하지 않는다. 결과 이벤트가 이름 목록을
 *   싣고(D3) 묶음 표시는 클라이언트 문구 몫이다.
 * - 제물 금화는 `Number.MAX_SAFE_INTEGER`에서 멈춘다(`addCapped`) — 오라클은 상한 없이 더한다(1550).
 */

/** `planGetAll` 입력 — 단일 줍기 입력에서 지목을 빼고 이름 필터를 더한다. */
export interface GetAllInput extends Omit<GetInput, 'selector'> {
  /** `모든X`의 X. 없으면 `모두`(전체). */
  readonly filter?: string
}

/** `모두` 줍기 판정 결과. */
export type GetAllOutcome =
  | GetPreconditionOutcome
  | { readonly kind: 'empty' }
  | { readonly kind: 'all-failed' }
  | {
      readonly kind: 'taken'
      /** 성공한 바닥 아이템(금화 포함), 바닥 순서. `room.items`의 원소 참조 그대로다. */
      readonly taken: readonly ItemInstance[]
      /** 주운 금화 합계. */
      readonly gold: number
      /** 무게·개수나 완료한 임무로 건너뛴 물건이 있었는지 — 핸들러가 "너무 무거워" 안내를 덧붙인다. */
      readonly tooHeavy: boolean
    }

/** `모두` 줍기의 돌 판정 서수(command1.c:505-580 `parse`의 기본 서수). */
const ALL_STONE_ORDINAL = 1

/** 오라클 935-937 — `모두` 줍기 대상 자격. */
function isGetAllCandidate(item: ItemInstance, observerFlags: string): boolean {
  if (F_ISSET(item.flags, OSCENE) || F_ISSET(item.flags, ONOTAK) || F_ISSET(item.flags, OHIDDN)) {
    return false
  }
  return F_ISSET(observerFlags, PDINVI) || !F_ISSET(item.flags, OINVIS)
}

/** 일반 물건 하나를 주운 뒤의 소지 상태 — 새 객체(불변). */
function carryAfter(carrier: CarrierState, item: ItemInstance): CarrierState {
  const weight = F_ISSET(item.flags, OWTLES) ? 0 : weightOf(toWeightNode(item))
  const contained = F_ISSET(item.flags, OCONTN) ? item.shotscur : 0
  return {
    ...carrier,
    weightCarried: carrier.weightCarried + weight,
    invCount: carrier.invCount + 1 + contained,
  }
}

/** 순회 누적 결과. */
interface GetAllJudgement {
  readonly taken: readonly ItemInstance[]
  readonly goldTaken: number
  readonly tooHeavy: boolean
}

/**
 * 대상을 바닥 순서대로 판정한다 — 앞 성공이 바꾼 소지 상태·금화로 매번 다시 본다(헤더 3).
 *
 * 누적은 지역 가변 상태(배열 push·스칼라 재대입)로 한 번 훑는다. 매 단계 누적 객체·배열을 펼쳐 새로 만들면
 * 대상 수 n에 대해 O(n²) 복사가 되기 때문이다. 지역 배열은 이 함수 밖으로 새 배열로만 나가고 입력은 변형하지
 * 않는다(불변 계약은 함수 경계에서 지킨다).
 */
function judgeGetAll(
  targets: readonly ItemInstance[],
  gold: number,
  carrier: CarrierState,
  isQuestDone: (questnum: number) => boolean,
): GetAllJudgement {
  const taken: ItemInstance[] = []
  const takenQuests = new Set<number>()
  const isDone = (questnum: number) => takenQuests.has(questnum) || isQuestDone(questnum)
  let currentGold = gold
  let currentCarrier = carrier
  let goldTaken = 0
  let tooHeavy = false
  for (const item of targets) {
    const judged = judgeFloorItem(item, currentGold, currentCarrier, isDone)
    if (judged.kind === 'money') {
      taken.push(item)
      takenQuests.add(item.questnum)
      currentGold += item.value
      goldTaken += item.value
    } else if (judged.kind === 'object') {
      taken.push(item)
      takenQuests.add(item.questnum)
      currentCarrier = carryAfter(currentCarrier, item)
    } else if (judged.kind === 'too-heavy' || judged.kind === 'quest-done') {
      tooHeavy = true
    }
    // 'not-yet'·'overflow'는 안내 없이 건너뛴다(헤더 3).
  }
  return { taken, goldTaken, tooHeavy }
}

/** 방 바닥 `모두` 줍기를 판정한다. 순수 함수 — `room`·`carrier`를 변형하지 않는다. */
export function planGetAll(input: GetAllInput): GetAllOutcome {
  const blocked = checkGetPreconditions(input, ALL_STONE_ORDINAL)
  if (blocked) return blocked

  const { filter, observerFlags } = input
  const targets = input.room.items.filter(
    (item) =>
      isGetAllCandidate(item, observerFlags) &&
      (filter === undefined || matchesTargetName(item, filter)),
  )
  const result = judgeGetAll(targets, input.gold, input.carrier, input.isQuestDone)
  if (result.taken.length === 0) return { kind: result.tooHeavy ? 'all-failed' : 'empty' }
  return { kind: 'taken', taken: result.taken, gold: result.goldTaken, tooHeavy: result.tooHeavy }
}

/** `planDropAll` 입력 — 단일 버리기 입력에서 지목을 빼고 이름 필터를 더한다. */
export interface DropAllInput {
  /** 버리는 사람의 전 소지품(착용·미착용 혼재). */
  readonly inventory: readonly ObjectInstance[]
  /** 관찰자 P-flag hex 스냅샷 — OINVIS 제외(PDINVI)에 쓴다. */
  readonly observerFlags: string
  /** 버리는 사람 class — DM 이상이면 ONEWEV를 건너뛰지 않는다(D12). */
  readonly observerClass: number
  /** 현재 방 flags — RDUMPR 판정에 쓴다(D9). */
  readonly roomFlags: readonly number[]
  /** `모든X`의 X. 없으면 `모두`(전체). */
  readonly filter?: string
}

/** `모두` 버리기 판정 결과. */
export type DropAllOutcome =
  | { readonly kind: 'event-locked' }
  | { readonly kind: 'empty' }
  | {
      readonly kind: 'drop'
      /** 버릴 소지품, 소지품 순서. 입력 `inventory`의 원소 참조 그대로다. */
      readonly objects: readonly ObjectInstance[]
      /** 제물 방(RDUMPR)이면 true — 물건을 없앤다. */
      readonly sacrifice: boolean
      /** 제물 보상 금화 합계(물건마다 10). 제물 방이 아니면 0. */
      readonly sacrificeGold: number
    }

/** `check_event_obj` 한 항목 — OEVENT 또는 questnum. */
function isEventMarked(object: { readonly flags: string; readonly questnum: number }): boolean {
  return F_ISSET(object.flags, OEVENT) || object.questnum > 0
}

/** object.c:13-36 — 미착용 소지품과 내용물 한 단계에 이벤트·임무 아이템이 있는가. */
function hasEventObject(unworn: readonly ObjectInstance[]): boolean {
  return unworn.some((object) => isEventMarked(object) || object.contains.some(isEventMarked))
}

/** 1517 가시성 + `모든X` 이름 필터 + 1531-1532 건너뛰기를 통과하는가. */
function isDropAllTarget(object: ObjectInstance, input: DropAllInput): boolean {
  if (!F_ISSET(input.observerFlags, PDINVI) && F_ISSET(object.flags, OINVIS)) return false
  if (input.filter !== undefined && !matchesTargetName(object, input.filter)) return false
  if (input.observerClass >= DM) return true
  return object.questnum === 0 && !F_ISSET(object.flags, ONEWEV)
}

/** 소지품 `모두` 버리기를 판정한다. 순수 함수 — 입력을 변형하지 않는다. */
export function planDropAll(input: DropAllInput): DropAllOutcome {
  const unworn = input.inventory.filter((object) => object.equipped === false)
  if (hasEventObject(unworn)) return { kind: 'event-locked' }

  const objects = unworn.filter((object) => isDropAllTarget(object, input))
  if (objects.length === 0) return { kind: 'empty' }

  // hasFlag는 가변 배열 타입을 받지만 읽기만 한다.
  const sacrifice = hasFlag([...input.roomFlags], RDUMPR)
  return {
    kind: 'drop',
    objects,
    sacrifice,
    sacrificeGold: sacrifice ? SACRIFICE_GOLD * objects.length : 0,
  }
}
