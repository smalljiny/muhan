import { describe, expect, it } from 'vitest'
import { CARETAKER, DM, INVINCIBLE, PALADIN, RANGER, SUB_DM, THIEF } from '../combat/constants.js'
import { XINVIS, XNOSEE, XSECRT } from './door.js'
import { MHIDDN, MINVIS, OHIDDN, OINVIS, PDMINV, PHIDDN, PINVIS } from './hexFlags.js'
import { orderOccupants } from './nameOrder.js'
import {
  NO_FLAGS,
  exitFlags,
  flagsHex,
  makeCreature,
  makeExit,
  makeItem,
  makeRoom,
  roomFlags,
} from './roomFixtures.testutil.js'
import { RPTRAK } from './roomFlags.js'
import { createScriptedMrand } from './scriptedMrand.testutil.js'
import {
  SEARCH_TRACK_CLASS,
  SEARCH_TRACK_TEXT,
  type SearchFindsInput,
  canTrack,
  collectSearchFinds,
  recordTrack,
  searchChance,
  searchInterval,
  trackChance,
  trackInterval,
} from './searchTrack.js'

/**
 * 검색·추적 순수 식 원본 대조 표(command5.c:549-641 search, command4.c:881-930 track).
 * 행마다 원본 줄 번호와 리터럴 기대값을 둔다. `c(x) = trunc((x+3)/4)`.
 * combat/constants.ts는 테스트에서만 import해 로컬 사본과 값이 같은지 단언한다.
 */

describe('SEARCH_TRACK_CLASS — combat/constants.ts 사본 일치', () => {
  it('RANGER·INVINCIBLE·CARETAKER 값이 같다', () => {
    expect(SEARCH_TRACK_CLASS).toEqual({ RANGER, INVINCIBLE, CARETAKER })
    expect(SEARCH_TRACK_CLASS).toEqual({ RANGER: 7, INVINCIBLE: 9, CARETAKER: 10 })
  })
})

describe('SEARCH_TRACK_TEXT — 서버 거부 원문', () => {
  it('직업 거부 원문', () => {
    expect(SEARCH_TRACK_TEXT.notRanger).toBe('포졸만 쓸수 있는 명령입니다.') // command4.c:891
  })

  it('실명 거부 원문', () => {
    expect(SEARCH_TRACK_TEXT.blindTrack).toBe(
      '당신은 눈이 멀어 있습니다. 도저히 추적을 할 수 없습니다.', // command4.c:909
    )
  })
})

describe('searchChance — 검색 확률', () => {
  const base = { class: THIEF, level: 1, pietyBonus: 0, blind: false }

  it.each([
    // [설명, 입력, 기대값]
    ['신앙심 보너스 −4·레벨 1이면 음수', { pietyBonus: -4 }, -3], // command5.c:563
    ['기본식 15 + 0 + c(1)*2', {}, 17], // command5.c:563
    ['상한 직전 89(보너스 4·레벨 105)', { pietyBonus: 4, level: 105 }, 89], // command5.c:563-564
    ['상한 직후 91 → 90(보너스 4·레벨 109)', { pietyBonus: 4, level: 109 }, 90], // command5.c:564
    ['포졸은 100', { class: RANGER }, 100], // command5.c:565-566
    ['포졸은 상한 뒤라도 100(레벨 109)', { class: RANGER, pietyBonus: 4, level: 109 }, 100], // command5.c:565-566
    ['실명 일반은 20으로 깎인다', { pietyBonus: 4, level: 105, blind: true }, 20], // command5.c:570-571
    ['실명이어도 20 미만은 그대로', { pietyBonus: -4, blind: true }, -3], // command5.c:570-571
    ['실명 포졸은 20', { class: RANGER, blind: true }, 20], // command5.c:570-571
    ['실명 CARETAKER는 100', { class: CARETAKER, blind: true }, 100], // command5.c:572-573
    ['INVINCIBLE은 식대로', { class: INVINCIBLE }, 17], // command5.c:572
    ['실명 INVINCIBLE은 20', { class: INVINCIBLE, blind: true, pietyBonus: 4, level: 105 }, 20], // command5.c:570-572
    ['SUB_DM은 100', { class: SUB_DM }, 100], // command5.c:572-573
    ['DM은 100', { class: DM, pietyBonus: -4 }, 100], // command5.c:572-573
  ] as const)('%s', (_label, overrides, expected) => {
    expect(searchChance({ ...base, ...overrides })).toBe(expected)
  })
})

