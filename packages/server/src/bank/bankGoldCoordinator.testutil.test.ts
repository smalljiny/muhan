import { afterEach, describe, it, expect, vi } from 'vitest'
import { resolvePropertySeed } from './bankGoldCoordinator.testutil.js'

const INT32_MIN = -(2 ** 31)
const INT32_MAX_EXCLUSIVE = 2 ** 31

/**
 * 은행 property 테스트용 seed 해석 헬퍼의 계약 검증 — 두 property 테스트가 FC_SEED 재현을
 * 이 함수에 의존하므로 정수 문자열 판정과 무작위 seed 범위를 단위로 고정한다.
 */
describe('resolvePropertySeed', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each([
    ['1095', 1095],
    ['-7', -7],
    ['0', 0],
  ])('정수 문자열 %s는 그 값을 돌려준다', (raw, expected) => {
    const random = vi.fn(() => 0.5)

    expect(resolvePropertySeed(raw, random)).toBe(expected)
    expect(random).not.toHaveBeenCalled()
  })

  it.each([[undefined], [''], ['abc'], ['1.5'], [' 12'], ['1e3'], ['99999999999999999999']])(
    '정수 문자열이 아닌 %j는 주입한 random으로 만든 값을 돌려준다',
    (raw) => {
      const random = vi.fn(() => 0.75)

      expect(resolvePropertySeed(raw, random)).toBe(Math.floor(0.75 * 2 ** 32) - 2 ** 31)
      expect(random).toHaveBeenCalledTimes(1)
    },
  )

  it.each([[0], [0.5], [0.9999999999999999]])(
    'random이 %s일 때 무작위 seed는 32비트 부호 있는 정수 범위 안의 정수다',
    (r) => {
      const seed = resolvePropertySeed(undefined, () => r)

      expect(Number.isInteger(seed)).toBe(true)
      expect(seed).toBeGreaterThanOrEqual(INT32_MIN)
      expect(seed).toBeLessThan(INT32_MAX_EXCLUSIVE)
    },
  )

  it('random 양 끝값은 범위의 양 끝에 대응한다', () => {
    expect(resolvePropertySeed(undefined, () => 0)).toBe(INT32_MIN)
    expect(resolvePropertySeed(undefined, () => 0.9999999999999999)).toBe(INT32_MAX_EXCLUSIVE - 1)
  })

  it('인자를 생략하면 process.env.FC_SEED를 읽는다', () => {
    vi.stubEnv('FC_SEED', '42')

    expect(resolvePropertySeed()).toBe(42)
  })
})
