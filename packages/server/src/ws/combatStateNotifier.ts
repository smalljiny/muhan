import type { CombatStateEvent, RoomNode } from 'shared'
import { combatStateOf } from '../world/combatState.js'
import type { RoomSightSources } from '../world/roomSightJudge.js'
import { visibleCreatureIds } from '../world/roomView.js'
import { isolateCall, safeLogError, type IsolateLogger } from './isolate.js'

/**
 * 싸움 상태 통지기 — 본인에게만 가는 `combat:state`를 만든다(combat-state-notice 스펙 §3.3). 판정은
 * `world/combatState.ts`, 보이는 몬스터는 방 뷰와 같은 `visibleCreatureIds`다.
 *
 * 절대 던지지 않는다. 계산이 던지면 `{ err, characterId }` 로그 1건으로 삼킨다.
 */

interface CombatStateNotifierDeps {
  /** 그 캐릭터가 있는 방. 라이브가 아니거나 방이 없으면 `undefined`다. */
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  /** 시야 입력 — 방 뷰 생산자와 **같은 인스턴스**. */
  readonly sightSources: RoomSightSources
  readonly logger: IsolateLogger
}

export interface CombatStateNotifier {
  /** 진입 뷰에 실을 지금 값. 방이 해석되지 않거나 계산이 던지면 `undefined`다. */
  readonly enter: (characterId: string) => CombatStateEvent | undefined
}

export function createCombatStateNotifier(deps: CombatStateNotifierDeps): CombatStateNotifier {
  const { resolveRoom, sightSources } = deps
  const logError = safeLogError(deps.logger)

  const compute = (characterId: string): CombatStateEvent | undefined => {
    const room = resolveRoom(characterId)
    if (room === undefined) return undefined
    const visible = () => visibleCreatureIds(room, sightSources, characterId)
    return { type: 'combat:state', ...combatStateOf(room, characterId, visible) }
  }

  return {
    enter(characterId) {
      let event: CombatStateEvent | undefined
      isolateCall(logError, { characterId }, '싸움 상태 계산 실패 — 건너뛴다', () => {
        event = compute(characterId)
      })
      return event
    },
  }
}
