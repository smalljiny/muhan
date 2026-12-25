import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeInfoEvent } from './describeInfoEvent'
import { ACTIVE_EFFECT_LABELS, describeHealth, describeInfoSheet } from './describeStatusSheet'

// 건강·정보 결과 문구(status-health-info-commands 스펙 §3.4). 원문은 legacy/muhan/src/command4.c의 printf다.
// 기대 줄은 원문 printf 형식 문자열을 그대로 옮긴 C 프로그램을 EUC-KR로 컴파일해 고정 입력으로 찍은 출력이다
// (iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command4.c | sed -n '30,108p'·'234,384p'로 형식 대조).
// 줄 끝 채움 공백도 원문 그대로 둔다.

type InfoResultEvent = Extract<ServerEvent, { type: 'info:result' }>
type HealthResult = Extract<InfoResultEvent, { action: 'health' }>
type InfoSheetResult = Extract<InfoResultEvent, { action: 'info' }>

const NO_MARKERS = {
  hidden: false,
  poisoned: false,
  charmed: false,
  silenced: false,
  diseased: false,
}

// 검사(4)·레벨 10 → 칭호 "백정", 중독 중
const HEALTH: HealthResult = {
  type: 'info:result',
  action: 'health',
  name: '무한',
  level: 10,
  class: 4,
  markers: { ...NO_MARKERS, poisoned: true },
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

// 검사(4)·레벨 10·인간족(5)·선·평범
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
  spells: ['물대포', '회복'],
  effects: ['bless', 'protect'],
  questProgress: 0,
  playedSeconds: 97_925,
}

const HEALTH_LINES = [
  '무한 : 백정 (레벨 10) *중독* ', // command4.c:50
  ' [체  력] 45/60            [도  력] 20/30           [방어력]: 87', // command4.c:87
  ' [목표치] 1234             [  돈  ] 5678냥', // command4.c:100
  ' 당신은 서 있습니다.', // command4.c:106
]

const INFO_LINES = [
  '[이  름] 무한        [칭  호] 백정', // command4.c:262
  '', // command4.c:262
  '[레  벨] 10                         [종  족] 인간족', // command4.c:264
  '[직  업] 검사                       [성  향] 선  (평범합니다)', // command4.c:266
  '접속시간 : 1일 3시간 12분', // command4.c:270-276
  '', // command4.c:276
  '[  힘  ] 18      [민  첩] 9       [맷  집] 12', // command4.c:278
  '[지  식] 7       [신앙심] 3 ', // command4.c:280
  '', // command4.c:280
  '[체  력] 45   /60             [경험치] 1234 ( 766의 경험치가 필요합니다. )', // command4.c:283
  '[도  력] 20   /30             [  돈  ] 5678   ', // command4.c:286
  '[방어력] 87                   [소지품 무게] 23 근 (총 4개).', // command4.c:288
  '', // command4.c:288
  '## 무기사용능력 ##', // command4.c:291
  '', // command4.c:292
  '[ 도 ]  0%         [ 검 ]  0%         [ 봉 ]  0%', // command4.c:292
  '[ 창 ]  0%         [ 궁 ]  0%', // command4.c:295
  '', // command4.c:295
  '## 주 술  계 열 ##:', // command4.c:298
  '[ 땅 ]  5%      [바람] 10%    [ 불 ]  0%   [ 물 ] 25%', // command4.c:300
  '', // command4.c:300
  '주문: 물대포, 회복.', // command4.c:336
  '당신의 현주문: 성현진, 수호진.', // command4.c:354
  '당신은 현재 달성한 임무가 없습니다.', // command4.c:379
]

function healthLines(overrides: Partial<HealthResult>): string[] {
  return describeHealth({ ...HEALTH, ...overrides }).split('\n')
}

function infoLines(overrides: Partial<InfoSheetResult>): string[] {
  return describeInfoSheet({ ...INFO, ...overrides }).split('\n')
}

describe('describeHealth — 원본 대조', () => {
  it('네 줄을 원문 형식 그대로 그린다', () => {
    expect(describeHealth(HEALTH)).toBe(HEALTH_LINES.join('\n'))
  })

  it('describeInfoEvent가 health action을 위임한다', () => {
    expect(describeInfoEvent(HEALTH)).toBe(HEALTH_LINES.join('\n'))
  })
})

