import { SPELL_CATALOG, emptySpellStore, setKnown } from 'shared'
import { describe, expect, it } from 'vitest'

import {
  F_SET,
  PBLESS,
  PBLIND,
  PBRWAT,
  PCHAOS,
  PDINVI,
  PDISEA,
  PDMAGI,
  PFLYSP,
  PHIDDN,
  PINVIS,
  PKNOWA,
  PLEVIT,
  PLIGHT,
  PPOISN,
  PPROTE,
  PRCOLD,
  PRFIRE,
  PRMAGI,
  PSILNC,
  PSSHLD,
} from '../world/hexFlags.js'

import {
  HEALTH_MESSAGES,
  activeEffectsFromFlags,
  alignmentBand,
  healthExpGauge,
  knownSpellNames,
  statusMarkers,
} from './statusSheet.js'

const ZERO = '0000000000000000'
function flagsWith(...bits: readonly number[]): string {
  return bits.reduce((hex, bit) => F_SET(hex, bit), ZERO)
}

// 효과 비트와 키 — command4.c:355-368 순서 그대로다.
const EFFECT_BITS = [
  [PBLESS, 'bless'],
  [PLIGHT, 'light'],
  [PPROTE, 'protect'],
  [PINVIS, 'invisible'],
  [PDINVI, 'detectInvisible'],
  [PDMAGI, 'detectMagic'],
  [PLEVIT, 'levitate'],
  [PRFIRE, 'resistFire'],
  [PFLYSP, 'fly'],
  [PRMAGI, 'resistMagic'],
  [PKNOWA, 'knowAlignment'],
  [PRCOLD, 'resistCold'],
  [PBRWAT, 'breatheWater'],
  [PSSHLD, 'earthShield'],
] as const

// 주문 0-55 이름을 EUC-KR 바이트 순(원본 qsort strcmp, command4.c:345)으로 정렬한 결과. 생성 명령:
//   sed -n 149,215p packages/shared/src/magic/catalog.ts | grep -oE "koreanName: '[^']+'" \
//     | sed -E "s/koreanName: '(.*)'/\1/" | iconv -f utf-8 -t euc-kr | LC_ALL=C sort | iconv -f euc-kr -t utf-8
const SORTED_ALL_SPELLS = [
  '개안술',
  '공포',
  '권풍술',
  '귀환',
  '낙석',
  '뇌전',
  '도력반',
  '동설주',
  '발광',
  '방열진',
  '방한진',
  '백치술',
  '보마진',
  '봉합구',
  '부양술',
  '비상술',
  '빙의',
  '삭풍',
  '선악감지',
  '성현진',
  '소환',
  '수생술',
  '수호진',
  '실명',
  '열사천',
  '완치',
  '원기회복',
  '은둔감지술',
  '은둔법',
  '이혼대법',
  '저주해소',
  '전송',
  '전회복',
  '주문감지술',
  '주작현',
  '지동술',
  '지방호',
  '지옥패',
  '천리안',
  '추적',
  '축지법',
  '치료',
  '탄수공',
  '태양안',
  '토합술',
  '파천풍',
  '파초식',
  '폭진',
  '풍마현',
  '해독',
  '혼동',
  '화궁',
  '화룡대천',
  '화선도',
  '화풍술',
  '회복',
]

describe('alignmentBand', () => {
  it('원본 경계(command4.c:251-256): -101 악, -100·100 평범, 101 선', () => {
    expect(alignmentBand(-101)).toBe('evil')
    expect(alignmentBand(-100)).toBe('neutral')
    expect(alignmentBand(100)).toBe('neutral')
    expect(alignmentBand(101)).toBe('good')
  })
})

describe('healthExpGauge', () => {
  it('초인(class 10) 경험치 1억 미만·정확히 1억이면 향상치 0이다', () => {
    expect(healthExpGauge(10, 200, 99_999_999)).toEqual({ label: 'advance', value: 0 })
    expect(healthExpGauge(10, 200, 100_000_000)).toEqual({ label: 'advance', value: 0 })
  })

  it('초인은 1억 초과분을 향상치로 싣는다(command4.c:95-97)', () => {
    expect(healthExpGauge(10, 200, 100_000_123)).toEqual({ label: 'advance', value: 123 })
  })

  it('일반 직업은 목표치에서 경험치를 뺀 값이다', () => {
    expect(healthExpGauge(1, 1, 100)).toEqual({ label: 'goal', value: 28 })
  })

  it('일반 직업이 목표를 넘으면 목표치 0이다', () => {
    expect(healthExpGauge(1, 1, 500)).toEqual({ label: 'goal', value: 0 })
  })

  it('레벨 128 목표치는 105,000,000 기준이다(command4.c:80-83의 < 비교)', () => {
    expect(healthExpGauge(1, 128, 0)).toEqual({ label: 'goal', value: 105_000_000 })
    expect(healthExpGauge(9, 128, 5_000_000)).toEqual({ label: 'goal', value: 100_000_000 })
  })
})

