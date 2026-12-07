import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { makeStats, statsEvent } from '../test/statsFixtures.testutil'
import { describeEvent } from './describeEvent'

// describeEvent의 #61 요약 규칙(연마 한 줄 요약, 스탯 스냅샷 로그 줄 생략) 테스트.
// describeEvent.test.ts가 이미 커서 새 요약 테스트를 이 파일에 둔다.

type ProgressTrainedEvent = Extract<ServerEvent, { type: 'progress:trained' }>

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

describe('describeEvent progress:trained', () => {
  it('한 레벨 오르면 "[연마] 레벨 <level> (+1)"로 요약한다', () => {
    expect(describeEvent(trained({ level: 6, levelsGained: 1 }))).toBe('[연마] 레벨 6 (+1)')
  })

  it('여러 레벨 오르면 오른 수를 괄호에 적는다', () => {
    expect(describeEvent(trained({ level: 8, levelsGained: 2 }))).toBe('[연마] 레벨 8 (+2)')
  })

  it('무적 승급은 레벨 상승 없이 "· 무적"을 붙인다', () => {
    expect(describeEvent(trained({ level: 1, levelsGained: 0, prestige: 'invincible' }))).toBe(
      '[연마] 레벨 1 · 무적',
    )
  })

  it('초인 승급은 "· 초인"을 붙인다', () => {
    expect(describeEvent(trained({ level: 1, levelsGained: 0, prestige: 'caretaker' }))).toBe(
      '[연마] 레벨 1 · 초인',
    )
  })

  it('레벨 상승도 승급도 없으면 괄호와 승급 표시를 모두 생략한다', () => {
    expect(describeEvent(trained({ level: 6, levelsGained: 0, prestige: 'none' }))).toBe(
      '[연마] 레벨 6',
    )
  })
})

describe('describeEvent character:stats', () => {
  it('로그 줄을 쓰지 않도록 null을 돌려준다', () => {
    expect(describeEvent(statsEvent(makeStats()))).toBeNull()
  })
})
