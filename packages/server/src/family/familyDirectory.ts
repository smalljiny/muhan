import type { Family } from '../repo/familyRepository.js'
import { defaultClock, type IntervalHandle, type SchedulerClock } from '../util/clock.js'

/** 운영 CLI가 다른 프로세스에서 바꾼 표를 따라잡는 간격(D5). */
const REFRESH_INTERVAL_MS = 60_000

/** 주기 갱신이 프로세스 종료를 붙잡지 않게 하는 기본 clock. */
const unrefClock: SchedulerClock = {
  ...defaultClock,
  setInterval: (callback, ms) => defaultClock.setInterval(callback, ms).unref(),
}

/**
 * 동기 소비처(누구 목록의 패거리 이름)용 패거리 표 캐시(family-guild-membership 스펙 §3.3).
 *
 * 많아야 60초 늦을 수 있으므로 상태를 바꾸는 명령의 판정에는 쓰지 않는다 — 그 명령의 DB 읽기를 쓴다.
 */
export interface FamilyDirectory {
  /** 캐릭터의 `family?.id`를 그대로 넘길 수 있게 undefined도 받는다. 없는 번호면 undefined. */
  get(id: number | undefined): Family | undefined
  /** 해체한 패거리까지 번호 순서로 싣는다. */
  list(): readonly Family[]
  /** 표 전체를 바꾼다. */
  replace(docs: readonly Family[]): void
  /** 그 번호만 넣거나 바꾼다. */
  upsert(doc: Family): void
  /** 바로 한 번 읽고 주기 갱신을 건다. 읽기 실패는 `onError`로만 알리고 앞의 표를 유지한다. */
  start(onError: (error: unknown) => void): void
  /** 주기 갱신을 멈춘다. 여러 번 불러도 안전하다. */
  stop(): void
}

export function createFamilyDirectory(
  load: () => Promise<readonly Family[]>,
  clock: SchedulerClock = unrefClock,
): FamilyDirectory {
  let table: ReadonlyMap<number, Family> = new Map()
  let timer: IntervalHandle | undefined

  const replace = (docs: readonly Family[]): void => {
    table = new Map(docs.map((doc) => [doc.id, doc]))
  }
  const stop = (): void => {
    if (timer === undefined) return
    clock.clearInterval(timer)
    timer = undefined
  }

  return {
    get: (id) => (id === undefined ? undefined : table.get(id)),
    list: () => [...table.values()].sort((a, b) => a.id - b.id),
    replace,
    upsert: (doc) => {
      table = new Map(table).set(doc.id, doc)
    },
    start: (onError) => {
      stop()
      const refresh = (): void => {
        load().then(replace).catch(onError)
      }
      refresh()
      timer = clock.setInterval(refresh, REFRESH_INTERVAL_MS)
    },
    stop,
  }
}
