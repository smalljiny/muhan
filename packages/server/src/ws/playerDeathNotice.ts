import type { RoomNode, ServerEvent } from 'shared'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { FamilyWar } from '../family/familyWar.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { DeathSeams } from './assembleDeathSeams.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { sendDeathInventory, sendDeathRoomView } from './deathDropNotice.js'
import { settleWarDefeat } from './familyWarDeath.js'
import type { SafeLogError } from './isolate.js'
import { sendRevivalNotice, type RevivalNoticeDeps } from './revivalNotice.js'
import type { SendToRoom } from './roomBroadcast.js'
import { sendDeathNotice, type DeathNoticeKiller } from './worldNotice.js'

/**
 * 플레이어 사망 통지 헬퍼 — 사망 seam(처치자는 호출자의 클로저가 정한다)을 부르고 사망 공지(D14) → 전쟁 중인
 * 두목이면 종전과 패전 공지 → 부활 이동 알림 → death 스냅샷 → 사망한 방 `world:room` → 부활 문서
 * `character:stats` 순으로 보낸다. health-pulse(DoT 사망)·등반 낙상 사망·PvP 사망이 공유한다. 대련장(RSUVIV)
 * 사망은 공지하지 않지만 종전은 한다.
 * 대화 주문 사망(몬스터 처치자)도 공유한다.
 *
 * 영속 마킹은 사망 seam이 부활 문서에 대해 이미 하므로 여기서 하지 않는다. 여섯 단계는 각각 격리한다
 * (앞 단계가 실패해도 뒤 단계는 실행한다).
 */

export interface PlayerDeathNoticeDeps {
  /** `list`가 없으면 사망 공지를 건너뛴다(OQ4 — 기존 조립·fake 무변경). */
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'> &
    Partial<Pick<LiveCharacterRegistry, 'list'>>
  readonly firePlayerDeath: DeathSeams['firePlayerDeath']
  /** 방 번호 → 라이브 방 노드(부활 방 해석). */
  readonly resolveRoomById: (roomId: number) => RoomNode | undefined
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  /** 사망한 방 world:room 송신기. */
  readonly sendToRoom: SendToRoom
  /** 패거리 전쟁 상태. 없으면 전쟁이 없다. */
  readonly familyWar?: Pick<FamilyWar, 'current' | 'change'>
  readonly revival: Pick<
    RevivalNoticeDeps,
    | 'resolveCharacterName'
    | 'resolveActorFlags'
    | 'resolveSightTraits'
    | 'resolveKnownRoom'
    | 'currentHour'
    | 'presence'
  >
}

export interface PlayerDeathTarget {
  readonly characterId: string
  readonly state: PlayerCombatState
  /** 사망한 방(부활 알림의 출발 방). */
  readonly room: RoomNode
  readonly now: number
  /** PvP 처치자 — 있으면 처치자가 플레이어(수신자별 가림), 없고 `creatureKillerName`이 있으면 몬스터, 둘 다 없으면 자기 사망. */
  readonly killerId?: string
  /** 몬스터 처치자 이름 — `killerId`가 없을 때만 읽는다. */
  readonly creatureKillerName?: string
}

/** 사망 공지 처치자 — 플레이어가 몬스터보다 앞서고, 둘 다 없으면 null(자기 사망). */
function deathNoticeKiller(target: PlayerDeathTarget): DeathNoticeKiller {
  const { killerId, creatureKillerName: name } = target
  if (killerId !== undefined) return { kind: 'player', characterId: killerId }
  return name === undefined ? null : { kind: 'creature', name }
}

/**
 * 사망 seam → 사망 공지 → 종전 → 부활 이동 알림 → death 스냅샷 → 사망한 방 world:room → 부활 문서 stats.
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
    resolveKnownRoom: deps.revival.resolveKnownRoom,
    currentHour: deps.revival.currentHour,
  }
  const isolate = (step: string, work: () => void): void => {
    try {
      work()
    } catch (err) {
      logError({ err, characterId: id, step }, `${label} 통지 실패(${step})`)
    }
  }
  isolate('death-notice', () =>
    sendDeathNotice(
      { ...noticeDeps, liveRegistry: deps.liveRegistry, logError },
      {
        deadName: revived.character.name,
        room,
        killer: deathNoticeKiller(target),
      },
    ),
  )
  isolate('war-defeat', () => settleWarDefeat({ ...deps, logError }, revived.character))
  isolate('revival', () => sendRevivalNotice(revivalDeps, id, revived.character, room))
  isolate('death-inventory', () => sendDeathInventory(noticeDeps, id, revived))
  isolate('death-room-view', () => sendDeathRoomView(noticeDeps, room, id))
  isolate('stats', () => deps.sendToCharacter(id, characterStatsEvent(revived.character, now)))
}
