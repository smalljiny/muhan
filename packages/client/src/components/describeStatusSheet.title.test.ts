import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeHealth, describeInfoSheet } from './describeStatusSheet'

// 건강·정보의 고른 칭호와 묘사(title-description-commands 스펙 §3.7). 두 화면 모두 칭호를 자르지 않는다.

type InfoResultEvent = Extract<ServerEvent, { type: 'info:result' }>
type HealthResult = Extract<InfoResultEvent, { action: 'health' }>
type InfoSheetResult = Extract<InfoResultEvent, { action: 'info' }>

// 한글 20자(40바이트)
const LONG_TITLE = '가나다라마바사아자차카타파하거너더러머버'

// 검사(4)·레벨 5 → 직업·레벨 칭호 "백정"
const HEALTH: HealthResult = {
  type: 'info:result',
  action: 'health',
  name: '철수',
  level: 5,
  class: 4,
  markers: { hidden: false, poisoned: false, charmed: false, silenced: false, diseased: false },
  hpCurrent: 45,
  hpMax: 60,
  mpCurrent: 20,
  mpMax: 30,
  defense: 87,
  expLabel: 'goal',
  expValue: 1234,
  gold: 5678,
  description: '',
}

const INFO: InfoSheetResult = {
  type: 'info:result',
  action: 'info',
  name: '철수',
  level: 5,
  class: 4,
  race: 5,
  chaos: false,
  alignmentBand: 'neutral',
  stats: [18, 9, 12, 7, 3],
  hpCurrent: 45,
  hpMax: 60,
  mpCurrent: 20,
  mpMax: 30,
  experience: 1234,
  expRemaining: 766,
  gold: 5678,
  defense: 87,
  weight: 23,
  itemCount: 4,
  weaponProficiency: [0, 0, 0, 0, 0],
  realmProficiency: [5, 10, 0, 25],
  spells: [],
  effects: [],
  questProgress: 0,
  playedSeconds: 0,
}

const TITLE_CASES: readonly (readonly [string, string | undefined, string])[] = [
  ['칭호 없음', undefined, '백정'], // player.c:954-961
  ['색 코드 칭호', '{빨무한}검객', '무한검객'],
  ['40바이트 칭호는 자르지 않는다', LONG_TITLE, LONG_TITLE],
]

describe('describeHealth 칭호·묘사', () => {
  it.each(TITLE_CASES)('P3 command4.c:51 첫 줄 — %s', (_label, title, expected) => {
    const event = title === undefined ? HEALTH : { ...HEALTH, title }

    // command4.c:51
    expect(describeHealth(event).split('\n')[0]).toBe(`철수 : ${expected} (레벨 5)`)
  })

  it.each([
    ['묘사 있음', '웃으며 ', ' 당신은 웃으며 서 있습니다.'], // command4.c:106
    ['묘사 없음', '', ' 당신은 서 있습니다.'], // command4.c:106
  ])('V2 command4.c:106 마지막 줄 — %s', (_label, description, expected) => {
    expect(
      describeHealth({ ...HEALTH, description })
        .split('\n')
        .at(-1),
    ).toBe(expected)
  })
})

describe('describeInfoSheet 칭호', () => {
  it.each(TITLE_CASES)('P4 command4.c:262 첫 줄 — %s', (_label, title, expected) => {
    const event = title === undefined ? INFO : { ...INFO, title }

    // command4.c:262
    expect(describeInfoSheet(event).split('\n')[0]).toBe(
      `[이  름] 철수        [칭  호] ${expected}`,
    )
  })
})
