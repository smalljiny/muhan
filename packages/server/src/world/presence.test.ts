import { describe, it, expect } from 'vitest'
import { F_SET, orFlags, PHIDDN, PDMINV, PINVIS } from './hexFlags.js'
import { isPresenceAnnounced, isPresenceListed, type PresenceChange } from './presence.js'

/**
 * announce 판정 표 테스트 — 원본 메시지 억제 규칙(spec §3.3 판정 표).
 *
 * - moved-out: PDMINV일 때만 억제 (퇴장은 은신을 억제하지 않는 as-shipped 비대칭)
 * - moved-in·entered: PDMINV 또는 PHIDDN이면 억제
 * - exited: 원본에 방 메시지가 없어 항상 억제
 */
const NONE = ''
const HIDDEN = F_SET('', PHIDDN)
const DMINV = F_SET('', PDMINV)
const BOTH = orFlags(HIDDEN, DMINV)

type Row = readonly [PresenceChange, string, string, boolean]

const table: readonly Row[] = [
  ['moved-out', 'none', NONE, true],
  ['moved-out', 'PHIDDN', HIDDEN, true],
  ['moved-out', 'PDMINV', DMINV, false],
  ['moved-out', 'PHIDDN|PDMINV', BOTH, false],
  ['moved-in', 'none', NONE, true],
  ['moved-in', 'PHIDDN', HIDDEN, false],
  ['moved-in', 'PDMINV', DMINV, false],
  ['moved-in', 'PHIDDN|PDMINV', BOTH, false],
  ['entered', 'none', NONE, true],
  ['entered', 'PHIDDN', HIDDEN, false],
  ['entered', 'PDMINV', DMINV, false],
  ['entered', 'PHIDDN|PDMINV', BOTH, false],
  ['exited', 'none', NONE, false],
  ['exited', 'PHIDDN', HIDDEN, false],
  ['exited', 'PDMINV', DMINV, false],
  ['exited', 'PHIDDN|PDMINV', BOTH, false],
]

describe('isPresenceAnnounced', () => {
  it('표는 4 변화 × 4 플래그 조합 16행을 모두 담는다', () => {
    expect(table).toHaveLength(16)
  })

  it.each(table)('%s · 플래그 %s → announce %s', (change, _label, flags, expected) => {
    expect(isPresenceAnnounced(flags, change)).toBe(expected)
  })

  it.each<readonly [PresenceChange, boolean]>([
    ['moved-out', true],
    ['moved-in', true],
    ['entered', true],
    ['exited', false],
  ])('무관 비트 PINVIS만 켜진 hex는 %s를 억제하지 않는다 (exited 제외)', (change, expected) => {
    expect(isPresenceAnnounced(F_SET('', PINVIS), change)).toBe(expected)
  })
})

describe('isPresenceAnnounced — 은신 전이', () => {
  it.each<readonly [PresenceChange, string, string]>([
    ['concealed', 'none', NONE],
    ['concealed', 'PHIDDN', HIDDEN],
    ['revealed', 'none', NONE],
    ['revealed', 'PHIDDN', HIDDEN],
  ])('%s · 플래그 %s → announce false (문장 없음)', (change, _label, flags) => {
    expect(isPresenceAnnounced(flags, change)).toBe(false)
  })
})

/**
 * 목록 전달 판정 — 숨은(PHIDDN) 주체의 등장·종료는 이벤트 자체를 보내지 않는다(PD1, #247).
 * 종료는 원본 `uninit_ply`가 방에 알리지 않고 관찰자 목록에도 이미 없다. 출발·은신 전이는 플래그와 무관하게 보낸다.
 */
describe('isPresenceListed', () => {
  const all: readonly PresenceChange[] = [
    'moved-out',
    'moved-in',
    'entered',
    'exited',
    'concealed',
    'revealed',
  ]

  it.each<readonly [PresenceChange, boolean]>([
    ['moved-out', true],
    ['moved-in', false],
    ['entered', false],
    ['exited', false],
    ['concealed', true],
    ['revealed', true],
  ])('PHIDDN 주체의 %s → %s', (change, expected) => {
    expect(isPresenceListed(HIDDEN, change)).toBe(expected)
  })

  it.each(all)('PHIDDN 없는 주체의 %s는 전달한다', (change) => {
    expect(isPresenceListed(NONE, change)).toBe(true)
  })

  it.each(all)('PDMINV만 켜진 주체의 %s는 전달한다(PDMINV 몫은 #129)', (change) => {
    expect(isPresenceListed(DMINV, change)).toBe(true)
  })

  it('PHIDDN|PDMINV 주체의 moved-in은 전달하지 않는다', () => {
    expect(isPresenceListed(BOTH, 'moved-in')).toBe(false)
  })

  it('PHIDDN|PDMINV 주체의 exited는 전달하지 않는다', () => {
    expect(isPresenceListed(BOTH, 'exited')).toBe(false)
  })
})
