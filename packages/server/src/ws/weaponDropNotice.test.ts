import { describe, it, expect } from 'vitest'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { makeOutcome } from './combatRoundNotifier.testutil.js'
import { weaponDropEvents } from './weaponDropNotice.js'

describe('weaponDropEvents', () => {
  it('떨어뜨린 무기가 있으면 소지품 변경과 떨굼 알림을 차례로 돌려준다', () => {
    const droppedWeapon = makeObjectInstance({ _id: 'obj-sword', name: '장검' })

    expect(weaponDropEvents(makeOutcome({ droppedWeapon }))).toEqual([
      {
        type: 'inventory:updated',
        items: [{ id: 'obj-sword', name: '장검', equipped: false, slot: null }],
      },
      { type: 'combat:weaponDropped' },
    ])
  })

  it('떨어뜨린 무기가 없으면 빈 배열이다', () => {
    expect(weaponDropEvents(makeOutcome())).toEqual([])
  })
})
