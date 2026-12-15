import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEquipEvent } from './describeEquipEvent'
import { describeEvent } from './describeEvent'

// 아이템 사용 결과 와이어(v28, #205 OQ1)를 로그 진입점이 던지지 않고 받는지 확인한다. 경로별 문구는 웹 클라이언트
// Story가 채운다 — 그 전까지 magic:cast는 delivery·notice를 무시하고 CAST 문구로 그리고(폴백), 문구가 아직 없는
// 새 결과(item:consumed·item:bounced 사용 action·item:observed drink)는 원시 JSON 기본 표시로 둔다.

type MagicCastEvent = Extract<ServerEvent, { type: 'magic:cast' }>
/** delivery를 실을 수 있는 outcome — mage-only는 아이템 경로에서 나오지 않아 필드가 없다. */
type DeliverableCast = Exclude<MagicCastEvent, { outcome: 'mage-only' }>
type RestoredCast = Extract<MagicCastEvent, { outcome: 'restored' }>
type BuffedCast = Extract<MagicCastEvent, { outcome: 'buffed' }>

const RESTORED: RestoredCast = {
  type: 'magic:cast',
  outcome: 'restored',
  spellName: '회복',
  target: { kind: 'self' },
  effect: { kind: 'heal', amount: 5 },
}
const BUFFED: BuffedCast = {
  type: 'magic:cast',
  outcome: 'buffed',
  spellName: '축복',
  target: { kind: 'self' },
  effect: 'bless',
  extended: false,
}

const CAST_EVENTS: ReadonlyArray<readonly [string, DeliverableCast]> = [
  [
    'hit',
    {
      type: 'magic:cast',
      outcome: 'hit',
      spellName: '화염',
      targetName: '고블린',
      damage: 12,
      killed: false,
    },
  ],
  [
    'self',
    { type: 'magic:cast', outcome: 'self', spellName: '화염', damage: 7, clampedToOne: false },
  ],
  ['failed', { type: 'magic:cast', outcome: 'failed', spellName: '화염' }],
  ['restored', RESTORED],
  [
    'debuffed',
    {
      type: 'magic:cast',
      outcome: 'debuffed',
      spellName: '실명',
      targetName: '고블린',
      effect: 'blind',
      resisted: false,
    },
  ],
  ['buffed', BUFFED],
]

describe('describeEvent 아이템 경로 magic:cast (CAST 문구 폴백)', () => {
  it.each(CAST_EVENTS)('%s는 delivery가 있어도 CAST 문구와 같다', (_label, event) => {
    const castText = describeEvent(event)
    expect(describeEvent({ ...event, delivery: 'scroll' })).toBe(castText)
  })

  it('notice가 있어도 CAST 문구와 같다', () => {
    expect(describeEvent({ ...RESTORED, delivery: 'potion', notice: 'item' })).toBe(
      describeEvent(RESTORED),
    )
    expect(describeEvent({ ...BUFFED, delivery: 'potion', notice: 'itemAnnounced' })).toBe(
      describeEvent(BUFFED),
    )
  })
})

describe('describeEvent 아이템 사용 비효과 결과 (원시 JSON 기본 표시)', () => {
  it.each(['drink', 'read', 'zap'] as const)(
    'item:bounced %s는 착용 문구 표를 타지 않고 원시 JSON으로 둔다',
    (action) => {
      const event: ServerEvent = { type: 'item:bounced', action, itemName: '회복약' }
      expect(describeEquipEvent(event)).toBeUndefined()
      expect(describeEvent(event)).toBe(JSON.stringify(event))
    },
  )

  it.each(['drink', 'read'] as const)('item:consumed %s는 원시 JSON으로 둔다', (action) => {
    const event: ServerEvent = { type: 'item:consumed', action, itemName: '회복약' }
    expect(describeEvent(event)).toBe(JSON.stringify(event))
  })

  it('item:observed drink는 원시 JSON으로 둔다', () => {
    const event: ServerEvent = {
      type: 'item:observed',
      actor: { characterId: 'c2', name: '무한도사' },
      action: 'drink',
      itemNames: ['회복약'],
      containerName: null,
      amount: null,
      wearflag: null,
    }
    expect(describeEvent(event)).toBe(JSON.stringify(event))
  })
})
