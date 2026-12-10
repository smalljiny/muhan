import {
  canCarry,
  matchesTargetName,
  weightOf,
  type CarrierState,
  type ContainedObject,
  type ItemInstance,
  type ObjectInstance,
  type RoomNode,
} from 'shared'
import { DM } from '../combat/constants.js'
import {
  F_ISSET,
  OCNDES,
  OCONTN,
  OHIDDN,
  OINVIS,
  ONOTAK,
  OSCENE,
  OWTLES,
  PDINVI,
} from '../world/hexFlags.js'
import { toWeightNode, type WeighableObject } from './carryState.js'
import type { ContainerSelector, ContainerTarget } from './containerTarget.js'
import { ONEWEV } from './flags.js'
import { isAddableAmount } from '../economy/moneyService.js'
import { resolvePutContainer } from './put.js'
import { resolveTakeContainer } from './take.js'
import { MONEY } from './taxonomy.js'

/**
 * 컨테이너 `모두` 판정 — 순수 함수만 둔다. 상태 변경·마킹·전송은 핸들러가 결과를 보고 한다(스펙 §3.3 `모두`).
 * 방 바닥·소지품 `모두`(줍기·버리기)는 `all.ts`에 있다.
 *
 * ## `모두` 넣기 — `planPutAll` (오라클 `drop_all_obj`, command2.c:1584-1683)
 * 1. 컨테이너 게이트 — 단일 넣기와 같은 탐색·OCONTN 판정(`resolvePutContainer`, 1352-1374). `모두` 분기(1377-1384)는
 *    이 뒤라 걸리면 단일 넣기와 같은 문구로 전체 거부다.
 * 2. 대상 — 미착용 소지품(`first_obj`)을 소지품 순서대로, 컨테이너 자신을 빼고 PDINVI 관찰자가 아니면 OINVIS를
 *    뺀다(1606-1607). 이름 필터(`모든X`의 X)는 단일 지목과 같은 접두 규칙(`matchesTargetName`)으로 거른다.
 * 3. 순서대로 판정(1621-1640, 앞 행이 이긴다):
 *    - questnum이고 class < DM → 안내 없이 건너뜀(1621).
 *    - ONEWEV → 계급과 무관하게 안내 없이 건너뜀(1622).
 *    - 물건이 OCONTN → `failed`(1623-1626, 중첩 금지).
 *    - 컨테이너가 OCNDES → `destroyed`(1627-1634). 용량을 보지 않고 `shotscur`도 늘리지 않는다.
 *    - 누적 `shotscur >= shotsmax` → `failed`(1636-1639). 중단하지 않고 계속 본다.
 *    - 그 밖 → `put`, 누적 `shotscur + 1`(1640).
 * 4. 결과 — 넣거나 없앤 것이 있으면 `put{target, put, destroyed, failed}`(모두 소지품 순서, 입력 원소 참조). 아무것도
 *    바뀌지 않았으면 `failed`가 있을 때 `all-failed`("%I안에 더이상 물건을 넣을 수 없습니다."), 없으면 `empty`
 *    ("당신은 그것 안에 넣을 물건을 아무것도 갖고 있지 않습니다.").
 *
 * 오라클과 다른 점(스펙 §3.7 divergence):
 * - OCNDES 소멸 — 오라클은 소멸도 `full++`로 세어 "더이상 물건을 넣을 수 없습니다."를 내고, 전부 소멸이면
 *   `last_obj`가 없어 "…아무것도 갖고 있지 않습니다."를 낸다. 포트는 소멸을 실패로 세지 않고 결과 이벤트
 *   `destroyed`로 알린다(D10).
 * - 전부 실패 문구 — 오라클은 넣은 것이 없으면 `full`과 무관하게 "…아무것도 갖고 있지 않습니다."만 내고 끝낸다
 *   (1657-1662가 1664-1665보다 앞). 포트는 OCONTN·용량 실패가 있으면 "%I안에 더이상 물건을 넣을 수 없습니다."를
 *   낸다(스펙 §3.2 "대상은 있었지만 모두 실패").
 * - `모든X` — 오라클은 1606-1607 자격 검사를 순회 중인 `op`에만 걸고 1609 `find_obj`가 돌려준 다음 매치 물건에는
 *   `!= cnt_ptr`를 보지 않아, 이름이 맞는 컨테이너 자신이 OCONTN 실패로 세어진다. 포트는 제외를 먼저 하고
 *   이름으로 거른다(`모두` 줍기 `planGetAll`과 같은 판단).
 * - 결과 문구의 같은 이름 묶음(`obj_str(last_obj, n)`)은 하지 않는다 — 결과 이벤트가 이름 목록을 싣는다(D3).
 * - OPERMT 컨테이너면 하던 방 저장(`resave_rom`, 1676-1681)은 없다 — 방 바닥은 비영속이다(#196 D9).
 *
 * ## `모두` 꺼내기 — `planTakeAll` (오라클 `get_all_obj`, command2.c:1040-1144)
 * 1. 컨테이너 게이트 — 단일 꺼내기와 같은 탐색·OCONTN 판정(`resolveTakeContainer`, 822-848). `모두` 분기(850-857)는
 *    이 뒤라 걸리면 단일 꺼내기와 같은 문구로 전체 거부다.
 * 2. 대상 — 내용물을 컨테이너 순서대로, OSCENE·ONOTAK·OHIDDN을 빼고 PDINVI 관찰자가 아니면 OINVIS를 뺀다
 *    (1067-1069). 이름 필터(`모든X`의 X)는 단일 지목과 같은 접두 규칙(`matchesTargetName`)으로 거른다.
 * 3. 순서대로 판정 — 앞 성공이 바꾼 소지 상태·금화로 매번 다시 본다.
 *    - 금화: 가산이 안전한 정수 밖이면(#196 D12) 안내 없이 건너뛴다. 아니면 금화만 늘린다.
 *    - 일반 물건: `소지 무게 + 물건 무게 > 최대 || 개수 > 150`이면 건너뛰고 안내 대상으로 센다(1084-1087,
 *      `heavy++; continue` — 중단하지 않는다). 무게 게이트는 컨테이너 위치와 무관하다(단일 꺼내기 866과 다름).
 *    - 성공 누적: 개수 +1(+OCONTN이면 `shotscur`). 무게는 오라클이 매번 `weight_ply`를 다시 재는 것을 따라 실제로
 *      늘어나는 만큼만 더한다 — 바닥 컨테이너·OWTLES 소지 컨테이너면 +`weightOf`(물건이 OWTLES면 0), 그 밖의
 *      소지·착용 컨테이너는 이미 소지 무게에 들어 있던 물건이 소지품으로 옮겨질 뿐이라 0이다.
 * 4. 결과 — 꺼낸 것이 있으면 `taken{source, gold, tooHeavy}`(`source.contents`는 컨테이너 순서, 금화 포함, 입력 원소
 *    참조). 없으면 무게·개수 실패 유무로 `all-failed`("가지고 있는 물건이 너무 무거워 들 수가 없습니다.", 1129) 또는
 *    `empty`("그 안에는 아무것도 없습니다.", 1124).
 *
 * 오라클과 다른 점(스펙 §3.7 divergence):
 * - 금화 무게·개수 — 오라클은 MONEY에도 1084 무게·150개를 보고 `cnt++`한다. 포트는 금화에 무게·개수를 보지 않고
 *   overflow는 안내 없이 건너뛴다(#196 D5·D12). overflow 금화뿐이면 `empty` 문구다(오라클에는 없는 경우).
 * - `모든X` — 오라클은 1067-1069 자격 검사를 순회 중인 `op`에만 걸고 1071 `find_obj`가 돌려준 다음 매치 물건에는
 *   OSCENE·ONOTAK·OHIDDN을 보지 않아 장면물·꺼내기 불가·숨긴 물건을 꺼낸다. 포트는 제외를 먼저 하고 이름으로
 *   거른다(`모두` 줍기 `planGetAll`과 같은 판단).
 * - 개수 누적 — 오라클은 시작 때 한 번 세고(착용 수 + `count_inv`) 성공마다 `cnt++`만 한다. 포트는 컨테이너를
 *   꺼내면 `1 + shotscur`를 더해 150개 경계에서 오라클보다 엄격하다(`모두` 줍기와 같은 규칙).
 * - 결과 문구의 같은 이름 묶음(`obj_str(last_obj, n)`)은 하지 않는다 — 결과 이벤트가 이름 목록을 싣는다(D3).
 * - OPERMT 컨테이너면 하던 방 저장(`resave_rom`)·`savegame_nomsg`(1138-1142)는 없다 — 방 바닥은 비영속이고
 *   소유 문서는 저장 라우트가 영속한다(#196 D9, #222).
 */

