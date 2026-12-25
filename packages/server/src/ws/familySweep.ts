import type { FamilyStore } from '../family/familyStore.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { unrefClock, type IntervalHandle, type SchedulerClock } from '../util/clock.js'
import { mirrorId, reconcileActor } from './handlers/familyActor.js'

/** 해체처럼 운영 CLI가 다른 프로세스에서 지운 소속을 따라잡는 간격. */
const SWEEP_INTERVAL_MS = 60_000

/** 끝나지 않는 점검 하나를 기다려 건너뛰는 차례 수. 그다음 차례(180초)가 포기한다. */
const MAX_SKIPPED_TICKS = 2

export interface FamilySweepDeps {
  readonly store: FamilyStore
  readonly liveRegistry: LiveCharacterRegistry
  readonly markCharacterDirty: MarkCharacterDirty
}

/** 실패한 대상 — 한 번호의 읽기이거나 한 사람의 정리다. */
type SweepTarget = { readonly familyId: number } | { readonly characterId: string }

/** 앞 점검이 끝나지 않아 건너뛴 차례와 앞 점검의 포기는 대상 없이 알린다. */
type SweepErrorHandler = (error: unknown, target?: SweepTarget) => void

/**
 * 접속자의 소속 주기 점검(family-membership-hardening 스펙 §3.4).
 *
 * 거울이 켜졌으나 그 번호의 패거리원 행이 없는 접속자와 소속을 아직 확인하지 못한 접속자를 `reconcileActor`로
 * 정리한다. 점검이 거울을 직접 끄지 않으므로, 읽은 뒤 다시 가입한 사람의 거울은 그대로다. 본인에게 알리지 않는다.
 *
 * 해체는 표시를 먼저 쓰고 행을 나중에 지우므로 그 사이 끊기면 행이 남는다. 패거리 표(`directory`)에서 해체로
 * 보이는 번호는 행이 있어도 모두 정리한다. 표가 낡았어도 정리가 DB를 다시 읽어 판단한다.
 *
 * DB 응답 하나가 오지 않아도 점검이 영영 멈추지 않게, 끝나지 않는 점검은 셋째 차례가 포기하고 새로 시작한다
 * (family-sweep-recovery 스펙 §3.1). 포기한 점검은 응답이 뒤늦게 와도 거울, 미확인 표시, 소속 행을 바꾸지 않고
 * 새 점검을 막지 않는다. 늦은 실패는 알린다. 이미 보낸 쓰기는 되돌리지 않는다.
 */
export interface FamilySweep {
  /**
   * 60초마다 점검한다. 바로 돌지는 않는다. 앞 점검이 끝나지 않았으면 두 차례까지 알리고 건너뛰고, 셋째 차례에
   * 포기를 알리고 새 점검을 시작한다.
   */
  start(onError: SweepErrorHandler): void
  /** 멈춘다. 진행 중이던 점검도 더는 거울, 표시, 소속 행을 바꾸지 않는다. 여러 번 불러도 안전하다. */
  stop(): void
}

export function createFamilySweep(
  deps: FamilySweepDeps,
  clock: SchedulerClock = unrefClock,
): FamilySweep {
  let timer: IntervalHandle | undefined

  const stop = (): void => {
    if (timer === undefined) return
    clock.clearInterval(timer)
    timer = undefined
  }

  return {
    start: (onError) => {
      stop()
      // 진행 중인 점검. 포기한 점검이 자기 것이 아님을 알도록 점검마다 새 객체를 둔다.
      let running: { skippedTicks: number } | undefined
      const handle = clock.setInterval(() => {
        if (running !== undefined) {
          if (running.skippedTicks < MAX_SKIPPED_TICKS) {
            running.skippedTicks += 1
            notifySafely(onError, new Error('앞 소속 점검이 끝나지 않아 이번 차례를 건너뛰었다'))
            return
          }
          notifySafely(onError, new Error('끝나지 않는 앞 소속 점검을 포기하고 새로 시작한다'))
        }
        const current = { skippedTicks: 0 }
        running = current
        const isActive = (): boolean => timer === handle && running === current
        void sweepOnce(deps, isActive, onError).finally(() => {
          if (running === current) running = undefined
        })
      }, SWEEP_INTERVAL_MS)
      timer = handle
    },
    stop,
  }
}

/** 알리지 못해도 점검을 잇는다. */
function notifySafely(onError: SweepErrorHandler, error: unknown, target?: SweepTarget): void {
  try {
    onError(error, target)
  } catch {
    // 기록 실패는 점검에 영향을 주지 않는다.
  }
}

/** 한 번 점검한다. 한 번호나 한 사람의 실패는 알리고 나머지를 계속한다. */
async function sweepOnce(
  deps: FamilySweepDeps,
  isActive: () => boolean,
  onError: SweepErrorHandler,
): Promise<void> {
  const attempt = async (target: SweepTarget, work: () => Promise<unknown>): Promise<void> => {
    if (!isActive()) return
    try {
      await work()
    } catch (error) {
      notifySafely(onError, error, target)
    }
  }

  const targets = new Set<string>()
  for (const [familyId, characterIds] of groupByMirror(deps.liveRegistry)) {
    await attempt({ familyId }, async () => {
      const rows = await deps.store.findMembershipsIn(familyId, characterIds)
      const members = new Set(
        rows.filter(({ status }) => status === 'member').map(({ characterId }) => characterId),
      )
      const dissolved = deps.store.directory.get(familyId)?.dissolved === true
      for (const id of characterIds) if (dissolved || !members.has(id)) targets.add(id)
    })
  }
  if (!isActive()) return
  for (const id of takeUnverifiedOnline(deps)) targets.add(id)

  for (const characterId of targets) {
    await attempt({ characterId }, () => reconcileActor(deps, characterId, isActive))
  }
}

/** 거울이 켜진 접속자의 id를 패거리 번호로 묶는다. */
function groupByMirror(liveRegistry: LiveCharacterRegistry): ReadonlyMap<number, string[]> {
  const groups = new Map<number, string[]>()
  for (const live of liveRegistry.list()) {
    const familyId = mirrorId(live)
    if (familyId === null) continue
    const id = live.character._id
    const group = groups.get(familyId)
    if (group === undefined) groups.set(familyId, [id])
    else group.push(id)
  }
  return groups
}

/**
 * 미확인인 접속자의 id를 돌려주고, 접속하지 않은 사람의 표시는 지운다. 접속 여부를 본 같은 동기 구간에서
 * 지우므로 그 사이 새로 배치된 사람의 표시를 지우지 않는다.
 */
function takeUnverifiedOnline({ store, liveRegistry }: FamilySweepDeps): readonly string[] {
  const { tracker } = store
  return tracker.unverifiedIds().filter((id) => {
    if (liveRegistry.has(id)) return true
    const token = tracker.unverifiedTokenOf(id)
    if (token !== undefined) tracker.clearUnverified(id, token)
    return false
  })
}
