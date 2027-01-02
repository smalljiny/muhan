/** 포기 시한이 지난 뒤 답하지 않는 쓰기 — 상한, 버린 뒤의 정리, 늦게 끝난 시도. */
import { inspect } from 'node:util'
import { MongoNetworkError } from 'mongodb'
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { DocumentNotFoundError } from '../repo/types.js'
import {
  COLLECTION,
  SNAPSHOT_MARK,
  flush,
  makeHarness,
  track,
  type Harness,
} from './asyncWriteQueueHarness.testutil.js'
import { ManualTimers } from './manualTimers.testutil.js'
import { UNANSWERED, WriteLimit } from './writeLimit.js'

/** 상한이 없는 코드에서 끝나지 않을 수 있는 시험의 시간 상한(ms). */
const TEST_LIMIT_MS = 5_000

/** 포기 시한(ms) — 첫 쉬기(1초)보다 짧아 쉬는 중에 지난다. */
const DEADLINE_MS = 500

/** 시한이 지난 뒤 쓰기 하나를 기다리는 상한(ms). */
const WRITE_LIMIT_MS = 10_000

const HOUR_MS = 3_600_000
const IDS = ['a', 'b', 'c', 'd', 'e']

const unreachable = (): Error => new MongoNetworkError('연결 끊김')
const transient = (): Error => new Error('일시 실패')
const permanent = (): Error => new DocumentNotFoundError(COLLECTION, 'a')
const logOf = (id: string): Record<string, unknown> => ({ collection: COLLECTION, id })

/** ids를 넣고, 답하지 않는 a의 시도 중에 시한을 넘긴다. */
async function passWhileUnanswered(
  h: Harness,
  ids: string[] = ['a'],
): Promise<{ release: () => void; accepted: Promise<void[]> }> {
  const release = h.hold()
  const accepted = Promise.all(ids.map((id) => h.put(id).accepted))
  await flush()
  h.queue.startGiveUpDeadline(DEADLINE_MS)
  await h.rest(DEADLINE_MS)
  return { release, accepted }
}

/** 상한의 1ms 앞까지는 drain이 끝나지 않고, 1ms 뒤에 끝난다. spent는 상한에서 이미 쓴 시간이다. */
async function expectDrainAtLimit(h: Harness, spent = 0): Promise<void> {
  const drained = track(h.queue.drain())
  const settledBefore = [...h.settled]
  await h.rest(WRITE_LIMIT_MS - spent - 1)
  expect(drained.done).toBe(false)
  expect(h.settled).toEqual(settledBefore)
  await h.rest(1)
  expect(drained.done).toBe(true)
}

