import { describe, it, expect, vi } from 'vitest'
import type { ItemInstance, RoomNode, ServerEvent } from 'shared'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeItem, makeRoom, makeRoomViewSources } from '../../world/roomFixtures.testutil.js'
import { F_SET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { normalizeHandlerEvents } from '../router.js'
import { createGetHandler, type GetHandlerDeps } from './get.js'

/**
 * item:get 관찰 통지의 투명 필터(스펙 G1, §3.3, D1). 줍는 사람이 관찰자에게 `isInvisibleTo`면 그 관찰자는
 * `item:observed`를 받지 않는다(#229 D13 방식). 2단계 `world:room`은 그대로 받는다. 감지(PDINVI) 관찰자와
 * 투명하지 않은 줍는 사람의 동작은 지금과 같다.
 *
 * get.test.ts(960줄)에 더하지 않고 파일을 나눴다. 픽스처는 이 파일 안에 작게 다시 만든다.
 */

const NOW = 100
const PICKER = 'char-1'
const OBSERVER = 'char-2'
const SEER = 'char-3'
const MONEY_TYPE = 10

const INVISIBLE_FLAGS = F_SET('', PINVIS)
const SEER_FLAGS = F_SET('', PDINVI)

/** 템플릿 0 미러 금화(별칭 동전, type 10). */
function makeCoin(): ItemInstance {
  return { ...makeItem('i-coin', '37냥'), keys: ['동전'], type: MONEY_TYPE, value: 37 }
}

/** 일반 아이템(장검, type 1). */
function makeSword(): ItemInstance {
  return { ...makeItem('i-sword', '장검'), type: 1, weight: 10, value: 200 }
}

function setup(item: ItemInstance, pickerInvisible: boolean) {
  const registry = createLiveCharacterRegistry()
  registry.register({
    character: makeCharacter({ _id: PICKER, name: '무한도사', gold: 100, currentRoom: 1 }),
    inventory: [],
  })
  const room: RoomNode = makeRoom({
    items: [item],
    occupants: new Set([PICKER, OBSERVER, SEER]),
  })
  const flags: Readonly<Record<string, string>> = {
    [PICKER]: pickerInvisible ? INVISIBLE_FLAGS : '',
    [SEER]: SEER_FLAGS,
  }
  const sendToRoom = vi.fn<SendToRoom>()
  let seq = 0
  const deps: GetHandlerDeps = {
    liveRegistry: registry,
    resolveRoom: () => room,
    now: () => NOW,
    markCharacterDirty: vi.fn(),
    markCharacterDirtyRelocating: vi.fn(),
    combatRegistry: createCombatRegistry(),
    markObjectDirty: vi.fn(),
    newObjectId: () => {
      seq += 1
      return `65000000000000000000000${seq}`
    },
    ...makeRoomViewSources(),
    resolveCharacterName: () => '무한도사',
    resolveActorFlags: (id) => flags[id] ?? '',
    sendToRoom,
    releaseStealth: vi.fn(),
    logger: { error: vi.fn() },
  }
  return { deps, sendToRoom }
}

/** 송신기 호출들을 `recipientId` 기준으로 풀어 실제로 받을 이벤트 type 목록을 돌려준다. */
function receivedTypes(sendToRoom: ReturnType<typeof setup>['sendToRoom'], recipientId: string) {
  return sendToRoom.mock.calls
    .filter(([, , exclude]) => exclude?.has(recipientId) !== true)
    .map(([, event]) => (typeof event === 'function' ? event(recipientId) : event))
    .filter((event): event is ServerEvent => event !== undefined)
    .map((event) => event.type)
}

const CASES = [
  { label: '금화', item: makeCoin, target: '동전' },
  { label: '일반 아이템', item: makeSword, target: '장검' },
] as const

describe.each(CASES)('createGetHandler — 투명 줍는 사람의 관찰 통지($label)', ({ item, target }) => {
  function pick(pickerInvisible: boolean) {
    const h = setup(item(), pickerInvisible)
    const events = normalizeHandlerEvents(
      createGetHandler(h.deps)(
        { type: 'item:get', target },
        { accountId: 'acc-1', characterId: PICKER },
      ),
    )
    return { ...h, events }
  }

  it('줍는 사람이 투명하면 비감지 관찰자는 item:observed를 받지 않고 world:room만 받는다', () => {
    const { sendToRoom, events } = pick(true)

    expect(events.some((event) => event.type === 'error')).toBe(false)
    expect(receivedTypes(sendToRoom, OBSERVER)).toEqual(['world:room'])
  })

  it('줍는 사람이 투명해도 감지(PDINVI) 관찰자는 item:observed를 받는다', () => {
    const { sendToRoom } = pick(true)

    expect(receivedTypes(sendToRoom, SEER)).toEqual(['item:observed', 'world:room'])
  })

  it('줍는 사람이 투명하지 않으면 모든 관찰자가 item:observed를 받는다(회귀)', () => {
    const { sendToRoom } = pick(false)

    expect(receivedTypes(sendToRoom, OBSERVER)).toEqual(['item:observed', 'world:room'])
    expect(receivedTypes(sendToRoom, SEER)).toEqual(['item:observed', 'world:room'])
  })
})
