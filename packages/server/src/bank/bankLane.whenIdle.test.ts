import { describe, expect, it, vi } from 'vitest'
import { BANK_LANE_MAX_QUEUED, createBankLane, type BankLane } from './bankLane.js'

/** 레인이 비기를 기다리는 `whenIdle`과 작업이 있는 캐릭터 수 `activeCount`(shutdown-waits-for-commands 스펙 §3.1). */

function gate(): { promise: Promise<void>; open: () => void; fail: (err: unknown) => void } {
  let open!: () => void
  let fail!: (err: unknown) => void
  const promise = new Promise<void>((resolve, reject) => {
    open = resolve
    fail = reject
  })
  return { promise, open, fail }
}

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve()
}

function setup(): { lane: BankLane; onTaskError: ReturnType<typeof vi.fn> } {
  const onTaskError = vi.fn()
  return { lane: createBankLane({ onTaskError }), onTaskError }
}

/** 기다리기 시작하고 끝났는지 볼 수 있는 spy를 돌려준다. */
function watch(lane: BankLane): ReturnType<typeof vi.fn> {
  const done = vi.fn()
  void lane.whenIdle().then(done)
  return done
}

describe('BankLane.whenIdle', () => {
  it('빈 레인은 바로 끝난다', async () => {
    const { lane } = setup()

    await expect(lane.whenIdle()).resolves.toBeUndefined()
  })

  it('진행 1과 대기 4가 모두 끝난 뒤에 끝난다', async () => {
    const { lane } = setup()
    const gates = Array.from({ length: 1 + BANK_LANE_MAX_QUEUED }, gate)
    for (const { promise } of gates) lane.submit('c1', () => promise)
    const done = watch(lane)

    for (const { open } of gates) {
      await flush()
      expect(done).not.toHaveBeenCalled()
      open()
    }
    await flush()

    expect(done).toHaveBeenCalledTimes(1)
  })

  it('기다리는 동안 들어온 작업도 기다린다', async () => {
    const { lane } = setup()
    const [first, sameKey, otherKey] = [gate(), gate(), gate()]
    lane.submit('c1', () => first.promise)
    const done = watch(lane)
    lane.submit('c1', () => sameKey.promise)
    lane.submit('c2', () => otherKey.promise)

    first.open()
    await flush()
    expect(done).not.toHaveBeenCalled()
    sameKey.open()
    await flush()
    expect(done).not.toHaveBeenCalled()
    otherKey.open()
    await flush()

    expect(done).toHaveBeenCalledTimes(1)
  })

  it('두 캐릭터 가운데 하나만 끝나면 끝나지 않는다', async () => {
    const { lane } = setup()
    const [a, b] = [gate(), gate()]
    lane.submit('c1', () => a.promise)
    lane.submit('c2', () => b.promise)
    const done = watch(lane)

    b.open()
    await flush()
    expect(done).not.toHaveBeenCalled()
    a.open()
    await flush()

    expect(done).toHaveBeenCalledTimes(1)
  })

  it('작업이 동기로 던지거나 reject해도 거부하지 않고 끝난다', async () => {
    const { lane, onTaskError } = setup()
    const first = gate()
    lane.submit('c1', () => first.promise)
    lane.submit('c1', () => {
      throw new Error('sync')
    })
    const idle = lane.whenIdle()

    first.fail(new Error('async'))

    await expect(idle).resolves.toBeUndefined()
    expect(onTaskError).toHaveBeenCalledTimes(2)
  })

  it('여러 번 기다려도 모두 끝난다', async () => {
    const { lane } = setup()
    const task = gate()
    lane.submit('c1', () => task.promise)
    const waits = [watch(lane), watch(lane), watch(lane)]

    await flush()
    for (const done of waits) expect(done).not.toHaveBeenCalled()
    task.open()
    await flush()

    for (const done of waits) expect(done).toHaveBeenCalledTimes(1)
  })

  it('비운 뒤 다시 쓴 레인도 기다린다', async () => {
    const { lane } = setup()
    const [first, second] = [gate(), gate()]
    lane.submit('c1', () => first.promise)
    const firstDone = watch(lane)
    first.open()
    await flush()
    expect(firstDone).toHaveBeenCalledTimes(1)

    lane.submit('c1', () => second.promise)
    const secondDone = watch(lane)
    await flush()
    expect(secondDone).not.toHaveBeenCalled()
    second.open()
    await flush()

    expect(secondDone).toHaveBeenCalledTimes(1)
    expect(firstDone).toHaveBeenCalledTimes(1)
  })
})

describe('BankLane.activeCount', () => {
  it('작업이 있는 캐릭터 수이고 대기 작업은 세지 않는다', async () => {
    const { lane } = setup()
    const [a, b] = [gate(), gate()]
    expect(lane.activeCount()).toBe(0)

    lane.submit('c1', () => a.promise)
    lane.submit('c1', () => undefined)
    expect(lane.activeCount()).toBe(1)
    lane.submit('c2', () => b.promise)
    expect(lane.activeCount()).toBe(2)

    a.open()
    await flush()
    expect(lane.activeCount()).toBe(1)
    b.open()
    await flush()
    expect(lane.activeCount()).toBe(0)
  })
})
