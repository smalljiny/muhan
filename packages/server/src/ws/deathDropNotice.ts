import type { RoomNode, ServerEvent } from 'shared'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import type { ResolveActorFlags } from '../world/occupantVisibility.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import { createRoomViewProjector } from '../world/roomView.js'
import { toInventoryItemViews } from './inventoryView.js'
import type { SendToRoom } from './roomBroadcast.js'

/**
 * 사망 장비 알림 헬퍼(#226 스펙 §3.3·D7·D9) — 사망 seam이 장비를 바닥·소지품으로 처리한 뒤 통지 지점이
 * 부활 이동 알림 다음에 보내는 두 전송. 라운드 통지기(`combatRoundNotifier`)와 health-pulse 처리기가 공유한다.
 *
 * - `sendDeathInventory`: 본인에게 최신 라이브 소지품 전체로 `inventory:snapshot{reason:'death'}` 1건(D7).
 *   낙하한 것이 없어도(RSUVIV 등) 보낸다 — 클라이언트가 오라클 문구를 무조건 표시한다.
 * - `sendDeathRoomView`: 사망한 방(출발 방) 점유자 중 사망자를 뺀 전원에게 그 방의 관찰자별 `world:room`(D9).
 *   출발 방 = 부활 방이어도 보낸다(`docs/specs/combat.md` 라운드 통지기 5단계) — 사망자 본인은 부활 이동 알림이 이미 방 뷰를 보냈으므로 뺀다.
 *   출발 방 ≠ 부활 방이면 사망자는 이미 점유자가 아니라 exclude는 아무 일도 하지 않는다.
 *
 * 두 함수를 나눈 것은 호출자가 단계별로 격리하기 위해서다 — 스냅샷 전송 실패가 방 뷰 전송을 막지 않는다.
 * 사망 seam은 여전히 아무것도 보내지 않는다(seam 헤더 D10).
 */

export interface DeathDropNoticeDeps {
  /** 한 캐릭터에게 이벤트 전송. 방 송신기에 준 것과 같은 함수여야 한다. */
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  /** 방 송신기 — presence 방송기·라운드 통지기와 **같은 인스턴스**. */
  readonly sendToRoom: SendToRoom
  /** 방 뷰 점유자 이름. */
  readonly resolveCharacterName: ResolveCharacterName
  /** 방 뷰 점유자 은신·투명 판정용 캐릭터 flags 리졸버 — 관찰자별 투영(#247). */
  readonly resolveActorFlags: ResolveActorFlags
}

/**
 * 본인에게 `live`(호출자가 다시 읽은 최신 라이브 엔트리)의 소지품 전체로 death 스냅샷을 보낸다.
 * 전송이 던지면 그대로 올리므로 수신자 단위 격리는 호출자가 한다.
 */
export function sendDeathInventory(
  deps: DeathDropNoticeDeps,
  characterId: string,
  live: LiveCharacter,
): void {
  deps.sendToCharacter(characterId, {
    type: 'inventory:snapshot',
    reason: 'death',
    items: toInventoryItemViews(live.inventory),
  })
}

/**
 * 사망한 방 `from`의 점유자 중 `deadId`를 뺀 전원에게 관찰자별 `world:room`을 보낸다. 수신자별 실패는 방
 * 송신기가 그 수신자만 건너뛰지만, 투영기 생성 등 송신기 밖 예외는 던질 수 있으므로 격리는 호출자가 한다.
 */
export function sendDeathRoomView(deps: DeathDropNoticeDeps, from: RoomNode, deadId: string): void {
  // 투영기는 전송 1회에 하나 — 점유자 은신 판정·이름을 관찰자끼리 재사용한다(roomBroadcast.ts 헤더).
  const project = createRoomViewProjector(from, deps.resolveCharacterName, deps.resolveActorFlags)
  deps.sendToRoom(
    from,
    (observerId): ServerEvent => ({ type: 'world:room', ...project(observerId) }),
    new Set([deadId]),
  )
}