describe('describeHealth — 상태 표지', () => {
  it.each([
    ['0개', NO_MARKERS, '무한 : 백정 (레벨 10)'], // command4.c:50
    ['1개(은신)', { ...NO_MARKERS, hidden: true }, '무한 : 백정 (레벨 10) *은신* '], // command4.c:54
    [
      '5개 전부(이어진 표지 사이 공백 둘)',
      { hidden: true, poisoned: true, charmed: true, silenced: true, diseased: true },
      '무한 : 백정 (레벨 10) *은신*  *중독*  *최면*  *벙어리*  *질병* ', // command4.c:52-79
    ],
  ])('표지 %s', (_label, markers, expected) => {
    expect(healthLines({ markers })[0]).toBe(expected)
  })
})

describe('describeHealth — 경계', () => {
  it('초인은 [향상치] 라벨로 그린다', () => {
    // command4.c:96
    expect(healthLines({ class: 10, expLabel: 'advance', expValue: 500 })[2]).toBe(
      ' [향상치] 500              [  돈  ] 5678냥',
    )
  })

  it('0값(hp 0/0·돈 0·경험치 0)도 채움 폭을 지킨다', () => {
    const lines = healthLines({
      hpCurrent: 0,
      hpMax: 0,
      mpCurrent: 0,
      mpMax: 0,
      expValue: 0,
      gold: 0,
    })
    // command4.c:87-92
    expect(lines[1]).toBe(' [체  력] 0/0              [도  력] 0/0             [방어력]: 87')
    // command4.c:100
    expect(lines[2]).toBe(' [목표치] 0                [  돈  ] 0냥')
  })

  it('16자를 넘는 hp/hpmax는 채움 없이 그대로 붙는다', () => {
    const lines = healthLines({ hpCurrent: 123456789, hpMax: 987654321 })
    // command4.c:87
    expect(lines[1]).toBe(' [체  력] 123456789/987654321 [도  력] 20/30           [방어력]: 87')
  })

  it('음수 방어력을 부호 그대로 그린다', () => {
    // command4.c:92
    expect(healthLines({ defense: -15 })[1]).toBe(
      ' [체  력] 45/60            [도  력] 20/30           [방어력]: -15',
    )
  })

  it('비어 있지 않은 묘사는 끝 공백까지 그대로 그린다', () => {
    // command4.c:106
    expect(healthLines({ description: '웃으며  ' })[3]).toBe(' 당신은 웃으며  서 있습니다.')
  })

  it('범위 밖 직업 코드는 칭호를 빈 문자열로 그린다', () => {
    // command4.c:50
    expect(healthLines({ class: 99 })[0]).toBe('무한 :  (레벨 10) *중독* ')
  })
})

describe('describeInfoSheet — 원본 대조', () => {
  it('정보 24줄을 원문 형식 그대로 한 행에 그린다', () => {
    expect(describeInfoSheet(INFO)).toBe(INFO_LINES.join('\n'))
  })

  it('접속시간 줄은 하나이고 [엔터] 프롬프트 줄은 없다', () => {
    const text = describeInfoSheet(INFO)
    // command4.c:271
    expect(text.split('접속시간')).toHaveLength(2)
    // command4.c:305
    expect(text).not.toContain('[엔터]')
    expect(text.split('\n')).toHaveLength(24)
  })

  it('describeInfoEvent가 info action을 위임한다', () => {
    expect(describeInfoEvent(INFO)).toBe(INFO_LINES.join('\n'))
  })
})

describe('ACTIVE_EFFECT_LABELS', () => {
  it('원본 14개 순서·문구(은둔감지·주문감지 원문 라벨)를 둔다', () => {
    // command4.c:355-368
    expect(Object.entries(ACTIVE_EFFECT_LABELS)).toEqual([
      ['bless', '성현진'],
      ['light', '발광'],
      ['protect', '수호진'],
      ['invisible', '은둔법'],
      ['detectInvisible', '은둔감지'],
      ['detectMagic', '주문감지'],
      ['levitate', '부양술'],
      ['resistFire', '방열진'],
      ['fly', '비상술'],
      ['resistMagic', '보마진'],
      ['knowAlignment', '선악감지'],
      ['resistCold', '방한진'],
      ['breatheWater', '수생술'],
      ['earthShield', '지방호'],
    ])
  })
})

