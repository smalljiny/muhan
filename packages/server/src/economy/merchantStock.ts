import type { ObjectTemplate, ObjectTemplateIndex } from '../items/objectTemplate.js'

/**
 * 몬스터 판매 항목 해석 — 원본 `purchase`·`selection`(command10.c:526-536·:621-632)의 판매 목록.
 *
 * 원본 dedupe 루프는 `obj_num[i]`·`carry[i]`처럼 인덱스를 섞어 쓰는 버그가 있다. 이식하지 않고
 * "0 초과·첫 등장 순서·중복 제거"로 둔다(스펙 D2) — 실데이터 MPURIT 몬스터는 모두 앞부터 채워지고
 * 중복이 없어 결과가 같다.
 *
 * 순수 함수다 — 입력 배열과 템플릿 인덱스를 읽기만 한다.
 */

/** 판매 항목 objnum — `carry`에서 0보다 큰 값을 처음 나온 순서대로 중복 없이 모은다(D2). */
export function merchantStockSlots(carry: readonly number[]): readonly number[] {
  const slots: number[] = []
  for (const objnum of carry) {
    if (objnum > 0 && !slots.includes(objnum)) slots.push(objnum)
  }
  return slots
}

/**
 * 판매 항목을 템플릿으로 해석한다 — 슬롯 순서 배열이고, 해석에 실패한 칸은 `null`(매진, 원본 `load_obj < 0`)이다
 * (스펙 §3.1, 플랜 P8). 선택 목록은 이 배열을 그대로 싣고, 구입 매칭은 `null`을 뺀 뒤 쓴다.
 */
export function merchantStock(
  carry: readonly number[],
  templates: ObjectTemplateIndex,
): readonly (ObjectTemplate | null)[] {
  return merchantStockSlots(carry).map((objnum) => templates.get(objnum) ?? null)
}
