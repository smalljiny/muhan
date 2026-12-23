import { expect, vi } from 'vitest'
import type { MongoTestDb } from './mongoTestDb.testutil.js'

/**
 * 읽기 제한 테스트의 도우미. 실제 mongod의 응답을 `failCommand`로 막고, 빌린 연결을 센다. 하네스는
 * `enableTestCommands`를 켜고 만든 것이어야 한다.
 *
 * 테스트 인프라이므로 coverage(vitest exclude)·dist(tsconfig.build exclude)에서 모두 제외한다.
 */

export type Outcome = {
  readonly value?: unknown
  readonly error?: unknown
  readonly elapsedMs: number
}

/** 결과나 오류를 걸린 시간과 함께 돌려준다. 거부를 바로 받아 두어 처리되지 않은 거부가 생기지 않는다. */
export async function measure(run: () => Promise<unknown>): Promise<Outcome> {
  const startedAt = performance.now()
  try {
    const value = await run()
    return { value, elapsedMs: performance.now() - startedAt }
  } catch (error) {
    return { error, elapsedMs: performance.now() - startedAt }
  }
}

/**
 * 부를 때마다 셈을 새로 시작하고 그 클라이언트의 연결 이벤트를 듣는다. `checkedOut`과 `peakCheckedOut`은
 * getter라 구조 분해하면 그때의 값으로 굳는다.
 */
export function createBlockedReplies({ client, db }: MongoTestDb) {
  let checkedOut = 0
  /** 동시에 빌린 연결의 최댓값. 이벤트로 적어 두므로 그 순간을 놓치지 않는다. */
  let peakCheckedOut = 0

  client.on('connectionCheckedOut', () => {
    checkedOut += 1
    peakCheckedOut = Math.max(peakCheckedOut, checkedOut)
  })
  client.on('connectionCheckedIn', () => (checkedOut -= 1))

  /** 그 명령들의 응답을 늦춘다. 횟수를 주지 않으면 끌 때까지 모두 늦춘다. */
  const blockReplies = (failCommands: readonly string[], blockTimeMS: number, times?: number) =>
    client.db('admin').command({
      configureFailPoint: 'failCommand',
      mode: times === undefined ? 'alwaysOn' : { times },
      data: { failCommands, blockConnection: true, blockTimeMS },
    })

  const unblockReplies = () =>
    client.db('admin').command({ configureFailPoint: 'failCommand', mode: 'off' })

  /**
   * 빌린 연결이 그 수가 되기를 기다린다. 막은 응답이 풀리기 전에 포기하도록, 막는 시간은 읽기 제한 + 800ms보다
   * 길어야 한다.
   */
  const waitForCheckedOut = (count: number) =>
    vi.waitFor(() => expect(checkedOut).toBe(count), { timeout: 800, interval: 5 })

  /**
   * 쉬는 연결을 그 수만큼 만들어 두고 최댓값을 다시 센다. 연결을 맺는 시간이 읽기 제한에 들지 않게 한다. 느린
   * 환경에서 앞의 ping이 끝난 연결을 뒤의 ping이 다시 쓰면 수가 모자라므로, 동시에 빌릴 때까지 되풀이한다.
   * 막기 설정은 하나뿐이라 여기서 덮어쓰므로 `blockReplies`보다 먼저 부른다.
   */
  const warmPool = async (count: number) => {
    await blockReplies(['ping'], 50)
    await vi.waitFor(
      async () => {
        peakCheckedOut = 0
        await Promise.all(Array.from({ length: count }, () => db.command({ ping: 1 })))
        expect(peakCheckedOut).toBe(count)
      },
      { timeout: 3_000, interval: 5 },
    )
    peakCheckedOut = 0
  }

  return {
    blockReplies,
    unblockReplies,
    waitForCheckedOut,
    warmPool,
    get checkedOut() {
      return checkedOut
    },
    get peakCheckedOut() {
      return peakCheckedOut
    },
  }
}
