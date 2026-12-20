import { describe, it, expect, vi } from 'vitest'
import { BANK_LANE_MAX_QUEUED, BankLaneFullError, createBankLane } from './bankLane.js'

// 외부에서 정착 시점을 조절하는 작업 하나
function deferred(): {
  promise: Promise<void>
  resolve: () => void
  reject: (err: unknown) => void
} {
  let resolve!: () => void
  let reject!: (err: unknown) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

// 마이크로태스크 큐를 충분히 비운다
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve()
  }
}

describe('createBankLane', () => {
  it('BANK_LANE_MAX_QUEUED는 4다', () => {
    expect(BANK_LANE_MAX_QUEUED).toBe(4)
  })

  it('레인이 비어 있으면 작업을 submit 안에서 즉시 시작한다', () => {
    const lane = createBankLane({ onTaskError: vi.fn() })
    const started: string[] = []
    lane.submit('c1', () => {
      started.push('a')
    })
    expect(started).toEqual(['a'])
  })

  it('같은 캐릭터의 둘째 작업은 첫째가 resolve한 뒤 시작한다', async () => {
    const lane = createBankLane({ onTaskError: vi.fn() })
    const first = deferred()
    const order: string[] = []
    lane.submit('c1', () => {
      order.push('a:start')
      return first.promise.then(() => {
        order.push('a:end')
      })
    })
    lane.submit('c1', () => {
      order.push('b:start')
    })
    await flush()
    expect(order).toEqual(['a:start'])

    first.resolve()
    await flush()
    expect(order).toEqual(['a:start', 'a:end', 'b:start'])
  })

  it('같은 캐릭터의 둘째 작업은 첫째가 reject한 뒤 시작한다', async () => {
    const onTaskError = vi.fn()
    const lane = createBankLane({ onTaskError })
    const first = deferred()
    const second = vi.fn()
    lane.submit('c1', () => first.promise)
    lane.submit('c1', second)
    await flush()
    expect(second).not.toHaveBeenCalled()

    const err = new Error('boom')
    first.reject(err)
    await flush()
    expect(second).toHaveBeenCalledTimes(1)
    expect(onTaskError).toHaveBeenCalledTimes(1)
    expect(onTaskError).toHaveBeenCalledWith(err, 'c1')
  })

  it('작업이 동기로 throw해도 submit은 던지지 않고 다음 작업이 돈다', async () => {
    const onTaskError = vi.fn()
    const lane = createBankLane({ onTaskError })
    const err = new Error('sync boom')
    const second = vi.fn()
    expect(() =>
      lane.submit('c1', () => {
        throw err
      }),
    ).not.toThrow()
    lane.submit('c1', second)
    await flush()
    expect(second).toHaveBeenCalledTimes(1)
    expect(onTaskError).toHaveBeenCalledTimes(1)
    expect(onTaskError).toHaveBeenCalledWith(err, 'c1')
  })

  it('onTaskError가 던져도 레인은 다음 작업을 돌린다', async () => {
    const lane = createBankLane({
      onTaskError: () => {
        throw new Error('reporter boom')
      },
    })
    const second = vi.fn()
    lane.submit('c1', () => Promise.reject(new Error('x')))
    lane.submit('c1', second)
    await flush()
    expect(second).toHaveBeenCalledTimes(1)
    expect(lane.isIdle('c1')).toBe(true)
  })

  it('세 작업을 도착 순서대로 하나씩 실행한다', async () => {
    const lane = createBankLane({ onTaskError: vi.fn() })
    const gates = [deferred(), deferred(), deferred()]
    const order: string[] = []
    gates.forEach((gate, i) => {
      lane.submit('c1', async () => {
        order.push(`start:${i}`)
        await gate.promise
        order.push(`end:${i}`)
      })
    })
    await flush()
    expect(order).toEqual(['start:0'])
    gates[0]!.resolve()
    await flush()
    expect(order).toEqual(['start:0', 'end:0', 'start:1'])
    gates[1]!.resolve()
    await flush()
    gates[2]!.resolve()
    await flush()
    expect(order).toEqual(['start:0', 'end:0', 'start:1', 'end:1', 'start:2', 'end:2'])
  })

  it('다른 캐릭터의 작업은 병행 시작한다', async () => {
    const lane = createBankLane({ onTaskError: vi.fn() })
    const first = deferred()
    const other = vi.fn()
    lane.submit('c1', () => first.promise)
    lane.submit('c2', other)
    expect(other).toHaveBeenCalledTimes(1)
    first.resolve()
    await flush()
  })

  it('isIdle은 진행 중 작업이 없을 때만 true다', async () => {
    const lane = createBankLane({ onTaskError: vi.fn() })
    expect(lane.isIdle('c1')).toBe(true)
    const first = deferred()
    lane.submit('c1', () => first.promise)
    expect(lane.isIdle('c1')).toBe(false)
    expect(lane.isIdle('c2')).toBe(true)
    first.resolve()
    await flush()
    expect(lane.isIdle('c1')).toBe(true)
  })

  it('대기 4개가 찬 뒤 다섯째 대기 투입은 BankLaneFullError를 동기로 던지고 대기열은 그대로다', async () => {
    const lane = createBankLane({ onTaskError: vi.fn() })
    const first = deferred()
    const ran: number[] = []
    lane.submit('c1', () => first.promise)
    for (let i = 0; i < BANK_LANE_MAX_QUEUED; i += 1) {
      lane.submit('c1', () => {
        ran.push(i)
      })
    }
    const overflow = vi.fn()
    expect(() => lane.submit('c1', overflow)).toThrow(BankLaneFullError)
    // 거부 뒤에도 같은 상태라 다시 거부한다
    expect(() => lane.submit('c1', overflow)).toThrow(BankLaneFullError)

    first.resolve()
    await flush()
    expect(ran).toEqual([0, 1, 2, 3])
    expect(overflow).not.toHaveBeenCalled()
  })

  it('포화는 캐릭터별이라 다른 캐릭터의 투입은 받는다', async () => {
    const lane = createBankLane({ onTaskError: vi.fn() })
    const first = deferred()
    lane.submit('c1', () => first.promise)
    for (let i = 0; i < BANK_LANE_MAX_QUEUED; i += 1) {
      lane.submit('c1', () => undefined)
    }
    const other = vi.fn()
    expect(() => lane.submit('c2', other)).not.toThrow()
    expect(other).toHaveBeenCalledTimes(1)
    first.resolve()
    await flush()
  })

  it('대기열이 빠지면 다시 투입을 받는다', async () => {
    const lane = createBankLane({ onTaskError: vi.fn() })
    const first = deferred()
    lane.submit('c1', () => first.promise)
    for (let i = 0; i < BANK_LANE_MAX_QUEUED; i += 1) {
      lane.submit('c1', () => undefined)
    }
    first.resolve()
    await flush()
    const later = vi.fn()
    expect(() => lane.submit('c1', later)).not.toThrow()
    expect(later).toHaveBeenCalledTimes(1)
  })

  it('BankLaneFullError는 Error의 하위 타입이고 이름을 가진다', () => {
    const err = new BankLaneFullError('c1')
    expect(err).toBeInstanceOf(Error)
    expect(err.name).toBe('BankLaneFullError')
  })

  it('모든 작업이 끝나면 캐릭터 항목을 지운다(isIdle은 항목 유무와 같다)', async () => {
    const lane = createBankLane({ onTaskError: vi.fn() })
    const first = deferred()
    const second = deferred()
    lane.submit('c1', () => first.promise)
    lane.submit('c1', () => {
      throw new Error('x')
    })
    lane.submit('c2', () => second.promise)
    expect(lane.isIdle('c1')).toBe(false)
    first.resolve()
    await flush()
    expect(lane.isIdle('c1')).toBe(true)
    second.reject(new Error('y'))
    await flush()
    expect(lane.isIdle('c2')).toBe(true)
  })

  it('동기로 끝나는 작업만 넣어도 항목이 남지 않는다', async () => {
    const lane = createBankLane({ onTaskError: vi.fn() })
    lane.submit('c1', () => undefined)
    await flush()
    expect(lane.isIdle('c1')).toBe(true)
  })

  it('작업 안에서 같은 캐릭터로 submit하면 현재 작업 뒤에 붙는다', async () => {
    const lane = createBankLane({ onTaskError: vi.fn() })
    const order: string[] = []
    lane.submit('c1', () => {
      order.push('a:start')
      lane.submit('c1', () => {
        order.push('b')
      })
      order.push('a:end')
    })
    await flush()
    expect(order).toEqual(['a:start', 'a:end', 'b'])
    expect(lane.isIdle('c1')).toBe(true)
  })
})
