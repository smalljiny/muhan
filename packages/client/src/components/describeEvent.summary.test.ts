import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import { makeStats, statsEvent } from '../test/statsFixtures.testutil'
import { describeEvent } from './describeEvent'

// describeEvent의 #61 요약 규칙(공격 결과·수련 한 줄 요약, 스탯 스냅샷 로그 줄 생략) 테스트.

type ProgressTrainedEvent = Extract<ServerEvent, { type: 'progress:trained' }>
type CombatAttackedEvent = Extract<ServerEvent, { type: 'combat:attacked' }>
type WireAttack = CombatAttackedEvent['attacks'][number]

function strike(overrides: Partial<WireAttack> = {}): WireAttack {
  return {
    hit: true,
    damage: 5,
    critical: false,
    fumble: false,
    durabilityHit: false,
    weaponDropped: false,
    ...overrides,
  }
}

function attacked(overrides: Partial<CombatAttackedEvent> = {}): CombatAttackedEvent {
  return {
    type: 'combat:attacked',
    targetInstanceId: 'm1',
    targetName: '생쥐',
    hit: true,
    damage: 5,
    critical: false,
    fumble: false,
    died: false,
    attacks: [strike()],
    targetHealth: { cells: 8, tier: 'yellow' },
    ...overrides,
  }
}

function trained(overrides: Partial<ProgressTrainedEvent> = {}): ProgressTrainedEvent {
  return {
    type: 'progress:trained',
    level: 6,
    levelsGained: 1,
    experience: 1200,
    gold: 300,
    hpCurrent: 40,
    mpCurrent: 12,
    stats: [10, 11, 12, 13, 14],
    prestige: 'none',
    ...overrides,
  }
}

describe('describeEvent combat:attacked', () => {
  it('명중이면 "당신 → <대상> · 피해 <damage>"로 요약한다', () => {
    expect(describeEvent(attacked())).toBe('당신 → 생쥐 · 피해 5')
  })

  it('치명타면 피해 뒤에 "치명"을 붙인다', () => {
    expect(describeEvent(attacked({ critical: true, attacks: [strike({ critical: true })] }))).toBe(
      '당신 → 생쥐 · 피해 5 치명',
    )
  })

  it('전부 빗맞으면 "빗나감"으로 쓴다', () => {
    expect(
      describeEvent(
        attacked({
          hit: false,
          damage: 0,
          attacks: [strike({ hit: false, damage: 0 })],
          targetHealth: null,
        }),
      ),
    ).toBe('당신 → 생쥐 · 빗나감')
  })

  it('타격 중 하나라도 무기를 떨구면 "무기 떨굼"을 붙인다', () => {
    expect(describeEvent(attacked({ attacks: [strike(), strike({ weaponDropped: true })] }))).toBe(
      '당신 → 생쥐 · 피해 5 · 무기 떨굼',
    )
  })

  it('top-level fumble이면 "실수"를 붙인다', () => {
    expect(describeEvent(attacked({ fumble: true }))).toBe('당신 → 생쥐 · 피해 5 · 실수')
  })

  it('대상이 죽으면 "처치"를 붙인다', () => {
    expect(describeEvent(attacked({ died: true }))).toBe('당신 → 생쥐 · 피해 5 · 처치')
  })

  it('durabilityHit만으로는 아무 세그먼트도 붙이지 않는다', () => {
    expect(describeEvent(attacked({ attacks: [strike({ durabilityHit: true })] }))).toBe(
      '당신 → 생쥐 · 피해 5',
    )
  })

  it('모두 겹치면 결과 → 무기 떨굼 → 실수 → 처치 순서로 잇는다', () => {
    const event = attacked({
      damage: 9,
      critical: true,
      fumble: true,
      died: true,
      attacks: [strike({ damage: 9, critical: true, weaponDropped: true })],
    })

    expect(describeEvent(event)).toBe('당신 → 생쥐 · 피해 9 치명 · 무기 떨굼 · 실수 · 처치')
  })
})

describe('describeEvent progress:trained', () => {
  it('한 레벨 오르면 "[수련] 레벨 <level> (+1)"로 요약한다', () => {
    expect(describeEvent(trained({ level: 6, levelsGained: 1 }))).toBe('[수련] 레벨 6 (+1)')
  })

  it('여러 레벨 오르면 오른 수를 괄호에 적는다', () => {
    expect(describeEvent(trained({ level: 8, levelsGained: 2 }))).toBe('[수련] 레벨 8 (+2)')
  })

  it('무적 승급은 레벨 상승 없이 "· 무적"을 붙인다', () => {
    expect(describeEvent(trained({ level: 1, levelsGained: 0, prestige: 'invincible' }))).toBe(
      '[수련] 레벨 1 · 무적',
    )
  })

  it('초인 승급은 "· 초인"을 붙인다', () => {
    expect(describeEvent(trained({ level: 1, levelsGained: 0, prestige: 'caretaker' }))).toBe(
      '[수련] 레벨 1 · 초인',
    )
  })

  it('레벨 상승도 승급도 없으면 괄호와 승급 표시를 모두 생략한다', () => {
    expect(describeEvent(trained({ level: 6, levelsGained: 0, prestige: 'none' }))).toBe(
      '[수련] 레벨 6',
    )
  })
})

describe('describeEvent character:stats', () => {
  it('로그 줄을 쓰지 않도록 null을 돌려준다', () => {
    expect(describeEvent(statsEvent(makeStats()))).toBeNull()
  })
})

describe('describeEvent map:result', () => {
  it('로그 줄을 쓰지 않도록 null을 돌려준다', () => {
    expect(describeEvent(SERVER_EVENT_SAMPLES['map:result'])).toBeNull()
  })
})

describe('describeEvent character:spells', () => {
  it.each<[string, ServerEvent]>([
    ['주문이 있는 목록', SERVER_EVENT_SAMPLES['character:spells']],
    ['빈 목록', { type: 'character:spells', spells: [] }],
  ])('로그 줄을 쓰지 않도록 null을 돌려준다: %s', (_label, event) => {
    expect(describeEvent(event)).toBeNull()
  })
})

describe('describeEvent combat:state', () => {
  it.each<[string, ServerEvent]>([
    ['싸우는 중', SERVER_EVENT_SAMPLES['combat:state']],
    ['싸우지 않음', { type: 'combat:state', fighting: false, opponentIds: [] }],
  ])('로그 줄을 쓰지 않도록 null을 돌려준다: %s', (_label, event) => {
    expect(describeEvent(event)).toBeNull()
  })
})
