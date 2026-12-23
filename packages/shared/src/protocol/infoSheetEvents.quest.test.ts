import { describe, expect, it } from 'vitest'
import { infoSheetResultSchema } from './infoSheetEvents.js'

/** 정보 결과의 임무 진행 수(quest-completion-rewards 스펙 §3.5, D12) — 필수 정수 0~128. */

const INFO_WITHOUT_QUEST = {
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
  playedSeconds: 0,
}

const accepts = (event: unknown): boolean => infoSheetResultSchema.safeParse(event).success

describe('infoSheetResultSchema questProgress', () => {
  it.each([0, 128])('%i를 받는다', (questProgress) => {
    expect(accepts({ ...INFO_WITHOUT_QUEST, questProgress })).toBe(true)
  })

  it('누락을 거부한다', () => {
    expect(accepts(INFO_WITHOUT_QUEST)).toBe(false)
  })

  it.each([-1, 129, 1.5])('%d를 거부한다', (questProgress) => {
    expect(accepts({ ...INFO_WITHOUT_QUEST, questProgress })).toBe(false)
  })
})
