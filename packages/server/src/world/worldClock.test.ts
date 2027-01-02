import { describe, it, expect, vi } from 'vitest'
import { FakeClock } from '../util/clock.testutil.js'
import {
  WorldClock,
  bootTickFromEpochMs,
  type TickTiming,
  type WorldTickSlot,
} from './worldClock.js'

// 호출된 tickSec를 기록하는 fake 슬롯. 실 슬롯(게임시간·몬스터 큐 등)은 붙이지 않는다.
function makeSlot(
  name: string,
  intervalSec: number,
  run: (tickSec: number) => void = () => undefined,
): { slot: WorldTickSlot; calls: number[] } {
  const calls: number[] = []
  const slot: WorldTickSlot = {
    name,
    intervalSec,
    run(tickSec: number): void {
      calls.push(tickSec)
      run(tickSec)
    },
  }
  return { slot, calls }
}

describe('WorldClock', () => {
  it('1Hz interval을 1000ms로 arm한다', () => {
    const clock = new FakeClock()
    const world = new WorldClock({ clock })
    world.start()
    expect(clock.lastMs).toBe(1000)
    expect(clock.activeCount).toBe(1)
  })

  it('intervalSec=1 슬롯을 매 tick마다 호출한다', () => {
    const clock = new FakeClock()
    const world = new WorldClock({ clock })
    const { slot, calls } = makeSlot('every', 1)
    world.register(slot)
    world.start()

    clock.tick(3)

    expect(calls).toEqual([1, 2, 3])
  })

  it('intervalSec=N 슬롯을 tickSec % N === 0인 틱에만 호출한다', () => {
    const clock = new FakeClock()
    const world = new WorldClock({ clock })
    const { slot, calls } = makeSlot('every3', 3)
    world.register(slot)
    world.start()

    clock.tick(6)

    expect(calls).toEqual([3, 6])
  })

  it('한 슬롯의 throw를 격리·로깅하고 나머지 슬롯을 계속 호출한다', () => {
    const clock = new FakeClock()
    const logger = { error: vi.fn() }
    const world = new WorldClock({ clock, logger })

    // throw 슬롯을 먼저 등록해 순회 중단이 없음을 증명한다(순서 load-bearing).
    const { slot: boom } = makeSlot('boom', 1, () => {
      throw new Error('slot exploded')
    })
    const { slot: ok, calls: okCalls } = makeSlot('ok', 1)
    world.register(boom)
    world.register(ok)
    world.start()

    clock.tick(1)

    expect(okCalls).toEqual([1])
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ slot: 'boom' }),
      expect.any(String),
    )
  })

  it('register가 반환한 해제 함수 호출 후 그 슬롯을 더는 호출하지 않는다', () => {
    const clock = new FakeClock()
    const world = new WorldClock({ clock })
    const { slot, calls } = makeSlot('every', 1)
    const unregister = world.register(slot)
    world.start()

    clock.tick(1)
    unregister()
    clock.tick(2)

    expect(calls).toEqual([1])
  })

  it('해제는 그 슬롯만 제거하고 다른 슬롯에 영향을 주지 않는다', () => {
    const clock = new FakeClock()
    const world = new WorldClock({ clock })
    const { slot: a, calls: aCalls } = makeSlot('a', 1)
    const { slot: b, calls: bCalls } = makeSlot('b', 1)
    const unregisterA = world.register(a)
    world.register(b)
    world.start()

    unregisterA()
    clock.tick(1)

    expect(aCalls).toEqual([])
    expect(bCalls).toEqual([1])
  })

  it('start() 중복 호출 시 interval을 한 번만 arm한다', () => {
    const clock = new FakeClock()
    const world = new WorldClock({ clock })
    world.start()
    world.start()
    expect(clock.activeCount).toBe(1)
  })

  it('stop() 후 running === false이고 activeCount === 0이다', () => {
    const clock = new FakeClock()
    const world = new WorldClock({ clock })
    world.start()
    expect(world.running).toBe(true)

    world.stop()

    expect(world.running).toBe(false)
    expect(clock.activeCount).toBe(0)
  })

  it('stop()은 정지 상태에서 호출해도 안전한 no-op이다', () => {
    const clock = new FakeClock()
    const world = new WorldClock({ clock })
    expect(() => world.stop()).not.toThrow()
    expect(world.running).toBe(false)
  })

  it('currentTick()는 단조 tick 카운터를 노출한다(슬롯 now 소스)', () => {
    const clock = new FakeClock()
    const world = new WorldClock({ clock })
    expect(world.currentTick()).toBe(0)
    world.start()
    clock.tick(3)
    expect(world.currentTick()).toBe(3)
  })

  describe('initialTick', () => {
    it('initialTick에서 카운터를 시작하고 다음 tick부터 1씩 올린다', () => {
      const clock = new FakeClock()
      const world = new WorldClock({ clock, initialTick: 100 })
      const { slot, calls } = makeSlot('every', 1)
      world.register(slot)
      expect(world.currentTick()).toBe(100)
      world.start()

      clock.tick(2)

      expect(calls).toEqual([101, 102])
    })

    it('modulo 게이트는 절대 틱 기준으로 슬롯을 거른다', () => {
      const clock = new FakeClock()
      const world = new WorldClock({ clock, initialTick: 9 })
      const { slot, calls } = makeSlot('every5', 5)
      world.register(slot)
      world.start()

      clock.tick(6)

      expect(calls).toEqual([10, 15])
    })

    it('옵션이 없으면 첫 tick은 1이다(기본 0 시작)', () => {
      const clock = new FakeClock()
      const world = new WorldClock({ clock })
      const { slot, calls } = makeSlot('every', 1)
      world.register(slot)
      world.start()

      clock.tick(1)

      expect(calls).toEqual([1])
    })

    it.each([-1, 1.5, Number.NaN])('initialTick=%s는 RangeError로 거부한다', (initialTick) => {
      expect(() => new WorldClock({ clock: new FakeClock(), initialTick })).toThrow(RangeError)
    })
  })
})

