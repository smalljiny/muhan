import { describe, it, expect, vi } from 'vitest'
import { FakeClock } from '../util/clock.testutil.js'
import { WorldClock, type TickTiming } from '../world/worldClock.js'
import { createServerHealthLog } from './serverHealthLog.js'

const MIB = 1024 * 1024
const QUIET: TickTiming = { lagMs: 0, durationMs: 0 }

type Deps = Parameters<typeof createServerHealthLog>[0]

/** 남은 줄 하나. 수준과 로거가 받은 두 인자를 그대로 담는다. */
interface Line {
  readonly level: 'info' | 'warn'
  readonly fields: Record<string, unknown>
  readonly message: string
}

/** 줄을 모으는 로거와 기본값을 가진 deps. 경우마다 필요한 값만 바꾼다. */
function makeDeps(overrides: Partial<Deps> = {}): { deps: Deps; lines: Line[] } {
  const lines: Line[] = []
  const deps: Deps = {
    logger: {
      info: (fields, message) => lines.push({ level: 'info', fields, message }),
      warn: (fields, message) => lines.push({ level: 'warn', fields, message }),
    },
    uptimeSec: () => 61.9,
    connections: () => 3,
    characters: () => 2,
    creatureLedgers: () => 7,
    savesWaiting: () => 4,
    memoryUsage: () => ({ rss: 150.5 * MIB, heapUsed: 80.4 * MIB }),
    ...overrides,
  }
  return { deps, lines }
}

/** 같은 값을 times번 넘긴다. */
function feed(record: (timing: TickTiming) => void, times: number, timing = QUIET): void {
  for (let i = 0; i < times; i++) record(timing)
}

/** 처음 한 번만 던지고 그 뒤에는 value를 돌려주는 함수. */
function throwOnce<T>(error: Error, value: T): () => T {
  let thrown = false
  return () => {
    if (thrown) return value
    thrown = true
    throw error
  }
}

