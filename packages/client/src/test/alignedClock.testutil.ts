import { afterEach, beforeEach, vi, type MockInstance } from 'vitest'

/**
 * 부른 describe(또는 파일)의 테스트마다 Date만 가짜로 두고 performance.now()가 그것을 따르게 한다. jsdom의
 * event.timeStamp는 Date.now()라, 맞추지 않으면 브라우저와 달리 누른 때와 버튼이 온 때의 시계가 다르다. 시각은
 * vi.setSystemTime으로 옮긴다. now를 주지 않으면 지금 시각에서 시작한다.
 */
export function alignClocks(now?: number): void {
  let spy: MockInstance<typeof performance.now>

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: now ?? Date.now() })
    spy = vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
  })

  afterEach(() => {
    spy.mockRestore()
    vi.useRealTimers()
  })
}