/** `planPutAll` 입력 — 단일 넣기 입력에서 물건 지목을 빼고 이름 필터를 더한다. */
export interface PutAllInput {
  /** 넣는 사람의 전 소지품(착용·미착용 혼재). */
  readonly inventory: readonly ObjectInstance[]
  readonly room: RoomNode
  readonly container: ContainerSelector
  /** 관찰자 P-flag hex 스냅샷 — OINVIS 게이트(PDINVI)에 쓴다. */
  readonly observerFlags: string
  /** 넣는 사람 class — DM(12) 이상이면 퀘스트 아이템을 건너뛰지 않는다. */
  readonly observerClass: number
  /** `모든X`의 X. 없으면 `모두`(전체). */
  readonly filter?: string
}

/** `모두` 넣기 판정 결과. */
export type PutAllOutcome =
  | { readonly kind: 'container-not-found' }
  | { readonly kind: 'not-container' }
  | { readonly kind: 'empty' }
  | { readonly kind: 'all-failed'; readonly containerName: string }
  | {
      readonly kind: 'put'
      readonly target: ContainerTarget
      /** 컨테이너에 들어간 소지품, 소지품 순서. */
      readonly put: readonly ObjectInstance[]
      /** OCNDES로 사라진 소지품, 소지품 순서. */
      readonly destroyed: readonly ObjectInstance[]
      /** OCONTN·용량으로 넣지 못한 소지품 — 핸들러가 "더이상 물건을 넣을 수 없습니다." 안내를 덧붙인다. */
      readonly failed: readonly ObjectInstance[]
    }

