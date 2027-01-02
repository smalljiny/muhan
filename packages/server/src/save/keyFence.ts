/**
 * 저장 키 fence 집합 — SaveEngine.openFence가 쓰는 상태와 대기자 관리(bank-write-behind-coordination
 * 스펙 §3.2).
 *
 * fence가 열린 키는 주기 flush의 checkout이 건너뛰어 registry에 보류되고, `saveNow`·`shutdown`은
 * 해제를 기다린다(`shutdown`은 상한까지만). 이 클래스는 "어느 키가 열려 있는가"와 해제 대기자만
 * 다룬다 — floor 기록·큐 evict 같은 저장 계층 연동과 기다리는 상한은 SaveEngine이 맡는다.
 *
 * 키는 내부적으로 `dirtyKey(collection, id)` 문자열로 보관한다. `DirtyTracker.checkout(isFenced)`의
 * 술어가 같은 형식을 받으므로 `isFenced`는 그 문자열을 그대로 받는다.
 */

import { dirtyKey } from './dirtyTracker.js'

/** fence 대상 키 — `whenUnfenced(collection, id)`와 같은 두 성분. */
export type FenceKey = { readonly collection: string; readonly id: string }

/** 열린 fence의 해제 핸들. `release()`는 동기·멱등이다. */
export interface FenceHandle {
  release(): void
}

/** 이미 fence가 열린 키를 다시 열려 할 때 던진다. */
export class FenceAlreadyOpenError extends Error {
  constructor(key: FenceKey) {
    super(`이미 fence가 열린 키입니다: ${dirtyKey(key.collection, key.id)}`)
    this.name = 'FenceAlreadyOpenError'
  }
}

/** shutdown이 시작된 뒤 fence를 열려 할 때 던진다. */
export class SaveEngineShuttingDownError extends Error {
  constructor() {
    super('SaveEngine이 종료 중이라 fence를 열 수 없습니다')
    this.name = 'SaveEngineShuttingDownError'
  }
}

export class KeyFence {
  /** 열린 fence 키 — `dirtyKey` 형식 문자열에서 원래 두 성분으로. */
  private readonly fenced = new Map<string, FenceKey>()
  /** 키별 `whenUnfenced` 대기자. */
  private readonly keyWaiters = new Map<string, Array<() => void>>()
  /** 모든 fence가 해제되길 기다리는 대기자(shutdown). */
  private allWaiters: Array<() => void> = []

  /** 열린 fence 키 수. */
  get openCount(): number {
    return this.fenced.size
  }

  /** 지금 열린 fence 키의 복사본(연 순서). */
  get openKeys(): readonly FenceKey[] {
    return [...this.fenced.values()]
  }

  /** `dirtyKey` 형식 키에 fence가 열려 있는지. checkout 술어로 그대로 넘긴다. */
  isFenced(key: string): boolean {
    return this.fenced.has(key)
  }

  /**
   * 등록 전 검증 — 같은 호출 안 중복 키면 `Error`, 이미 열린 키가 있으면 `FenceAlreadyOpenError`.
   * 상태를 바꾸지 않으므로, 여기서 throw하면 어떤 키도 등록되지 않는다.
   */
  assertOpenable(keys: readonly FenceKey[]): void {
    const seen = new Set<string>()
    for (const key of keys) {
      const k = dirtyKey(key.collection, key.id)
      if (seen.has(k)) throw new Error(`openFence 키가 중복됐습니다: ${k}`)
      seen.add(k)
    }
    for (const key of keys) {
      if (this.fenced.has(dirtyKey(key.collection, key.id))) throw new FenceAlreadyOpenError(key)
    }
  }

  /**
   * 키 전부를 fence 집합에 넣고 해제 핸들을 돌려준다. 호출자는 먼저 `assertOpenable`로 검증한다.
   * 핸들의 `release()`는 첫 호출만 효과가 있다 — 해제 뒤 같은 키에 새 fence가 열려도 옛 핸들이
   * 그것을 풀지 않는다.
   */
  register(keys: readonly FenceKey[]): FenceHandle {
    for (const key of keys) this.fenced.set(dirtyKey(key.collection, key.id), key)
    let released = false
    return {
      release: () => {
        if (released) return
        released = true
        this.release(keys)
      },
    }
  }

  /** 키들을 fence 집합에서 빼고 대기자를 깨운다(동기·멱등). 핸들의 `release()`만 부른다. */
  private release(keys: readonly FenceKey[]): void {
    for (const key of keys) {
      const k = dirtyKey(key.collection, key.id)
      this.fenced.delete(k)
      const waiters = this.keyWaiters.get(k)
      this.keyWaiters.delete(k)
      waiters?.forEach((wake) => wake())
    }
    if (this.fenced.size === 0) {
      const waiters = this.allWaiters
      this.allWaiters = []
      waiters.forEach((wake) => wake())
    }
  }

  /**
   * 키의 fence가 해제될 때 resolve한다. 열려 있지 않으면 즉시 resolve한다. 깨어난 뒤 같은 키에 새
   * fence가 이미 열렸으면 그것도 기다린다 — resolve 시점에 그 키는 열려 있지 않다.
   */
  async whenUnfenced(key: FenceKey): Promise<void> {
    const k = dirtyKey(key.collection, key.id)
    while (this.fenced.has(k)) {
      await new Promise<void>((resolve) => {
        const waiters = this.keyWaiters.get(k) ?? []
        waiters.push(resolve)
        this.keyWaiters.set(k, waiters)
      })
    }
  }

  /** 열린 fence가 모두 해제될 때 resolve한다. 없으면 즉시 resolve한다. */
  whenAllReleased(): Promise<void> {
    if (this.fenced.size === 0) return Promise.resolve()
    return new Promise<void>((resolve) => {
      this.allWaiters.push(resolve)
    })
  }
}