describe('AsyncWriteQueue — 시한 뒤 답하지 않는 쓰기', { timeout: TEST_LIMIT_MS }, () => {
  describe('상한을 재기 시작하는 때', () => {
    it('쓰고 있던 엔트리는 시한이 지난 때부터 재고, 그 전에 쓴 시간은 세지 않는다', async () => {
      const h = makeHarness()
      h.hold()
      void h.put('a')
      await flush()
      await h.rest(WRITE_LIMIT_MS - 1)
      h.queue.startGiveUpDeadline(DEADLINE_MS)
      await h.rest(DEADLINE_MS)

      await expectDrainAtLimit(h)
      expect(h.attempts).toEqual(['a1'])
      expect(h.settled).toEqual(['a1:discarded'])
    })

    it('시한이 지난 뒤 꺼낸 엔트리는 꺼낸 때부터 잰다', async () => {
      const h = makeHarness()
      const { release } = await passWhileUnanswered(h, ['a', 'b'])
      await h.rest(4_000)
      release()
      h.hold()
      await flush()
      expect(h.attempts).toEqual(['a1', 'b1'])
      expect(h.timers.activeDelays).toEqual([WRITE_LIMIT_MS])

      await expectDrainAtLimit(h)
      expect(h.settled).toEqual(['a1:acked', 'b1:discarded'])
    })

    it('쉬는 중 시한이 지나 깨어난 시도도 꺼낸 때부터 잰다', async () => {
      const h = makeHarness()
      h.fail('a', [unreachable()])
      void h.put('a')
      await flush()
      h.hold()
      h.queue.startGiveUpDeadline(DEADLINE_MS)
      await h.rest(DEADLINE_MS)
      expect(h.attempts).toEqual(['a1', 'a1'])

      await expectDrainAtLimit(h)
      expect(h.settled).toEqual(['a1:discarded'])
    })

    it('시한이 지나기 전에는 쓰기가 아무리 길어도 상한이 없다', async () => {
      const h = makeHarness()
      const release = h.hold()
      void h.put('a')
      await flush()
      await h.rest(HOUR_MS)
      expect(h.timers.activeDelays).toEqual([])

      h.queue.startGiveUpDeadline(HOUR_MS)
      await h.rest(HOUR_MS - 1)
      expect(h.timers.activeDelays).toEqual([HOUR_MS])
      release()
      await h.queue.drain()
      expect(h.settled).toEqual(['a1:acked'])
      expect(h.timers.activeDelays).toEqual([])
    })
  })

  describe('재시도', () => {
    it('재시도와 쉬기를 합쳐 10초에 버린다', async () => {
      const h = makeHarness({ timedSleep: true })
      h.fail('a', [transient()])
      const { release } = await passWhileUnanswered(h)
      await h.rest(4_000)
      release()
      h.hold()
      await flush()
      await h.rest(50)
      expect(h.attempts).toEqual(['a1', 'a1'])

      await expectDrainAtLimit(h, 4_050)
      expect(h.settled).toEqual(['a1:discarded'])
    })

    it('쉬는 중에 상한이 지나면 다시 시도하지 않는다', async () => {
      const h = makeHarness({ timedSleep: true })
      h.fail('a', [transient()])
      const { release } = await passWhileUnanswered(h)
      await h.rest(WRITE_LIMIT_MS - 10)
      release()
      await flush()
      expect(h.timers.activeDelays).toEqual([WRITE_LIMIT_MS, 50])

      await expectDrainAtLimit(h, WRITE_LIMIT_MS - 10)
      await h.rest()
      expect(h.attempts).toEqual(['a1'])
      expect(h.settled).toEqual(['a1:discarded'])
      expect(h.timers.activeDelays).toEqual([])
    })
  })

  describe('10초 안에 끝난 쓰기', () => {
    it('여러 쓰기가 저마다 9,999ms에 끝나면 모두 저장한다', async () => {
      const h = makeHarness()
      let { release } = await passWhileUnanswered(h, IDS)
      for (const id of IDS) {
        expect(h.attempts.at(-1)).toBe(`${id}1`)
        await h.rest(WRITE_LIMIT_MS - 1)
        release()
        release = h.hold()
        await flush()
      }
      await h.queue.drain()

      expect(h.settled).toEqual(IDS.map((id) => `${id}1:acked`))
      expect(h.logger.error).not.toHaveBeenCalled()
      expect(h.timers.activeDelays).toEqual([])
    })

    it.each<[string, () => Error, string[], string[]]>([
      ['폐기되면 남은 것을 이어서 쓴다', permanent, ['a1:discarded', 'b1:acked'], []],
      ['닿지 못하면 모두 버린다', unreachable, ['a1:discarded', 'b1:discarded'], ['a', 'b']],
    ])('%s', async (_name, makeError, settled, givenUp) => {
      const h = makeHarness()
      h.fail('a', [makeError()])
      const { release } = await passWhileUnanswered(h, ['a', 'b'])
      await h.rest(WRITE_LIMIT_MS - 1)
      release()
      await h.queue.drain()

      expect(h.settled).toEqual(settled)
      expect(h.giveUpLogs()).toEqual(givenUp.map(logOf))
      expect(h.unansweredLogs()).toEqual([])
      expect(h.timers.activeDelays).toEqual([])
    })
  })

  describe('상한을 넘긴 뒤', () => {
    it('capacity 1에서 대기자까지 저마다 한 번 discarded로 끝나고 enqueue와 drain이 끝난다', async () => {
      const h = makeHarness({ capacity: 1 })
      const { accepted } = await passWhileUnanswered(h, IDS)
      const allAccepted = track(accepted)
      await expectDrainAtLimit(h)

      expect(allAccepted.done).toBe(true)
      expect(h.attempts).toEqual(['a1'])
      expect(h.settled).toEqual(IDS.map((id) => `${id}1:discarded`))
      expect(h.queue.pendingSize).toBe(0)
      expect(h.queue.waiterCount).toBe(0)
      expect(h.queue.awaitingAcceptanceCount).toBe(0)
      for (const id of IDS) expect(h.queue.hasActivity(COLLECTION, id)).toBe(false)
    })

    it('넘긴 엔트리는 다른 문구로 한 줄만 남기고 collection과 id만 담는다', async () => {
      const h = makeHarness()
      await passWhileUnanswered(h, ['a', 'b'])
      await h.rest(WRITE_LIMIT_MS)

      expect(h.unansweredLogs()).toEqual([logOf('a')])
      expect(h.giveUpLogs()).toEqual([logOf('b')])
      expect(h.logger.error).toHaveBeenCalledTimes(2)
      expect(inspect(h.logger.error.mock.calls, { depth: null })).not.toContain(SNAPSHOT_MARK)
    })

    it('시도 중 들어온 같은 키의 새 엔트리는 따로 로그와 통지를 남긴다', async () => {
      const h = makeHarness()
      await passWhileUnanswered(h)
      void h.put('a', 2)
      await expectDrainAtLimit(h)

      expect(h.settled).toEqual(['a1:discarded', 'a2:discarded'])
      expect(h.unansweredLogs()).toEqual([logOf('a')])
      expect(h.giveUpLogs()).toEqual([logOf('a')])
      expect(h.queue.hasActivity(COLLECTION, 'a')).toBe(false)
    })

    it.each([
      ['evict됐어도', true, false],
      ['floor 이하가 됐어도', false, true],
      ['둘 다여도', true, true],
    ])('%s discarded로 끝나고 기다리던 evict가 풀린다', async (_name, evicts, floors) => {
      const h = makeHarness()
      await passWhileUnanswered(h)
      // 첫 엔트리 a의 순번은 1이다.
      if (floors) h.queue.setFloor(COLLECTION, 'a', 1)
      const evicted = track(evicts ? h.queue.evict(COLLECTION, 'a') : Promise.resolve())
      await h.rest(WRITE_LIMIT_MS - 1)
      expect(evicted.done).toBe(!evicts)
      await h.rest(1)

      expect(evicted.done).toBe(true)
      expect(h.settled).toEqual(['a1:discarded'])
      expect(h.unansweredLogs()).toEqual([logOf('a')])
    })

    it.each([
      ['logger가', { loggerThrows: true }],
      ['통지 처리기가', { settledThrows: true }],
      ['둘 다', { loggerThrows: true, settledThrows: true }],
    ])('%s 던져도 모두 통지하고 drain이 끝난다', async (_name, options) => {
      const h = makeHarness({ capacity: 1, ...options })
      await passWhileUnanswered(h, IDS)
      await expectDrainAtLimit(h)

      expect(h.settled).toEqual(IDS.map((id) => `${id}1:discarded`))
      for (const id of IDS) expect(h.queue.hasActivity(COLLECTION, id)).toBe(false)
    })
  })

  describe('늦게 끝난 시도', () => {
    const LATE_RESULTS: [string, Error[]][] = [
      ['성공', []],
      ['연결 오류', [unreachable()]],
      ['영구 오류', [permanent()]],
      ['일시 오류', [transient()]],
    ]
    const rejections: unknown[] = []
    const onRejection = (reason: unknown): void => {
      rejections.push(reason)
    }

    beforeEach(() => {
      rejections.length = 0
      process.on('unhandledRejection', onRejection)
    })

    afterEach(() => {
      process.off('unhandledRejection', onRejection)
    })

    it.each(LATE_RESULTS)(
      '통지, 로그, 시도, 타이머가 늘지 않는다 — %s',
      async (_name, lateErrors) => {
        const h = makeHarness()
        // DB에 닿지 못하던 중이어야 늦은 성공이 "다시 닿았다"로 남는지 보인다.
        h.fail('a', [unreachable(), ...lateErrors])
        void h.put('a')
        await flush()
        const release = h.hold()
        h.queue.startGiveUpDeadline(DEADLINE_MS)
        await h.rest(DEADLINE_MS)
        await expectDrainAtLimit(h)
        const errorCount = h.logger.error.mock.calls.length

        release()
        await flush()
        await h.rest()
        expect(h.attempts).toEqual(['a1', 'a1'])
        expect(h.settled).toEqual(['a1:discarded'])
        expect(h.logger.error).toHaveBeenCalledTimes(errorCount)
        expect(h.logger.info).not.toHaveBeenCalled()
        expect(h.timers.activeDelays).toEqual([])
        expect(rejections).toEqual([])
      },
    )

    it('옛 시도가 끝나도 진행 중인 새 쓰기에 시한과 상한이 걸린다', async () => {
      const h = makeHarness()
      const { release } = await passWhileUnanswered(h)
      await expectDrainAtLimit(h)
      h.hold()
      void h.put('a', 2)
      await flush()
      release()
      await flush()

      h.queue.startGiveUpDeadline(DEADLINE_MS)
      await h.rest(DEADLINE_MS)
      await expectDrainAtLimit(h)
      expect(h.settled).toEqual(['a1:discarded', 'a2:discarded'])
    })

    it('나중에 거부해도 처리되지 않은 거부가 남지 않는다', async () => {
      const timers = new ManualTimers()
      const limit = new WriteLimit(timers.startTimer)
      let fail!: (error: Error) => void
      const result = limit.run(
        () =>
          new Promise<never>((_resolve, reject) => {
            fail = reject
          }),
      )
      limit.start()
      timers.advance(WRITE_LIMIT_MS)
      expect(await result).toBe(UNANSWERED)

      fail(new Error('늦은 거부'))
      await flush()
      expect(rejections).toEqual([])
    })

    it.each(LATE_RESULTS)(
      'drain 뒤에 진행 중인 새 쓰기에 닿지 않는다 — %s',
      async (_name, lateErrors) => {
        const h = makeHarness()
        h.fail('a', lateErrors)
        const { release } = await passWhileUnanswered(h)
        await expectDrainAtLimit(h)

        const releaseNew = h.hold()
        void h.put('a', 2)
        await flush()
        const evicted = track(h.queue.evict(COLLECTION, 'a'))
        const drained = track(h.queue.drain())
        release()
        await flush()
        expect(evicted.done).toBe(false)
        expect(drained.done).toBe(false)
        expect(h.attempts).toEqual(['a1', 'a2'])
        expect(h.settled).toEqual(['a1:discarded'])

        releaseNew()
        await flush()
        expect(evicted.done).toBe(true)
        expect(drained.done).toBe(true)
        expect(h.settled).toEqual(['a1:discarded', 'a2:acked'])
      },
    )
  })

  it.each<[string, Error[], number, string]>([
    ['성공', [], 1, 'a1:acked'],
    ['폐기', [permanent()], 1, 'a1:discarded'],
    ['상한 초과', [], WRITE_LIMIT_MS, 'a1:discarded'],
  ])(
    'drain이 끝나면 타이머와 활동이 없고 그 뒤의 쓰기에는 상한이 없다 — %s',
    async (_name, errors, elapsed, outcome) => {
      const h = makeHarness()
      h.fail('a', errors)
      const { release } = await passWhileUnanswered(h)
      await h.rest(elapsed)
      if (elapsed < WRITE_LIMIT_MS) release()
      await h.queue.drain()
      expect(h.settled).toEqual([outcome])
      expect(h.timers.activeDelays).toEqual([])
      expect(h.queue.hasActivity(COLLECTION, 'a')).toBe(false)

      const releaseNext = h.hold()
      // 순번이 더 낮아도 저장된다 — 앞 엔트리의 seq 기록이 남지 않았다.
      void h.putWithSeq('a', 9, 0)
      await flush()
      await h.rest(HOUR_MS)
      expect(h.timers.activeDelays).toEqual([])
      releaseNext()
      await h.queue.drain()
      expect(h.settled).toEqual([outcome, 'a9:acked'])
    },
  )
})
