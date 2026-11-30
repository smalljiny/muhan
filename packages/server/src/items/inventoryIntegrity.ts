import type { ObjectInstance } from 'shared'
import type { ObjectTemplateIndex } from './objectTemplate.js'
import { MAXWEAR } from './taxonomy.js'

/**
 * 인벤토리 결합 진단 — 세션 진입 시 "조용히 지목 불가"가 되는 인스턴스를 골라낸다(#197 스펙 §3.5 G3).
 *
 * 조회 경로(`pairObjects`의 미해석 드롭, 2단 스캔의 `isSlotted` 탈락)는 무로그라 손상 문서가 플레이어에게
 * "소지하고 있지 않다"로만 보인다. 조회마다 로그를 내면 정상적인 "매치 없음"과 섞이므로(#197 D9), 진단은
 * 세션 진입 시 1회 이 순수 함수로 하고 로그는 호출자(`ws/inventoryIntegrityLog.ts`)가 남긴다.
 * 조회 동작 자체는 바꾸지 않는다(#197 D11) — 진단은 관측만 더한다.
 *
 * 순수 함수다 — 입력 배열·인스턴스를 변형하지 않고 새 배열만 만든다.
 */

/** 진단 결과 — 두 목록은 독립 판정이라 한 인스턴스가 둘 다에 들어갈 수 있다. 입력 순서를 보존한다. */
export interface InventoryIntegrityReport {
  /** 템플릿 인덱스에서 `objnum`을 찾지 못한 인스턴스. */
  readonly unresolved: readonly ObjectInstance[]
  /** `equipped === true`인데 `isSlotted`가 거짓인(slot `null`·음수·`>= MAXWEAR`) 인스턴스. */
  readonly invalidSlot: readonly ObjectInstance[]
}

/**
 * 2단 스캔 자격 판정 — 착용 상태이면서 `ready[]`에 자리가 있는 슬롯 번호를 가진 인스턴스.
 * 2단 스캔(`carriedTargetResolver.ts`)과 진입 진단(`diagnoseInventory`)이 이 조건을 공유한다.
 *
 * 슬롯 범위를 `0 <= slot < MAXWEAR`로 제한하는 것은 오라클 루프 `for(n=0; n<MAXWEAR; n++)`가
 * 그 밖의 번호에 도달할 수 없기 때문이다. `objectSchema.slot`은 `z.int().nullable()`이라 음수·20 이상도
 * 통과하므로(현재 생산 경로 `wear.ts:resolveSlot`은 0..19만 낸다) `null`을 뺀 것과 같은 논리로 뺀다.
 *
 * 타입 술어를 쓰는 이유는 정렬 비교자에서 `slot`을 `number`로 좁히기 위해서다. 술어 없이
 * `.filter(...).sort((a, b) => (a.slot ?? 0) - ...)`로 쓰면 `?? 0`이 **도달 불가능한 죽은 분기**로
 * 남는다(직전 필터가 null을 이미 제거했다).
 *
 * ⚠ `equipped === true`인데 slot이 무효(`null`·음수·`>= MAXWEAR`)인 인스턴스는 2단 스캔에서도 빠지고
 * 1단 스캔(`equipped === false` 필터)에서도 빠져 **이름으로 영구히 지목 불가**가 된다. 조회는 무로그이고,
 * 세션 진입 시 `diagnoseInventory`가 이런 인스턴스를 `invalidSlot`으로 골라 경고로 남긴다.
 */
export function isSlotted(instance: ObjectInstance): instance is ObjectInstance & { slot: number } {
  if (instance.equipped !== true || instance.slot === null) return false
  return instance.slot >= 0 && instance.slot < MAXWEAR
}

/**
 * 인스턴스 배열에서 템플릿 미해석과 착용 slot 무효를 각각 골라낸다.
 *
 * @param instances 소유자의 전 소지품(착용·미착용 혼재)
 * @param index objnum → 템플릿 인덱스
 */
export function diagnoseInventory(
  instances: readonly ObjectInstance[],
  index: ObjectTemplateIndex,
): InventoryIntegrityReport {
  return {
    unresolved: instances.filter((instance) => index.get(instance.objnum) === undefined),
    invalidSlot: instances.filter((instance) => instance.equipped === true && !isSlotted(instance)),
  }
}
