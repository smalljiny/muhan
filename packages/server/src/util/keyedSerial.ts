// 키별 차례 (스펙 inbox-cap-exact §3.1).
// 같은 키의 작업은 부른 순서대로 하나씩 돌고, 다른 키의 작업은 서로 기다리지 않는다.
// 은행 레인과 달리 작업의 결과를 돌려주고 대기 수를 제한하지 않는다.

export interface KeyedSerial {
  /**
   * 같은 키의 작업을 부른 순서대로 하나씩 돌리고, 그 작업의 결과를 그대로 돌려준다.
   * 진행 중인 작업이 없으면 이 호출 안에서 바로 시작한다. 실패는 그 작업을 부른 쪽만 받는다.
   * 작업 안에서 같은 키의 run을 기다리면 서로 기다려 끝나지 않는다.
   */
  run<T>(key: string, task: () => Promise<T>): Promise<T>
  /** 작업이 남은 키의 수. 마지막 작업의 결과를 받은 쪽이 이어 갈 때는 이미 빠져 있다 */
  size(): number
}

export function createKeyedSerial(): KeyedSerial {
  // 키마다 마지막으로 줄 선 작업의 끝. 성패와 무관하게 resolve만 하므로 실패가 번지지 않는다.
  const tails = new Map<string, Promise<void>>()

  return {
    async run(key, task) {
      const previous = tails.get(key)
      let finish!: () => void
      const tail = new Promise<void>((resolve) => {
        finish = resolve
      })
      tails.set(key, tail)

      if (previous !== undefined) await previous
      try {
        return await task()
      } finally {
        // 뒤에 줄 선 작업이 없을 때만 지운다
        if (tails.get(key) === tail) tails.delete(key)
        finish()
      }
    },
    size() {
      return tails.size
    },
  }
}
