import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeAppraise } from './describeAppraise'
import { describeInfoEvent } from './describeInfoEvent'

// 감정 결과 문구(item-burn-appraise 스펙 §3.5). 원문은 legacy/muhan/src/command3.c의 info_obj(:958-1045)다
// (iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command3.c | sed -n '958,1045p'로 형식 대조).
// 원본 print의 줄바꿈은 한 문자열 안의 `\n`이 대신하고, EventLog가 info:result 행에 pre-wrap을 건다.

type AppraiseResult = Extract<ServerEvent, { type: 'info:result'; action: 'appraise' }>

const WEAPON: AppraiseResult = {
  type: 'info:result',
  action: 'appraise',
  item: '장검',
  shotscur: 10,
  category: 'weapon',
  weaponClass: 'sharp',
  dice: { sdice: 2, ndice: 6, pdice: 1, adjustment: 0 },
  armor: null,
  traits: [],
}

const ARMOR: AppraiseResult = {
  ...WEAPON,
  item: '갑옷',
  category: 'armor',
  weaponClass: null,
  dice: null,
  armor: 5,
}

const POTION: AppraiseResult = { ...ARMOR, item: '물약', category: 'potion', armor: null }

function lines(event: AppraiseResult): string[] {
  return describeAppraise(event).split('\n')
}

describe('describeAppraise — 공통 줄', () => {
  it('이름·사용회수 줄을 원본 형식으로 쓴다', () => {
    const [name, shots] = lines({ ...POTION, shotscur: 3 })
    expect(name).toBe('이름: 물약') // command3.c:990
    expect(shots).toBe('사용회수 3') // command3.c:993 — 콜론 없음
  })

  it('줄을 \\n으로 이은 한 문자열을 돌려준다', () => {
    expect(describeAppraise(WEAPON)).toBe(
      [
        '이름: 장검', // command3.c:990
        '사용회수 10', // command3.c:993
        '종류: 도 무기.', // command3.c:995·998·1004
        '타격치: 2면6굴림 더하기 1', // command3.c:1005
        '특성 : 특성 없음.', // command3.c:1028·1042
      ].join('\n'),
    )
  })

  it('describeInfoEvent가 감정 결과를 describeAppraise에 위임한다', () => {
    expect(describeInfoEvent(ARMOR)).toBe(describeAppraise(ARMOR))
  })
})

describe('describeAppraise — 무기', () => {
  it.each([
    ['sharp', '종류: 도 무기.'], // command3.c:998
    ['thrust', '종류: 검 무기.'], // command3.c:999
    ['blunt', '종류: 봉 무기.'], // command3.c:1000
    ['pole', '종류: 창 무기.'], // command3.c:1001
    ['missile', '종류: 궁 무기.'], // command3.c:1002
  ] as const)('%s → %s', (weaponClass, expected) => {
    expect(lines({ ...WEAPON, weaponClass })[2]).toBe(expected)
  })

  it.each([
    [0, '타격치: 2면6굴림 더하기 1'], // command3.c:1005·1010 — 보정 0이면 괄호 없음
    [2, '타격치: 2면6굴림 더하기 1 (+2)'], // command3.c:1008
    [-3, '타격치: 2면6굴림 더하기 1 (+-3)'], // command3.c:1008 — 원본 `(+%d)` 그대로
  ])('보정 %i → %s', (adjustment, expected) => {
    const event = { ...WEAPON, dice: { sdice: 2, ndice: 6, pdice: 1, adjustment } }
    expect(lines(event)[3]).toBe(expected)
  })

  it('무기는 다섯 줄이다', () => {
    expect(lines(WEAPON)).toHaveLength(5)
  })
})

describe('describeAppraise — 방어구', () => {
  it('종류·방어력 두 줄을 쓴다', () => {
    const [, , kind, armor] = lines(ARMOR)
    expect(kind).toBe('종류: 방어구') // command3.c:1015
    expect(armor).toBe('방어력: 05') // command3.c:1016 — %2.2d
  })

  it.each([
    [5, '방어력: 05'], // command3.c:1016
    [15, '방어력: 15'], // command3.c:1016
    [0, '방어력: 00'], // command3.c:1016
    [-5, '방어력: -05'], // command3.c:1016 — 절댓값 두 자리 0 채움, 음수 `-` 접두
    [100, '방어력: 100'], // command3.c:1016 — 최소 두 자리
  ])('방어력 %i → %s', (armor, expected) => {
    expect(lines({ ...ARMOR, armor })[3]).toBe(expected)
  })

  it('방어구는 다섯 줄이다', () => {
    expect(lines(ARMOR)).toHaveLength(5)
  })
})

describe('describeAppraise — 그 밖 종류', () => {
  it.each([
    ['potion', '종류: 약'], // command3.c:1017
    ['scroll', '종류: 주문서'], // command3.c:1018
    ['wand', '종류: 주문걸린 물건'], // command3.c:1019
    ['container', '종류: 담는 종류'], // command3.c:1020
    ['key', '종류: 열쇠'], // command3.c:1021
    ['light', '종류: 광원'], // command3.c:1022
    ['misc', '종류: 모르겠음'], // command3.c:1023
    ['none', '종류: '], // command3.c:995·1025 — MONEY·CONTAINER2는 이름 없이 끝 공백 보존
  ] as const)('%s → %o', (category, expected) => {
    const result = lines({ ...POTION, category })
    expect(result[2]).toBe(expected)
    expect(result).toHaveLength(4)
  })

  it('none의 종류 줄은 끝 공백을 보존한다', () => {
    expect(describeAppraise({ ...POTION, category: 'none' })).toContain('\n종류: \n')
  })
})

describe('describeAppraise — 특성', () => {
  function traitLine(traits: AppraiseResult['traits']): string | undefined {
    return lines({ ...POTION, traits }).at(-1)
  }

  it('특성이 없으면 "특성 없음."을 붙인다', () => {
    expect(traitLine([])).toBe('특성 : 특성 없음.') // command3.c:1042
  })

  it.each([
    ['noMage', '특성 : 도술사 불제자 거부.'], // command3.c:1029·1038
    ['goodOnly', '특성 : 선한 사람용.'], // command3.c:1030·1038
    ['evilOnly', '특성 : 악한 사람용.'], // command3.c:1031·1038
    ['enchanted', '특성 : 빙의 되있음.'], // command3.c:1032·1038
    ['noMale', '특성 : 남성 금지.'], // command3.c:1033·1038
    ['noFemale', '특성 : 여성 금지.'], // command3.c:1034·1038
  ] as const)('하나(%s) → %s', (trait, expected) => {
    expect(traitLine([trait])).toBe(expected)
  })

  it('둘이면 ", "로 잇고 끝을 "."로 바꾼다', () => {
    expect(traitLine(['goodOnly', 'enchanted'])).toBe('특성 : 선한 사람용, 빙의 되있음.') // command3.c:1030·1032·1038
  })

  it('여섯이면 원본 strcat 순서대로 잇는다', () => {
    const all = ['noMage', 'goodOnly', 'evilOnly', 'enchanted', 'noMale', 'noFemale'] as const
    expect(traitLine([...all])).toBe(
      // command3.c:1028-1034·1038
      '특성 : 도술사 불제자 거부, 선한 사람용, 악한 사람용, 빙의 되있음, 남성 금지, 여성 금지.',
    )
  })
})
