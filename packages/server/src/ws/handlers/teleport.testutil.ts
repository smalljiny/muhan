import { vi } from 'vitest'
import { SPELL_NO, type Character, type RoomNode, type ServerEvent } from 'shared'
import { CLERIC } from '../../combat/constants.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeRoom, roomFlags } from '../../world/roomFixtures.testutil.js'
import { RNOTEL } from '../../world/roomFlags.js'
import { knownSpells, nameOf } from '../castFixtures.testutil.js'
import { setupItemUse, type ItemUseHarness, type ItemUseSetupOptions } from './itemUse.testutil.js'

/**
 * 축지법 테스트 공용 장면(test-only) — 출발 방(이동 불가 플래그라 목적지 후보가 아니다)에 시전자·조력자·구경꾼이 있고,
 * 도착 방에는 다른 사람이 있다. 방 해석은 점유자를 따라가므로 이동 뒤에는 도착 방이 나온다.
 */

export const TELEPORT = nameOf(SPELL_NO.STELEP)
export const ALLY_ID = 'char-2'
export const WATCHER_ID = 'char-3'
/** 도착 방에 먼저 있던 사람. */
export const RESIDENT_ID = 'char-9'
export const DESTINATION_ID = 700

/** 보마진이 걸린 상태(활성 저항 버프). */
export const RESISTING: Partial<Character> = { buffs: { [SPELL_NO.SRMAGI]: { until: 10_000 } } }

export function makeAlly(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: ALLY_ID,
    name: '조력자',
    accountId: 'acc-2',
    level: 50,
    ...overrides,
  })
}

export function makeWatcher(): Character {
  return makeCharacter({ _id: WATCHER_ID, name: '구경꾼', accountId: 'acc-3' })
}

export function makeDestination(overrides: Partial<RoomNode> = {}): RoomNode {
  return makeRoom({
    roomId: DESTINATION_ID,
    name: '도착방',
    occupants: new Set([RESIDENT_ID]),
    ...overrides,
  })
}

export interface TeleportScene extends ItemUseHarness {
  /** 송신과 점유 이동을 일어난 순서대로 적은 기록 — `이벤트→받는 사람`, `leave:방`, `join:방`. */
  readonly timeline: string[]
}

/** 시전자는 불제자 레벨 50·도력 50·축지법 습득이다. `rooms`를 주지 않으면 도착 방 하나가 후보다. */
export function setupTeleport(options: ItemUseSetupOptions = {}): TeleportScene {
  const rooms = options.rooms ?? [makeDestination()]
  const h = setupItemUse({
    others: [makeAlly(), makeWatcher()],
    roomFlags: roomFlags(RNOTEL),
    ...options,
    rooms,
    character: {
      class: CLERIC,
      level: 50,
      mpCurrent: 50,
      spells: knownSpells(SPELL_NO.STELEP),
      ...options.character,
    },
  })
  vi.mocked(h.itemDeps.resolveRoom).mockImplementation((id) =>
    [h.room, ...rooms].find((room) => room.occupants.has(id)),
  )
  const timeline: string[] = []
  h.sendToCharacter.mockImplementation((id: string, event: ServerEvent) => {
    timeline.push(`${event.type}→${id}`)
  })
  h.relocate.broadcastLeave.mockImplementation((room) => {
    timeline.push(`leave:${String(room.roomId)}`)
  })
  h.relocate.broadcastJoin.mockImplementation((room) => {
    timeline.push(`join:${String(room.roomId)}`)
  })
  return { ...h, timeline }
}
