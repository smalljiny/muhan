import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { clearsTransientError } from '../transport/errorLifetime'
import { isCombatLogEvent } from './combatLogFilter'
import { describeEvent } from './describeEvent'

type CombatRoundEvent = Extract<ServerEvent, { type: 'combat:round' }>

const MELEE = {
  kind: 'melee',
  hit: true,
  damage: 30,
  critical: false,
  fumble: false,
  expDrained: null,
} as const

function round(overrides: Partial<Omit<CombatRoundEvent, 'type'>>): CombatRoundEvent {
  return {
    type: 'combat:round',
    creatureInstanceId: 'm1',
    creatureName: '이시스',
    received: MELEE,
    counter: null,
    monsterDied: false,
    youDied: false,
    ...overrides,
  }
}

const OBSERVED: ServerEvent = {
  type: 'combat:drainObserved',
  creature: { instanceId: 'm1', name: '이시스' },
  target: { characterId: 'c1', name: '홍길동' },
}

describe('combat:round의 흡수 조각', () => {
  it.each([
    ['잃은 양', 200, '이시스 · 피격 30 · 경험치 200 흡수당함'],
    ['발동했지만 잃을 경험치가 없음', 0, '이시스 · 피격 30 · 경험치 0 흡수당함'],
    ['발동하지 않음', null, '이시스 · 피격 30'],
  ])('%s', (_label, expDrained, expected) => {
    expect(describeEvent(round({ received: { ...MELEE, expDrained } }))).toBe(expected)
  })

  it('피격 바로 뒤, 반격·처치·사망 앞에 놓인다', () => {
    const event = round({
      received: { ...MELEE, critical: true, expDrained: 200 },
      counter: {
        hit: true,
        damage: 5,
        critical: false,
        fumble: false,
        targetHealth: { cells: 8, tier: 'yellow' },
      },
      monsterDied: true,
      youDied: true,
    })
    expect(describeEvent(event)).toBe(
      '이시스 · 피격 30 치명 · 경험치 200 흡수당함 · 반격 5 · 처치 · 사망',
    )
  })

  it('시전과 반격만 한 라운드에는 없다', () => {
    expect(describeEvent(round({ received: { kind: 'cast', damage: 7 } }))).toBe('이시스 · 주문 7')
    expect(describeEvent(round({ received: null }))).toBe('이시스')
  })
})

describe('combat:drainObserved', () => {
  it('흡수 사실만 한 문장으로 쓴다', () => {
    expect(describeEvent(OBSERVED)).toBe('이시스가 홍길동의 경험치를 갉아먹습니다!')
  })

  it('전투 탭에 보이고 일시 오류를 지우지 않는다', () => {
    expect(isCombatLogEvent(OBSERVED)).toBe(true)
    expect(clearsTransientError(OBSERVED.type)).toBe(false)
  })
})
