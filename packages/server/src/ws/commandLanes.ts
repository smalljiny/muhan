import type { BankLane } from '../bank/bankLane.js'
import type { EntryLogger } from '../world/entryLogger.js'
import type { GameCommandDeps } from './router.js'

/**
 * 명령 묶음의 직렬 레인을 모아 비기를 기다린다(shutdown-waits-for-commands 스펙 §3.2).
 *
 * 서버를 끌 때 이미 받은 명령을 마친 뒤 저장하는 데 쓴다.
 */

/** 종료가 명령을 기다리는 최대 시간(ms). */
export const COMMAND_LANE_WAIT_MS = 5_000

/** 경고에 쓸 이름이 붙은 레인. */
export interface CommandLane {
  readonly name: string
  readonly lane: BankLane
}

export interface CommandLaneWaitOptions {
  readonly timeoutMs: number
  readonly logger: Pick<EntryLogger, 'warn'>
}

/**
 * 조립된 묶음에서 모든 레인을 모은다. 등록되지 않은 묶음은 건너뛴다.
 *
 * 레인을 쓰는 명령을 더하면 여기에도 더한다. 빠뜨리면 `commandLanes.test.ts`가 실패한다. 정보 명령의
 * 게시판 레인은 `board`와 같은 인스턴스라 싣지 않는다.
 */
export function collectCommandLanes(deps: GameCommandDeps | undefined): readonly CommandLane[] {
  const candidates: ReadonlyArray<{ name: string; lane: BankLane | undefined }> = [
    { name: 'bank', lane: deps?.bank?.lane },
    { name: 'mail', lane: deps?.mail?.lane },
    { name: 'memo', lane: deps?.memo?.lane },
    { name: 'board', lane: deps?.board?.lane },
    { name: 'vote', lane: deps?.vote?.lane },
    { name: 'finger', lane: deps?.finger?.lane },
    { name: 'admin', lane: deps?.admin?.lane },
    { name: 'familyPerson', lane: deps?.family?.personLane },
    { name: 'family', lane: deps?.family?.lane },
    { name: 'marriageLookup', lane: deps?.marriage?.lookupLane },
    { name: 'house', lane: deps?.house?.lane },
  ]
  return candidates.flatMap(({ name, lane }) => (lane === undefined ? [] : [{ name, lane }]))
}

/**
 * 모든 레인이 함께 빌 때까지 `timeoutMs`까지 기다린다. 시간이 다 되면 남은 레인을 경고 한 번에 남기고
 * 끝난다. 거부하지 않는다.
 *
 * 한 레인의 작업이 다른 레인에 작업을 넣을 수 있어(패거리의 사람 레인 → 번호 레인), 기다린 뒤 모두 비었는지
 * 다시 확인한다.
 */
export async function waitForCommandLanes(
  lanes: readonly CommandLane[],
  { timeoutMs, logger }: CommandLaneWaitOptions,
): Promise<void> {
  let expired = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      expired = true
      resolve()
    }, timeoutMs)
  })

  try {
    while (!expired && lanes.some(({ lane }) => lane.activeCount() > 0)) {
      await Promise.race([Promise.all(lanes.map(({ lane }) => lane.whenIdle())), timeout])
    }
  } finally {
    clearTimeout(timer)
  }

  const remaining = lanes
    .map(({ name, lane }) => ({ name, activeCount: lane.activeCount() }))
    .filter(({ activeCount }) => activeCount > 0)
  if (remaining.length === 0) return
  try {
    logger.warn({ timeoutMs, lanes: remaining }, '명령 레인이 제한 시간 안에 비지 않았다')
  } catch {
    // 로깅 실패가 종료 절차를 막지 않는다
  }
}
