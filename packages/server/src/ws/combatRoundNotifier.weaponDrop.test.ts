import { describe, it, expect } from 'vitest'
import type { ObjectInstance, ServerEvent } from 'shared'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { DEFAULT_REVIVE_ROOM } from '../progression/death.js'
import { createCombatRoundNotifier } from './combatRoundNotifier.js'
import {
  fightRoom,
  makeOutcome,
  makeReport,
  makeState,
  reviveRoom,
  setup,
} from './combatRoundNotifier.testutil.js'
import { weaponDropEvents } from './weaponDropNotice.js'

/** 라운드 통지기 2단계의 무기 떨굼 알림 — 떨어뜨린 본인의 `combat:round` 바로 뒤에 보내는지와 실패 격리를 본다. */

const t1Sword = makeObjectInstance({ _id: 'sword-t1', name: '장검' })
const c1Blade = makeObjectInstance({ _id: 'blade-c1', name: '단도' })

function counter(characterId: string, droppedWeapon: ObjectInstance | null) {
  const fumble = droppedWeapon !== null
  return {
    characterId,
    outcome: makeOutcome({ damage: fumble ? 0 : 5, fumble, droppedWeapon }),
    creatureHpAfter: fumble ? 100 : 95,
  }
}

/** t1은 표적이고 라운드 뒤 체력이 `targetHp`다. c1은 상태가 그대로인 반격자, o1은 구경꾼이다. */
function scene(targetHp: number) {
  const room = fightRoom('t1', 'c1', 'o1')
  const h = setup([room])
  h.place('t1', { hp: 50, mp: 10 })
  h.place('c1', { hp: 40, mp: 5 })
  h.place('o1', { hp: 60, mp: 0 })
  h.combatRegistry.register(makeState('t1', targetHp, 10))
  h.combatRegistry.register(makeState('c1', 40, 5))
  return { h, room, notify: createCombatRoundNotifier(h.deps) }
}

describe('라운드 통지기 — 무기 떨굼 알림', () => {
  it('체력이 바뀐 사람은 라운드 결과와 스탯 사이에 두 알림을 받는다', () => {
    const { h, room, notify } = scene(30)

    notify(makeReport(room, { counters: [counter('t1', t1Sword)] }))

    expect(h.order()).toEqual([
      'combat:round>t1',
      'inventory:updated>t1',
      'combat:weaponDropped>t1',
      'character:stats>t1',
    ])
    expect(h.sent.slice(1, 3).map((s) => s.event)).toEqual(
      weaponDropEvents({ droppedWeapon: t1Sword }, { refresh: true }),
    )
  })

  it('체력·도력·경험치가 그대로인 사람은 두 알림을 받고 스탯은 받지 않는다', () => {
    const { h, room, notify } = scene(50)

    notify(makeReport(room, { counters: [counter('t1', t1Sword)] }))

    expect(h.order()).toEqual([
      'combat:round>t1',
      'inventory:updated>t1',
      'combat:weaponDropped>t1',
    ])
  })

  it('같은 라운드에 죽으면 사망 공지·부활 방·사망 소지품보다 먼저 받는다', () => {
    const from = fightRoom()
    const h = setup([from, reviveRoom('t1')])
    h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
    h.combatRegistry.register(makeState('t1', 200, 40))

    createCombatRoundNotifier(h.deps)(
      makeReport(from, { counters: [counter('t1', t1Sword)], playerDeaths: ['t1'] }),
    )

    expect(h.order()).toEqual([
      'combat:round>t1',
      'inventory:updated>t1',
      'combat:weaponDropped>t1',
      'character:stats>t1',
      'chat:notice>t1',
      'world:room>t1',
      'inventory:snapshot>t1',
    ])
  })

  it('여러 명이 반격하면 떨어뜨린 본인만 받는다', () => {
    const { h, room, notify } = scene(30)

    notify(makeReport(room, { counters: [counter('c1', c1Blade), counter('t1', null)] }))

    expect(h.order()).toEqual([
      'combat:round>t1',
      'combat:round>c1',
      'inventory:updated>c1',
      'combat:weaponDropped>c1',
      'character:stats>t1',
    ])
  })

  it.each<{ failing: ServerEvent['type']; step: string }>([
    { failing: 'combat:round', step: 'round' },
    { failing: 'inventory:updated', step: 'weapon-drop' },
    { failing: 'combat:weaponDropped', step: 'weapon-drop' },
  ])('한 사람의 $failing 전송이 던져도 나머지는 모두 보낸다', ({ failing, step }) => {
    const { h, room, notify } = scene(30)
    const err = new Error('socket closed')
    h.deps.sendToCharacter.mockImplementation((to, event) => {
      if (to === 't1' && event.type === failing) throw err
      h.sent.push({ to, event })
    })

    notify(makeReport(room, { counters: [counter('c1', c1Blade), counter('t1', t1Sword)] }))

    expect(h.order()).toEqual(
      [
        'combat:round>t1',
        'inventory:updated>t1',
        'combat:weaponDropped>t1',
        'combat:round>c1',
        'inventory:updated>c1',
        'combat:weaponDropped>c1',
        'character:stats>t1',
      ].filter((entry) => entry !== `${failing}>t1`),
    )
    expect(h.logger.error).toHaveBeenCalledExactlyOnceWith(
      { err, characterId: 't1', step },
      expect.any(String),
    )
  })
})
