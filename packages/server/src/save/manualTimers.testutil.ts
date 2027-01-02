/**
 * 손으로 돌리는 시계와 타이머 — AsyncWriteQueue의 `now`·`startTimer` 대역.
 *
 * 실제로 기다리지 않는다. `advance`가 시각을 옮기면서 그 사이 때가 된 타이머를 시각 순서로 부른다.
 * 콜백이 깨운 Promise의 뒤처리는 마이크로태스크로 이어지므로, 그 안에서 새로 거는 타이머까지 보려면
 * 부른 쪽이 `advance` 뒤에 이벤트 루프를 한 번 돌린다.
 */
export class ManualTimers {
  private readonly timers = new Map<number, { ms: number; dueAt: number; onFire: () => void }>()
  private nextId = 1
  private currentTime = 0

  /** 현재 시각(ms). 0에서 시작한다. */
  readonly now = (): number => this.currentTime

  /** 타이머를 걸고 지우는 함수를 돌려준다. */
  readonly startTimer = (ms: number, onFire: () => void): (() => void) => {
    const id = this.nextId
    this.nextId += 1
    this.timers.set(id, { ms, dueAt: this.currentTime + ms, onFire })
    return () => {
      this.timers.delete(id)
    }
  }

  /** 시각을 ms만큼 옮기고, 그때까지 때가 된 타이머를 시각 순서로 부른다. */
  advance(ms: number): void {
    const target = this.currentTime + ms
    for (;;) {
      const [due] = [...this.timers.entries()]
        .filter(([, timer]) => timer.dueAt <= target)
        .sort(([, a], [, b]) => a.dueAt - b.dueAt)
      if (due === undefined) break
      const [id, timer] = due
      this.timers.delete(id)
      this.currentTime = timer.dueAt
      timer.onFire()
    }
    this.currentTime = target
  }

  /** 살아 있는 타이머마다 걸 때 받은 ms(건 순서). */
  get activeDelays(): number[] {
    return [...this.timers.values()].map((timer) => timer.ms)
  }
}
