import type { ObjectInstance, RoomNode } from 'shared'
import { DM } from '../combat/constants.js'
import { F_ISSET, OCNDES, OCONTN } from '../world/hexFlags.js'
import {
  resolveContainer,
  type ContainerSelector,
  type ContainerTarget,
} from './containerTarget.js'
import { resolveUnwornTarget, type DropSelector } from './drop.js'
import { ONEWEV } from './flags.js'

/**
 * 단일 넣기 판정 게이트 — 오라클 `drop` 2인자 분기(command2.c:1344-1438)를 순수 함수로 옮긴다(스펙 §3.1 넣기,
 * §3.3, D5·D10). 상태를 바꾸지 않고 판정 결과만 돌려준다 — 소지품 제거·컨테이너 갱신·마킹·전송은 핸들러
 * (`ws/handlers/put.ts`)가 결과를 보고 한다.
 *
 * 게이트 순서(오라클 그대로, 앞 게이트가 이긴다):
 * 1. `container-not-found` — 소지품 → 방 바닥 → 착용 슬롯 탐색 실패(1352-1370, `resolveContainer`).
 * 2. `not-container` — OCONTN이 아니다(1371-1374). `모두` 분기(1377-1384)는 이 뒤이고 핸들러가 가른다.
 * 3. `object-not-found` — 넣을 물건은 미착용 소지품에서만 찾는다(1386-1391, 착용품은 대상이 아니다).
 * 4. `self` — 물건이 곧 컨테이너다(1393-1396). 같은 소지품 배열의 같은 참조인지로 본다.
 * 5. `quest` — `questnum && class < DM`(1398-1401).
 * 6. `event` — `ONEWEV && class < DM`(1402-1405).
 * 7. `full` — `shotscur >= shotsmax`(1407-1410). 문구가 컨테이너 이름을 치환해 결과에 이름을 싣는다.
 * 8. `nested` — 넣을 물건이 OCONTN이다(1412-1415). 원본은 문구만 내고 return이 없어 그대로 넣지만(버그),
 *    포트는 `모두` 경로(1623)처럼 거부한다(D5 known-divergence).
 * 9. `destroy` — 컨테이너가 OCNDES다(1417-1424). 물건이 사라지고 `shotscur`는 그대로다(D10).
 * 10. `put` — 일반 넣기(1426-1436).
 *
 * 무게 게이트는 없다(오라클 2인자 분기는 `weight_obj`를 보지 않는다). 내용물 퀘스트 검사도 없다(버리기 1313-1324와
 * 다르다). 결과의 `object`·`target.container`는 입력 원소 참조 그대로다. 순수 함수 — 입력을 변형하지 않는다.
 */

export interface PutInput {
  /** 넣는 사람의 전 소지품(착용·미착용 혼재). */
  readonly inventory: readonly ObjectInstance[]
  readonly room: RoomNode
  /** 넣을 물건 지목 — 버리기와 같은 이름(+서수)·소지품 `_id`. */
  readonly object: DropSelector
  readonly container: ContainerSelector
  /** 관찰자 P-flag hex 스냅샷 — OINVIS 게이트(PDINVI)에 쓴다. */
  readonly observerFlags: string
  /** 넣는 사람 class — DM(12) 이상이면 퀘스트·ONEWEV 게이트를 통과한다. */
  readonly observerClass: number
}

/** 성공 결과가 싣는 위치·컨테이너·물건(입력 원소 참조). */
export interface PutPlacement {
  readonly target: ContainerTarget
  readonly object: ObjectInstance
}

/** 넣기 판정 결과 — 거부 8종과 성공 2종(`destroy`·`put`)의 판별 유니온. */
export type PutOutcome =
  | { readonly kind: 'container-not-found' }
  | { readonly kind: 'not-container' }
  | { readonly kind: 'object-not-found' }
  | { readonly kind: 'self' }
  | { readonly kind: 'quest' }
  | { readonly kind: 'event' }
  | { readonly kind: 'full'; readonly containerName: string }
  | { readonly kind: 'nested' }
  | ({ readonly kind: 'destroy' } & PutPlacement)
  | ({ readonly kind: 'put' } & PutPlacement)

/** 5~8행 — 물건·컨테이너 자체 게이트. 통과하면 `undefined`. */
function checkObjectGates(
  input: PutInput,
  target: ContainerTarget,
  object: ObjectInstance,
): PutOutcome | undefined {
  if (input.observerClass < DM) {
    if (object.questnum > 0) return { kind: 'quest' }
    if (F_ISSET(object.flags, ONEWEV)) return { kind: 'event' }
  }
  const { container } = target
  if (container.shotscur >= container.shotsmax) {
    return { kind: 'full', containerName: container.name }
  }
  if (F_ISSET(object.flags, OCONTN)) return { kind: 'nested' }
  return undefined
}

/** 1~2행 컨테이너 게이트 결과 — 단일·`모두` 넣기가 공유한다(`모두` 분기 1377-1384는 이 뒤다). */
export type PutContainerOutcome =
  | { readonly kind: 'container-not-found' }
  | { readonly kind: 'not-container' }
  | { readonly kind: 'found'; readonly target: ContainerTarget }

/** 1~2행 — 컨테이너 탐색(소지품 → 방 바닥 → 착용)과 OCONTN 판정. */
export function resolvePutContainer(
  input: Pick<PutInput, 'inventory' | 'room' | 'container' | 'observerFlags'>,
): PutContainerOutcome {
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

/** 소지품 하나를 컨테이너에 넣는 판정을 한다. */
export function resolvePut(input: PutInput): PutOutcome {
  const gate = resolvePutContainer(input)
  if (gate.kind !== 'found') return gate
  const { target } = gate

  const object = resolveUnwornTarget(input.inventory, input.object, input.observerFlags)
  if (object === undefined) return { kind: 'object-not-found' }
  if (object === target.container) return { kind: 'self' }

  const rejected = checkObjectGates(input, target, object)
  if (rejected !== undefined) return rejected

  return F_ISSET(target.container.flags, OCNDES)
    ? { kind: 'destroy', target, object }
    : { kind: 'put', target, object }
}
