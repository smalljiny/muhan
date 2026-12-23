import { describe, expect, it } from 'vitest'
import { PLAYED_SECONDS_MAX } from '../progression/playTime.js'
import { infoSheetResultSchema } from './infoSheetEvents.js'

/** 정보 결과의 누적 접속 시간(play-time-display 스펙 §3.1) — 필수 정수 0~PLAYED_SECONDS_MAX. */

const INFO_WITHOUT_PLAY_TIME = {
  type: 'info:result',
  action: 'info',
  name: '무한',
  level: 1,
  class: 1,
  race: 1,
  chaos: false,
  alignmentBand: 'neutral',
  stats: [10, 10, 10, 10, 10],
  hpCurrent: 0,
  hpMax: 0,
  mpCurrent: 0,
  mpMax: 0,
  experience: 0,
  expRemaining: 0,
  gold: 0,
  defense: 100,
  weight: 0,
  itemCount: 0,
  weaponProficiency: [0, 0, 0, 0, 0],
  realmProficiency: [0, 0, 0, 0],
  spells: [],
  effects: [],
  questProgress: 0,
}

const accepts = (event: unknown): boolean => infoSheetResultSchema.safeParse(event).success

describe('infoSheetResultSchema playedSeconds', () => {
  it.each([0, PLAYED_SECONDS_MAX])('%d를 받는다', (playedSeconds) => {
    expect(accepts({ ...INFO_WITHOUT_PLAY_TIME, playedSeconds })).toBe(true)
  })

  it('누락을 거부한다', () => {
    expect(accepts(INFO_WITHOUT_PLAY_TIME)).toBe(false)
  })

  it.each([-1, PLAYED_SECONDS_MAX + 1, 1.5])('%d를 거부한다', (playedSeconds) => {
    expect(accepts({ ...INFO_WITHOUT_PLAY_TIME, playedSeconds })).toBe(false)
  })
})
