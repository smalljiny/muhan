import type { ContainedObject, ObjectInstance } from 'shared'
import { withContained } from '../world/nameOrder.js'

/**
 * 소유 컨테이너(소지·착용) 내용물 갱신 — 넣기·꺼내기 공용(스펙 §3.3 "라이브 상태 갱신").
 *
 * 소유 문서는 불변으로 갱신한다 — 새 문서와 새 `contains` 배열을 만들고 `shotscur`(내용물 수, 오라클
 * `add_obj_obj` 뒤 `shotscur++`·꺼낸 뒤 `shotscur--`)를 함께 맞춘다. 바닥 컨테이너(`ItemInstance`)는 라이브
 * 가변 carve-out이라 핸들러가 제자리에서 바꾸며 이 모듈을 쓰지 않는다. 모든 함수는 순수하다.
 */

/** 내용물을 (이름, adjustment) 순서 자리에 넣고(`add_obj_obj`) `shotscur`를 1 늘린 새 문서(command2.c:1427-1428). */
export function addToOwnedContainer(
  container: ObjectInstance,
  contained: ContainedObject,
): ObjectInstance {
  return {
    ...container,
    contains: withContained(container.contains, contained).contains,
    shotscur: container.shotscur + 1,
  }
}

/**
 * `index` 위치 내용물을 빼고 `shotscur`를 1 줄인 새 문서. `shotscur`는 0 아래로 내려가지 않는다 — 저장
 * 스키마는 음수를 허용하지만 내용물 수가 음수인 상태는 뜻이 없어 바닥에서 멈춘다.
 */
export function removeFromOwnedContainer(container: ObjectInstance, index: number): ObjectInstance {
  return {
    ...container,
    contains: container.contains.filter((_, i) => i !== index),
    shotscur: Math.max(container.shotscur - 1, 0),
  }
}

/** 같은 `_id` 항목을 `doc`으로 바꾼 새 소지품 배열(순서 유지). */
export function replaceById(
  inventory: readonly ObjectInstance[],
  doc: ObjectInstance,
): ObjectInstance[] {
  return inventory.map((instance) => (instance._id === doc._id ? doc : instance))
}
