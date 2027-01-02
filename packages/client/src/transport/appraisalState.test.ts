import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { nextAppraisal, type Appraisal } from './appraisalState'

// 마지막으로 받은 물건 값의 상태 전이(pawn-repair-buttons 스펙 §3.3).

const PAWN: Appraisal = { objectId: 'o1', kind: 'pawn', amount: 50 }

type ShopResult = Extract<ServerEvent, { type: 'shop:result' }>
const result = (fields: Omit<ShopResult, 'type' | 'item'>): ShopResult => ({
  type: 'shop:result',
  item: '단검',
  ...fields,
})

describe('nextAppraisal', () => {
  it.each(['pawn', 'repair'] as const)('가치의 결과(%s)를 받으면 그 값을 안다', (kind) => {
    const event = result({ action: 'value', valueKind: kind, objectId: 'o2', amount: 0 })
    expect(nextAppraisal(null, event)).toEqual({ objectId: 'o2', kind, amount: 0 })
    expect(nextAppraisal(PAWN, event)).toEqual({ objectId: 'o2', kind, amount: 0 })
  })

  it.each(['buy', 'sell', 'repair'] as const)('%s의 결과로는 바꾸지 않는다', (action) => {
    const event = result({ action, amount: 30 })
    expect(nextAppraisal(PAWN, event)).toBe(PAWN)
    expect(nextAppraisal(null, event)).toBeNull()
  })

  it('캐릭터로 들어가면 같은 캐릭터여도 모른다', () => {
    const entered: ServerEvent = { type: 'session:entered', characterId: 'c1' }
    expect(nextAppraisal(PAWN, entered, 'c1')).toBeNull()
  })

  it('같은 캐릭터로 재개하면 그대로고, 다른 캐릭터거나 직전 캐릭터를 모르면 모른다', () => {
    const resumed: ServerEvent = { type: 'session:resumed', characterId: 'c1' }
    expect(nextAppraisal(PAWN, resumed, 'c1')).toBe(PAWN)
    expect(nextAppraisal(PAWN, resumed, 'c2')).toBeNull()
    expect(nextAppraisal(PAWN, resumed)).toBeNull()
  })

  it('다른 이벤트로는 바꾸지 않는다', () => {
    const echo: ServerEvent = { type: 'debug:echo:result', text: '퐁' }
    expect(nextAppraisal(PAWN, echo, 'c1')).toBe(PAWN)
    expect(nextAppraisal(null, echo, 'c1')).toBeNull()
  })
})
