import type { PlayerDeathNoticeDeps } from './playerDeathNotice.js'

/**
 * 근접 공격 사람 대상 사망 통지 의존(스펙 §3.7, D14) — `notifyPlayerDeath` 의존에서 사망 seam을 뺀 형태다.
 * 사망 seam은 핸들러가 `deps.firePvpDeath`를 처치자 id 클로저로 감싸 그때그때 넘긴다.
 */
export type PvpAttackDeps = Omit<PlayerDeathNoticeDeps, 'firePlayerDeath'>

/** 공격 의존 쪽 원재료 — 레지스트리, 두 송신기, 전쟁 상태. 공격 의존 타입을 직접 받지 않아 순환 import를 피한다. */
type PvpAttackSource = Pick<
  PvpAttackDeps,
  'liveRegistry' | 'sendToCharacter' | 'sendToRoom' | 'familyWar'
>

/**
 * 기본 이동 묶음(`MoveBaseDeps`) 쪽 원재료 — 부활 방 해석·이름·flags 리졸버·presence 방송 seam.
 * 이동 핸들러 타입을 import하지 않고 사망 통지 의존 타입에서 구조로 파생한다.
 */
type PvpRevival = PvpAttackDeps['revival']
interface PvpMoveSource {
  readonly resolveCharacterName: PvpRevival['resolveCharacterName']
  readonly resolveActorFlags: PvpRevival['resolveActorFlags']
  readonly resolveSightTraits: PvpRevival['resolveSightTraits']
  readonly resolveKnownRoom: PvpRevival['resolveKnownRoom']
  readonly currentHour: PvpRevival['currentHour']
  readonly tryMoveDeps: {
    readonly resolveRoom: PvpAttackDeps['resolveRoomById']
    readonly broadcastLeave: PvpRevival['presence']['broadcastLeave']
    readonly broadcastJoin: PvpRevival['presence']['broadcastJoin']
  }
}

/**
 * PvP 사망 통지 의존 조립. 새 인스턴스는 만들지 않고 받은 참조를 그대로 싣는다(불변식 #3).
 * - 레지스트리·송신기·전쟁 상태는 공격 의존(`attack`)과 같은 인스턴스다.
 * - 부활 방 해석·리졸버·presence는 기본 이동 묶음(`move`)의 참조다 — `createMoveDeps`의 낙상 revival 조립과
 *   같은 출처라 PvP 사망과 낙상·DoT 사망이 같은 부활 알림 경로를 탄다.
 */
export function createPvpAttackDeps(attack: PvpAttackSource, move: PvpMoveSource): PvpAttackDeps {
  return {
    liveRegistry: attack.liveRegistry,
    sendToCharacter: attack.sendToCharacter,
    sendToRoom: attack.sendToRoom,
    familyWar: attack.familyWar,
    resolveRoomById: move.tryMoveDeps.resolveRoom,
    revival: {
      resolveCharacterName: move.resolveCharacterName,
      resolveActorFlags: move.resolveActorFlags,
      resolveSightTraits: move.resolveSightTraits,
      resolveKnownRoom: move.resolveKnownRoom,
      currentHour: move.currentHour,
      presence: {
        broadcastLeave: move.tryMoveDeps.broadcastLeave,
        broadcastJoin: move.tryMoveDeps.broadcastJoin,
      },
    },
  }
}
