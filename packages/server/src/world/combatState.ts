import type { CombatStateEvent, RoomNode } from 'shared'
import { isFightingInRoom } from './moveGates.js'

/** 본인의 싸움 상태 — `combat:state`가 싣는 값이다. */
export type CombatState = Omit<CombatStateEvent, 'type'>

/**
 * 방에서 본인의 싸움 상태를 정한다. `fighting`은 이동과 도망을 가르는 `isFightingInRoom` 그대로다. 상대는 나를 적으로
 * 둔 몬스터 가운데 보이는 것만 방의 몬스터 차례로 싣는다. 보이지 않는 상대뿐이면 참이고 상대는 비었다.
 *
 * @param visibleCreatureIds 본인에게 보이는 몬스터의 id(`roomView.ts`의 `visibleCreatureIds`). 싸울 때만 부른다.
 */
export function combatStateOf(
  room: RoomNode,
  characterId: string,
  visibleCreatureIds: () => ReadonlySet<string>,
): CombatState {
  if (!isFightingInRoom(room, characterId)) return { fighting: false, opponentIds: [] }
  const visible = visibleCreatureIds()
  return {
    fighting: true,
    opponentIds: room.creatures
      .filter(({ enemies, instanceId }) => enemies.includes(characterId) && visible.has(instanceId))
      .map(({ instanceId }) => instanceId),
  }
}
