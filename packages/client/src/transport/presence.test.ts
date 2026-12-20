import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { compareEucKr } from 'shared'
import type { ServerEvent } from 'shared/protocol'
import {
  applyPresence,
  formatPresenceNotice,
  NOTICE_LIMIT,
  type PresenceEvent,
} from './presence.js'
import { makeRoom } from '../test/roomFixtures.testutil.js'

type Change = Extract<ServerEvent, { type: 'world:presence' }>['change']

// world:presence 픽스처 — 기본 대상은 makeRoom() 점유자에 없는 c2(개발전사)다.
function presence(
  change: Change,
  subject = { characterId: 'c2', name: '개발전사' },
): PresenceEvent {
  return { type: 'world:presence', roomId: 1, subject: { kind: 'player', ...subject }, change }
}

const OUT_ANNOUNCED: Change = { change: 'moved-out', direction: '북', announce: true, fled: false }
const FLED_ANNOUNCED: Change = { change: 'moved-out', direction: '북', announce: true, fled: true }
const IN_ANNOUNCED: Change = { change: 'moved-in', announce: true }
const ENTERED_ANNOUNCED: Change = { change: 'entered', announce: true }
const EXITED: Change = { change: 'exited', announce: false }
const CONCEALED: Change = { change: 'concealed', announce: false }
const REVEALED: Change = { change: 'revealed', announce: false }

// 본인 c1 + 대상 c2가 함께 있는 방 — 퇴장 변화의 제거를 확인하는 시작 상태.
const C1 = { characterId: 'c1', name: '타이' }
const C2 = { characterId: 'c2', name: '개발전사' }

describe('formatPresenceNotice', () => {
  // 원본은 플레이어 이름 뒤에 항상 `님`을 붙이므로 받침 유무와 상관없이 `님이`로 고정된다.
  it.each(['개발전사', '무한검'])('formats moved-out for %s with a fixed 님이 particle', (name) => {
    const event = presence(OUT_ANNOUNCED, { characterId: 'c2', name })
    expect(formatPresenceNotice(event)).toBe(`${name}님이 북쪽으로 갔습니다.`)
  })

  it.each(['개발전사', '무한검'])('formats a fled moved-out for %s as a flee sentence', (name) => {
    const event = presence(FLED_ANNOUNCED, { characterId: 'c2', name })
    expect(formatPresenceNotice(event)).toBe(`${name}님이 북쪽으로 도망을 갑니다.`)
  })

  it.each(['개발전사', '무한검'])('formats moved-in for %s as an arrival sentence', (name) => {
    const event = presence(IN_ANNOUNCED, { characterId: 'c2', name })
    expect(formatPresenceNotice(event)).toBe(`${name}님이 도착하였습니다.`)
  })

  it.each(['개발전사', '무한검'])('formats entered for %s as an arrival sentence', (name) => {
    const event = presence(ENTERED_ANNOUNCED, { characterId: 'c2', name })
    expect(formatPresenceNotice(event)).toBe(`${name}님이 도착하였습니다.`)
  })

  it('returns null for exited', () => {
    expect(formatPresenceNotice(presence(EXITED))).toBeNull()
  })
})

describe('applyPresence occupants', () => {
  // 개발전사(C2)는 EUC-KR 이름 순으로 타이(C1)보다 앞이라 목록 앞자리에 들어간다(D8).
  it.each([IN_ANNOUNCED, ENTERED_ANNOUNCED])(
    'adds the subject in name order on $change',
    (change) => {
      const room = makeRoom({ occupants: [C1], notices: [] })
      expect(applyPresence(room, presence(change)).occupants).toEqual([C2, C1])
    },
  )

  it('removes the subject on a fled moved-out just like a walked one', () => {
    const room = makeRoom({ occupants: [C1, C2], notices: [] })
    expect(applyPresence(room, presence(FLED_ANNOUNCED)).occupants).toEqual([C1])
  })

  it.each([OUT_ANNOUNCED, EXITED])('removes the subject on $change', (change) => {
    const room = makeRoom({ occupants: [C1, C2], notices: [] })
    expect(applyPresence(room, presence(change)).occupants).toEqual([C1])
  })

  it.each([IN_ANNOUNCED, ENTERED_ANNOUNCED])(
    'does not duplicate an existing characterId on $change',
    (change) => {
      const room = makeRoom({ occupants: [C1, C2], notices: [] })
      expect(applyPresence(room, presence(change)).occupants).toEqual([C1, C2])
    },
  )

  it.each([OUT_ANNOUNCED, EXITED])(
    'keeps occupants unchanged when the $change subject is absent',
    (change) => {
      const room = makeRoom({ occupants: [C1], notices: [] })
      expect(applyPresence(room, presence(change)).occupants).toEqual([C1])
    },
  )

  it('updates occupants even when announce is false', () => {
    const room = makeRoom({ occupants: [C1], notices: [] })
    const next = applyPresence(room, presence({ change: 'moved-in', announce: false }))
    expect(next.occupants).toEqual([C2, C1])
  })
})

