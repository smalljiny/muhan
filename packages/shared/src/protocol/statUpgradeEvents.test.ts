import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './index.js'
import { statUpgradedEventSchema } from './statUpgradeEvents.js'

/** 향상 성공 이벤트(stat-upgrade-purchase 스펙 §3.3) — 본인 상태 이벤트라 type 하나뿐이다. */

const event = { type: 'progress:statUpgraded' }

describe('progress:statUpgraded', () => {
  it('type만 담은 이벤트를 받는다', () => {
    expect(statUpgradedEventSchema.parse(event)).toEqual(event)
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    ['상관 키', { correlationId: 'cmd-1' }],
    ['여분 키', { target: 'hp' }],
  ])('%s을(를) 거부한다', (_name, over) => {
    expect(statUpgradedEventSchema.safeParse({ ...event, ...over }).success).toBe(false)
    expect(serverEventSchema.safeParse({ ...event, ...over }).success).toBe(false)
  })
})
