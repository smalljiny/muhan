import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDbWithDeadline, DB_CLOSE_TIMEOUT_MS } from './closeDbWithDeadline.js'

/** 제한 시간이 있는 DB 연결 닫기(shutdown-save-limit 스펙 §3.3). */

const logger = { warn: vi.fn() }

beforeEach(() => {
  // 처리되지 않은 거부를 기다리는 setImmediate는 그대로 둔다.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  vi.useRealTimers()
  logger.warn.mockReset()
})

/** 시험이 정한 때에 끝나는 닫기. */
function pendingClose() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { close: () => promise, resolve, reject }
}

/** 닫기를 시작하고, 끝났을 때 불리는 함수를 함께 돌려준다. */
function startClosing(close: () => Promise<void>) {
  const resolved = vi.fn()
  const rejected = vi.fn()
  void closeDbWithDeadline(close, DB_CLOSE_TIMEOUT_MS, logger).then(resolved, rejected)
  return { resolved, rejected }
}

function expectWarnedOnce(): void {
  expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
    { timeoutMs: DB_CLOSE_TIMEOUT_MS },
    expect.any(String),
  )
}

it('종료의 제한 시간은 3초다', () => {
  expect(DB_CLOSE_TIMEOUT_MS).toBe(3_000)
})

describe('제한 시간 안에 닫히지 않는 DB 연결', () => {
  const stuck = () => new Promise<void>(() => {})

  it('3초에 경고를 한 번 남기고 정상으로 끝난다', async () => {
    const { resolved, rejected } = startClosing(stuck)

    await vi.advanceTimersByTimeAsync(2_999)
    expect(resolved).not.toHaveBeenCalled()
    expect(logger.warn).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(resolved).toHaveBeenCalledTimes(1)
    expect(rejected).not.toHaveBeenCalled()
    expectWarnedOnce()
  })

  it('경고가 던져도 정상으로 끝난다', async () => {
    logger.warn.mockImplementation(() => {
      throw new Error('경고 실패')
    })
    const { resolved } = startClosing(stuck)

    await vi.advanceTimersByTimeAsync(3_000)

    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(resolved).toHaveBeenCalledTimes(1)
  })
})

describe('제한 시간이 지난 뒤 끝난 닫기', () => {
  const onUnhandled = vi.fn()

  beforeEach(() => {
    process.on('unhandledRejection', onUnhandled)
  })

  afterEach(() => {
    process.off('unhandledRejection', onUnhandled)
    onUnhandled.mockReset()
  })

  it.each([
    ['성공', (late: ReturnType<typeof pendingClose>) => late.resolve()],
    ['거부', (late: ReturnType<typeof pendingClose>) => late.reject(new Error('늦은 닫기 실패'))],
  ] as const)('%s: 경고가 늘지 않고 처리되지 않은 거부가 없다', async (_, settle) => {
    const late = pendingClose()
    const { resolved, rejected } = startClosing(late.close)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(resolved).toHaveBeenCalledTimes(1)

    settle(late)
    // 처리되지 않은 거부는 이벤트 루프가 한 바퀴 돈 뒤에 알려진다.
    await new Promise((resolve) => setImmediate(resolve))

    expectWarnedOnce()
    expect(rejected).not.toHaveBeenCalled()
    expect(onUnhandled).not.toHaveBeenCalled()
  })
})

describe('제한 시간 안에 끝난 닫기', () => {
  it('제때 닫히면 경고도 타이머도 남지 않는다', async () => {
    const done = pendingClose()
    const { resolved } = startClosing(done.close)
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(2_999)
    done.resolve()
    await vi.advanceTimersByTimeAsync(0)

    expect(resolved).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    expect(logger.warn).not.toHaveBeenCalled()
  })

  const error = new Error('닫기 실패')
  it.each([
    ['거부', () => Promise.reject(error)],
    [
      '동기 오류',
      () => {
        throw error
      },
    ],
  ] as const)('%s: 같은 오류를 전달하고 타이머를 남기지 않는다', async (_, close) => {
    await expect(closeDbWithDeadline(close, DB_CLOSE_TIMEOUT_MS, logger)).rejects.toBe(error)

    expect(vi.getTimerCount()).toBe(0)
    expect(logger.warn).not.toHaveBeenCalled()
  })
})