describe('applyPresence notices', () => {
  it.each<Change>([
    { change: 'moved-out', direction: '북', announce: false, fled: false },
    { change: 'moved-out', direction: '북', announce: false, fled: true },
    { change: 'moved-in', announce: false },
    { change: 'entered', announce: false },
  ])('leaves notices unchanged when $change is not announced', (change) => {
    const room = makeRoom({ occupants: [C1, C2], notices: ['이전 알림'] })
    expect(applyPresence(room, presence(change)).notices).toEqual(['이전 알림'])
  })

  it('appends the sentence when announce is true', () => {
    const room = makeRoom({ occupants: [C1], notices: ['이전 알림'] })
    expect(applyPresence(room, presence(IN_ANNOUNCED)).notices).toEqual([
      '이전 알림',
      '개발전사님이 도착하였습니다.',
    ])
  })

  it('appends the sentence for an announced moved-out whose subject is not in occupants', () => {
    const room = makeRoom({ occupants: [C1], notices: [] })
    expect(applyPresence(room, presence(OUT_ANNOUNCED)).notices).toEqual([
      '개발전사님이 북쪽으로 갔습니다.',
    ])
  })

  it.each([
    ['present', [C1, C2]],
    ['absent', [C1]],
  ])('keeps notices unchanged on exited when the subject is %s', (_label, occupants) => {
    const room = makeRoom({ occupants, notices: ['이전 알림'] })
    expect(applyPresence(room, presence(EXITED)).notices).toEqual(['이전 알림'])
  })

  it('drops the oldest notice when the 21st arrives, keeping 20', () => {
    expect(NOTICE_LIMIT).toBe(20)
    const full = Array.from({ length: 20 }, (_, i) => `알림 ${i}`)
    const room = makeRoom({ occupants: [C1], notices: full })
    const next = applyPresence(room, presence(IN_ANNOUNCED))
    expect(next.notices).toHaveLength(20)
    expect(next.notices[0]).toBe('알림 1')
    expect(next.notices[19]).toBe('개발전사님이 도착하였습니다.')
  })
})

describe('applyPresence immutability', () => {
  it.each([IN_ANNOUNCED, OUT_ANNOUNCED, EXITED])(
    'does not mutate the input room on $change',
    (change) => {
      const occupants = [C1, C2]
      const notices = ['이전 알림']
      const room = makeRoom({ occupants, notices })
      const snapshot = structuredClone(room)
      const next = applyPresence(room, presence(change))
      expect(room).toEqual(snapshot)
      expect(room.occupants).toBe(occupants)
      expect(room.notices).toBe(notices)
      expect(next).not.toBe(room)
    },
  )
})

// 은신 전이(v20, #247) — 점유자 목록만 고치고 문장은 만들지 않는다.
describe('applyPresence stealth transitions', () => {
  it.each([CONCEALED, REVEALED])('formats no sentence for $change', (change) => {
    expect(formatPresenceNotice(presence(change))).toBeNull()
  })

  it('removes a present subject on concealed', () => {
    const room = makeRoom({ occupants: [C1, C2], notices: [] })
    expect(applyPresence(room, presence(CONCEALED)).occupants).toEqual([C1])
  })

  it('keeps occupants unchanged on concealed when the subject is absent', () => {
    const room = makeRoom({ occupants: [C1], notices: [] })
    expect(applyPresence(room, presence(CONCEALED)).occupants).toEqual([C1])
  })

  it('adds an absent subject in name order on revealed', () => {
    const room = makeRoom({ occupants: [C1], notices: [] })
    expect(applyPresence(room, presence(REVEALED)).occupants).toEqual([C2, C1])
  })

  it('does not duplicate an existing characterId on revealed', () => {
    const room = makeRoom({ occupants: [C1, C2], notices: [] })
    expect(applyPresence(room, presence(REVEALED)).occupants).toEqual([C1, C2])
  })

  it.each([CONCEALED, REVEALED])('leaves notices unchanged on $change', (change) => {
    const room = makeRoom({ occupants: [C1, C2], notices: ['이전 알림'] })
    expect(applyPresence(room, presence(change)).notices).toEqual(['이전 알림'])
  })

  it.each([CONCEALED, REVEALED])('does not mutate the input room on $change', (change) => {
    const room = makeRoom({ occupants: [C1, C2], notices: ['이전 알림'] })
    const snapshot = structuredClone(room)
    applyPresence(room, presence(change))
    expect(room).toEqual(snapshot)
  })
})