describe('searchInterval — 검색 대기(LT_SERCH)', () => {
  it.each([
    [RANGER, 3], // command5.c:585-587
    [THIEF, 7], // command5.c:588-589
    [INVINCIBLE, 7], // command5.c:588-589
    [CARETAKER, 7], // command5.c:588-589
    [DM, 7], // command5.c:588-589
  ])('class %i → %i초', (cls, expected) => {
    expect(searchInterval(cls)).toBe(expected)
  })
})

describe('canTrack — 추적 직업', () => {
  it.each([
    [RANGER, true], // command4.c:890
    [THIEF, false], // command4.c:890-893
    [PALADIN, false], // command4.c:890-893
    [INVINCIBLE, true], // command4.c:890
    [CARETAKER, true], // command4.c:890
    [DM, true], // command4.c:890
  ])('class %i → %s', (cls, expected) => {
    expect(canTrack(cls)).toBe(expected)
  })
})

describe('trackInterval — 추적 대기(LT_TRACK)', () => {
  it.each([
    [0, 5], // command4.c:906
    [4, 1], // command4.c:906
    [5, 0], // command4.c:906
    [7, -2], // command4.c:906
    [-4, 9], // command4.c:906
  ])('민첩 보너스 %i → %i초', (dexBonus, expected) => {
    expect(trackInterval(dexBonus)).toBe(expected)
  })
})

describe('trackChance — 추적 확률', () => {
  it.each([
    [{ level: 1, dexBonus: -4 }, 10], // command4.c:912
    [{ level: 1, dexBonus: 0 }, 30], // command4.c:912
    [{ level: 4, dexBonus: 0 }, 30], // command4.c:912 c(4) = 1
    [{ level: 5, dexBonus: 0 }, 35], // command4.c:912 c(5) = 2
    [{ level: 105, dexBonus: 4 }, 180], // command4.c:912 상한 없음
  ])('%o → %i', (input, expected) => {
    expect(trackChance(input)).toBe(expected)
  })
})

describe('recordTrack — 출발 방 흔적 기록', () => {
  it('일반 방은 출구 이름으로 덮어쓴다', () => {
    const r = makeRoom({ track: '서' })
    recordTrack(r, '동') // command2.c:495-496
    expect(r.track).toBe('동')
    recordTrack(r, '금으로 된 문')
    expect(r.track).toBe('금으로 된 문')
  })

  it('track 필드가 없던 리터럴 방에도 쓴다', () => {
    const r = makeRoom()
    recordTrack(r, '북')
    expect(r.track).toBe('북')
  })

  it('RPTRAK 방은 바뀌지 않는다', () => {
    const r = makeRoom({ flags: roomFlags(RPTRAK), track: '' })
    recordTrack(r, '동') // command2.c:495
    expect(r.track).toBe('')
    const unset = makeRoom({ flags: roomFlags(RPTRAK) })
    recordTrack(unset, '남')
    expect(unset.track).toBeUndefined()
  })
})

/** 굴림 큐를 정확히 다 쓰는지까지 확인하며 collectSearchFinds를 부른다(예산 초과는 큐가 throw). */
function search(overrides: Partial<SearchFindsInput>, rolls: readonly number[]) {
  const mrand = createScriptedMrand(rolls)
  const finds = collectSearchFinds(
    {
      exits: [],
      items: [],
      creatures: [],
      occupants: [],
      searcherId: 'me',
      seesInvisible: false,
      chance: 50,
      resolveFlags: () => NO_FLAGS,
      resolveName: (id) => id,
      ...overrides,
    },
    () => mrand.rng(1, 100),
  )
  return { finds, rolled: mrand.consumed().length, left: mrand.remaining() }
}

