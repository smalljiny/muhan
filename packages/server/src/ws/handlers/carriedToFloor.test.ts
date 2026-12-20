import { describe, it, expect } from 'vitest'
import type { ClientCommand, ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { toFloorItem } from '../../items/toFloorItem.js'
import { makeItem } from '../../world/roomFixtures.testutil.js'
import { normalizeHandlerEvents } from '../router.js'
import { createDropHandler } from './drop.js'
import { ACTOR, setupItemHandler } from './itemHandler.testutil.js'

/**
 * `moveCarriedToFloor` 바닥 삽입 순서 — 오라클 `add_obj_rom`처럼 (이름 EUC-KR 바이트, adjustment) 순으로 "새
 * 아이템보다 큰 첫 원소" 앞에 넣는다(스펙 목표 2, D9). 일반 방 버리기(`drop.ts`)를 통해 본다.
 */

const SWORD_ID = '650000000000000000000aaa'
const BY_NAME: ClientCommand = { type: 'item:drop', target: '장검', id: 'c1' }

function sword(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: SWORD_ID, name: '장검', keys: ['검'], ...overrides })
}

describe('moveCarriedToFloor — 이름 순서 삽입', () => {
  it('더 큰 첫 바닥 아이템 앞에 넣고 world:room도 그 순서다', () => {
    const h = setupItemHandler({ inventory: [sword()] })
    const shield = makeItem('i-shield', '방패')
    const bow = makeItem('i-bow', '활')
    h.room.items.push(shield, bow)

    const events = normalizeHandlerEvents(createDropHandler(h.deps)(BY_NAME, ACTOR))

    expect(h.room.items).toEqual([shield, toFloorItem(sword(), `drop:${SWORD_ID}`), bow])
    expect(events.at(-1)).toMatchObject({
      type: 'world:room',
      items: [
        { instanceId: 'i-shield', name: '방패' },
        { instanceId: `drop:${SWORD_ID}`, name: '장검' },
        { instanceId: 'i-bow', name: '활' },
      ],
    })
  })

  it('목록이 정렬돼 있지 않아도 앞에서부터 처음 만나는 더 큰 원소 앞에 넣는다', () => {
    const h = setupItemHandler({ inventory: [sword()] })
    const helm = makeItem('i-helm', '투구')
    const mask = makeItem('i-mask', '가면')
    h.room.items.push(helm, mask)

    createDropHandler(h.deps)(BY_NAME, ACTOR)

    expect(h.room.items.map((item) => item.instanceId)).toEqual([
      `drop:${SWORD_ID}`,
      'i-helm',
      'i-mask',
    ])
  })

  it('같은 이름이면 adjustment가 더 큰 원소 앞, 같거나 작은 원소 뒤에 넣는다', () => {
    const h = setupItemHandler({ inventory: [sword({ adjustment: 1 })] })
    const low = makeItem('i-low', '장검', undefined, [], { adjustment: 1 })
    const high = makeItem('i-high', '장검', undefined, [], { adjustment: 2 })
    h.room.items.push(low, high)

    createDropHandler(h.deps)(BY_NAME, ACTOR)

    expect(h.room.items.map((item) => item.instanceId)).toEqual([
      'i-low',
      `drop:${SWORD_ID}`,
      'i-high',
    ])
  })
})