// 등장 델타의 이름 순서 삽입(D8) — 서버 world:room occupants의 compareEucKr(name) 순서와 맞춘다.
describe('applyPresence name-ordered insertion', () => {
  const ARRIVALS: Change[] = [IN_ANNOUNCED, ENTERED_ANNOUNCED, REVEALED]
  const A = { characterId: 'a', name: '가람' }
  const M = { characterId: 'm', name: '무한검' }
  const T = { characterId: 't', name: '타이' }

  it.each(ARRIVALS)('inserts before the first larger name on $change', (change) => {
    const room = makeRoom({ occupants: [A, T], notices: [] })
    expect(applyPresence(room, presence(change, M)).occupants).toEqual([A, M, T])
  })

  it.each(ARRIVALS)('inserts at the front when the name is smallest on $change', (change) => {
    const room = makeRoom({ occupants: [M, T], notices: [] })
    expect(applyPresence(room, presence(change, A)).occupants).toEqual([A, M, T])
  })

  it.each(ARRIVALS)('appends when no name is larger on $change', (change) => {
    const room = makeRoom({ occupants: [A, M], notices: [] })
    expect(applyPresence(room, presence(change, T)).occupants).toEqual([A, M, T])
  })

  it.each(ARRIVALS)('keeps an existing occupant in place on $change', (change) => {
    // 서버 순서와 어긋난 목록이어도 이미 있는 점유자는 옮기지 않는다.
    const occupants = [T, A]
    const room = makeRoom({ occupants, notices: [] })
    expect(applyPresence(room, presence(change, A)).occupants).toBe(occupants)
  })

  it('inserts into an empty list', () => {
    const room = makeRoom({ occupants: [], notices: [] })
    expect(applyPresence(room, presence(IN_ANNOUNCED, M)).occupants).toEqual([M])
  })

  it('orders ASCII, full-width, Hangul and Hanja names by EUC-KR bytes', () => {
    // EUC-KR 바이트: ASCII(1바이트) < 전각 A3xx < 한글 B0~C8 < 한자 CA~FD.
    const ascii = { characterId: 'p1', name: 'a검' }
    const fullWidth = { characterId: 'p2', name: 'Ａ전사' }
    const hangul = { characterId: 'p3', name: '타이' }
    const hanja = { characterId: 'p4', name: '漢무사' }
    let room = makeRoom({ occupants: [], notices: [] })
    for (const subject of [hanja, hangul, ascii, fullWidth]) {
      room = applyPresence(room, presence(ENTERED_ANNOUNCED, subject))
    }
    expect(room.occupants).toEqual([ascii, fullWidth, hangul, hanja])
  })

  it('matches the name-sorted occupant set after any sequence of arrivals and departures', () => {
    const nameArb = fc.oneof(
      fc.string({ minLength: 1, maxLength: 4 }),
      fc.stringMatching(/^[가-힣Ａ-Ｚ漢字開a-z]{1,4}$/),
    )
    const deltaArb = fc.record({
      id: fc.integer({ min: 0, max: 7 }),
      name: nameArb,
      change: fc.constantFrom<Change>(
        IN_ANNOUNCED,
        ENTERED_ANNOUNCED,
        REVEALED,
        OUT_ANNOUNCED,
        EXITED,
        CONCEALED,
      ),
    })
    fc.assert(
      fc.property(fc.array(deltaArb, { maxLength: 30 }), (deltas) => {
        let room = makeRoom({ occupants: [], notices: [] })
        // 기대값 모델: 점유자 집합(characterId → name)을 따로 유지하고 끝에 이름 순으로 정렬한다.
        const model = new Map<string, string>()
        for (const { id, name, change } of deltas) {
          const characterId = `c${id}`
          room = applyPresence(room, presence(change, { characterId, name }))
          const arriving = ['moved-in', 'entered', 'revealed'].includes(change.change)
          if (arriving) {
            if (!model.has(characterId)) model.set(characterId, name)
          } else {
            model.delete(characterId)
          }
        }
        const expected = [...model]
          .map(([characterId, name]) => ({ characterId, name }))
          .sort((x, y) => compareEucKr(x.name, y.name))
        // 동명 점유자끼리는 compareEucKr가 0이라 상대 순서가 정해지지 않으므로 이름 열만 비교한다.
        expect(room.occupants.map((o) => o.name)).toEqual(expected.map((o) => o.name))
        expect(new Set(room.occupants.map((o) => o.characterId))).toEqual(
          new Set(expected.map((o) => o.characterId)),
        )
      }),
    )
  })
})