describe('collectSearchFinds — 출구(command5.c:591-600)', () => {
  it.each([
    // [설명, 출구 비트, PDINVI, 굴림 큐, 찾음]
    ['XSECRT 아닌 출구는 굴리지 않는다', [], false, [], false], // command5.c:593
    ['XINVIS만 있는 출구도 굴리지 않는다', [XINVIS], true, [], false], // command5.c:593
    ['XSECRT·굴림 = chance면 찾는다', [XSECRT], false, [50], true], // command5.c:593
    ['XSECRT·굴림 > chance면 못 찾는다', [XSECRT], false, [51], false], // command5.c:593
    ['XSECRT·XINVIS는 PDINVI 없으면 굴림만 쓴다', [XSECRT, XINVIS], false, [1], false], // command5.c:594
    ['XSECRT·XINVIS는 PDINVI 있으면 찾는다', [XSECRT, XINVIS], true, [1], true], // command5.c:594
    ['XSECRT·XNOSEE는 굴림을 쓰고 늘 빠진다', [XSECRT, XNOSEE], true, [1], false], // command5.c:595
  ] as const)('%s', (_label, bits, seesInvisible, rolls, found) => {
    const exit = makeExit('비밀문', exitFlags(...bits))
    const r = search({ exits: [exit], seesInvisible }, rolls)
    expect(r.rolled).toBe(rolls.length)
    expect(r.left).toBe(0)
    expect(r.finds).toEqual(found ? [{ kind: 'exit', name: '비밀문' }] : [])
  })
})

describe('collectSearchFinds — 바닥 물건(command5.c:602-610)', () => {
  it.each([
    ['OHIDDN 아닌 물건은 굴리지 않는다', [], false, [], false], // command5.c:604
    ['OHIDDN·굴림 성공이면 찾는다', [OHIDDN], false, [50], true], // command5.c:604
    ['OHIDDN·굴림 실패면 못 찾는다', [OHIDDN], false, [51], false], // command5.c:604
    ['OHIDDN·OINVIS는 PDINVI 없으면 굴림만 쓴다', [OHIDDN, OINVIS], false, [1], false], // command5.c:605
    ['OHIDDN·OINVIS는 PDINVI 있으면 찾는다', [OHIDDN, OINVIS], true, [1], true], // command5.c:605
  ] as const)('%s', (_label, bits, seesInvisible, rolls, found) => {
    const item = makeItem('i1', '돈주머니', flagsHex(...bits))
    const r = search({ items: [item], seesInvisible }, rolls)
    expect(r.rolled).toBe(rolls.length)
    expect(r.left).toBe(0)
    expect(r.finds).toEqual(found ? [{ kind: 'item', name: '돈주머니' }] : [])
  })

  it('컨테이너 속 OHIDDN은 굴리지 않는다(바닥 1단만)', () => {
    const inner = makeItem('i2', '보석', flagsHex(OHIDDN))
    const box = makeItem('i1', '상자', NO_FLAGS, [inner])
    const r = search({ items: [box] }, []) // command5.c:602-603 first_obj만 돈다
    expect(r.rolled).toBe(0)
    expect(r.finds).toEqual([])
  })
})

describe('collectSearchFinds — 사람(command5.c:612-621)', () => {
  const flagsOf =
    (table: Record<string, readonly number[]>) =>
    (id: string): string =>
      flagsHex(...(table[id] ?? []))

  it.each([
    ['은신 아닌 사람은 굴리지 않는다', [], false, [], false], // command5.c:614
    ['PHIDDN·굴림 성공이면 찾는다', [PHIDDN], false, [50], true], // command5.c:614-615
    ['PHIDDN·굴림 실패면 못 찾는다', [PHIDDN], false, [51], false], // command5.c:615
    ['PHIDDN·PDMINV는 굴리지 않는다', [PHIDDN, PDMINV], true, [], false], // command5.c:614
    ['PHIDDN·PINVIS는 PDINVI 없으면 굴림만 쓴다', [PHIDDN, PINVIS], false, [1], false], // command5.c:616
    ['PHIDDN·PINVIS는 PDINVI 있으면 찾는다', [PHIDDN, PINVIS], true, [1], true], // command5.c:616
  ] as const)('%s', (_label, bits, seesInvisible, rolls, found) => {
    const r = search(
      { occupants: ['me', 'p1'], resolveFlags: flagsOf({ me: [PHIDDN], p1: bits }), seesInvisible },
      rolls,
    )
    expect(r.rolled).toBe(rolls.length)
    expect(r.left).toBe(0)
    expect(r.finds).toEqual(found ? [{ kind: 'player', name: 'p1' }] : [])
  })

  it('본인은 은신이어도 후보가 아니다', () => {
    const r = search({ occupants: ['me'], resolveFlags: flagsOf({ me: [PHIDDN] }) }, [])
    expect(r.rolled).toBe(0) // command5.c:583 본인 은신은 이미 풀렸다
    expect(r.finds).toEqual([])
  })

  it('이름이 해석되지 않으면 굴린 뒤 목록에서 뺀다', () => {
    const r = search(
      {
        occupants: ['ghost', 'p1'],
        resolveFlags: flagsOf({ ghost: [PHIDDN], p1: [PHIDDN] }),
        resolveName: (id) => (id === 'ghost' ? undefined : '철수'),
      },
      [1, 1],
    ) // command5.c:614-615
    expect(r.rolled).toBe(2)
    expect(r.finds).toEqual([{ kind: 'player', name: '철수' }])
  })

  it('orderOccupants 순서대로 굴린다', () => {
    const names: Record<string, string> = { a: '하늘', b: '가람', c: '나래' }
    const ordered = orderOccupants(['a', 'b', 'c'], (id) => names[id])
    const r = search(
      {
        occupants: ordered.map((o) => o.characterId),
        resolveFlags: () => flagsHex(PHIDDN),
        resolveName: (id) => names[id],
      },
      [1, 99, 1],
    ) // command5.c:612-621 first_ply 순서
    expect(r.finds).toEqual([
      { kind: 'player', name: '가람' },
      { kind: 'player', name: '하늘' },
    ])
  })
})

