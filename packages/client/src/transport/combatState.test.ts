import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { nextCombatState, type CombatState } from './combatState'

// 본인의 싸움 상태 전이(combat-state-notice 스펙 §3.4).

const stateEvent = (fighting: boolean, ...opponentIds: string[]): ServerEvent => ({
  type: 'combat:state',
  fighting,
  opponentIds,
})
const FIGHTING: CombatState = { fighting: true, opponentIds: ['m1', 'm2'] }

describe('nextCombatState', () => {
  it('상태를 받으면 이벤트의 종류를 뺀 값을 안다', () => {
    expect(nextCombatState(null, stateEvent(true, 'm1', 'm2'))).toStrictEqual(FIGHTING)
    expect(nextCombatState(null, stateEvent(false))).toStrictEqual({
      fighting: false,
      opponentIds: [],
    })
  })

  it.each<[string, ServerEvent, CombatState]>([
    ['싸움이 끝남', stateEvent(false), { fighting: false, opponentIds: [] }],
    ['상대가 줄어듦', stateEvent(true, 'm2'), { fighting: true, opponentIds: ['m2'] }],
    [
      '상대의 차례만 다름',
      stateEvent(true, 'm2', 'm1'),
      { fighting: true, opponentIds: ['m2', 'm1'] },
    ],
    ['보이는 상대가 없어짐', stateEvent(true), { fighting: true, opponentIds: [] }],
  ])('앞의 값을 통째로 바꾼다: %s', (_label, event, expected) => {
    expect(nextCombatState(FIGHTING, event)).toStrictEqual(expected)
  })

  it('상대가 없는 채로 싸움 여부만 달라도 바꾼다', () => {
    expect(nextCombatState({ fighting: true, opponentIds: [] }, stateEvent(false))).toStrictEqual({
      fighting: false,
      opponentIds: [],
    })
  })

  it('값이 같으면 앞의 객체를 그대로 둔다', () => {
    expect(nextCombatState(FIGHTING, stateEvent(true, 'm1', 'm2'))).toBe(FIGHTING)
  })

  it('캐릭터로 들어가면 같은 캐릭터여도 모른다', () => {
    const entered: ServerEvent = { type: 'session:entered', characterId: 'c1' }
    expect(nextCombatState(FIGHTING, entered, 'c1')).toBeNull()
  })

  it('같은 캐릭터로 재개하면 그대로고, 다른 캐릭터이거나 직전 캐릭터를 모르면 모른다', () => {
    const resumed: ServerEvent = { type: 'session:resumed', characterId: 'c1' }
    expect(nextCombatState(FIGHTING, resumed, 'c1')).toBe(FIGHTING)
    expect(nextCombatState(FIGHTING, resumed, 'c2')).toBeNull()
    expect(nextCombatState(FIGHTING, resumed)).toBeNull()
  })

  it('다른 이벤트로는 바꾸지 않는다', () => {
    const echo: ServerEvent = { type: 'debug:echo:result', text: '퐁' }
    expect(nextCombatState(FIGHTING, echo, 'c1')).toBe(FIGHTING)
    expect(nextCombatState(null, echo, 'c1')).toBeNull()
  })
})
