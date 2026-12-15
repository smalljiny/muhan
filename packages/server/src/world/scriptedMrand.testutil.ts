import type { WorldMrand } from './worldRng.js'

/**
 * 결정적 `mrand` 큐(test-only) — 굴림 테스트가 호출 순서와 인자까지 고정하도록 돕는다.
 *
 * `ws/scriptedCombatRng.testutil.ts`와 같은 계약이지만 싱글턴이 아니라 호출마다 독립 인스턴스를 만든다.
 * - `rng(min, max)`는 큐 앞에서 값을 꺼내 `[min, max, value]`를 기록하고 돌려준다.
 * - 큐가 비었는데 굴림이 오면 throw한다 — 예산보다 많이 굴린 경우를 즉시 드러낸다.
 * - 꺼낸 값이 `[min, max]` 밖이면 throw한다 — 순서가 어긋나 우연히 통과하는 일을 막는다.
 * - `remaining()`으로 잔여 0을 단언해 예산보다 적게 굴린 경우도 잡는다.
 */
export interface ScriptedMrand {
  /** `WorldMrand` 자리에 꽂는 굴림 함수. */
  readonly rng: WorldMrand
  /** 지금까지 소비된 굴림의 `[min, max, value]` 기록. */
  consumed(): ReadonlyArray<readonly [number, number, number]>
  /** 아직 소비되지 않은 값의 개수. */
  remaining(): number
}

/** 주어진 값 큐로 새 결정적 `mrand`를 만든다. 입력 배열은 복사해 쓰며 바꾸지 않는다. */
export function createScriptedMrand(values: readonly number[]): ScriptedMrand {
  const queue = [...values]
  const log: Array<readonly [number, number, number]> = []

  const rng: WorldMrand = (min, max) => {
    const value = queue.shift()
    if (value === undefined) {
      throw new Error(`스크립트 mrand 소진: mrand(${min}, ${max}) — 굴림 예산 초과`)
    }
    if (value < min || value > max) {
      throw new Error(`스크립트 mrand 값 ${value}이 mrand(${min}, ${max}) 범위 밖 — 순서 어긋남`)
    }
    log.push([min, max, value])
    return value
  }

  return {
    rng,
    consumed: () => [...log],
    remaining: () => queue.length,
  }
}
