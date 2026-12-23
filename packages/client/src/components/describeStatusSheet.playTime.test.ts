import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeInfoSheet } from './describeStatusSheet'

/** 정보 화면의 접속시간 줄(play-time-display 스펙 §3.3, command4.c:270-276). */

type InfoSheetResult = Extract<ServerEvent, { type: 'info:result'; action: 'info' }>

const INFO: InfoSheetResult = {
  type: 'info:result',
  action: 'info',
  name: '무한',
  level: 10,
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

describe('describeInfoSheet 접속시간 줄', () => {
  // 원본은 `>`로 비교해 꼭 3600초·86400초에는 윗단위가 빠진다(스펙 D2).
  it.each([
    [0, '접속시간 : 0분'],
    [59, '접속시간 : 0분'],
    [3599, '접속시간 : 59분'],
    [3600, '접속시간 : 0분'],
    [3601, '접속시간 : 1시간 0분'],
    [86_400, '접속시간 : 0시간 0분'],
    [86_401, '접속시간 : 1일 0시간 0분'],
    [97_925, '접속시간 : 1일 3시간 12분'],
  ])('누적 %i초', (playedSeconds, line) => {
    expect(describeInfoSheet({ ...INFO, playedSeconds }).split('\n')[4]).toBe(line)
  })

  it('직업 줄 다음이고 그 뒤로 빈 줄 하나와 능력치 줄이 온다', () => {
    const lines = describeInfoSheet({ ...INFO, playedSeconds: 97_925 }).split('\n')

    expect(lines.slice(3, 7)).toEqual([
      '[직  업] 검사                       [성  향] 선  (평범합니다)', // command4.c:266
      '접속시간 : 1일 3시간 12분', // command4.c:270-276
      '', // command4.c:276
      '[  힘  ] 18      [민  첩] 9       [맷  집] 12', // command4.c:278
    ])
  })
})
