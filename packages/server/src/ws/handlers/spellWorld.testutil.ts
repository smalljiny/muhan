import { vi } from 'vitest'
import type { RoomNode } from 'shared'
import type { RelocateDeps } from '../../world/tryMove.js'
import type { SpellWorldDeps } from './combatHandlerDeps.js'

/** 시전 deps를 손으로 만드는 테스트의 주문 월드 묶음 — `rooms()`는 넘긴 방을 돌려주고 나머지 seam은 빈 spy다. */
export function makeSpellWorld(rooms: readonly RoomNode[] = []) {
  return {
    relocate: {
      broadcastLeave: vi.fn<RelocateDeps['broadcastLeave']>(),
      broadcastJoin: vi.fn<RelocateDeps['broadcastJoin']>(),
      onRoomLeft: vi.fn<RelocateDeps['onRoomLeft']>(),
      onRoomEntered: vi.fn<RelocateDeps['onRoomEntered']>(),
    },
    rooms: vi.fn<SpellWorldDeps['rooms']>(() => rooms),
    markObjectDirty: vi.fn<SpellWorldDeps['markObjectDirty']>(),
  } satisfies SpellWorldDeps
}
