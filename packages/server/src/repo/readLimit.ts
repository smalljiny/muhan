/** 읽기 하나의 상한. 응답하지 않는 읽기가 연결을 끝없이 잡지 않게 한다. */
export const READ_TIMEOUT_MS = 30_000

/**
 * 행을 한 번의 응답으로 다 받는 묶음 크기. 드라이버는 `signal`을 첫 명령에만 넘기고 다음 묶음을 받는
 * `getMore`에는 넘기지 않아, 기본값(101건)이면 긴 결과의 둘째 묶음이 제한 없이 기다린다.
 * 이보다 많은 행을 읽으면 이 크기로도 마찬가지다.
 */
export const SINGLE_BATCH_SIZE = 10_000

/**
 * 읽기 메서드 한 번의 제한. 시계가 만든 때부터 가므로 부를 때마다 새로 만든다. 드라이버의 `timeoutMS`는
 * 폐기된 옵션이라 걸어도 끊기지 않는다. 쓰기에는 걸지 않는다 — 끊긴 쓰기는 반영됐는지 알 수 없다.
 */
export function readLimit(timeoutMs: number): { signal: AbortSignal } {
  return { signal: AbortSignal.timeout(timeoutMs) }
}