/** 순회 누적 상태. */
interface PutAllAccumulator {
  readonly put: readonly ObjectInstance[]
  readonly destroyed: readonly ObjectInstance[]
  readonly failed: readonly ObjectInstance[]
  readonly shotscur: number
}

/** 1606-1607 자격 + `모든X` 이름 필터. */
function isPutAllCandidate(
  object: ObjectInstance,
  container: ContainerTarget['container'],
  input: PutAllInput,
): boolean {
  if (object.equipped || object === container) return false
  if (!F_ISSET(input.observerFlags, PDINVI) && F_ISSET(object.flags, OINVIS)) return false
  return input.filter === undefined || matchesTargetName(object, input.filter)
}

/** 물건 하나를 판정해 다음 누적 상태를 만든다(1621-1640). */
function step(
  acc: PutAllAccumulator,
  object: ObjectInstance,
  container: ContainerTarget['container'],
  observerClass: number,
): PutAllAccumulator {
  if (object.questnum > 0 && observerClass < DM) return acc
  if (F_ISSET(object.flags, ONEWEV)) return acc
  if (F_ISSET(object.flags, OCONTN)) return { ...acc, failed: [...acc.failed, object] }
  if (F_ISSET(container.flags, OCNDES)) return { ...acc, destroyed: [...acc.destroyed, object] }
  if (acc.shotscur >= container.shotsmax) return { ...acc, failed: [...acc.failed, object] }
  return { ...acc, put: [...acc.put, object], shotscur: acc.shotscur + 1 }
}

