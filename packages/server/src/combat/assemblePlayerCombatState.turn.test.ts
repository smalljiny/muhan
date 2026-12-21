import { describe, it, expect } from 'vitest'
import { assemblePlayerCombatState, toCarry } from './assemblePlayerCombatState.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'

/**
 * 대기 공유 기술 슬롯(LT_TURNS, `nextTurnAt?`)의 재조립 carry — turn-cooldown-skills D8.
 * 부재 = 0이고, 부재면 carry에도 키를 만들지 않는다(기존 `toCarry` 결과·리터럴 불변). 저장하지 않는다.
 */

const live: LiveCharacter = { character: makeCharacter(), inventory: [] }

describe('nextTurnAt carry', () => {
  it('최초 조립 결과에는 nextTurnAt 키가 없다(부재 = 0)', () => {
    const state = assemblePlayerCombatState(live, '')
    expect('nextTurnAt' in state).toBe(false)
    expect(state.nextTurnAt ?? 0).toBe(0)
  })

  it('nextTurnAt이 있는 상태의 toCarry 결과에 nextTurnAt이 있고 재조립 상태에 이어진다', () => {
    const registered = { ...assemblePlayerCombatState(live, ''), nextTurnAt: 130 }
    const carry = toCarry(registered)
    expect(carry.nextTurnAt).toBe(130)
    const rebuilt = assemblePlayerCombatState(live, '', carry)
    expect(rebuilt.nextTurnAt).toBe(130)
  })

  it('nextTurnAt 없는 상태의 toCarry 결과에는 nextTurnAt 키가 없다', () => {
    const carry = toCarry(assemblePlayerCombatState(live, ''))
    expect('nextTurnAt' in carry).toBe(false)
  })

  it('nextKickAt만 있는 상태의 carry에는 nextTurnAt 키가 없다', () => {
    const carry = toCarry({ ...assemblePlayerCombatState(live, ''), nextKickAt: 105 })
    expect(carry.nextKickAt).toBe(105)
    expect('nextTurnAt' in carry).toBe(false)
  })

  it('nextTurnAt·nextKickAt·nextAttackAt은 서로 독립으로 이어진다', () => {
    const registered = {
      ...assemblePlayerCombatState(live, ''),
      nextKickAt: 105,
      nextTurnAt: 130,
    }
    registered.nextAttackAt = 200
    const rebuilt = assemblePlayerCombatState(live, '', toCarry(registered))
    expect(rebuilt.nextAttackAt).toBe(200)
    expect(rebuilt.nextKickAt).toBe(105)
    expect(rebuilt.nextTurnAt).toBe(130)
  })

  it('nextTurnAt 변경이 nextKickAt·nextAttackAt을 바꾸지 않는다', () => {
    const registered = { ...assemblePlayerCombatState(live, ''), nextKickAt: 105, nextTurnAt: 130 }
    registered.nextTurnAt = 160
    const rebuilt = assemblePlayerCombatState(live, '', toCarry(registered))
    expect(rebuilt.nextTurnAt).toBe(160)
    expect(rebuilt.nextKickAt).toBe(105)
    expect(rebuilt.nextAttackAt).toBe(0)
  })
})