describe('collectSearchFinds — 몬스터(command5.c:623-631)', () => {
  it.each([
    ['MHIDDN 아닌 몬스터는 굴리지 않는다', [], 10, false, [], false], // command5.c:625
    ['MHIDDN·굴림 성공이면 찾는다', [MHIDDN], 10, false, [50], true], // command5.c:625
    ['MHIDDN·굴림 실패면 못 찾는다', [MHIDDN], 10, false, [51], false], // command5.c:625
    ['hpcur 0인 MHIDDN은 굴리지 않는다', [MHIDDN], 0, true, [], false], // command5.c:623 사망 대기 개체는 목록 밖
    ['MHIDDN·MINVIS는 PDINVI 없으면 굴림만 쓴다', [MHIDDN, MINVIS], 10, false, [1], false], // command5.c:626
    ['MHIDDN·MINVIS는 PDINVI 있으면 찾는다', [MHIDDN, MINVIS], 10, true, [1], true], // command5.c:626
  ] as const)('%s', (_label, bits, hpcur, seesInvisible, rolls, found) => {
    const creature = makeCreature('c1', '너구리', { flags: flagsHex(...bits), hpcur })
    const r = search({ creatures: [creature], seesInvisible }, rolls)
    expect(r.rolled).toBe(rolls.length)
    expect(r.left).toBe(0)
    expect(r.finds).toEqual(found ? [{ kind: 'creature', name: '너구리' }] : [])
  })
})

describe('collectSearchFinds — 종류 순서와 불변', () => {
  it('출구 → 물건 → 사람 → 몬스터 순으로 후보마다 한 번 굴린다', () => {
    const room = makeRoom({
      exits: [makeExit('동'), makeExit('비밀문', exitFlags(XSECRT)), makeExit('굴', exitFlags(XSECRT))],
      items: [makeItem('i1', '돈주머니', flagsHex(OHIDDN))],
      creatures: [makeCreature('c1', '너구리', { flags: flagsHex(MHIDDN) })],
      occupants: new Set(['me', 'p1']),
    })
    const before = structuredClone(room)
    const r = search(
      {
        exits: room.exits,
        items: room.items,
        creatures: room.creatures,
        occupants: [...room.occupants],
        resolveFlags: () => flagsHex(PHIDDN),
        chance: 30,
      },
      [30, 31, 1, 1, 1],
    ) // command5.c:591-631
    expect(r.left).toBe(0)
    expect(r.finds).toEqual([
      { kind: 'exit', name: '비밀문' },
      { kind: 'item', name: '돈주머니' },
      { kind: 'player', name: 'p1' },
      { kind: 'creature', name: '너구리' },
    ])
    expect(room).toEqual(before)
  })

  it('chance가 음수면 굴림 1도 실패한다', () => {
    const r = search({ items: [makeItem('i1', '돈주머니', flagsHex(OHIDDN))], chance: -3 }, [1])
    expect(r.rolled).toBe(1) // command5.c:604
    expect(r.finds).toEqual([])
  })
})
