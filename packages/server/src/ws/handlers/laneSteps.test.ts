import type { ServerEvent } from 'shared'
import { describe, expect, it, vi } from 'vitest'
import {
  BANK_LANE_MAX_QUEUED,
  createBankLane,
  type BankLane,
  type BankLaneTask,
} from '../../bank/bankLane.js'
import { makeErrorEvent } from '../serverEvent.js'
import { ruleRejected } from './itemUseCommon.js'
import { settleToSelf, submitOrReject } from './laneSteps.js'

const CHAR_ID = 'char-1'
const BUSY: ServerEvent = ruleRejected('바쁩니다.', 'cmd-1')

function makeLane(): BankLane {
  return createBankLane({ onTaskError: vi.fn() })
}

/** 진행 1개와 대기열을 채운다. 돌려준 함수를 부르면 진행 중 작업이 끝난다. */
function fillLane(lane: BankLane, laneKey: string, queued: number): () => void {
  let release = (): void => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  lane.submit(laneKey, () => gate)
  for (let i = 0; i < queued; i += 1) lane.submit(laneKey, () => undefined)
  return release
}

describe('submitOrReject', () => {
  it('빈 레인이면 작업이 돌고 undefined를 돌려주며 busy를 부르지 않는다', async () => {
    const lane = makeLane()
    const task = vi.fn<BankLaneTask>()
    const busy = vi.fn(() => BUSY)

    expect(submitOrReject(lane, CHAR_ID, task, busy)).toBeUndefined()

    await lane.whenIdle()
    expect(task).toHaveBeenCalledTimes(1)
    expect(busy).not.toHaveBeenCalled()
  })

  it('대기열에 한 자리가 남았으면 넣고, 차례가 오면 작업이 돈다', async () => {
    const lane = makeLane()
    const release = fillLane(lane, CHAR_ID, BANK_LANE_MAX_QUEUED - 1)
    const task = vi.fn<BankLaneTask>()
    const busy = vi.fn(() => BUSY)

    expect(submitOrReject(lane, CHAR_ID, task, busy)).toBeUndefined()
    expect(task).not.toHaveBeenCalled()

    release()
    await lane.whenIdle()
    expect(task).toHaveBeenCalledTimes(1)
    expect(busy).not.toHaveBeenCalled()
  })

  it('가득 찼으면 busy를 한 번 불러 그 이벤트를 돌려주고 작업은 돌지 않는다', async () => {
    const lane = makeLane()
    const release = fillLane(lane, CHAR_ID, BANK_LANE_MAX_QUEUED)
    const task = vi.fn<BankLaneTask>()
    const busy = vi.fn(() => BUSY)

    expect(submitOrReject(lane, CHAR_ID, task, busy)).toBe(BUSY)
    expect(busy).toHaveBeenCalledTimes(1)

    release()
    await lane.whenIdle()
    expect(task).not.toHaveBeenCalled()
  })

  it('submit이 던진 다른 오류는 같은 객체로 던지고 busy를 부르지 않는다', () => {
    const failure = new Error('조립 오류')
    const lane: Pick<BankLane, 'submit'> = {
      submit: () => {
        throw failure
      },
    }
    const busy = vi.fn(() => BUSY)
    let thrown: unknown

    try {
      submitOrReject(lane, CHAR_ID, () => undefined, busy)
    } catch (err) {
      thrown = err
    }

    expect(thrown).toBe(failure)
    expect(busy).not.toHaveBeenCalled()
  })

  it('캐릭터 id가 아닌 키도 그대로 레인 키로 쓴다', async () => {
    const lane = makeLane()
    const houseKey = String(12)
    const release = fillLane(lane, houseKey, BANK_LANE_MAX_QUEUED)
    const task = vi.fn<BankLaneTask>()
    const otherTask = vi.fn<BankLaneTask>()

    expect(submitOrReject(lane, houseKey, task, () => BUSY)).toBe(BUSY)
    expect(submitOrReject(lane, String(13), otherTask, () => BUSY)).toBeUndefined()
    expect(lane.isIdle(houseKey)).toBe(false)
    expect(otherTask).toHaveBeenCalledTimes(1)

    release()
    await lane.whenIdle()
    expect(task).not.toHaveBeenCalled()
  })
})

