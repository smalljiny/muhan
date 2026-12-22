import type { Character, RoomNode, ServerEvent } from 'shared'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { projectRoomView, type RoomViewSources } from '../world/roomView.js'
import { relocateOccupant } from '../world/tryMove.js'
import type { SpellWorldDeps } from './handlers/combatHandlerDeps.js'
import { makeErrorEvent } from './serverEvent.js'

/** 공간이동 재배치 의존 — 시전 deps의 부분집합이다. */
export interface TeleportRelocateDeps extends RoomViewSources {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly markCharacterDirty: MarkCharacterDirty
  readonly spellWorld: Pick<SpellWorldDeps, 'relocate'>
}

/**
 * 공간이동으로 한 사람을 목적지 방에 옮긴다 — 귀환 핸들러(`handlers/recall.ts` 6·8단계)와 같은 순서다.
 *
 * 출구 없는 재배치(`exited` → `entered`) → 라이브 엔트리 재조회(재배치 훅이 교체했을 수 있다) → `currentRoom`을 바꾼
 * 새 문서 등록 → 저장 표시 1회 → 도착 방 `world:room` 반환. 송신은 호출자가 한다. 목적지가 출발 방이어도 같은
 * 순서로 다시 들어간다. 귀환 관찰 이벤트는 보내지 않는다(D12).
 *
 * @returns 이동자가 받을 도착 방 화면. 재조회에 실패하면 저장 표시 없이 undefined다 — 재배치 훅이 라이브 엔트리를
 *   지운 조립 오류에서만 생기고, 이미 끝난 점유 이동은 되돌리지 않는다(귀환과 같은 알려진 한계).
 */
export function relocateByTeleport(
  deps: TeleportRelocateDeps,
  moverId: string,
  source: RoomNode,
  destination: RoomNode,
): Extract<ServerEvent, { type: 'world:room' }> | undefined {
  relocateOccupant(
    deps.spellWorld.relocate,
    source,
    destination,
    { characterId: moverId, currentRoomId: source.roomId },
    { exitless: true },
  )

  const relive = deps.liveRegistry.get(moverId)
  if (relive === undefined) return undefined
  const arrived: Character = { ...relive.character, currentRoom: destination.roomId }
  deps.liveRegistry.register({ ...relive, character: arrived })
  deps.markCharacterDirty(moverId, arrived)

  return { type: 'world:room', ...projectRoomView(destination, deps, moverId) }
}

/** 시전자 레벨로 갈 수 있는 방이 하나도 없다 — 기준 월드에서는 생기지 않는 데이터 오류다. 시전·대화 실행기가 함께 쓴다. */
export function destinationMissingError(correlationId?: string): ServerEvent {
  return makeErrorEvent('internal', '이동할 방을 찾을 수 없습니다', correlationId)
}
