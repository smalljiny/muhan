import type { Character, RoomNode, ServerEvent } from 'shared'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import { projectRoomView } from '../world/roomView.js'
import type { ResolveActorFlags } from '../world/occupantVisibility.js'
import type { MoveActor } from '../world/tryMove.js'
import type { SafeLogError } from './isolate.js'
import type { PresenceBroadcaster } from './presenceBroadcaster.js'

/**
 * 부활 이동 알림 헬퍼 — 사망 seam이 라이브 문서를 부활 방으로 옮긴 뒤 보내는 알림 묶음.
 * 라운드 통지기(`combatRoundNotifier`)와 health-pulse 처리기가 공유한다.
 *
 * 출발 방(`from`) ≠ 부활 방(`revived.currentRoom`)이면 출발 방 `exited` → 부활 방 `entered` presence를
 * 보내고, 항상 본인에게 부활 방 `world:room`을 보낸다. 방송기는 호출 시점 점유자에서 이동자를 빼고
 * 보낸다(사망자는 이미 출발 방에 없고 부활 방에 있다).
 *
 * `character:stats` 전송은 이 헬퍼의 책임이 아니다 — 호출자가 순서에 맞게 보낸다.
 * 라이브 엔트리 조회(없음 로그 dedupe)와 수신자 단위 격리도 호출자 몫이다.
 */

export interface RevivalNoticeDeps {
  /** 방 번호 → 라이브 방 노드(부활 방 해석). */
  readonly resolveRoomById: (roomId: number) => RoomNode | undefined
  /** 방 뷰 점유자 이름. */
  readonly resolveCharacterName: ResolveCharacterName
  /** 방 뷰 점유자 은신·투명 판정용 캐릭터 flags 리졸버(PHIDDN·PINVIS·관찰자 PDINVI) — 부활자 본인 기준으로 숨은 점유자를 뺀다. */
  readonly resolveActorFlags: ResolveActorFlags
  readonly presence: Pick<PresenceBroadcaster, 'broadcastLeave' | 'broadcastJoin'>
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  readonly logError: SafeLogError
}

/**
 * 부활한 캐릭터(`revived.currentRoom`이 도착 방)의 이동 알림을 보낸다. 도착 방을 못 찾으면 로그만 남긴다.
 * 던질 수 있으므로 수신자 단위 격리는 호출자가 한다.
 */
export function sendRevivalNotice(
  deps: RevivalNoticeDeps,
  characterId: string,
  revived: Character,
  from: RoomNode,
): void {
  const to = deps.resolveRoomById(revived.currentRoom)
  if (to === undefined) {
    deps.logError({ characterId, roomId: revived.currentRoom }, '부활 방을 찾을 수 없다')
    return
  }
  if (to.roomId !== from.roomId) {
    const actor: MoveActor = { characterId, currentRoomId: from.roomId }
    deps.presence.broadcastLeave(from, actor, { change: 'exited' })
    deps.presence.broadcastJoin(to, actor, { change: 'entered' })
  }
  deps.sendToCharacter(characterId, {
    type: 'world:room',
    ...projectRoomView(to, deps.resolveCharacterName, {
      observerId: characterId,
      resolveActorFlags: deps.resolveActorFlags,
    }),
  })
}
