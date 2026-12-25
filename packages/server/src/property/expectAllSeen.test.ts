import { describe, it, expect } from 'vitest'
import { expectAllSeen } from './expectAllSeen.testutil.js'

/** 도우미가 던진 오류의 문구 — 던지지 않으면 undefined. */
function failureMessage(stats: Readonly<Record<string, number>>, seed: number): string | undefined {
  try {
    expectAllSeen(stats, seed)
    return undefined
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

describe('expectAllSeen', () => {
  it('카운터가 모두 1 이상이면 던지지 않는다', () => {
    expect(failureMessage({ storeOk: 1, retrieveOk: 7 }, 42)).toBeUndefined()
  })

  it('0인 카운터가 둘이면 두 이름과 seed를 모두 알리고, 관측된 카운터는 알리지 않는다', () => {
    const message = failureMessage({ storeOk: 0, retrieveOk: 1, goldAdded: 3, vaultFull: 0 }, 42)

    // 이름 목록과 seed가 이어진 문구를 본다 — vitest가 덧붙이는 배열 표기에 기대지 않는다.
    expect(message).toContain('storeOk, vaultFull seed=42')
    expect(message).not.toContain('retrieveOk')
    expect(message).not.toContain('goldAdded')
  })

  it('NaN인 카운터도 관측되지 않은 것으로 본다', () => {
    expect(failureMessage({ storeOk: 1, vaultFull: Number.NaN }, 7)).toContain('vaultFull seed=7')
  })
})
