import type { RoomNode } from 'shared'
import { isolateCall, safeLogError, type IsolateLogger } from '../isolate.js'
import { relocateByTeleport, type TeleportRelocateDeps } from '../relocateByTeleport.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'

/** 미룬 이동 의존 — 재배치 seam과 송신기·로거. */
interface TalkTeleportDeps extends TeleportRelocateDeps {
  readonly sendToCharacter: CastHandlerDeps['sendToCharacter']
  readonly logger: IsolateLogger
}

interface TalkTeleportMove {
  readonly actorId: string
  readonly creatureName: string
  readonly source: RoomNode
  readonly destination: RoomNode
}

/**
 * 대화 축지법의 이동 — 대화 핸들러가 응답을 보낸 뒤 부를 클로저를 만든다(D14). 옮긴 뒤 도착 방 화면을 본인에게 보낸다.
 *
 * 부를 때 라이브 엔트리가 없거나 출발 방의 점유자가 아니면 옮기지 않고 로그만 남긴다 — 재배치는 검사 없이 도착 방에
 * 점유자를 넣으므로, 떠난 사람의 점유가 남는 것을 여기서 막는다. 던지지 않는다 — 이동·송신 실패도 로그만 남긴다.
 */
export function deferTeleport(deps: TalkTeleportDeps, move: TalkTeleportMove): () => void {
  const { actorId, creatureName, source, destination } = move
  const logError = safeLogError(deps.logger)
  const fields = {
    actorId,
    creature: creatureName,
    roomId: source.roomId,
    destinationId: destination.roomId,
  }
  const run = (): void => {
    if (deps.liveRegistry.get(actorId) === undefined || !source.occupants.has(actorId)) {
      logError(fields, '대화 축지법 대상이 출발 방에 없음 — 이동을 건너뛴다')
      return
    }
    const roomView = relocateByTeleport(deps, actorId, source, destination)
    if (roomView === undefined) {
      logError(fields, '대화 축지법 이동 뒤 라이브 엔트리 없음')
      return
    }
    deps.sendToCharacter(actorId, roomView)
  }
  return () => {
    isolateCall(logError, fields, '대화 축지법 이동 실패', run)
  }
}
