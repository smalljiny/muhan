import { describe, it, expect } from 'vitest'
import { F_SET, orFlags, PDINVI, PHIDDN, PDMINV, PINVIS } from './hexFlags.js'
import {
  isPresenceAnnounced,
  isPresenceListed,
  type PresenceAudience,
  type PresenceChange,
} from './presence.js'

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
  // 주체 플래그만 바꾸는 기존 표 — 수신자는 플래그 없는 다른 사람이다.
  const listed = (flags: string, change: PresenceChange): boolean =>
    isPresenceListed(
      change,
      { characterId: 'subject', flags },
      { characterId: 'viewer', flags: '' },
    )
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
    expect(listed(HIDDEN, change)).toBe(expected)
  })

  it.each(all)('PHIDDN 없는 주체의 %s는 전달한다', (change) => {
    expect(listed(NONE, change)).toBe(true)
  })

  it.each(all)('PDMINV만 켜진 주체의 %s는 전달한다(PDMINV 몫은 #129)', (change) => {
    expect(listed(DMINV, change)).toBe(true)
  })

  it('PHIDDN|PDMINV 주체의 moved-in은 전달하지 않는다', () => {
    expect(listed(BOTH, 'moved-in')).toBe(false)
  })

  it('PHIDDN|PDMINV 주체의 exited는 전달하지 않는다', () => {
    expect(listed(BOTH, 'exited')).toBe(false)
  })
})

/**
 * 수신자별 목록 전달 판정(PD7, 스펙 §3.9 presence 행, D13) — 주체 플래그(없음·PHIDDN·PINVIS) × 수신자
 * 투명체 감지(PDINVI 유무) × audience 2종을 전부 판정한다. true면 그 수신자에게 보낸다.
 *
 * - 등장·종료(`moved-in`·`entered`·`exited`)는 `isHiddenFrom` — 은신, 또는 수신자가 감지하지 못하는 투명이면 뺀다.
 * - 출발(`moved-out`)은 `isInvisibleTo` — PHIDDN 주체는 원본대로 보낸다(D13).
 * - `concealed`·`revealed` audience `invisibleTo`(은둔법 적용·투명 해제)는 수신자 PDINVI만 본다. 단 `revealed`는
 *   주체가 아직 은신(PHIDDN)이면 아무에게도 보내지 않는다(투명 해제 헬퍼 방어 한 겹).
 * - `concealed`·`revealed` audience `all`(숨어·은신 해제)은 투명한 주체를 PDINVI 없는 수신자에게 보내지
 *   않는다 — 그 수신자 목록에 없는 사람의 이름이 새지 않게 한다.
 * - 주체 `PHIDDN|PINVIS`는 은신과 투명이 함께 켜진 사람이다.
 */
