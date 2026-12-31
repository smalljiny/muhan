import { describe, expect, it } from 'vitest'

import { SERVER_EVENT_SAMPLES, SERVER_EVENT_TYPES } from '../test/serverEventSamples.testutil'
import { BARLESS_EVENTS, LANDED_EVENTS } from '../test/targetHealthEvents.testutil'
import { targetHealthOf } from './targetHealth'

const BAR = { cells: 6, tier: 'magenta' } as const

describe('targetHealthOf', () => {
  it.each(LANDED_EVENTS)('%s의 명중은 실린 막대를 돌려준다', (_name, landed) => {
    expect(targetHealthOf(landed(BAR))).toEqual(BAR)
  })

  it.each(BARLESS_EVENTS)('%s은 null이다', (_name, event) => {
    expect(targetHealthOf(event)).toBeNull()
  })

  // 두 공격의 표본은 명중이라 막대가 있다. 나머지 셋의 표본에는 없다.
  const OTHER_TYPES = SERVER_EVENT_TYPES.filter(
    (type) => type !== 'combat:attacked' && type !== 'combat:pvpAttacked',
  )
  it.each(OTHER_TYPES)('%s 표본은 null이다', (type) => {
    expect(targetHealthOf(SERVER_EVENT_SAMPLES[type])).toBeNull()
  })
})
