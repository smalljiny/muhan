import type { ServerEvent } from 'shared'
import type { AggroReport } from '../combat/index.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import { isolateCall, safeLogError, type IsolateLogger } from './isolate.js'
import type { SendToRoom } from './roomBroadcast.js'

/**
 * 선공 통지기(#195) — combatTick의 `onAggro` 보고서를 `combat:aggro`로 바꿔 방 점유자 전원(표적 포함)에게
 * 보낸다. 이름이 해석되지 않으면 보내지 않고(`buildObservedEvent` 선례), 어떤 예외도 밖으로 던지지 않는다.
 */

export interface AggroNotifierDeps {
  /** 표적 플레이어 이름 해석. 미해석이면 `undefined`. */
  readonly resolveCharacterName: ResolveCharacterName
  /** 방 송신기 — 라운드 통지기·presence 방송기와 같은 인스턴스. */
  readonly sendToRoom: SendToRoom
  readonly logger: IsolateLogger
}

type AggroEvent = Extract<ServerEvent, { type: 'combat:aggro' }>

/** 보고서 → `combat:aggro`. 이름 하나라도 비면 `undefined`를 돌려 전송을 생략하게 한다. */
function buildAggroEvent(
  report: AggroReport,
  targetName: string | undefined,
): AggroEvent | undefined {
  if (targetName === undefined || targetName === '' || report.creature.name === '') return undefined
  return {
    type: 'combat:aggro',
    creature: { instanceId: report.creature.instanceId, name: report.creature.name },
    target: { characterId: report.targetId, name: targetName },
  }
}

export function createAggroNotifier(deps: AggroNotifierDeps): (report: AggroReport) => void {
  const logError = safeLogError(deps.logger)

  return (report) => {
    isolateCall(
      logError,
      {
        creatureInstanceId: report.creature.instanceId,
        roomId: report.room.roomId,
        targetId: report.targetId,
      },
      '선공 통지 실패 — 통지만 건너뛴다',
      () => {
        const event = buildAggroEvent(report, deps.resolveCharacterName(report.targetId))
        if (event !== undefined) deps.sendToRoom(report.room, event)
      },
    )
  }
}