describe('isPresenceListed — 수신자별 투명 판정', () => {
  const SUBJECTS = {
    none: NONE,
    PHIDDN: HIDDEN,
    PINVIS: F_SET('', PINVIS),
    'PHIDDN|PINVIS': orFlags(HIDDEN, F_SET('', PINVIS)),
  } as const
  type SubjectKind = keyof typeof SUBJECTS
  const SEER = F_SET('', PDINVI)

  /** [change, audience, 주체, 수신자 PDINVI 없음 → 전달, 수신자 PDINVI → 전달] */
  type TableRow = readonly [PresenceChange, PresenceAudience, SubjectKind, boolean, boolean]

  const joinLike = (change: PresenceChange, audience: PresenceAudience): TableRow[] => [
    [change, audience, 'none', true, true],
    [change, audience, 'PHIDDN', false, false],
    [change, audience, 'PINVIS', false, true],
  ]
  // invisibleTo 은신 전이는 주체가 은신(PHIDDN)이면 아무에게도 보내지 않는다 — 은신한 사람은 감지 없는
  // 수신자 목록에도 없으므로 은둔법 concealed로 이름이 새면 안 되고(revealed와 대칭), 투명 해제 revealed로
  // 목록에 들어가면 안 된다(방어 한 겹).
  const recipientOnly = (change: PresenceChange): TableRow[] => [
    [change, 'invisibleTo', 'none', true, false],
    [change, 'invisibleTo', 'PHIDDN', false, false],
    [change, 'invisibleTo', 'PINVIS', true, false],
  ]

  const table: readonly TableRow[] = [
    ...joinLike('moved-in', 'all'),
    ...joinLike('moved-in', 'invisibleTo'),
    ...joinLike('entered', 'all'),
    ...joinLike('entered', 'invisibleTo'),
    ...joinLike('exited', 'all'),
    ...joinLike('exited', 'invisibleTo'),
    ['moved-out', 'all', 'none', true, true],
    ['moved-out', 'all', 'PHIDDN', true, true],
    ['moved-out', 'all', 'PINVIS', false, true],
    ['moved-out', 'invisibleTo', 'none', true, true],
    ['moved-out', 'invisibleTo', 'PHIDDN', true, true],
    ['moved-out', 'invisibleTo', 'PINVIS', false, true],
    ['concealed', 'all', 'none', true, true],
    ['concealed', 'all', 'PHIDDN', true, true],
    // 투명 주체의 숨어 성공은 감지 없는 수신자에게 이름을 내지 않는다(그 목록에 이미 없다).
    ['concealed', 'all', 'PINVIS', false, true],
    ...recipientOnly('concealed'),
    // 은신 해제 시점의 주체는 hidden이 이미 정리돼 PHIDDN이 없다(stealthRelease). 투명 잔존만 거른다.
    ['revealed', 'all', 'none', true, true],
    ['revealed', 'all', 'PHIDDN', true, true],
    ['revealed', 'all', 'PINVIS', false, true],
    ...recipientOnly('revealed'),
  ]

  it('은신(PHIDDN) 주체의 은둔법 concealed(invisibleTo)는 감지 없는 수신자에게도 이름을 내지 않는다', () => {
    const subject = { characterId: 'subject', flags: SUBJECTS.PHIDDN }
    expect(
      isPresenceListed('concealed', subject, { characterId: 'plain', flags: NONE }, 'invisibleTo'),
    ).toBe(false)
  })

  it('표는 6 변화 × audience 2종 × 주체 3종 36행을 모두 담는다', () => {
    expect(table).toHaveLength(36)
  })

  it.each(table)(
    '%s · audience %s · 주체 %s → 감지 없는 수신자 %s, PDINVI 수신자 %s',
    (change, audience, subjectKind, toPlain, toSeer) => {
      const subject = { characterId: 'subject', flags: SUBJECTS[subjectKind] }
      expect(
        isPresenceListed(change, subject, { characterId: 'plain', flags: NONE }, audience),
      ).toBe(toPlain)
      expect(
        isPresenceListed(change, subject, { characterId: 'seer', flags: SEER }, audience),
      ).toBe(toSeer)
    },
  )

  /** 은신과 투명이 함께 켜진 주체 — 등장·종료는 은신으로, 출발·은신 전이(all)는 투명으로 거른다. */
  const bothTable: readonly TableRow[] = [
    ...(['moved-in', 'entered', 'exited'] as const).flatMap((change): TableRow[] => [
      [change, 'all', 'PHIDDN|PINVIS', false, false],
      [change, 'invisibleTo', 'PHIDDN|PINVIS', false, false],
    ]),
    ...(['moved-out', 'concealed', 'revealed'] as const).map((change): TableRow => [
      change,
      'all',
      'PHIDDN|PINVIS',
      false,
      true,
    ]),
    ['moved-out', 'invisibleTo', 'PHIDDN|PINVIS', false, true],
    ['concealed', 'invisibleTo', 'PHIDDN|PINVIS', false, false],
    ['revealed', 'invisibleTo', 'PHIDDN|PINVIS', false, false],
  ]

  it('PHIDDN|PINVIS 주체 표는 6 변화 × audience 2종 12행을 모두 담는다', () => {
    expect(bothTable).toHaveLength(12)
  })

  it.each(bothTable)(
    '%s · audience %s · 주체 %s → 감지 없는 수신자 %s, PDINVI 수신자 %s',
    (change, audience, subjectKind, toPlain, toSeer) => {
      const subject = { characterId: 'subject', flags: SUBJECTS[subjectKind] }
      expect(
        isPresenceListed(change, subject, { characterId: 'plain', flags: NONE }, audience),
      ).toBe(toPlain)
      expect(
        isPresenceListed(change, subject, { characterId: 'seer', flags: SEER }, audience),
      ).toBe(toSeer)
    },
  )

  it.each(['moved-in', 'moved-out', 'entered', 'exited', 'concealed', 'revealed'] as const)(
    'audience를 생략하면 all이다 — %s',
    (change) => {
      const subject = { characterId: 'subject', flags: F_SET('', PINVIS) }
      const recipient = { characterId: 'seer', flags: SEER }
      expect(isPresenceListed(change, subject, recipient)).toBe(
        isPresenceListed(change, subject, recipient, 'all'),
      )
    },
  )

  it.each(['moved-in', 'moved-out', 'entered', 'exited', 'concealed', 'revealed'] as const)(
    '본인 수신자는 투명·은신·PDINVI·audience와 무관하게 거르지 않는다 — %s',
    (change) => {
      const flags = orFlags(orFlags(HIDDEN, F_SET('', PINVIS)), SEER)
      const self = { characterId: 'subject', flags }
      for (const audience of ['all', 'invisibleTo'] as const) {
        expect(isPresenceListed(change, self, self, audience)).toBe(true)
      }
    },
  )

  it('PDMINV는 수신자별 판정에 쓰지 않는다(#129 몫)', () => {
    const subject = { characterId: 'subject', flags: DMINV }
    expect(isPresenceListed('moved-in', subject, { characterId: 'plain', flags: NONE })).toBe(true)
  })
})
