import { describe, it, expect } from 'vitest'
import {
  CLASS_LABELS,
  RACE_LABELS,
  LEVEL_TITLES,
  classLabel,
  raceLabel,
  levelTitle,
} from './characterLabels.js'

/**
 * 원본 `class_str`(global.c:63)·`race_str`(global.c:67)·`lev_title`(global.c:172)과
 * `title_ply`(player.c:947)의 칭호 단계 식 회귀 픽스처.
 */

describe('표 길이', () => {
  it('직업 표는 13개, 종족 표는 10개다', () => {
    expect(CLASS_LABELS.length).toBe(13)
    expect(RACE_LABELS.length).toBe(10)
  })

  it('칭호 표는 직업 표와 같은 13행이고 각 행은 8단계다', () => {
    expect(LEVEL_TITLES.length).toBe(13)
    for (const row of LEVEL_TITLES) {
      expect(row.length).toBe(8)
    }
  })
})

describe('원문 대조 표본', () => {
  it('직업 처음·끝 항목', () => {
    expect(CLASS_LABELS[0]).toBe('제작')
    expect(CLASS_LABELS[12]).toBe('관리자')
  })

  it('종족 처음·끝 항목과 index 9', () => {
    expect(RACE_LABELS[0]).toBe('Unknown')
    expect(RACE_LABELS[9]).toBe('개구리족')
  })

  it('칭호 처음·끝 항목', () => {
    expect(LEVEL_TITLES[0]?.[0]).toBe('')
    expect(LEVEL_TITLES[1]?.[0]).toBe('깡패')
    expect(LEVEL_TITLES[12]?.[7]).toBe('바보들의신')
  })
})

describe('levelTitle — 칭호 단계 min(7, trunc((trunc((level+3)/4)-1)/3))', () => {
  const c = 2 // 권법가: 초보·수련생·무협·철권·권성·권황·지존·무신

  it('레벨 1·12는 0단계', () => {
    expect(levelTitle(c, 1)).toBe('초보')
    expect(levelTitle(c, 12)).toBe('초보')
  })

  it('레벨 13은 1단계', () => {
    expect(levelTitle(c, 13)).toBe('수련생')
  })

  it('레벨 84는 6단계', () => {
    expect(levelTitle(c, 84)).toBe('지존')
  })

  it('레벨 85·200은 7단계로 막힌다', () => {
    expect(levelTitle(c, 85)).toBe('무신')
    expect(levelTitle(c, 200)).toBe('무신')
  })
})

describe('범위 밖 코드', () => {
  it('직업 코드가 음수·표 길이 이상·정수가 아니면 ?', () => {
    expect(classLabel(-1)).toBe('?')
    expect(classLabel(13)).toBe('?')
    expect(classLabel(1.5)).toBe('?')
  })

  it('범위 안 직업·종족 코드는 표 값이다', () => {
    expect(classLabel(2)).toBe('권법가')
    expect(raceLabel(9)).toBe('개구리족')
  })

  it('종족 코드가 범위 밖이거나 정수가 아니면 ?', () => {
    expect(raceLabel(10)).toBe('?')
    expect(raceLabel(-1)).toBe('?')
    expect(raceLabel(1.5)).toBe('?')
  })

  it('직업 행이 없으면 칭호는 빈 문자열', () => {
    expect(levelTitle(99, 5)).toBe('')
  })

  it('레벨 0은 0단계 칭호, 수가 아닌 레벨은 빈 문자열', () => {
    expect(levelTitle(2, 0)).toBe('초보')
    expect(levelTitle(2, Number.NaN)).toBe('')
  })
})
