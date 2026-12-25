/**
 * itemPreGates — 아이템 사전 게이트(D13 확장)의 계열 공용 결과 형태.
 *
 * 명령 핸들러(마셔·읽어·zap·사용)가 분류·대상 해석 직후, 부수효과(대기 기록·은신 해제·튕김·명령 단계 spell_fail)
 * 전에 계열별 사전 게이트를 판정한다. 지원 계열(`supportItemPreGates.ts`)과 디버프 계열이 같은 결과 타입을 써서
 * 명령 핸들러가 계열과 무관하게 한 갈래로 거부를 처리한다. CAST 전용 의미(`CastGateRejection.passedWait`)는 싣지
 * 않는다 — 사전 게이트 거부는 언제나 부수효과 전이다.
 */

/** 아이템 사전 게이트 결과 — 통과 또는 원본 문구 거부. */
export type ItemPreGateResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string }

/** 통과 결과(공유 상수). */
export const ITEM_PRE_GATE_PASS: ItemPreGateResult = { ok: true }

/** 원본 문구 거부 결과. */
export function rejectItemPreGate(message: string): ItemPreGateResult {
  return { ok: false, message }
}
