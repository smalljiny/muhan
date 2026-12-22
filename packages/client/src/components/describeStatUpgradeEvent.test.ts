import { STAT_UPGRADE_TEXT, type ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'
import { describeStatUpgradeEvent } from './describeStatUpgradeEvent'

// 향상 성공 문구 — 원문(iconv -f euc-kr legacy/muhan/src/command11.c:1104)을 리터럴로 대조한다.
// 원문의 앞 줄바꿈은 버린다.
const EVENT: ServerEvent = { type: 'progress:statUpgraded' }
const CONGRATS = '축하합니다! 당신의 능력치가 올랐습니다!'

describe('describeStatUpgradeEvent', () => {
  it('matches the original text without the leading newline (command11.c:1104)', () => {
    expect(describeStatUpgradeEvent(EVENT)).toBe(CONGRATS)
    expect(STAT_UPGRADE_TEXT.congrats).toBe(CONGRATS)
  })

  it('is delegated from describeEvent', () => {
    expect(describeEvent(EVENT)).toBe(CONGRATS)
  })

  it('returns undefined for other events', () => {
    expect(describeStatUpgradeEvent({ type: 'memo:written' })).toBeUndefined()
  })
})
