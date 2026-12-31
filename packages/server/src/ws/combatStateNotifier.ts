import { isDeepStrictEqual } from 'node:util'
import type { CombatStateEvent, RoomNode, ServerEvent } from 'shared'
import { combatStateOf } from '../world/combatState.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { RoomSightSources } from '../world/roomSightJudge.js'
import { visibleCreatureIds } from '../world/roomView.js'
import { isolateCall, safeLogError, type IsolateLogger } from './isolate.js'

/**
 * 싸움 상태 통지기 — 본인에게만 가는 `combat:state`를 만든다(combat-state-notice 스펙 §3.3). 판정은
 * `world/combatState.ts`, 보이는 몬스터는 방 뷰와 같은 `visibleCreatureIds`다.
 *
 * 캐릭터마다 마지막에 보낸 값을 기억한다. 진입은 늘 보내고, 그 뒤의 검사는 다를 때만 보낸다.
 *
 * 절대 던지지 않는다. 계산이나 전송이 던지면 `{ err, characterId }` 로그 1건으로 삼킨다.
 */

interface CombatStateNotifierDeps {
  /** 틱마다 검사할 라이브 플레이어. 재접속 유예 중인 사람도 들어 있다. */
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'list'>
  /** 그 캐릭터가 있는 방. 라이브가 아니거나 방이 없으면 `undefined`다. */
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  /** 시야 입력 — 방 뷰 생산자와 **같은 인스턴스**. */
  readonly sightSources: RoomSightSources
  /** 소켓에 넘겼으면 true. 묶음의 타입은 void라 `unknown`으로 받고, true가 아니면 못 보낸 것으로 본다. */
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => unknown
  readonly logger: IsolateLogger
}

export interface CombatStateNotifier {
  /**
   * 진입 뷰에 실을 지금 값. 앞의 기억과 견주지 않고 새로 기억한다. 방이 해석되지 않거나 계산이 던지면 기억을 비운 채
   * `undefined`다.
   */
  readonly enter: (characterId: string) => CombatStateEvent | undefined
  /** 지금 값이 마지막에 보낸 값과 다르면 본인에게 보낸다. 방이 해석되지 않거나 보내지 못하면 기억을 바꾸지 않는다. */
  readonly sync: (characterId: string) => void
  /** 라이브 플레이어 전원에게 `sync`를 돌린다. 한 명의 실패가 다음 사람을 막지 않는다(`sync`가 격리한다). */
  readonly syncAll: () => void
  /** 세션이 끝난 캐릭터의 기억을 지운다. */
  readonly forget: (characterId: string) => void
}

export function createCombatStateNotifier(deps: CombatStateNotifierDeps): CombatStateNotifier {
  const { liveRegistry, resolveRoom, sightSources, sendToCharacter } = deps
  const logError = safeLogError(deps.logger)
  /** characterId → 마지막에 보낸 값. */
  const lastSent = new Map<string, CombatStateEvent>()

  const compute = (characterId: string): CombatStateEvent | undefined => {
    const room = resolveRoom(characterId)
    if (room === undefined) return undefined
    const visible = () => visibleCreatureIds(room, sightSources, characterId)
    return { type: 'combat:state', ...combatStateOf(room, characterId, visible) }
  }

  const sync = (characterId: string): void => {
    isolateCall(logError, { characterId }, '싸움 상태 통지 실패 — 건너뛴다', () => {
      const event = compute(characterId)
      if (event === undefined) return
      if (isDeepStrictEqual(lastSent.get(characterId), event)) return
      if (sendToCharacter(characterId, event) === true) lastSent.set(characterId, event)
    })
  }

  return {
    enter(characterId) {
      lastSent.delete(characterId)
      let event: CombatStateEvent | undefined
      isolateCall(logError, { characterId }, '싸움 상태 계산 실패 — 건너뛴다', () => {
        event = compute(characterId)
      })
      if (event !== undefined) lastSent.set(characterId, event)
      return event
    },
    sync,
    syncAll() {
      for (const { character } of liveRegistry.list()) sync(character._id)
    },
    forget(characterId) {
      lastSent.delete(characterId)
    },
  }
}
