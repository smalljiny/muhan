import type { RoomNode, ServerEvent } from 'shared'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { DeathSeams } from './assembleDeathSeams.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { sendDeathInventory, sendDeathRoomView } from './deathDropNotice.js'
import type { SafeLogError } from './isolate.js'
import { sendRevivalNotice, type RevivalNoticeDeps } from './revivalNotice.js'
import type { SendToRoom } from './roomBroadcast.js'

/**
 * 플레이어 사망 통지 헬퍼 — 사망 seam(killer 없음)을 부르고 부활 이동 알림 → death 스냅샷 → 사망한 방
 * `world:room` → 부활 문서 `character:stats` 순으로 보낸다. health-pulse(DoT 사망)와 등반 낙상 사망이 공유한다.
 *
 * 영속 마킹은 사망 seam이 부활 문서에 대해 이미 하므로 여기서 하지 않는다. 네 전송은 각각 격리한다
 * (앞 전송이 실패해도 뒤 전송은 나간다).
 */

export interface PlayerDeathNoticeDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  readonly firePlayerDeath: DeathSeams['firePlayerDeath']
  /** 방 번호 → 라이브 방 노드(부활 방 해석). */
  readonly resolveRoomById: (roomId: number) => RoomNode | undefined
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  /** 사망한 방 world:room 송신기. */
  readonly sendToRoom: SendToRoom
  readonly revival: Pick<
    RevivalNoticeDeps,
    'resolveCharacterName' | 'resolveActorFlags' | 'resolveSightTraits' | 'currentHour' | 'presence'
  >
}

export interface PlayerDeathTarget {
  readonly characterId: string
  readonly state: PlayerCombatState
  /** 사망한 방(부활 알림의 출발 방). */
  readonly room: RoomNode
  readonly now: number
}

/**
 * 사망 seam → 부활 이동 알림 → death 스냅샷 → 사망한 방 world:room → 부활 문서 stats.
 * `label`은 로그 접두어(예: 'health-pulse')다. 던지지 않는다 — 단계 실패는 로그만 남긴다.
 */
export function notifyPlayerDeath(
  deps: PlayerDeathNoticeDeps,
  target: PlayerDeathTarget,
  logError: SafeLogError,
  label: string,
): void {
  const { characterId: id, state, room, now } = target
  deps.firePlayerDeath(state, room, now)
  const revived = deps.liveRegistry.get(id)
  if (revived === undefined) {
    logError({ characterId: id }, `${label}: 사망 처리 뒤 라이브 엔트리 없음`)
    return
  }
  const revivalDeps = {
    ...deps.revival,
    resolveRoomById: deps.resolveRoomById,
    sendToCharacter: deps.sendToCharacter,
    logError,
  }
  const noticeDeps = {
    sendToCharacter: deps.sendToCharacter,
    sendToRoom: deps.sendToRoom,
    resolveCharacterName: deps.revival.resolveCharacterName,
    resolveActorFlags: deps.revival.resolveActorFlags,
    resolveSightTraits: deps.revival.resolveSightTraits,
    currentHour: deps.revival.currentHour,
  }
  const isolate = (step: string, work: () => void): void => {
    try {
      work()
    } catch (err) {
      logError({ err, characterId: id, step }, `${label} 통지 실패(${step})`)
    }
  }
  isolate('revival', () => sendRevivalNotice(revivalDeps, id, revived.character, room))
  isolate('death-inventory', () => sendDeathInventory(noticeDeps, id, revived))
  isolate('death-room-view', () => sendDeathRoomView(noticeDeps, room, id))
  isolate('stats', () => deps.sendToCharacter(id, characterStatsEvent(revived.character, now)))
}
