import { describe, it, expect } from 'vitest'
import type { BankCommand, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import { OEVENT } from '../../items/flags.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { RBANK } from '../../world/roomFlags.js'
import { flagsHex, makeRoom, roomFlags } from '../../world/roomFixtures.testutil.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import { createBankHandler } from './bankCommand.js'
import {
  ACCOUNT_ID,
  CHAR_ID,
  actor,
  retrieve,
  settle,
  setupBank,
  store,
} from './bankCommand.testutil.js'

/**
 * 보관·받아 관찰 통지의 방(bank-vault-followups 스펙 §3.3, D3·D4).
 *
 * 원본은 명령과 통지가 같은 순간이라 통지가 늘 명령한 은행에 나간다(bank.c:181·:252·:475·:583). 포트는 보관함을
 * 읽는 동안 행위자가 다른 방으로 갈 수 있다. 그래도 통지는 은행에만 나가고 명령은 그대로 적용된다.
 */

const BANK_ROOM_ID = 1027
const STREET_ROOM_ID = 1028
const BANK_OBSERVER = 'bank-observer'
const STREET_OBSERVER = 'street-observer'

const sword = makeObjectInstance({ _id: 'o-sword', name: '장검', keys: ['장검'] })
const shield = makeObjectInstance({ _id: 'o-shield', name: '방패', keys: ['방패'] })
const charm = makeObjectInstance({
  _id: 'o-charm',
  name: '부적',
  keys: ['부적'],
  flags: flagsHex(OEVENT),
})

const toBank = { owner: { type: 'bank', id: ACCOUNT_ID } }
const toCharacter = { owner: { type: 'character', id: CHAR_ID } }

interface RoomCase {
  readonly label: string
  readonly command: BankCommand
  readonly inventory: readonly ObjectInstance[]
  readonly vault: readonly ObjectInstance[]
  /** 적용 뒤 소지품 id. */
  readonly inventoryAfter: readonly string[]
  /** 적용 뒤 물건마다 저장 대기 문서가 지닐 값 — 새 주인이나 툼스톤. */
  readonly pendingAfter: Readonly<Record<string, object>>
  readonly result: ServerEvent
  readonly observed: { readonly action: 'store' | 'retrieve'; readonly items: string[] }
}

const CASES: readonly RoomCase[] = [
  {
    label: '보관물 X',
    command: store('장검'),
    inventory: [shield, sword],
    vault: [],
    inventoryAfter: ['o-shield'],
    pendingAfter: { 'o-sword': toBank },
    result: { type: 'bank:result', action: 'store', items: ['장검'] },
    observed: { action: 'store', items: ['장검'] },
  },
  {
    label: '보관물 모두',
    command: store({ all: true }),
    inventory: [shield, sword],
    vault: [],
    inventoryAfter: [],
    pendingAfter: { 'o-shield': toBank, 'o-sword': toBank },
    result: { type: 'bank:result', action: 'store', items: ['방패', '장검'] },
    observed: { action: 'store', items: ['방패', '장검'] },
  },
  {
    label: '받아 X',
    command: retrieve('장검'),
    inventory: [],
    vault: [shield, sword],
    inventoryAfter: ['o-sword'],
    pendingAfter: { 'o-sword': toCharacter },
    result: { type: 'bank:result', action: 'retrieve', items: ['장검'] },
    observed: { action: 'retrieve', items: ['장검'] },
  },
  {
    label: '받아 모두',
    command: retrieve({ all: true }),
    inventory: [],
    vault: [shield, sword],
    inventoryAfter: ['o-shield', 'o-sword'],
    pendingAfter: { 'o-shield': toCharacter, 'o-sword': toCharacter },
    result: { type: 'bank:result', action: 'retrieve', items: ['방패', '장검'] },
    observed: { action: 'retrieve', items: ['방패', '장검'] },
  },
  {
    label: '받아 X(사라지는 이벤트 물건)',
    command: retrieve('부적'),
    inventory: [],
    vault: [charm],
    inventoryAfter: [],
    pendingAfter: { 'o-charm': { deleted: true } },
    result: { type: 'bank:result', action: 'retrieve', items: ['부적'], vanished: ['부적'] },
    observed: { action: 'retrieve', items: ['부적'] },
  },
]

/** 실제 이동처럼 두 방의 점유자와 라이브 `currentRoom`을 함께 바꾼다. */
function moveActor(registry: LiveCharacterRegistry, from: RoomNode, to: RoomNode): void {
  const live = registry.get(CHAR_ID)
  if (live === undefined) throw new Error('라이브 엔트리가 없다')
  from.occupants.delete(CHAR_ID)
  to.occupants.add(CHAR_ID)
  registry.register({ ...live, character: { ...live.character, currentRoom: to.roomId } })
}

/** 명령을 끝까지 돌리고 수신자별 이벤트를 모은다. `leave`면 보관함을 읽는 동안 옆방으로 옮긴다. */
async function runCase(testCase: RoomCase, leave: boolean) {
  const h = setupBank({
    character: { currentRoom: BANK_ROOM_ID },
    inventory: testCase.inventory,
    vault: testCase.vault,
  })
  const bank = makeRoom({
    roomId: BANK_ROOM_ID,
    flags: roomFlags(RBANK),
    occupants: new Set([CHAR_ID, BANK_OBSERVER]),
  })
  const street = makeRoom({ roomId: STREET_ROOM_ID, occupants: new Set([STREET_OBSERVER]) })
  const rooms = new Map([bank, street].map((room) => [room.roomId, room]))
  const log: { readonly id: string; readonly event: ServerEvent }[] = []
  const sendToCharacter = (id: string, event: ServerEvent): void => {
    log.push({ id, event })
  }
  const handler = createBankHandler({
    ...h.deps,
    resolveRoom: (id) => {
      const live = h.registry.get(id)
      return live === undefined ? undefined : rooms.get(live.character.currentRoom)
    },
    sendToCharacter,
    sendToRoom: createRoomBroadcast({ sendToCharacter, logger: h.logger }),
    findObjectsByOwner: async (owner) => {
      if (leave) moveActor(h.registry, bank, street)
      return h.findObjectsByOwner(owner)
    },
  })

  expect(handler(testCase.command, actor)).toBeUndefined()
  await settle()

  return {
    h,
    eventsOf: (id: string) => log.filter((entry) => entry.id === id).map(({ event }) => event),
  }
}

function observedEvent(testCase: RoomCase): ServerEvent {
  return {
    type: 'bank:observed',
    action: testCase.observed.action,
    actor: { characterId: CHAR_ID, name: '테스토스' },
    items: testCase.observed.items,
  }
}

describe('보관함을 읽는 동안 방을 옮긴 명령', () => {
  it.each(CASES)('$label: 통지는 명령한 은행에만 나간다', async (testCase) => {
    const { h, eventsOf } = await runCase(testCase, true)

    expect(h.registry.get(CHAR_ID)?.character.currentRoom).toBe(STREET_ROOM_ID)
    expect(eventsOf(STREET_OBSERVER)).toEqual([])
    expect(eventsOf(BANK_OBSERVER)).toEqual([observedEvent(testCase)])
  })

  it.each(CASES)('$label: 물건은 옮겨지고 본인 결과가 온다', async (testCase) => {
    const { h, eventsOf } = await runCase(testCase, true)

    expect(h.inventoryIds()).toEqual(testCase.inventoryAfter)
    for (const [id, expected] of Object.entries(testCase.pendingAfter)) {
      expect(h.pendingObject(id)).toMatchObject(expected)
    }
    expect(eventsOf(CHAR_ID)).toContainEqual(testCase.result)
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})

describe('방을 옮기지 않은 명령', () => {
  it.each(CASES)('$label: 통지는 은행에 나가고 본인 결과가 온다', async (testCase) => {
    const { h, eventsOf } = await runCase(testCase, false)

    expect(eventsOf(BANK_OBSERVER)).toEqual([observedEvent(testCase)])
    expect(eventsOf(STREET_OBSERVER)).toEqual([])
    expect(h.inventoryIds()).toEqual(testCase.inventoryAfter)
    expect(eventsOf(CHAR_ID)).toContainEqual(testCase.result)
  })
})
