// property 테스트 공용 도우미(docs/specs/property-testing.md "CI 비-vacuity 카운터").
import { expect } from 'vitest'

/** `FC_SEED`가 안전 정수 문자열이면 그 값, 아니면 부호 있는 32비트 무작위 seed. */
export function resolveSeed(raw: string | undefined = process.env.FC_SEED): number {
  if (raw !== undefined && /^-?\d+$/.test(raw) && Number.isSafeInteger(Number(raw))) {
    return Number(raw)
  }
  return Math.floor(Math.random() * 2 ** 32) - 2 ** 31
}

/** 모든 경로를 한 번 이상 밟았는지 단언한다. 실패 메시지에 seed를 남긴다. */
export function expectAllSeen(seen: Readonly<Record<string, number>>, seed: number): void {
  for (const [name, count] of Object.entries(seen)) {
    expect(count, `${name} seed=${String(seed)}`).toBeGreaterThanOrEqual(1)
  }
}