describe('describeInfoSheet — 경계', () => {
  it.each([
    ['evil', false, '[직  업] 검사                       [성  향] 선  (악합니다)'], // command4.c:252
    ['neutral', true, '[직  업] 검사                       [성  향] 악  (평범합니다)'], // command4.c:254
    ['good', false, '[직  업] 검사                       [성  향] 선  (선합니다) '], // command4.c:256
    ['good', true, '[직  업] 검사                       [성  향] 악  (선합니다) '], // command4.c:256
  ] as const)('성향 %s·chaos %s', (alignmentBand, chaos, expected) => {
    expect(infoLines({ alignmentBand, chaos })[3]).toBe(expected)
  })

  it('0값(hp 0/0·돈 0·경험치 0)도 채움 폭을 지킨다', () => {
    const lines = infoLines({
      hpCurrent: 0,
      hpMax: 0,
      mpCurrent: 0,
      mpMax: 0,
      experience: 0,
      expRemaining: 0,
      gold: 0,
    })
    // command4.c:283
    expect(lines[9]).toBe('[체  력] 0    /0              [경험치] 0 ( 0의 경험치가 필요합니다. )')
    // command4.c:286
    expect(lines[10]).toBe('[도  력] 0    /0              [  돈  ] 0      ')
  })

  it('숙련 0은 " 0%", 110은 "110%"로 그린다', () => {
    const lines = infoLines({
      weaponProficiency: [0, 110, 0, 110, 0],
      realmProficiency: [110, 0, 110, 0],
    })
    // command4.c:292
    expect(lines[15]).toBe('[ 도 ]  0%         [ 검 ] 110%         [ 봉 ]  0%')
    // command4.c:295
    expect(lines[16]).toBe('[ 창 ] 110%         [ 궁 ]  0%')
    // command4.c:300
    expect(lines[19]).toBe('[ 땅 ] 110%      [바람]  0%    [ 불 ] 110%   [ 물 ]  0%')
  })

  it('음수 방어력을 부호 그대로 그린다', () => {
    // command4.c:288
    expect(infoLines({ defense: -15 })[11]).toBe(
      '[방어력] -15                  [소지품 무게] 23 근 (총 4개).',
    )
  })

  it('주문·효과가 비면 없음.으로 그린다', () => {
    const lines = infoLines({ spells: [], effects: [] })
    // command4.c:342
    expect(lines[21]).toBe('주문: 없음.')
    // command4.c:370
    expect(lines[22]).toBe('당신의 현주문: 없음.')
  })

  it('주문 1개는 마침표로 끝난다', () => {
    // command4.c:349
    expect(infoLines({ spells: ['회복'] })[21]).toBe('주문: 회복.')
  })

  it('효과 14개 전부를 원본 순서로 잇는다', () => {
    const effects = Object.keys(ACTIVE_EFFECT_LABELS) as InfoSheetResult['effects']
    // command4.c:355-372
    expect(infoLines({ effects })[22]).toBe(
      '당신의 현주문: 성현진, 발광, 수호진, 은둔법, 은둔감지, 주문감지, 부양술, 방열진, 비상술, 보마진, 선악감지, 방한진, 수생술, 지방호.',
    )
  })

  it('범위 밖 직업·종족 코드는 ?로, 칭호는 빈 문자열로 그린다', () => {
    const lines = infoLines({ class: 99, race: 99 })
    // command4.c:262
    expect(lines[0]).toBe('[이  름] 무한        [칭  호] ')
    // command4.c:264
    expect(lines[2]).toBe('[레  벨] 10                         [종  족] ?')
    // command4.c:266
    expect(lines[3]).toBe('[직  업] ?                          [성  향] 선  (평범합니다)')
  })
})
