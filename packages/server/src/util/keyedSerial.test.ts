import { describe, it, expect, vi } from 'vitest'
import { createKeyedSerial } from './keyedSerial.js'

// 외부에서 정착 시점을 조절하는 작업 하나
function deferred<T = void>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (err: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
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

// 이벤트 루프를 한 바퀴 돌린다. 처리되지 않은 거부는 이때 알려진다
function turnEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve)
  })
}

describe('createKeyedSerial', () => {
  it('진행 중인 작업이 없으면 run 안에서 바로 시작한다', async () => {
    const serial = createKeyedSerial()
    const task = vi.fn(() => Promise.resolve('a'))
    const result = serial.run('k1', task)
    expect(task).toHaveBeenCalledTimes(1)
    await expect(result).resolves.toBe('a')
  })

  it('같은 키의 세 작업을 부른 순서대로 하나씩 돌리고 저마다 자기 결과를 준다', async () => {
    const serial = createKeyedSerial()
    const gates = [deferred<string>(), deferred<string>(), deferred<string>()]
    const order: string[] = []
    const results = gates.map((gate, i) =>
      serial.run('k1', async () => {
        order.push(`start:${i}`)
        const value = await gate.promise
        order.push(`end:${i}`)
        return value
      }),
    )
    // 뒤 작업의 결과가 먼저 준비돼도 차례를 앞지르지 않는다
    gates[2]!.resolve('c')
    await flush()
    expect(order).toEqual(['start:0'])
    gates[0]!.resolve('a')
    await flush()
    expect(order).toEqual(['start:0', 'end:0', 'start:1'])
    gates[1]!.resolve('b')
    await expect(Promise.all(results)).resolves.toEqual(['a', 'b', 'c'])
    expect(order).toEqual(['start:0', 'end:0', 'start:1', 'end:1', 'start:2', 'end:2'])
  })

  it('다른 키의 작업은 앞 키의 작업이 끝나지 않아도 시작하고 끝난다', async () => {
    const serial = createKeyedSerial()
    const first = deferred()
    const blocked = serial.run('k1', () => first.promise)
    const other = vi.fn(() => Promise.resolve('other'))
    const result = serial.run('k2', other)
    expect(other).toHaveBeenCalledTimes(1)
    await expect(result).resolves.toBe('other')
    expect(serial.size()).toBe(1)
    first.resolve()
    await blocked
  })

  it('앞 작업이 거부돼도 다음 작업이 돌고 실패는 그 작업을 부른 쪽만 받는다', async () => {
    const serial = createKeyedSerial()
    const first = deferred()
    const err = new Error('boom')
    const second = vi.fn(() => Promise.resolve('b'))
    const results = Promise.allSettled([
      serial.run('k1', () => first.promise),
      serial.run('k1', second),
      serial.run('k1', () => Promise.resolve('c')),
    ])
    await flush()
    expect(second).not.toHaveBeenCalled()

    first.reject(err)
    expect(await results).toEqual([
      { status: 'rejected', reason: err },
      { status: 'fulfilled', value: 'b' },
      { status: 'fulfilled', value: 'c' },
    ])
  })

  it('작업이 동기로 던지면 거부된 Promise로 돌려주고 다음 작업이 돈다', async () => {
    const serial = createKeyedSerial()
    const errs = [new Error('sync 0'), new Error('sync 1')]
    const throwing = (err: Error) =>
      serial.run('k1', () => {
        throw err
      })
    // 빈 키에서 바로 시작한 작업
    await expect(throwing(errs[0]!)).rejects.toBe(errs[0])

    // 앞 작업을 기다렸다가 시작한 작업
    const gate = deferred<string>()
    const results = Promise.allSettled([
      serial.run('k1', () => gate.promise),
      throwing(errs[1]!),
      serial.run('k1', () => Promise.resolve('c')),
    ])
    gate.resolve('a')
    expect(await results).toEqual([
      { status: 'fulfilled', value: 'a' },
      { status: 'rejected', reason: errs[1] },
      { status: 'fulfilled', value: 'c' },
    ])
  })

  it('앞 작업이 끝난 뒤에 온 작업도 지금 도는 작업을 기다린다', async () => {
    const serial = createKeyedSerial()
    const second = deferred()
    const third = vi.fn(() => Promise.resolve())
    const first = serial.run('k1', () => Promise.resolve())
    const running = serial.run('k1', () => second.promise)
    await first
    await flush()
    const last = serial.run('k1', third)
    await flush()
    expect(third).not.toHaveBeenCalled()
    second.resolve()
    await Promise.all([running, last])
    expect(third).toHaveBeenCalledTimes(1)
  })

  it('부른 쪽이 실패를 처리하면 처리되지 않은 거부가 남지 않는다', async () => {
    const onUnhandled = vi.fn()
    process.on('unhandledRejection', onUnhandled)
    try {
      const serial = createKeyedSerial()
      const err = new Error('boom')
      const results = Promise.allSettled([
        serial.run('k1', () => Promise.reject(err)),
        serial.run('k1', () => {
          throw err
        }),
        serial.run('k1', () => Promise.resolve('c')),
        // 뒤에 기다리는 작업이 없는 실패
        serial.run('k2', () => Promise.reject(err)),
      ])
      expect((await results).map((r) => r.status)).toEqual([
        'rejected',
        'rejected',
        'fulfilled',
        'rejected',
      ])
      await turnEventLoop()
      await turnEventLoop()
      expect(onUnhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('마지막 작업이 성공하면 부른 쪽이 이어 갈 때 size는 이미 0이다', async () => {
    const serial = createKeyedSerial()
    expect(serial.size()).toBe(0)
    const first = serial.run('k1', () => Promise.resolve('a'))
    const last = serial.run('k1', () => Promise.resolve('b'))
    expect(serial.size()).toBe(1)
    await first
    expect(serial.size()).toBe(1)
    await last
    expect(serial.size()).toBe(0)
  })

  it('마지막 작업이 실패하면 부른 쪽이 이어 갈 때 size는 이미 0이다', async () => {
    const serial = createKeyedSerial()
    const sizes: number[] = []
    const recordSize = (): void => {
      sizes.push(serial.size())
    }
    await serial.run('k1', () => Promise.reject(new Error('x'))).catch(recordSize)
    await serial
      .run('k1', () => {
        throw new Error('y')
      })
      .catch(recordSize)
    expect(sizes).toEqual([0, 0])
  })

  it('size는 기다리는 작업이 아니라 작업이 남은 키를 센다', async () => {
    const serial = createKeyedSerial()
    const gate = deferred()
    const results = ['k1', 'k1', 'k2'].map((key) => serial.run(key, () => gate.promise))
    expect(serial.size()).toBe(2)
    gate.resolve()
    await Promise.all(results)
    expect(serial.size()).toBe(0)
  })

  it('대기 작업이 5개를 넘어도 거부하지 않고 모두 차례대로 돌린다', async () => {
    const serial = createKeyedSerial()
    const first = deferred()
    const ran: number[] = []
    const blocked = serial.run('k1', () => first.promise)
    const waiting = Array.from({ length: 20 }, (_, i) =>
      serial.run('k1', () => {
        ran.push(i)
        return Promise.resolve(i)
      }),
    )
    await flush()
    expect(ran).toEqual([])
    first.resolve()
    await blocked
    const expected = Array.from({ length: 20 }, (_, i) => i)
    await expect(Promise.all(waiting)).resolves.toEqual(expected)
    expect(ran).toEqual(expected)
  })

  it('작업 안에서 같은 키로 부르면 지금 작업 뒤에 붙는다', async () => {
    const serial = createKeyedSerial()
    const order: string[] = []
    let inner: Promise<void> | undefined
    await serial.run('k1', async () => {
      order.push('a:start')
      inner = serial.run('k1', () => {
        order.push('b')
        return Promise.resolve()
      })
      await flush()
      order.push('a:end')
    })
    await inner
    expect(order).toEqual(['a:start', 'a:end', 'b'])
    expect(serial.size()).toBe(0)
  })
})
