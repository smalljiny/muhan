import type { ServerEvent } from 'shared'
import type { AggroReport } from '../combat/index.js'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import { safeLogError } from './isolate.js'
import type { SendToRoom } from './roomBroadcast.js'

/**
 * 선공 통지기(#195, 스펙 G4) — combatTick의 `onAggro` 보고서 하나를 `combat:aggro` 이벤트로 바꿔 선공이
 * 일어난 방의 점유자 전원(표적 포함, 제외 집합 없음)에게 보낸다.
 *
 * - 의존성은 라운드 통지기와 같은 인스턴스(`sendToRoom`·`resolveCharacterName`·묶음 logger)를 받는다(A2).
 * - 이름 생략 규칙은 관찰자 통지 `buildObservedEvent`(`ws/handlers/attack.ts`) 선례를 따른다 — 표적 이름이
 *   해석되지 않거나(`undefined`·빈 문자열) 몬스터 이름이 빈 문자열이면 보내지 않는다(스키마가 빈 이름을 거부한다).
 * - 예외 계약: **절대 예외를 밖으로 던지지 않는다**. 전체를 try/catch로 감싸 `safeLogError`로
 *   `{ err, creatureInstanceId, roomId, targetId }`를 남긴다 — 통지 실패가 전투 tick을 끊지 않는다.
 */

export interface AggroNotifierDeps {
  /** 표적 플레이어 이름 해석. 미해석이면 `undefined`. */
  readonly resolveCharacterName: ResolveCharacterName
  /** 방 송신기 — 라운드 통지기·presence 방송기와 같은 인스턴스. */
  readonly sendToRoom: SendToRoom
  /** 통지 실패를 삼킬 때 흔적을 남긴다. */
  readonly logger: Pick<EntryLogger, 'error'>
}

type AggroEvent = Extract<ServerEvent, { type: 'combat:aggro' }>

/** 보고서 → `combat:aggro`. 이름 하나라도 비면 `undefined`를 돌려 전송을 생략하게 한다. */
function buildAggroEvent(
  report: AggroReport,
  targetName: string | undefined,
): AggroEvent | undefined {
  const creatureName = report.creature.name
  if (targetName === undefined || targetName === '') return undefined
  if (creatureName === '') return undefined
  return {
    type: 'combat:aggro',
    creature: { instanceId: report.creature.instanceId, name: creatureName },
    target: { characterId: report.targetId, name: targetName },
  }
}

export function createAggroNotifier(deps: AggroNotifierDeps): (report: AggroReport) => void {
  // 로깅 자체의 실패도 호출자로 새지 않게 삼킨다.
  const logError = safeLogError(deps.logger)

  return (report) => {
    try {
      const event = buildAggroEvent(report, deps.resolveCharacterName(report.targetId))
      if (event === undefined) return
      deps.sendToRoom(report.room, event)
    } catch (err) {
      logError(
        {
          err,
          creatureInstanceId: report.creature.instanceId,
          roomId: report.room.roomId,
          targetId: report.targetId,
        },
        '선공 통지 실패 — 통지만 건너뛴다',
      )
    }
  }
}
