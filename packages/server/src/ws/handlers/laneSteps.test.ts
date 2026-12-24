import type { ServerEvent } from 'shared'
import { describe, expect, it, vi } from 'vitest'
import {
  BANK_LANE_MAX_QUEUED,
  createBankLane,
  type BankLane,
  type BankLaneTask,
} from '../../bank/bankLane.js'
import { ruleRejected } from './itemUseCommon.js'
import { submitOrReject } from './laneSteps.js'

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
