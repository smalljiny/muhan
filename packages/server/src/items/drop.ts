import type { ContainedObject, ObjectInstance } from 'shared'
import { DM } from '../combat/constants.js'
import { hasFlag } from '../world/door.js'
import { F_ISSET } from '../world/hexFlags.js'
import { RDUMPR } from '../world/roomFlags.js'
import { resolveUnwornObject, resolveUnwornObjectById } from './carriedTargetResolver.js'
import { ONEWEV } from './flags.js'

/**
 * 소지품 버리기 판정 게이트 — 오라클 `drop`(command2.c:1260-1342)의 1인자 일반 분기를 순수 함수로 옮긴다
 * (스펙 §3.1 drop, §3.3). 상태를 바꾸지 않고 판정 결과만 돌려준다 — 소지품 제거·바닥 추가·제물 보상·마킹·전송은
 * 핸들러(`ws/handlers/drop.ts`)가 결과를 보고 한다.
 *
 * 게이트 순서(오라클 그대로, 앞 게이트가 이긴다):
 * 1. `not-found` — `find_obj(ply_ptr, ply_ptr->first_obj, ..)`(1296-1301). 착용품(`ready[]`)은 `first_obj`에 없어
 *    대상이 아니다. 이름 지목은 `resolveUnwornObject`(OINVIS는 PDINVI 관찰자만), id 지목은
 *    `resolveUnwornObjectById`(가시성 게이트 없음 — 클라 소지품 목록에서 온 본인 소지품 id).
 * 2. `quest` — `questnum && class < DM`(1305).
 * 3. `event` — `F_ISSET(ONEWEV) && class < DM`(1309).
 * 4. 내용물 한 단계(`first_obj` 순회, 1313-1324) — 항목마다 퀘스트를 먼저, ONEWEV를 다음에 보고 처음 걸린
 *    항목에서 끝난다. 퀘스트면 `contents-quest`, ONEWEV면 `contents-event`. 두 조건 모두 class < DM일 때만이다.
 *    손자 항목은 보지 않는다.
 * 5. `drop{object, sacrifice}` — 통과. 방이 RDUMPR이면 `sacrifice: true`(1336-1340). 전투·MGUARD·실명 게이트와
 *    방 개수 상한은 없다(§3.1).
 *
 * `object`는 언제나 입력 `inventory`의 원소 참조 그대로다. 순수 함수 — 입력을 변형하지 않는다.
 */

/** 제물 보상(command2.c:1338-1339 단일, 1550 `모두`는 금화만). */
export const SACRIFICE_GOLD = 10
export const SACRIFICE_EXPERIENCE = 2

/**
 * 제물 보상 가산 — 결과가 `Number.MAX_SAFE_INTEGER`를 넘지 않게 상한에서 멈춘다. 오라클(long 가산)에는 없는
 * 경로이고, 저장 스키마의 정수 계약(`z.int()`)과 JSON 왕복 정밀도를 지키기 위한 포트 방어선이다.
 */
export function addCapped(value: number, amount: number): number {
  return Math.min(value + amount, Number.MAX_SAFE_INTEGER)
}

/** 소지품 지목 — 이름(+서수, 생략 시 1) 또는 소지품 `_id`. */
export type DropSelector =
  | { readonly kind: 'name'; readonly query: string; readonly ordinal?: number }
  | { readonly kind: 'object'; readonly objectId: string }

/** `resolveDrop` 입력 — 관찰자 flags는 호출부가 `composeCharacterFlags`로 합성해 넘긴다(리졸버 계약). */
export interface DropInput {
  /** 버리는 사람의 전 소지품(착용·미착용 혼재). */
  readonly inventory: readonly ObjectInstance[]
  readonly selector: DropSelector
  /** 관찰자 P-flag hex 스냅샷 — 이름 지목의 OINVIS 게이트(PDINVI)에 쓴다. */
  readonly observerFlags: string
  /** 버리는 사람 class — DM(12) 이상이면 퀘스트·ONEWEV·내용물 게이트를 통과한다(D12). */
  readonly observerClass: number
  /** 현재 방 flags(`RoomNode.flags`, 8바이트 number[]) — RDUMPR 판정에 쓴다(D9). */
  readonly roomFlags: readonly number[]
}

