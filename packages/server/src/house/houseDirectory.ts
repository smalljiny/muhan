import type { HouseInvites, HouseResident } from '../repo/houseRepository.js'
import { unrefClock, type IntervalHandle, type SchedulerClock } from '../util/clock.js'
import { foldAscii } from '../util/foldAscii.js'

/** 운영 CLI가 다른 프로세스에서 바꾼 거주자를 따라잡는 간격. */
const REFRESH_INTERVAL_MS = 60_000

/**
 * 이만큼 지난 읽기는 끝나지 않았어도 기다리지 않는다. 응답 없는 읽기 하나가 갱신을 영영 막지 않게 한다. 보통은
 * 저장소의 30초 제한이 먼저 끊고, 이 한도는 그 제한이 닿지 않는 경우에 대비한다.
 */
const PENDING_READ_LIMIT_MS = 5 * 60_000

/** 번호가 없는 캐릭터의 집 번호. 번호 0인 사유지 방의 `special`과 같은 값이다. */
export const NO_HOUSE_ID = 0

export interface HouseDirectoryDeps {
  readonly loadResidents: () => Promise<readonly HouseResident[]>
  readonly loadInvites: () => Promise<readonly HouseInvites[]>
  /** 읽기가 얼마나 걸렸는지 재는 밀리초 시계. 기본값은 시스템 시각이 바뀌어도 흔들리지 않는다. */
  readonly now?: () => number
  readonly clock?: SchedulerClock
}

/**
 * 게이트가 동기로 읽는 집 번호와 초대 명단의 표(private-house-invite 스펙 §3.2).
 *
 * 거주자는 많아야 한 주기만큼 늦을 수 있다. 명단은 서버만 쓰므로 첫 읽기 뒤에는 `replaceInvites`로만 바뀐다.
 */
export interface HouseDirectory {
  /** 번호가 없으면 0. */
  houseIdOf(characterId: string): number
  /** 영문 대소문자를 무시하고 견준다. */
  isInvited(houseId: number, name: string): boolean
  /** 넣은 순서와 글자 그대로의 명단. 없으면 빈 배열. */
  invitesOf(houseId: number): readonly string[]
  /** 그 번호의 명단을 바꾼다. 저장에 성공한 뒤에 부른다. */
  replaceInvites(houseId: number, names: readonly string[]): void
  /**
   * 거주자와 명단을 읽고 거주자의 주기 읽기를 건다. 첫 읽기가 실패하면 reject하고 주기를 걸지 않는다.
   * 주기 읽기의 실패는 `onError`로만 알리고 앞의 표를 둔다.
   */
  start(onError: (error: unknown) => void): Promise<void>
  /** 주기를 멈추고, 끝나지 않은 읽기의 결과와 실패를 버린다. 여러 번 불러도 안전하다. */
  stop(): void
}

export function createHouseDirectory({
  loadResidents,
  loadInvites,
  now = () => performance.now(),
  clock = unrefClock,
}: HouseDirectoryDeps): HouseDirectory {
  let houseIds: ReadonlyMap<string, number> = new Map()
  let inviteNames: ReadonlyMap<number, readonly string[]> = new Map()
  let timer: IntervalHandle | undefined
  /** start마다 새 값이다. 읽기가 끝났을 때 값이 다르면 그 사이에 멈춘 것이다. */
  let session: symbol | undefined

  const setResidents = (rows: readonly HouseResident[]): void => {
    houseIds = new Map(rows.map(({ characterId, houseId }) => [characterId, houseId]))
  }
  const invitesOf = (houseId: number): readonly string[] => inviteNames.get(houseId) ?? []

  const createRefresh = (own: symbol, onError: (error: unknown) => void): (() => void) => {
    let lastStarted = 0
    let lastApplied = 0
    // 앞의 읽기가 끝났거나 한도를 넘겨야 새로 시작하므로 마지막 읽기만 보면 된다.
    let pendingSince: number | undefined

    return () => {
      const startedAt = now()
      if (pendingSince !== undefined && startedAt - pendingSince < PENDING_READ_LIMIT_MS) return
      lastStarted += 1
      const order = lastStarted
      pendingSince = startedAt
      loadResidents()
        .then((rows) => {
          if (session !== own || order < lastApplied) return
          lastApplied = order
          setResidents(rows)
        })
        .catch((error: unknown) => {
          if (session === own) onError(error)
        })
        .finally(() => {
          if (order === lastStarted) pendingSince = undefined
        })
    }
  }

  const stop = (): void => {
    session = undefined
    if (timer === undefined) return
    clock.clearInterval(timer)
    timer = undefined
  }

  return {
    houseIdOf: (characterId) => houseIds.get(characterId) ?? NO_HOUSE_ID,
    isInvited: (houseId, name) => {
      const wanted = foldAscii(name)
      return invitesOf(houseId).some((invited) => foldAscii(invited) === wanted)
    },
    invitesOf,
    replaceInvites: (houseId, names) => {
      const next = new Map(inviteNames)
      if (names.length === 0) next.delete(houseId)
      else next.set(houseId, [...names])
      inviteNames = next
    },
    start: async (onError) => {
      stop()
      const own = Symbol('session')
      session = own
      const [residentRows, inviteRows] = await Promise.all([loadResidents(), loadInvites()])
      if (session !== own) return
      setResidents(residentRows)
      inviteNames = new Map(inviteRows.map(({ houseId, names }) => [houseId, names]))
      timer = clock.setInterval(createRefresh(own, onError), REFRESH_INTERVAL_MS)
    },
    stop,
  }
}
