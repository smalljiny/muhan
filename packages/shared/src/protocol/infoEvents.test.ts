import { describe, it, expect } from 'vitest'
import { infoResultEventSchema } from './infoEvents.js'
import { serverEventSchema } from './events.js'
import { infoResultEventSchema as reexported } from './index.js'

/**
 * 정보 명령 결과 이벤트(`info:result`) 계약 테스트(info-compare-status-time 스펙 §3.3, 계획 P2).
 *
 * compare는 strictObject 하나에 kind로 방어구·무기 모양을 가르고 refine으로 강제한다: armor면 perClass 키가
 * 없고, weapon이면 perClass 키가 있으며(객체 또는 null), perClass가 객체면 minLevel은 null이다.
 */
const PER_CLASS = { fighter: 27, assassinThief: 39, paladinRanger: 42, others: 48 }

const VALID: ReadonlyArray<Record<string, unknown>> = [
  { type: 'info:result', action: 'compare', item: '갑옷', kind: 'armor', minLevel: 30 },
  { type: 'info:result', action: 'compare', item: '갑옷', kind: 'armor', minLevel: null },
  {
    type: 'info:result',
    action: 'compare',
    item: '장검',
    kind: 'weapon',
    minLevel: 51,
    perClass: null,
  },
  {
    type: 'info:result',
    action: 'compare',
    item: '장검',
    kind: 'weapon',
    minLevel: null,
    perClass: PER_CLASS,
  },
  { type: 'info:result', action: 'status', name: '오크', cells: 0, tier: 'red' },
  { type: 'info:result', action: 'status', name: '오크', cells: 15, tier: 'cyan' },
  { type: 'info:result', action: 'time', gameHour: 0, realTimeMs: 1766188800000 },
  { type: 'info:result', action: 'time', gameHour: 23, realTimeMs: 1766188800000 },
]

const INVALID: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
  [
    'armor에 perClass 키가 있음',
    {
      type: 'info:result',
      action: 'compare',
      item: '갑옷',
      kind: 'armor',
      minLevel: 30,
      perClass: null,
    },
  ],
  [
    'weapon에 perClass 키가 없음',
    { type: 'info:result', action: 'compare', item: '장검', kind: 'weapon', minLevel: 51 },
  ],
  [
    'weapon perClass 객체 + minLevel 48',
    {
      type: 'info:result',
      action: 'compare',
      item: '장검',
      kind: 'weapon',
      minLevel: 48,
      perClass: PER_CLASS,
    },
  ],
  [
    '알 수 없는 kind',
    { type: 'info:result', action: 'compare', item: '물약', kind: 'potion', minLevel: null },
  ],
  [
    'compare item 빈 문자열',
    { type: 'info:result', action: 'compare', item: '', kind: 'armor', minLevel: null },
  ],
  [
    'perClass 필드 누락',
    {
      type: 'info:result',
      action: 'compare',
      item: '장검',
      kind: 'weapon',
      minLevel: null,
      perClass: { fighter: 27, assassinThief: 39, paladinRanger: 42 },
    },
  ],
  [
    'status cells 16',
    { type: 'info:result', action: 'status', name: '오크', cells: 16, tier: 'cyan' },
  ],
  [
    'status cells -1',
    { type: 'info:result', action: 'status', name: '오크', cells: -1, tier: 'red' },
  ],
  [
    'status tier blue',
    { type: 'info:result', action: 'status', name: '오크', cells: 3, tier: 'blue' },
  ],
  [
    'status name 빈 문자열',
    { type: 'info:result', action: 'status', name: '', cells: 3, tier: 'red' },
  ],
  ['time gameHour 24', { type: 'info:result', action: 'time', gameHour: 24, realTimeMs: 0 }],
  ['time realTimeMs -1', { type: 'info:result', action: 'time', gameHour: 1, realTimeMs: -1 }],
  ['알 수 없는 키', { type: 'info:result', action: 'time', gameHour: 1, realTimeMs: 0, extra: 1 }],
  ['알 수 없는 action', { type: 'info:result', action: 'look', name: '오크' }],
]

describe('infoResultEventSchema', () => {
  it.each(VALID)('유효한 결과를 받는다: %o', (event) => {
    expect(infoResultEventSchema.safeParse(event).success).toBe(true)
  })

  it.each(INVALID)('%s → 거부한다', (_label, event) => {
    expect(infoResultEventSchema.safeParse(event).success).toBe(false)
  })
})

describe('serverEventSchema (info:result)', () => {
  it.each(VALID)('봉투 유니온이 info:result를 받는다: %o', (event) => {
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each(INVALID)('봉투 유니온도 %s를 거부한다', (_label, event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })

  it('protocol barrel이 같은 스키마를 재노출한다', () => {
    expect(reexported).toBe(infoResultEventSchema)
  })
})
