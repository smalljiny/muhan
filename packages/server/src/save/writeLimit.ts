/**
 * 쓰기 하나의 시간 상한 — AsyncWriteQueue가 포기 시한이 지난 뒤에만 건다.
 *
 * 여기서 시도는 엔트리를 한 번 꺼내 재시도까지 마치는 것 전체다. 상한을 넘기면 시도에서 손을 놓고
 * 결과를 `UNANSWERED`로 정한다. 시도를 끊지는 못하므로 나중에 끝날 수 있다. 그때의 결과와 거부는
 * 여기서 버리고, 시도 쪽은 `WriteHandle.abandoned`를 보고 그만둔다.
 */

import type { StartTimer } from './dbOutage.js'

/** 시한이 지난 뒤 쓰기 하나를 기다리는 상한(ms). 재시도와 그 사이의 쉬기를 모두 더한 시간이다. */
const WRITE_LIMIT_MS = 10_000

/** 상한 안에 끝나지 않아 저장됐는지 알 수 없다는 결과. */
export const UNANSWERED = 'unanswered'

/** 시도마다 하나씩 받는 표시. 다음 시도와 나누지 않는다. */
export interface WriteHandle {
  /** 상한을 넘겨 손을 놓았는지. */
  readonly abandoned: boolean
}

export class WriteLimit {
  /** 지금 시도에 상한을 거는 함수 — 시도가 없거나 이미 걸었으면 null. */
  private startCurrent: (() => void) | null = null

  constructor(private readonly startTimer: StartTimer) {}

  /** 시도를 시작하고, 그 결과와 상한 중 먼저 온 것을 돌려준다. `start`를 부르기 전에는 상한이 없다. */
  run<T>(write: (handle: WriteHandle) => Promise<T>): Promise<T | typeof UNANSWERED> {
    return new Promise((resolve) => {
      const handle = { abandoned: false }
      let cancelTimer: (() => void) | null = null
      this.startCurrent = () => {
        this.startCurrent = null
        cancelTimer = this.startTimer(WRITE_LIMIT_MS, () => {
          handle.abandoned = true
          resolve(UNANSWERED)
        })
      }
      const written = write(handle)
      // 늦게 끝난 시도는 그 사이 시작된 다음 시도의 상태를 지우면 안 된다.
      const finish = (): void => {
        if (handle.abandoned) return
        this.startCurrent = null
        cancelTimer?.()
        resolve(written)
      }
      written.then(finish, finish)
    })
  }

  /** 지금 시도에 이 순간부터 상한을 건다. 시도가 없으면 아무것도 하지 않는다. */
  start(): void {
    this.startCurrent?.()
  }
}