/** 버리기 판정 결과 — 거부 5종과 성공 1종의 판별 유니온. */
export type DropOutcome =
  | { readonly kind: 'not-found' }
  | { readonly kind: 'quest' }
  | { readonly kind: 'event' }
  | { readonly kind: 'contents-quest' }
  | { readonly kind: 'contents-event' }
  | { readonly kind: 'drop'; readonly object: ObjectInstance; readonly sacrifice: boolean }

/**
 * 1행 대상 해석 — 미착용 소지품에서만 찾는다(`find_obj(first_obj)`). 넣기의 넣을 물건 해석(command2.c:1386)과
 * 상점의 팔아, 가치, 수리도 같은 규칙이라 공유한다.
 */
export function resolveUnwornTarget(
  inventory: readonly ObjectInstance[],
  selector: DropSelector,
  observerFlags: string,
): ObjectInstance | undefined {
  const pair =
    selector.kind === 'object'
      ? resolveUnwornObjectById(inventory, selector.objectId)
      : resolveUnwornObject(inventory, selector.query, observerFlags, selector.ordinal ?? 1)
  return pair?.instance
}

/** 4행 — 내용물 한 단계를 앞에서부터 보고 처음 걸린 항목의 거부를 돌려준다(1313-1324). */
function checkContents(contains: readonly ContainedObject[]): DropOutcome | undefined {
  for (const child of contains) {
    if (child.questnum > 0) return { kind: 'contents-quest' }
    if (F_ISSET(child.flags, ONEWEV)) return { kind: 'contents-event' }
  }
  return undefined
}

/** 소지품 하나 버리기를 판정한다. */
export function resolveDrop(input: DropInput): DropOutcome {
  const object = resolveUnwornTarget(input.inventory, input.selector, input.observerFlags)
  if (object === undefined) return { kind: 'not-found' }

  // 2~4행은 모두 class < DM일 때만 막는다 — DM은 셋 다 통과한다(D12).
  if (input.observerClass < DM) {
    if (object.questnum > 0) return { kind: 'quest' }
    if (F_ISSET(object.flags, ONEWEV)) return { kind: 'event' }
    const locked = checkContents(object.contains)
    if (locked !== undefined) return locked
  }

  // hasFlag는 가변 배열 타입을 받지만 읽기만 한다.
  const sacrifice = hasFlag([...input.roomFlags], RDUMPR)
  return { kind: 'drop', object, sacrifice }
}

/** `냥` 버리기 판정 입력 — 현재 소지금과 버릴 금액. */
export interface DropGoldInput {
  readonly gold: number
  readonly amount: number
}

/** `냥` 버리기 판정 결과 — 거부 2종과 성공 1종의 판별 유니온. */
export type DropGoldOutcome =
  | { readonly kind: 'negative' }
  | { readonly kind: 'insufficient' }
  | { readonly kind: 'drop'; readonly amount: number }

/**
 * `냥` 버리기를 판정한다 — 오라클 `drop_money`(command2.c:1456-1463) 게이트 순서 그대로다.
 * 1. `negative` — `amt < 1`(1457). 와이어는 스키마(`min(1)`)가 막지만 순수 게이트로도 고정한다.
 * 2. `insufficient` — `amt > gold`(1461). 소지금과 같으면 통과한다.
 * RDUMPR(제물 방) 처리는 없다 — 금화는 제물 방에서도 바닥에 남는다.
 */
export function resolveDropGold(input: DropGoldInput): DropGoldOutcome {
  if (input.amount < 1) return { kind: 'negative' }
  if (input.amount > input.gold) return { kind: 'insufficient' }
  return { kind: 'drop', amount: input.amount }
}