/** 소지품을 컨테이너에 `모두` 넣는 판정을 한다. 순수 함수 — 입력을 변형하지 않는다. */
export function planPutAll(input: PutAllInput): PutAllOutcome {
  const gate = resolvePutContainer(input)
  if (gate.kind !== 'found') return gate
  const { target } = gate
  const { container } = target

  const result = input.inventory
    .filter((object) => isPutAllCandidate(object, container, input))
    .reduce<PutAllAccumulator>((acc, object) => step(acc, object, container, input.observerClass), {
      put: [],
      destroyed: [],
      failed: [],
      shotscur: container.shotscur,
    })
  if (result.put.length === 0 && result.destroyed.length === 0) {
    return result.failed.length > 0
      ? { kind: 'all-failed', containerName: container.name }
      : { kind: 'empty' }
  }
  return {
    kind: 'put',
    target,
    put: result.put,
    destroyed: result.destroyed,
    failed: result.failed,
  }
}

/** `planTakeAll` 입력 — 단일 꺼내기 입력에서 물건 지목을 빼고 이름 필터를 더한다. */
export interface TakeAllInput {
  /** 꺼내는 사람의 전 소지품(착용·미착용 혼재). */
  readonly inventory: readonly ObjectInstance[]
  readonly room: RoomNode
  readonly container: ContainerSelector
  /** 관찰자 P-flag hex 스냅샷 — OINVIS 게이트(PDINVI)에 쓴다. */
  readonly observerFlags: string
  /** 현재 소지금 — overflow 판정에 쓴다. */
  readonly gold: number
  /** 꺼내기 전 소지 상태 — 호출부가 `carryState(live, flags)`로 만든다. */
  readonly carrier: CarrierState
  /** `모든X`의 X. 없으면 `모두`(전체). */
  readonly filter?: string
}

/** 꺼낸 내용물과 그 출처 — 바닥 컨테이너면 바닥 아이템, 소지·착용 컨테이너면 내장 내용물이다. */
export type TakeAllSource =
  | {
      readonly location: 'floor'
      readonly container: ItemInstance
      readonly contents: readonly ItemInstance[]
    }
  | {
      readonly location: 'carried' | 'worn'
      readonly container: ObjectInstance
      readonly contents: readonly ContainedObject[]
    }

/** `모두` 꺼내기 판정 결과. */
export type TakeAllOutcome =
  | { readonly kind: 'container-not-found' }
  | { readonly kind: 'not-container' }
  | { readonly kind: 'empty' }
  | { readonly kind: 'all-failed' }
  | {
      readonly kind: 'taken'
      /** 꺼낸 내용물(금화 포함, 컨테이너 순서)과 컨테이너. */
      readonly source: TakeAllSource
      /** 꺼낸 금화 합계. */
      readonly gold: number
      /** 무게·개수로 건너뛴 물건이 있었는지 — 핸들러가 "너무 무거워" 안내를 덧붙인다. */
      readonly tooHeavy: boolean
    }

/** 내용물 후보 최소 구조 — 바닥 아이템·내장 내용물 모두 맞는다. */
interface TakeAllContent extends WeighableObject {
  readonly name: string
  readonly keys: readonly string[]
  readonly type: number
  readonly value: number
  readonly shotscur: number
}

/** 순회 누적 상태. */
interface TakeAllAccumulator<T> {
  readonly taken: readonly T[]
  readonly gold: number
  readonly goldTaken: number
  readonly carrier: CarrierState
  readonly tooHeavy: boolean
}