describe('activeEffectsFromFlags', () => {
  it('빈 flags면 빈 배열이다', () => {
    expect(activeEffectsFromFlags(ZERO)).toEqual([])
  })

  it.each(EFFECT_BITS)('비트 %i 하나만 켜면 %s 하나다', (bit, key) => {
    expect(activeEffectsFromFlags(flagsWith(bit))).toEqual([key])
  })

  it('14비트를 모두 켜면 원본 순서이고 중복이 없다', () => {
    // 비트 번호 역순으로 켜도 결과는 원본 순서다
    const bits = EFFECT_BITS.map(([bit]) => bit).reverse()
    const result = activeEffectsFromFlags(flagsWith(...bits))
    expect(result).toEqual(EFFECT_BITS.map(([, key]) => key))
    expect(new Set(result).size).toBe(result.length)
  })

  it('효과 아닌 비트(PHIDDN·PPOISN·PBLIND·PCHAOS 등)는 무시한다', () => {
    expect(
      activeEffectsFromFlags(flagsWith(PHIDDN, PPOISN, PBLIND, PCHAOS, PSILNC, PDISEA)),
    ).toEqual([])
  })
})

describe('knownSpellNames', () => {
  it('빈 store면 빈 배열이다', () => {
    expect(knownSpellNames(emptySpellStore())).toEqual([])
  })

  it('0번·55번 주문 이름을 싣는다', () => {
    expect(knownSpellNames(setKnown(emptySpellStore(), 0))).toEqual(['회복'])
    expect(knownSpellNames(setKnown(emptySpellStore(), 55))).toEqual(['이혼대법'])
  })

  it('56번 이상 비트는 무시한다(command4.c:337 i < 56)', () => {
    let store = emptySpellStore()
    for (let no = 56; no < 128; no++) store = setKnown(store, no)
    expect(knownSpellNames(store)).toEqual([])
  })

  it('56개 전부 알면 iconv로 만든 EUC-KR 정렬 리터럴과 같다', () => {
    const all = new Array<number>(16).fill(0xff)
    expect(knownSpellNames(all)).toEqual(SORTED_ALL_SPELLS)
  })

  it('전제: 카탈로그 0-55 이름의 모든 글자가 한글 완성형(가-힣)이다', () => {
    const names = SPELL_CATALOG.filter((s) => s.spellNo < 56).map((s) => s.koreanName)
    expect(names).toHaveLength(56)
    for (const name of names) expect(name).toMatch(/^[가-힣]+$/)
  })
})

describe('statusMarkers', () => {
  const NOW = 1_000_000

  it('아무 표지 없음', () => {
    expect(statusMarkers(ZERO, undefined, NOW)).toEqual({
      hidden: false,
      poisoned: false,
      charmed: false,
      silenced: false,
      diseased: false,
    })
  })

  it.each([
    [PHIDDN, 'hidden'],
    [PPOISN, 'poisoned'],
    [PSILNC, 'silenced'],
    [PDISEA, 'diseased'],
  ] as const)('비트 %i는 %s만 켠다', (bit, key) => {
    const markers = statusMarkers(flagsWith(bit), undefined, NOW)
    expect(Object.entries(markers).filter(([, on]) => on)).toEqual([[key, true]])
  })

  it.each([
    ['전투상태 없음(undefined)', undefined, false],
    ['0', 0, false],
    ['과거', NOW - 1, false],
    ['정확히 now', NOW, true],
    ['미래', NOW + 1, true],
  ] as const)('최면 charmedUntil %s → %s', (_label, charmedUntil, charmed) => {
    expect(statusMarkers(ZERO, charmedUntil, NOW).charmed).toBe(charmed)
  })
})

describe('HEALTH_MESSAGES', () => {
  it('실명 거부 원문(command4.c:44)', () => {
    expect(HEALTH_MESSAGES.blind).toBe('당신은 눈이 멀어 있습니다!')
  })
})