describe('createServerHealthLog', () => {
  it('60번째에 정한 열 필드만 담은 한 줄을 남긴다', () => {
    const { deps, lines } = makeDeps()
    const record = createServerHealthLog(deps)

    feed(record, 59)
    record({ lagMs: 12.4, durationMs: 34.5 })

    expect(lines).toHaveLength(1)
    expect(lines[0]?.message).toBe('서버 상태')
    expect(lines[0]?.fields).toStrictEqual({
      event: 'server.health',
      uptimeSec: 61,
      tickLagMaxMs: 12,
      tickDurationMaxMs: 35,
      connections: 3,
      characters: 2,
      creatureLedgers: 7,
      savesWaiting: 4,
      rssMb: 151,
      heapUsedMb: 80,
    })
  })

  it('60번마다 한 줄을 남기고, 값은 남길 때 한 번만 읽는다', () => {
    let current = 1
    const readers = {
      uptimeSec: vi.fn(() => current),
      connections: vi.fn(() => current),
      characters: vi.fn(() => current),
      creatureLedgers: vi.fn(() => current),
      savesWaiting: vi.fn(() => current),
      memoryUsage: vi.fn(() => ({ rss: current * MIB, heapUsed: current * MIB })),
    }
    const { deps, lines } = makeDeps(readers)
    const record = createServerHealthLog(deps)
    const expectReadTimes = (times: number): void => {
      for (const reader of Object.values(readers)) expect(reader).toHaveBeenCalledTimes(times)
    }
    const allRead = (value: number): Record<string, number> => ({
      uptimeSec: value,
      connections: value,
      characters: value,
      creatureLedgers: value,
      savesWaiting: value,
      rssMb: value,
      heapUsedMb: value,
    })

    feed(record, 59)
    expect(lines).toHaveLength(0)
    expectReadTimes(0)

    current = 5
    feed(record, 1)
    expect(lines).toHaveLength(1)
    expect(lines[0]?.fields).toMatchObject(allRead(5))
    expectReadTimes(1)

    feed(record, 59)
    expect(lines).toHaveLength(1)
    expectReadTimes(1)

    current = 9
    feed(record, 1)
    expect(lines).toHaveLength(2)
    expect(lines[1]?.fields).toMatchObject(allRead(9))
    expectReadTimes(2)
  })

  it.each([
    ['지연은 처음, 걸린 시간은 끝', 0, 59],
    ['지연은 가운데, 걸린 시간은 처음', 30, 0],
    ['지연은 끝, 걸린 시간은 가운데', 59, 30],
  ])('최댓값이 창의 어디에 있어도 담고 다음 창에는 남기지 않는다: %s', (_, lagAt, durationAt) => {
    const { deps, lines } = makeDeps()
    const record = createServerHealthLog(deps)

    for (let i = 0; i < 60; i++) {
      record({ lagMs: i === lagAt ? 400 : 10, durationMs: i === durationAt ? 300 : 20 })
    }
    feed(record, 60, { lagMs: 1, durationMs: 2 })

    expect(lines).toHaveLength(2)
    expect(lines[0]?.fields).toMatchObject({ tickLagMaxMs: 400, tickDurationMaxMs: 300 })
    expect(lines[1]?.fields).toMatchObject({ tickLagMaxMs: 1, tickDurationMaxMs: 2 })
  })

  describe.each([
    ['lagMs', 'tickLagMaxMs'],
    ['durationMs', 'tickDurationMaxMs'],
  ] as const)('수준은 반올림하기 전의 %s로 정한다', (input, field) => {
    it.each([
      [999.4, 'info', 999],
      [999.6, 'info', 1000],
      [1000, 'warn', 1000],
      [1700, 'warn', 1700],
    ] as const)('최댓값 %d이면 %s로 남고 값은 %d이다', (max, level, logged) => {
      const { deps, lines } = makeDeps()
      const record = createServerHealthLog(deps)

      record({ ...QUIET, [input]: max })
      feed(record, 59)

      expect(lines).toHaveLength(1)
      expect(lines[0]?.level).toBe(level)
      expect(lines[0]?.fields[field]).toBe(logged)
    })
  })

  describe('던질 때', () => {
    const error = new Error('기록 실패')

    /** 첫 창에서 그대로 던지고, 다음 창은 앞 창의 최댓값 없이 새로 시작하는지 본다. */
    function expectFreshWindowAfterThrow(deps: Deps, lines: Line[], firstMax: number): void {
      const record = createServerHealthLog(deps)
      feed(record, 59, { lagMs: firstMax, durationMs: firstMax })
      expect(() => record(QUIET)).toThrow(error)

      feed(record, 59, { lagMs: 1, durationMs: 2 })
      expect(lines).toHaveLength(0)

      record(QUIET)
      expect(lines).toHaveLength(1)
      expect(lines[0]?.level).toBe('info')
      expect(lines[0]?.fields).toMatchObject({ tickLagMaxMs: 1, tickDurationMaxMs: 2 })
    }

    it.each([
      ['uptimeSec', { uptimeSec: throwOnce(error, 1) }],
      ['connections', { connections: throwOnce(error, 1) }],
      ['characters', { characters: throwOnce(error, 1) }],
      ['creatureLedgers', { creatureLedgers: throwOnce(error, 1) }],
      ['savesWaiting', { savesWaiting: throwOnce(error, 1) }],
      ['memoryUsage', { memoryUsage: throwOnce(error, { rss: MIB, heapUsed: MIB }) }],
    ])('값 읽기(%s)가 던지면 그대로 내보내고 다음 창을 새로 시작한다', (_, overrides) => {
      const { deps, lines } = makeDeps(overrides)

      expectFreshWindowAfterThrow(deps, lines, 1700)
    })

    it.each([
      ['info', 900],
      ['warn', 1700],
    ] as const)('로거(%s)가 던지면 그대로 내보내고 다음 창을 새로 시작한다', (level, firstMax) => {
      const { deps, lines } = makeDeps()
      const failOnce = throwOnce(error, undefined)
      const logger: Deps['logger'] = {
        ...deps.logger,
        [level]: (fields: Record<string, unknown>, message: string) => {
          failOnce()
          deps.logger[level](fields, message)
        },
      }

      expectFreshWindowAfterThrow({ ...deps, logger }, lines, firstMax)
    })
  })

  it('월드 시계에 이으면 기록 실패가 틱을 멈추지 않고 다음 1분에 줄이 남는다', () => {
    const error = new Error('읽기 실패')
    const { deps, lines } = makeDeps({ connections: throwOnce(error, 3) })
    const clock = new FakeClock()
    const clockLogger = { error: vi.fn() }
    const run = vi.fn()
    const world = new WorldClock({
      clock,
      logger: clockLogger,
      nowMs: () => 0,
      onTickMeasured: createServerHealthLog(deps),
    })
    world.register({ name: 'every', intervalSec: 1, run })
    world.start()

    clock.tick(119)
    expect(lines).toHaveLength(0)
    expect(clockLogger.error).toHaveBeenCalledTimes(1)
    expect(clockLogger.error).toHaveBeenCalledWith({ err: error }, expect.any(String))

    clock.tick(1)
    expect(run).toHaveBeenCalledTimes(120)
    expect(lines).toHaveLength(1)
    expect(clockLogger.error).toHaveBeenCalledTimes(1)
  })
})