describe('틱 재기', () => {
  /** 시각을 손으로 옮기는 월드. tickAt은 시각을 옮긴 뒤 틱을 한 번 돌린다. */
  function makeMeasuredWorld(): {
    world: WorldClock
    timings: TickTiming[]
    advance: (ms: number) => void
    tickAt: (ms: number) => void
  } {
    let now = 0
    const clock = new FakeClock()
    const timings: TickTiming[] = []
    const world = new WorldClock({
      clock,
      nowMs: () => now,
      onTickMeasured: (timing) => timings.push(timing),
    })
    return {
      world,
      timings,
      advance: (ms) => {
        now += ms
      },
      tickAt: (ms) => {
        now = ms
        clock.tick(1)
      },
    }
  }

  it('start() 뒤 늦게 온 첫 틱의 지연은 0이다', () => {
    const { world, timings, tickAt } = makeMeasuredWorld()
    world.start()

    tickAt(5000)

    expect(timings).toEqual([{ lagMs: 0, durationMs: 0 }])
  })

  it.each([
    [
      '틱 안에서 오래 걸리면 그 틱의 걸린 시간과 다음 틱의 지연으로 드러난다',
      1700,
      3700,
      [
        { lagMs: 0, durationMs: 0 },
        { lagMs: 0, durationMs: 1700 },
        { lagMs: 700, durationMs: 0 },
      ],
    ],
    [
      '1초보다 짧은 틱 안의 일은 걸린 시간으로만 드러난다',
      600,
      3000,
      [
        { lagMs: 0, durationMs: 0 },
        { lagMs: 0, durationMs: 600 },
        { lagMs: 0, durationMs: 0 },
      ],
    ],
  ])('%s', (_name, workMs, nextStart, expected) => {
    const { world, timings, advance, tickAt } = makeMeasuredWorld()
    const { slot } = makeSlot('slow', 1, (tickSec) => {
      if (tickSec === 2) advance(workMs)
    })
    world.register(slot)
    world.start()

    tickAt(1000)
    tickAt(2000)
    tickAt(nextStart)

    expect(timings).toEqual(expected)
  })

  it('틱 밖에서 막히면 지연으로만 드러난다', () => {
    const { world, timings, tickAt } = makeMeasuredWorld()
    world.start()

    tickAt(1000)
    tickAt(3000)

    expect(timings).toEqual([
      { lagMs: 0, durationMs: 0 },
      { lagMs: 1000, durationMs: 0 },
    ])
  })

  it('틱 간격이 1초보다 짧으면 지연은 음수가 아니라 0이다', () => {
    const { world, timings, tickAt } = makeMeasuredWorld()
    world.start()

    tickAt(1000)
    tickAt(1990)

    expect(timings).toEqual([
      { lagMs: 0, durationMs: 0 },
      { lagMs: 0, durationMs: 0 },
    ])
  })

  it('멈췄다 다시 시작하면 멈춘 시간을 지연으로 잡지 않는다', () => {
    const { world, timings, advance, tickAt } = makeMeasuredWorld()
    world.start()
    tickAt(1000)
    world.stop()
    advance(60_000)
    world.start()

    tickAt(62_000)

    expect(timings).toEqual([
      { lagMs: 0, durationMs: 0 },
      { lagMs: 0, durationMs: 0 },
    ])
  })

  it('슬롯이 멈췄다 다시 시작해도 앞 틱의 시각을 잊는다', () => {
    const { world, timings, advance, tickAt } = makeMeasuredWorld()
    const { slot } = makeSlot('restart', 1, (tickSec) => {
      if (tickSec !== 1) return
      world.stop()
      world.start()
      advance(5000)
    })
    world.register(slot)
    world.start()

    // FakeClock은 순회 중에 새로 건 콜백도 같은 tick()에서 부르므로 6,000에 둘째 틱이 돈다.
    tickAt(1000)

    expect(timings).toEqual([
      { lagMs: 0, durationMs: 5000 },
      { lagMs: 0, durationMs: 0 },
    ])
  })

  it('도는 중에 start()를 또 불러도 앞 틱의 시각을 잊지 않는다', () => {
    const { world, timings, tickAt } = makeMeasuredWorld()
    world.start()
    tickAt(1000)
    world.start()

    tickAt(3000)

    expect(timings).toEqual([
      { lagMs: 0, durationMs: 0 },
      { lagMs: 1000, durationMs: 0 },
    ])
  })

  it('슬롯을 모두 부른 뒤 콜백을 한 번 부른다', () => {
    const clock = new FakeClock()
    const order: string[] = []
    const world = new WorldClock({
      clock,
      nowMs: () => 0,
      onTickMeasured: () => order.push('measured'),
    })
    world.register(makeSlot('a', 1, () => order.push('a')).slot)
    world.register(makeSlot('b', 1, () => order.push('b')).slot)
    world.start()

    clock.tick(1)

    expect(order).toEqual(['a', 'b', 'measured'])
  })

  it('슬롯이 던져도 나머지 슬롯까지 잰 값으로 콜백을 한 번 부른다', () => {
    const { world, timings, advance, tickAt } = makeMeasuredWorld()
    const { slot: boom } = makeSlot('boom', 1, () => {
      throw new Error('slot exploded')
    })
    const { slot: slow } = makeSlot('slow', 1, () => advance(300))
    world.register(boom)
    world.register(slow)
    world.start()

    tickAt(1000)

    expect(timings).toEqual([{ lagMs: 0, durationMs: 300 }])
  })

  it('콜백이 던지면 로그로 남기고 다음 틱을 계속한다', () => {
    const clock = new FakeClock()
    const logger = { error: vi.fn() }
    const failure = new Error('callback exploded')
    const onTickMeasured = vi.fn<(timing: TickTiming) => void>().mockImplementationOnce(() => {
      throw failure
    })
    const world = new WorldClock({ clock, logger, nowMs: () => 0, onTickMeasured })
    const { slot, calls } = makeSlot('every', 1)
    world.register(slot)
    world.start()

    clock.tick(2)

    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith({ err: failure }, expect.any(String))
    expect(calls).toEqual([1, 2])
    expect(onTickMeasured).toHaveBeenCalledTimes(2)
  })

  it('nowMs를 주지 않으면 기본 단조 시계로 잰다', () => {
    const clock = new FakeClock()
    const timings: TickTiming[] = []
    const world = new WorldClock({ clock, onTickMeasured: (timing) => timings.push(timing) })
    world.start()

    clock.tick(2)

    expect(timings).toHaveLength(2)
    for (const value of timings.flatMap(({ lagMs, durationMs }) => [lagMs, durationMs])) {
      expect(Number.isFinite(value)).toBe(true)
      expect(value).toBeGreaterThanOrEqual(0)
    }
  })

  // 회귀 방지: 콜백이 없으면 재기를 더하기 전과 똑같이 동작한다.
  it('콜백을 주지 않으면 시계를 읽지 않고 슬롯만 부른다', () => {
    const clock = new FakeClock()
    const nowMs = vi.fn(() => 0)
    const world = new WorldClock({ clock, nowMs })
    const { slot, calls } = makeSlot('every', 1)
    world.register(slot)
    world.start()

    clock.tick(2)

    expect(calls).toEqual([1, 2])
    expect(nowMs).not.toHaveBeenCalled()
  })
})

describe('bootTickFromEpochMs', () => {
  it.each([
    [1_765_000_000_999, 1_765_000_000],
    [1_765_000_000_000, 1_765_000_000],
    [0, 0],
  ])('epochMs=%s → %s초(내림)', (epochMs, expected) => {
    expect(bootTickFromEpochMs(epochMs)).toBe(expected)
  })
})
