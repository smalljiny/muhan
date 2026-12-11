import {
  canCarry,
  matchTarget,
  type CarrierState,
  type ContainedObject,
  type ItemInstance,
  type ObjectInstance,
  type RoomNode,
  type WeightNode,
} from 'shared'
import { F_ISSET, OCONTN, OINVIS, PDINVI } from '../world/hexFlags.js'
import {
  resolveContainer,
  type ContainerSelector,
  type ContainerTarget,
} from './containerTarget.js'
import { toWeightNode } from './carryState.js'
import { isAddableAmount } from '../economy/moneyService.js'
import { MONEY } from './taxonomy.js'

/**
 * 단일 꺼내기 판정 게이트 — 오라클 `get` 2인자 분기(command2.c:818-893)를 순수 함수로 옮긴다(스펙 §3.1 꺼내기,
 * §3.3, §3.7, D7). 상태를 바꾸지 않고 판정 결과만 돌려준다 — 컨테이너 갱신·소유 문서 변환·금화 가산·마킹·전송은
 * 핸들러(`ws/handlers/take.ts`)가 결과를 보고 한다.
 *
 * 게이트 순서(오라클 그대로, 앞 게이트가 이긴다):
 * 1. `container-not-found` — 소지품 → 방 바닥 → 착용 슬롯 탐색 실패(822-843, `resolveContainer`).
 * 2. `not-container` — OCONTN이 아니다(845-848). `모두` 분기(850-857)는 이 뒤이고 핸들러가 가른다.
 * 3. `object-not-found` — 내용물에서 이름(+서수)으로 못 찾는다(858-863). 가시성 게이트(OINVIS는 PDINVI
 *    관찰자만 후보)는 `find_obj`처럼 매칭 **앞**에 걸어 서수 슬롯을 쓰지 않는다(`carriedTargetResolver.ts` 관례).
 * 4. MONEY(type 10) 분기 — 포트는 금화에 무게·개수를 보지 않는다(#196 D5, §3.7 divergence — 원본은 866에서
 *    MONEY도 본다). `overflow`(가산이 안전한 정수 밖, #196 D12 — 단일은 거부) | `money`.
 * 5. `too-heavy` — `(무게 초과 && 컨테이너가 방 바닥) || 개수 > 150`(866-870). 소지·착용 컨테이너 내용물은
 *    이미 소지 무게에 들어 있어 무게를 보지 않는다.
 * 6. `take` — 통과.
 *
 * 퀘스트 검사는 없다(2인자 분기에 없다). 초인의 돌·MGUARD·실명 게이트(718-744)는 1인자일 때만 보므로 여기에
 * 없다. 결과의 `container`·`content`는 입력 원소 참조 그대로이고 `index`는 `container.contains` 안 위치다.
 * 순수 함수 — 입력을 변형하지 않는다.
 */

/** 꺼낼 물건 지목 — 이름(+서수, 생략 시 1). 내용물은 클라가 볼 수 없어 id 지목이 없다(§3.2). */
export interface TakeObjectSelector {
  readonly query: string
  readonly ordinal?: number
}

export interface TakeInput {
  /** 꺼내는 사람의 전 소지품(착용·미착용 혼재). */
  readonly inventory: readonly ObjectInstance[]
  readonly room: RoomNode
  readonly container: ContainerSelector
  readonly object: TakeObjectSelector
  /** 관찰자 P-flag hex 스냅샷 — OINVIS 게이트(PDINVI)에 쓴다. */
  readonly observerFlags: string
  /** 현재 소지금 — overflow 판정에 쓴다. */
  readonly gold: number
  /** 꺼내기 전 소지 상태 — 호출부가 `carryState(live, flags)`로 만든다. */
  readonly carrier: CarrierState
}

/** 꺼낼 내용물의 출처 — 바닥 컨테이너면 바닥 아이템, 소지·착용 컨테이너면 내장 내용물이다. */
export type TakeSource =
  | {
      readonly location: 'floor'
      readonly container: ItemInstance
      readonly content: ItemInstance
      readonly index: number
    }
  | {
      readonly location: 'carried' | 'worn'
      readonly container: ObjectInstance
      readonly content: ContainedObject
      readonly index: number
    }

