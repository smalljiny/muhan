import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'

// describeEvent의 디버프 시전 결과(#230) 테스트. describeEvent.test.ts가 이미 커서 이 파일에 둔다.

type MagicCastEvent = Extract<ServerEvent, { type: 'magic:cast' }>

function debuffed(overrides: Partial<Extract<MagicCastEvent, { outcome: 'debuffed' }>> = {}) {
  return {
    type: 'magic:cast',
    outcome: 'debuffed',
    spellName: '공포',
    targetName: '도깨비',
    effect: 'fear',
    resisted: false,
    ...overrides,
  } satisfies MagicCastEvent
}

describe('describeEvent — magic:cast debuffed (임시 문구)', () => {
  // TEMP-debuffed: 주문별 원문 문구가 들어오면 이 임시 문구 단언을 교체한다.
  it('주문 이름과 대상 이름으로 임시 문구를 만든다', () => {
    expect(describeEvent(debuffed())).toBe('당신은 공포 주문을 도깨비에게 걸었습니다.')
  })
})
