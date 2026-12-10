import { matchesTargetName, weightOf, type CarrierState, type ItemInstance } from 'shared'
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
import { toWeightNode } from './carryState.js'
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
 *    - 포트 `not-yet`(퀘스트·type>14)·금화 `overflow`는 안내 없이 건너뛴다(§3.2 표).
 * 4. 결과 — 성공이 있으면 `taken`(바닥 순서, `room.items` 원소 참조), 없으면 무게·개수 실패 유무로 `all-failed`
 *    ("너무 무거워" 안내) 또는 `empty`("여기에는 아무것도 없습니다." — 대상이 없거나 안내 없는 건너뛰기뿐).
 *
 * 오라클의 퀘스트 완수 처리(959-985)는 포트에 퀘스트 시스템이 없어 `not-yet`으로 건너뛴다(#222 D5).
 *
 * 오라클과 다른 점(스펙 §3.7 divergence):
 * - `모든X` — 오라클은 936-938 자격 검사를 순회 중인 `op`에만 걸고, 941 `find_obj`가 돌려준 다음 매치 물건에는
 *   OSCENE·ONOTAK·OHIDDN을 보지 않아 장면물·줍기 불가 물건을 줍고 숨김까지 푼다(969). 포트는 제외를 먼저 하고
 *   이름으로 거른다 — 제외 아이템은 이름 필터로도 고르지 않는다.
 * - 개수 누적 — 오라클은 시작 때 `count_inv`로 한 번 세고 성공마다 `cnt++`만 한다(923·970). 포트는 컨테이너를
 *   주우면 `1 + shotscur`를 더해 150개 경계에서 오라클보다 엄격하다(단일 줍기의 소지 개수 규칙과 맞춘다).
 * - 변환 실패(스키마 밖 내용물) 항목도 판정 누적에는 들어가 있어, 뒤 항목이 too-heavy로 건너뛰어질 수 있다.
 *   상태 변경 전에 준비를 끝내므로 원자성은 지킨다.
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
      /** 무게·개수로 건너뛴 물건이 있었는지 — 핸들러가 "너무 무거워" 안내를 덧붙인다. */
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

/** 순회 누적 상태. */
interface GetAllAccumulator {
  readonly taken: readonly ItemInstance[]
  readonly gold: number
  readonly goldTaken: number
  readonly carrier: CarrierState
  readonly tooHeavy: boolean
}

/** 대상 하나를 판정해 다음 누적 상태를 만든다. */
function step(acc: GetAllAccumulator, item: ItemInstance): GetAllAccumulator {
  const judged = judgeFloorItem(item, acc.gold, acc.carrier)
  switch (judged.kind) {
    case 'money':
      return {
        ...acc,
        taken: [...acc.taken, item],
        gold: acc.gold + item.value,
        goldTaken: acc.goldTaken + item.value,
      }
    case 'object':
      return { ...acc, taken: [...acc.taken, item], carrier: carryAfter(acc.carrier, item) }
    case 'too-heavy':
      return { ...acc, tooHeavy: true }
    case 'not-yet':
    case 'overflow':
      return acc
  }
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
  const result = targets.reduce(step, {
    taken: [],
    gold: input.gold,
    goldTaken: 0,
    carrier: input.carrier,
    tooHeavy: false,
  })
  if (result.taken.length === 0) return { kind: result.tooHeavy ? 'all-failed' : 'empty' }
  return { kind: 'taken', taken: result.taken, gold: result.goldTaken, tooHeavy: result.tooHeavy }
}
