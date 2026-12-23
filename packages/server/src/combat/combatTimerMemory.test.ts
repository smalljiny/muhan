import { beforeEach, describe, expect, it } from 'vitest'
import { makePlayer } from './combatTick.testutil.js'
import { createCombatTimerMemory, type CombatTimerMemory } from './combatTimerMemory.js'
import type { PlayerCombatState } from './playerState.js'

const NOW = 100
const ID = 'p1'

/** 만료 시각이 지금과 같으면 끝난 대기 넷. */
const WAITS = ['nextAttackAt', 'nextCastAt', 'nextKickAt', 'nextTurnAt'] as const
const ALL = [...WAITS, 'charmedUntil'] as const

/** 다섯 값이 모두 살아 있는 전투상태. */
const ALIVE = {
  nextAttackAt: NOW + 1,
  nextCastAt: NOW + 2,
  nextKickAt: NOW + 3,
  nextTurnAt: NOW + 4,
  charmedUntil: NOW + 5,
}

describe('createCombatTimerMemory', () => {
  let memory: CombatTimerMemory

  beforeEach(() => {
    memory = createCombatTimerMemory()
  })

  const remember = (over: Partial<PlayerCombatState>, now = NOW): void =>
    memory.remember(makePlayer({ characterId: ID, ...over }), now)

  describe('남은 값', () => {
    it.each(ALL)('%s가 지금보다 뒤면 그 값만 돌아온다', (field) => {
      remember({ [field]: NOW + 1 })
      expect(memory.take(ID, NOW)).toStrictEqual({ [field]: NOW + 1 })
    })

    it.each(ALL)('%s가 지금보다 앞이면 버린다', (field) => {
      remember({ [field]: NOW - 1 })
      expect(memory.size).toBe(0)
      expect(memory.take(ID, NOW)).toBeUndefined()
    })

    it.each(WAITS)('%s가 지금과 같으면 끝난 대기라 버린다', (field) => {
      remember({ [field]: NOW })
      expect(memory.take(ID, NOW)).toBeUndefined()
    })

    it('charmedUntil은 지금과 같아도 매혹 중이라 남는다', () => {
      remember({ charmedUntil: NOW })
      expect(memory.take(ID, NOW)).toStrictEqual({ charmedUntil: NOW })
    })

    it('charmedUntil 0은 지금이 0이어도 매혹이 아니라 버린다', () => {
      remember({ charmedUntil: 0 }, 0)
      expect(memory.size).toBe(0)
      expect(memory.take(ID, 0)).toBeUndefined()
    })

    it('섞여 있으면 남은 값만 온다', () => {
      remember({ ...ALIVE, nextCastAt: NOW, nextKickAt: NOW - 1 })
      expect(memory.take(ID, NOW)).toStrictEqual({
        nextAttackAt: ALIVE.nextAttackAt,
        nextTurnAt: ALIVE.nextTurnAt,
        charmedUntil: ALIVE.charmedUntil,
      })
    })

    it('다섯 값만 담고, 없던 선택 필드는 키를 만들지 않는다', () => {
      remember(ALIVE)
      expect(memory.take(ID, NOW)).toStrictEqual(ALIVE)

      remember({ nextAttackAt: NOW + 1 })
      const taken = memory.take(ID, NOW)
      expect(taken).not.toHaveProperty('nextKickAt')
      expect(taken).not.toHaveProperty('nextTurnAt')
    })
  })

  describe('꺼내기', () => {
    it('기록이 없으면 없음이다', () => {
      expect(memory.take(ID, NOW)).toBeUndefined()
    })

    it('꺼내면 지워져 두 번째는 없음이다', () => {
      remember(ALIVE)
      memory.take(ID, NOW)
      expect(memory.size).toBe(0)
      expect(memory.take(ID, NOW)).toBeUndefined()
    })

    it('기억한 뒤 만료된 값은 빠진다', () => {
      remember(ALIVE)
      expect(memory.take(ID, NOW + 3)).toStrictEqual({
        nextTurnAt: ALIVE.nextTurnAt,
        charmedUntil: ALIVE.charmedUntil,
      })
    })

    it('기억한 뒤 모두 만료됐으면 없음이고 기록도 지운다', () => {
      remember(ALIVE)
      expect(memory.take(ID, NOW + 6)).toBeUndefined()
      expect(memory.size).toBe(0)
    })
  })

  describe('기록', () => {
    it('다시 기억하면 새 값으로 바꾸고 옛 값을 섞지 않는다', () => {
      remember(ALIVE)
      remember({ nextCastAt: NOW + 9 })
      expect(memory.take(ID, NOW)).toStrictEqual({ nextCastAt: NOW + 9 })
    })

    it('모두 지난 상태를 기억하면 전에 있던 기록도 지운다', () => {
      remember(ALIVE)
      remember({})
      expect(memory.take(ID, NOW)).toBeUndefined()
    })

    it('캐릭터끼리 섞이지 않는다', () => {
      remember({ nextAttackAt: NOW + 1 })
      remember({ characterId: 'p2', nextAttackAt: NOW + 7 })
      expect(memory.size).toBe(2)
      expect(memory.take('p2', NOW)).toStrictEqual({ nextAttackAt: NOW + 7 })
      expect(memory.take(ID, NOW)).toStrictEqual({ nextAttackAt: NOW + 1 })
    })

    it('다른 캐릭터를 기억할 때 모두 만료된 기록만 버린다', () => {
      remember({ characterId: 'expired', nextAttackAt: NOW + 1 })
      remember({ characterId: 'partial', nextAttackAt: NOW + 1, nextTurnAt: NOW + 30 })
      expect(memory.size).toBe(2)

      remember({ nextAttackAt: NOW + 10 }, NOW + 5)

      expect(memory.size).toBe(2)
      expect(memory.take('expired', NOW)).toBeUndefined()
      expect(memory.take('partial', NOW + 5)).toStrictEqual({ nextTurnAt: NOW + 30 })
    })

    it('남은 값이 없는 캐릭터를 기억할 때도 만료된 기록을 버린다', () => {
      remember({ characterId: 'expired', nextAttackAt: NOW + 1 })
      remember({}, NOW + 5)
      expect(memory.size).toBe(0)
    })

    it('기억한 뒤 원래 전투상태를 바꿔도 기록은 그대로다', () => {
      const state = makePlayer({ characterId: ID, ...ALIVE })
      memory.remember(state, NOW)
      state.nextAttackAt = NOW + 99
      state.charmedUntil = 0
      expect(memory.take(ID, NOW)).toStrictEqual(ALIVE)
    })
  })
})
