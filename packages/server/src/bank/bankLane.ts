// 캐릭터별 은행 직렬 레인 (스펙 §3.3, D4·D5).
// 같은 캐릭터의 은행 작업은 도착 순서대로 하나씩 돌고, 진행 1개 + 대기 최대
// BANK_LANE_MAX_QUEUED개를 둔다. 다른 캐릭터의 레인은 서로 독립이다.

/** 진행 중 작업 외에 한 캐릭터가 기다리게 할 수 있는 작업 수 */
export const BANK_LANE_MAX_QUEUED = 4

export type BankLaneTask = () => Promise<void> | void

/** 대기열이 찬 캐릭터에 작업을 더 넣으려 할 때 submit이 동기로 던진다 */
export class BankLaneFullError extends Error {
  constructor(readonly characterId: string) {
    super(`bank lane is full for character ${characterId}`)
    this.name = 'BankLaneFullError'
  }
}

export interface BankLane {
  /** 진행 중 작업이 없으면 즉시 시작하고, 있으면 뒤에 붙인다. 넘치면 BankLaneFullError */
  submit(characterId: string, task: BankLaneTask): void
  /** 그 캐릭터에 진행 중 작업이 없으면 true */
  isIdle(characterId: string): boolean
  /** 모든 캐릭터의 작업이 끝나 레인이 비면 끝난다. 기다리는 동안 들어온 작업도 기다리고, 거부하지 않는다 */
  whenIdle(): Promise<void>
  /** 작업이 있는 캐릭터 수. 대기 작업은 세지 않는다 */
  activeCount(): number
}

export interface BankLaneOptions {
  /** 작업의 동기 throw·reject마다 1회 불린다. 레인은 멈추지 않는다 */
  onTaskError: (err: unknown, characterId: string) => void
}

interface LaneEntry {
  queue: BankLaneTask[]
}

export function createBankLane(options: BankLaneOptions): BankLane {
  const { onTaskError } = options
  // 항목이 있으면 진행 중 작업이 있다는 뜻이다. 대기열까지 비면 항목을 지운다.
  // isIdle(id)는 항목 유무와 같으므로 정리 여부는 isIdle로 관찰한다.
  const lanes = new Map<string, LaneEntry>()
  // whenIdle로 기다리는 쪽. 마지막 항목이 지워질 때 모두 깨운다.
  let idleWaiters: ReadonlyArray<() => void> = []

  function run(characterId: string, entry: LaneEntry, task: BankLaneTask): void {
    let settled: Promise<void> | void
    try {
      settled = task()
    } catch (err) {
      reportError(err, characterId)
      next(characterId, entry)
      return
    }
    Promise.resolve(settled).then(
      () => next(characterId, entry),
      (err: unknown) => {
        reportError(err, characterId)
        next(characterId, entry)
      },
    )
  }

  function reportError(err: unknown, characterId: string): void {
    try {
      onTaskError(err, characterId)
    } catch {
      // 오류 보고 콜백의 실패가 레인을 멈추게 하지 않는다
    }
  }

  function next(characterId: string, entry: LaneEntry): void {
    const task = entry.queue.shift()
    if (task === undefined) {
      lanes.delete(characterId)
      if (lanes.size === 0) wakeIdleWaiters()
      return
    }
    run(characterId, entry, task)
  }

  function wakeIdleWaiters(): void {
    const waiters = idleWaiters
    idleWaiters = []
    for (const wake of waiters) wake()
  }

  return {
    submit(characterId, task) {
      const existing = lanes.get(characterId)
      if (existing === undefined) {
        const entry: LaneEntry = { queue: [] }
        lanes.set(characterId, entry)
        run(characterId, entry, task)
        return
      }
      if (existing.queue.length >= BANK_LANE_MAX_QUEUED) {
        throw new BankLaneFullError(characterId)
      }
      existing.queue.push(task)
    },
    isIdle(characterId) {
      return !lanes.has(characterId)
    },
    whenIdle() {
      if (lanes.size === 0) return Promise.resolve()
      return new Promise((resolve) => {
        idleWaiters = [...idleWaiters, resolve]
      })
    },
    activeCount() {
      return lanes.size
    },
  }
}
