import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeInfoSheet } from './describeStatusSheet'

/** 정보 화면 마지막 줄의 임무 진행 수(quest-completion-rewards 스펙 §3.6, command4.c:377-380). */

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

describe('describeInfoSheet 임무 줄', () => {
  it.each([
    [0, '당신은 현재 달성한 임무가 없습니다.'], // command4.c:379
    [1, '당신은 현재 임무 1까지 달성하였습니다.'], // command4.c:380
    [3, '당신은 현재 임무 3까지 달성하였습니다.'],
  ])('진행 수 %i', (questProgress, line) => {
    expect(
      describeInfoSheet({ ...INFO, questProgress })
        .split('\n')
        .at(-1),
    ).toBe(line)
  })
})