/** 1067-1069 자격 + `모든X` 이름 필터. */
function isTakeAllCandidate(content: TakeAllContent, input: TakeAllInput): boolean {
  const { flags } = content
  if (F_ISSET(flags, OSCENE) || F_ISSET(flags, ONOTAK) || F_ISSET(flags, OHIDDN)) return false
  if (!F_ISSET(input.observerFlags, PDINVI) && F_ISSET(flags, OINVIS)) return false
  return input.filter === undefined || matchesTargetName(content, input.filter)
}

/** 일반 물건 하나를 꺼낸 뒤의 소지 상태 — 새 객체(불변). `weightGrows`면 무게도 늘어난다. */
function carryAfterTake(
  carrier: CarrierState,
  content: TakeAllContent,
  weightGrows: boolean,
): CarrierState {
  const own = F_ISSET(content.flags, OWTLES) ? 0 : weightOf(toWeightNode(content))
  const contained = F_ISSET(content.flags, OCONTN) ? content.shotscur : 0
  return {
    ...carrier,
    weightCarried: carrier.weightCarried + (weightGrows ? own : 0),
    invCount: carrier.invCount + 1 + contained,
  }
}

/** 내용물 하나를 판정해 다음 누적 상태를 만든다(1084-1118). */
function takeStep<T extends TakeAllContent>(
  acc: TakeAllAccumulator<T>,
  content: T,
  weightGrows: boolean,
): TakeAllAccumulator<T> {
  if (content.type === MONEY) {
    if (!isAddableAmount(acc.gold, content.value)) return acc
    return {
      ...acc,
      taken: [...acc.taken, content],
      gold: acc.gold + content.value,
      goldTaken: acc.goldTaken + content.value,
    }
  }
  if (!canCarry(acc.carrier, toWeightNode(content), 'get')) return { ...acc, tooHeavy: true }
  return {
    ...acc,
    taken: [...acc.taken, content],
    carrier: carryAfterTake(acc.carrier, content, weightGrows),
  }
}

/** 대상 고정 → 순서대로 판정. */
function judgeContents<T extends TakeAllContent>(
  contents: readonly T[],
  weightGrows: boolean,
  input: TakeAllInput,
): TakeAllAccumulator<T> {
  return contents
    .filter((content) => isTakeAllCandidate(content, input))
    .reduce<TakeAllAccumulator<T>>((acc, content) => takeStep(acc, content, weightGrows), {
      taken: [],
      gold: input.gold,
      goldTaken: 0,
      carrier: input.carrier,
      tooHeavy: false,
    })
}

/** 판정 누적 → 결과. */
function toTakeAllOutcome<T>(
  result: TakeAllAccumulator<T>,
  source: (contents: readonly T[]) => TakeAllSource,
): TakeAllOutcome {
  if (result.taken.length === 0) return { kind: result.tooHeavy ? 'all-failed' : 'empty' }
  return {
    kind: 'taken',
    source: source(result.taken),
    gold: result.goldTaken,
    tooHeavy: result.tooHeavy,
  }
}

/** 컨테이너 내용물을 `모두` 꺼내는 판정을 한다. 순수 함수 — 입력을 변형하지 않는다. */
export function planTakeAll(input: TakeAllInput): TakeAllOutcome {
  const gate = resolveTakeContainer(input)
  if (gate.kind !== 'found') return gate
  const { target } = gate

  if (target.location === 'floor') {
    const { container } = target
    const result = judgeContents(container.contains, true, input)
    return toTakeAllOutcome(result, (contents) => ({ location: 'floor', container, contents }))
  }
  const { container, location } = target
  // OWTLES 소지 컨테이너는 소지 무게 밖이라 꺼낸 무게가 새로 더해진다(착용품은 OWTLES여도 센다).
  const weightGrows = location === 'carried' && F_ISSET(container.flags, OWTLES)
  const result = judgeContents(container.contains, weightGrows, input)
  return toTakeAllOutcome(result, (contents) => ({ location, container, contents }))
}