describe('settleToSelf', () => {
  const RESULT: ServerEvent = ruleRejected('결과', 'cmd-1')
  const FAILURE: ServerEvent = makeErrorEvent('internal', '처리할 수 없습니다', 'cmd-1')
  const FAILURE_LOG = '저장소 단계가 오류로 끝났다'

  function setup() {
    const deps = {
      logger: { error: vi.fn<(fields: Record<string, unknown>, msg: string) => void>() },
      sendToCharacter: vi.fn<(characterId: string, event: ServerEvent) => void>(),
    }
    const failureEvent = vi.fn(() => FAILURE)
    const turn = {
      characterId: CHAR_ID,
      type: 'memo:write' as const,
      failureLog: FAILURE_LOG,
      failureEvent,
    }
    return { deps, turn, failureEvent }
  }

  it('run의 이벤트를 본인에게 한 번 보내고 로그는 없다', async () => {
    const { deps, turn, failureEvent } = setup()

    await settleToSelf(deps, turn, () => Promise.resolve(RESULT))

    expect(deps.sendToCharacter.mock.calls).toEqual([[CHAR_ID, RESULT]])
    expect(deps.logger.error).not.toHaveBeenCalled()
    expect(failureEvent).not.toHaveBeenCalled()
  })

  it('run이 undefined를 주면 보내지도 기록하지도 않는다', async () => {
    const { deps, turn } = setup()

    await settleToSelf(deps, turn, () => Promise.resolve(undefined))

    expect(deps.sendToCharacter).not.toHaveBeenCalled()
    expect(deps.logger.error).not.toHaveBeenCalled()
  })

  const cause = new Error('저장소 오류')
  const failingRuns: readonly [string, () => Promise<ServerEvent | undefined>][] = [
    [
      '동기로 던지면',
      () => {
        throw cause
      },
    ],
    ['거부하면', () => Promise.reject(cause)],
  ]

  it.each(failingRuns)(
    'run이 %s err·characterId·type만 한 번 기록하고 오류 이벤트를 한 번 보낸다',
    async (_name, run) => {
      const { deps, turn } = setup()

      await settleToSelf(deps, turn, run)

      expect(deps.logger.error).toHaveBeenCalledTimes(1)
      const [fields, message] = deps.logger.error.mock.calls[0] ?? []
      expect(message).toBe(FAILURE_LOG)
      expect(fields).toStrictEqual({ err: cause, characterId: CHAR_ID, type: 'memo:write' })
      expect(fields?.['err']).toBe(cause)
      expect(deps.sendToCharacter.mock.calls).toEqual([[CHAR_ID, FAILURE]])
    },
  )

  it('로거가 던져도 오류 이벤트가 나간다', async () => {
    const { deps, turn } = setup()
    deps.logger.error.mockImplementation(() => {
      throw new Error('로거 오류')
    })

    await settleToSelf(deps, turn, () => Promise.reject(cause))

    expect(deps.logger.error).toHaveBeenCalledTimes(1)
    expect(deps.sendToCharacter.mock.calls).toEqual([[CHAR_ID, FAILURE]])
  })

  it('결과 보내기가 던지면 같은 오류로 거부하고, 기록하거나 다시 보내지 않는다', async () => {
    const { deps, turn } = setup()
    const sendFailure = new Error('송신 오류')
    deps.sendToCharacter.mockImplementation(() => {
      throw sendFailure
    })

    await expect(settleToSelf(deps, turn, () => Promise.resolve(RESULT))).rejects.toBe(sendFailure)

    expect(deps.logger.error).not.toHaveBeenCalled()
    expect(deps.sendToCharacter.mock.calls).toEqual([[CHAR_ID, RESULT]])
  })

  it('오류 이벤트 보내기가 던지면 같은 오류로 거부하고, 송신 오류는 기록하거나 다시 보내지 않는다', async () => {
    const { deps, turn } = setup()
    const sendFailure = new Error('송신 오류')
    deps.sendToCharacter.mockImplementation(() => {
      throw sendFailure
    })

    await expect(settleToSelf(deps, turn, () => Promise.reject(cause))).rejects.toBe(sendFailure)

    // 남은 한 건은 저장소 오류의 기록이다.
    expect(deps.logger.error.mock.calls.map(([fields]) => fields['err'])).toEqual([cause])
    expect(deps.sendToCharacter.mock.calls).toEqual([[CHAR_ID, FAILURE]])
  })
})