/** 꺼내기 판정 결과 — 거부 5종과 성공 2종(`money`·`take`)의 판별 유니온. */
export type TakeOutcome =
  | { readonly kind: 'container-not-found' }
  | { readonly kind: 'not-container' }
  | { readonly kind: 'object-not-found' }
  | { readonly kind: 'overflow' }
  | { readonly kind: 'too-heavy' }
  | { readonly kind: 'money'; readonly source: TakeSource }
  | { readonly kind: 'take'; readonly source: TakeSource }

/** 무게 0 노드 — 개수만 볼 때 `canCarry`의 무게 항을 늘리지 않는다. */
const WEIGHTLESS_NODE: WeightNode = { weight: 0, weightless: false, contents: [] }

/** 내용물 후보 최소 구조 — 바닥 아이템·내장 내용물 모두 맞는다. */
interface ContentLike {
  readonly name: string
  readonly keys: readonly string[]
  readonly flags: string
}

/** 3행 — 가시성 게이트를 매칭 앞에 건 이름 매칭. 못 찾으면 -1. */
function findContentIndex<T extends ContentLike>(
  contents: readonly T[],
  selector: TakeObjectSelector,
  observerFlags: string,
): number {
  const seesInvisible = F_ISSET(observerFlags, PDINVI)
  const visible = contents.filter((content) => seesInvisible || !F_ISSET(content.flags, OINVIS))
  const found = matchTarget(visible, selector.query, selector.ordinal ?? 1)
  return found === undefined ? -1 : contents.indexOf(found)
}

/** 꺼내기 컨테이너 게이트 결과 — 단일·`모두` 꺼내기가 공유한다. */
export type TakeContainerGate =
  | { readonly kind: 'container-not-found' }
  | { readonly kind: 'not-container' }
  | { readonly kind: 'found'; readonly target: ContainerTarget }

/** 1~2행 — 컨테이너 탐색과 OCONTN 판정(822-848). `모두` 분기(850-857)는 이 뒤다. */
export function resolveTakeContainer(
  input: Pick<TakeInput, 'inventory' | 'room' | 'container' | 'observerFlags'>,
): TakeContainerGate {
  const target = resolveContainer({
    inventory: input.inventory,
    room: input.room,
    selector: input.container,
    observerFlags: input.observerFlags,
  })
  if (target === undefined) return { kind: 'container-not-found' }
  if (!F_ISSET(target.container.flags, OCONTN)) return { kind: 'not-container' }
  return { kind: 'found', target }
}

/** 1~3행 — 컨테이너·내용물 해석. 실패면 거부 outcome. */
function resolveSource(input: TakeInput): TakeSource | TakeOutcome {
  const gate = resolveTakeContainer(input)
  if (gate.kind !== 'found') return gate
  const { target } = gate

  if (target.location === 'floor') {
    const { container } = target
    const index = findContentIndex(container.contains, input.object, input.observerFlags)
    const content = container.contains[index]
    if (content === undefined) return { kind: 'object-not-found' }
    return { location: 'floor', container, content, index }
  }
  const { container, location } = target
  const index = findContentIndex(container.contains, input.object, input.observerFlags)
  const content = container.contains[index]
  if (content === undefined) return { kind: 'object-not-found' }
  return { location, container, content, index }
}

/** 5행 — 바닥 컨테이너는 무게·개수, 소지·착용 컨테이너는 개수만 본다. */
function canTake(source: TakeSource, carrier: CarrierState): boolean {
  if (source.location === 'floor') return canCarry(carrier, toWeightNode(source.content), 'get')
  // 무게 항을 0으로 만들어 개수 상한(150, strict `>`)만 본다.
  return canCarry({ ...carrier, weightCarried: 0 }, WEIGHTLESS_NODE, 'get')
}

/** 컨테이너 내용물 하나를 꺼내는 판정을 한다. */
export function resolveTake(input: TakeInput): TakeOutcome {
  const source = resolveSource(input)
  if ('kind' in source) return source

  if (source.content.type === MONEY) {
    if (!isAddableAmount(input.gold, source.content.value)) return { kind: 'overflow' }
    return { kind: 'money', source }
  }
  if (!canTake(source, input.carrier)) return { kind: 'too-heavy' }
  return { kind: 'take', source }
}
