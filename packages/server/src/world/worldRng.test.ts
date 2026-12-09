import { describe, it, expect } from 'vitest'
import { createStealthRng, createWorldRngs, type WorldMrand, type WorldRngs } from './worldRng.js'

/**
 * 기록형 stub mrand — 호출 인자 `[min, max]`를 기록하고 고정 상수를 반환한다.
 * 반환값을 인자와 무관한 상수로 두어 seam이 mrand 결과를 가공 없이 돌려주는지 확인한다.
 */
const STUB_RESULT = 42

function recordingMrand(result: number = STUB_RESULT): {
  readonly mrand: WorldMrand
  readonly calls: ReadonlyArray<readonly [number, number]>
} {
  const calls: Array<readonly [number, number]> = []
  const mrand: WorldMrand = (min, max) => {
    calls.push([min, max])
    return result
  }
  return { mrand, calls }
}

/** [설명, seam 호출, 기대 mrand 인자] — 가변 입력(pickIndex(4)·autonomicRng(37))은 상한 고정 구현을 걸러낸다. */
const MAPPING_CASES: ReadonlyArray<
  readonly [string, (rngs: WorldRngs) => number, readonly [number, number]]
> = [
  ['spawnRng.roll100()', (r) => r.spawnRng.roll100(), [1, 100]],
  ['spawnRng.pickIndex(10)', (r) => r.spawnRng.pickIndex(10), [0, 9]],
  ['spawnRng.pickIndex(4)', (r) => r.spawnRng.pickIndex(4), [0, 3]],
  ['spawnRng.groupSize(4)', (r) => r.spawnRng.groupSize(4), [1, 4]],
  ['creatureRng(100)', (r) => r.creatureRng(100), [10, 100]],
  ['creatureRng(0) — 하한 0', (r) => r.creatureRng(0), [0, 0]],
  ['creatureRng(9) — C 정수 나눗셈 하한 trunc(9/10)=0', (r) => r.creatureRng(9), [0, 9]],
  ['creatureRng(155) — 하한 버림', (r) => r.creatureRng(155), [15, 155]],
  ['autonomicRng(100)', (r) => r.autonomicRng(100), [1, 100]],
  ['autonomicRng(37)', (r) => r.autonomicRng(37), [1, 37]],
  ['stealthRng()', (r) => r.stealthRng(), [1, 100]],
]

describe('createWorldRngs — §3.2 오라클 매핑', () => {
  it.each(MAPPING_CASES)(
    '%s는 mrand%j를 한 번 호출하고 그 값을 그대로 돌려준다',
    (_, call, args) => {
      const { mrand, calls } = recordingMrand()

      expect(call(createWorldRngs(mrand))).toBe(STUB_RESULT)
      expect(calls).toEqual([args])
    },
  )

  it('반환값을 가공하지 않는다 — stub 결과가 바뀌면 각 seam 결과도 그대로 따라간다', () => {
    const { mrand } = recordingMrand(7)
    const { spawnRng, creatureRng, autonomicRng } = createWorldRngs(mrand)

    expect([
      spawnRng.roll100(),
      spawnRng.pickIndex(10),
      spawnRng.groupSize(3),
      creatureRng(50),
      autonomicRng(100),
    ]).toEqual([7, 7, 7, 7, 7])
  })

  it('팩토리를 생성만 하면 mrand를 호출하지 않는다', () => {
    const { mrand, calls } = recordingMrand()
    createWorldRngs(mrand)

    expect(calls).toEqual([])
  })
})

describe('createStealthRng — 은신 굴림 seam', () => {
  it('stealthRng()는 mrand(1,100)을 정확히 1회 부르고 그 값을 그대로 돌려준다', () => {
    const { mrand, calls } = recordingMrand()
    const stealthRng = createStealthRng(mrand)

    expect(calls).toEqual([])
    expect(stealthRng()).toBe(STUB_RESULT)
    expect(calls).toEqual([[1, 100]])
  })
})
