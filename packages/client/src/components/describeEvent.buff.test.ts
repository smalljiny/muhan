import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'

/**
 * 버프 시전 프로토콜(v24, #229) 문구 — 이 파일은 `describeEvent.test.ts`(771줄)를 손대지 않고 둔다(PD16).
 * - magic:received의 actor가 null이면(시전자가 수신자에게 투명, D20) 주어를 `누군가가`로 쓴다(PD12).
 * - magic:cast buffed는 주문별 원문이 후속 Story에서 채워질 때까지 임시 공통 한 줄을 쓴다.
 */

const ACTOR = { characterId: 'c2', name: '무한도사' }

function received(actor: typeof ACTOR | null): ServerEvent {
  return {
    type: 'magic:received',
    actor,
    spellName: '회복',
    effect: { kind: 'heal', amount: 12 },
  }
}

describe('describeEvent magic:received actor', () => {
  it('actor가 null이면 주어를 "누군가가"로 쓴다', () => {
    expect(describeEvent(received(null))).toBe(
      '누군가가 당신에게 회복 주문을 걸었습니다. 체력이 12만큼 회복되었습니다.',
    )
  })

  it('actor가 있으면 이름 뒤 조사를 이(가)로 병기한다', () => {
    expect(describeEvent(received(ACTOR))).toBe(
      '무한도사이(가) 당신에게 회복 주문을 걸었습니다. 체력이 12만큼 회복되었습니다.',
    )
  })
})

describe('describeEvent magic:cast buffed (임시 case)', () => {
  it('주문별 원문 전까지 "당신은 <spell> 주문을 걸었습니다."를 쓴다', () => {
    expect(
      describeEvent({
        type: 'magic:cast',
        outcome: 'buffed',
        spellName: '수호진',
        target: { kind: 'self' },
        effect: 'protection',
        extended: false,
      }),
    ).toBe('당신은 수호진 주문을 걸었습니다.')
  })
})
