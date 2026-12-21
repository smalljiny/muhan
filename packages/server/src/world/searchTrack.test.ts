import { describe, expect, it } from 'vitest'
import { CARETAKER, DM, INVINCIBLE, PALADIN, RANGER, SUB_DM, THIEF } from '../combat/constants.js'
import { makeRoom, roomFlags } from './roomFixtures.testutil.js'
import { RPTRAK } from './roomFlags.js'
import {
  SEARCH_TRACK_CLASS,
  SEARCH_TRACK_TEXT,
  canTrack,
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
