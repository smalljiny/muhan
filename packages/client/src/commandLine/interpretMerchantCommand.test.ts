// 몬스터 상점 명령(선택·구입, monster-shop-purchase 스펙 §3.6·D6·플랜 P7)의 입력란 해석 — 인자 없음·몬스터만·
// 몬스터와 물건·서수·범위 밖 서수·자르기를 단정한다. 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { MERCHANT_LOCAL_REJECT } from './interpretMerchantCommand.js'

const LONG_NAME = 'ㄱ'.repeat(40)
const TRUNCATED = 'ㄱ'.repeat(32)

describe('interpretCommandLine — 몬스터 상점 선택', () => {
  it.each<[string, ClientCommand]>([
    // 인자가 없으면 merchant 없이 보내 서버가 원문 사용법으로 거부한다.
    ['선택', { type: 'item:merchant', action: 'list' }],
    ['문주 선택', { type: 'item:merchant', action: 'list', merchant: '문주' }],
    [
      '문주 2 선택',
      { type: 'item:merchant', action: 'list', merchant: '문주', merchantOrdinal: 2 },
    ],
    // 서수 1은 생략한다.
    ['문주 1 선택', { type: 'item:merchant', action: 'list', merchant: '문주' }],
    // 둘째 이후 인자는 버린다.
    ['문주 단검 선택', { type: 'item:merchant', action: 'list', merchant: '문주' }],
    ['문주 단검 0 선택', { type: 'item:merchant', action: 'list', merchant: '문주' }],
    [`${LONG_NAME} 선택`, { type: 'item:merchant', action: 'list', merchant: TRUNCATED }],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it.each([['문주 0 선택'], ['문주 100 선택'], ['문주 -1 선택']])(
    '몬스터 서수가 와이어 범위 밖인 %j는 "그런 사람은 없습니다."로 로컬 거부한다',
    (line) => {
      expect(interpretCommandLine(line)).toStrictEqual({
        kind: 'reject',
        message: MERCHANT_LOCAL_REJECT.merchantNotFound,
      })
    },
  )
})

describe('interpretCommandLine — 몬스터 상점 구입', () => {
  it.each<[string, ClientCommand]>([
    ['구입', { type: 'item:merchant', action: 'buy' }],
    // 물건 인자가 없으면 merchant만 보낸다 — 서버가 "사용법: <괴물이름> <물건> 구입"으로 답한다.
    ['문주 구입', { type: 'item:merchant', action: 'buy', merchant: '문주' }],
    ['문주 2 구입', { type: 'item:merchant', action: 'buy', merchant: '문주', merchantOrdinal: 2 }],
    // P7 — 물건 인자가 없으면 범위 밖 몬스터 서수는 거부하지 않고 빼고 보낸다(원본은 인자 개수 검사가 먼저다).
    ['문주 0 구입', { type: 'item:merchant', action: 'buy', merchant: '문주' }],
    ['문주 100 구입', { type: 'item:merchant', action: 'buy', merchant: '문주' }],
    ['문주 단검 구입', { type: 'item:merchant', action: 'buy', merchant: '문주', target: '단검' }],
    [
      '문주 2 단검 3 구입',
      {
        type: 'item:merchant',
        action: 'buy',
        merchant: '문주',
        merchantOrdinal: 2,
        target: '단검',
        ordinal: 3,
      },
    ],
    [
      '문주 1 단검 1 구입',
      { type: 'item:merchant', action: 'buy', merchant: '문주', target: '단검' },
    ],
    // 셋째 이후 인자는 버린다.
    [
      '문주 단검 생쥐 구입',
      { type: 'item:merchant', action: 'buy', merchant: '문주', target: '단검' },
    ],
    [
      `${LONG_NAME} ${LONG_NAME} 구입`,
      { type: 'item:merchant', action: 'buy', merchant: TRUNCATED, target: TRUNCATED },
    ],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it.each([
    ['문주 0 단검 구입'],
    ['문주 100 단검 구입'],
    ['문주 단검 0 구입'],
    ['문주 단검 100 구입'],
    ['문주 0 단검 0 구입'],
  ])(
    '두 인자가 모두 있고 서수가 와이어 범위 밖인 %j는 "그것은 여기 없습니다."로 로컬 거부한다(D6)',
    (line) => {
      expect(interpretCommandLine(line)).toStrictEqual({
        kind: 'reject',
        message: MERCHANT_LOCAL_REJECT.itemNotFound,
      })
    },
  )
})

describe('MERCHANT_LOCAL_REJECT', () => {
  it('로컬 거부 문구는 원본 원문이다', () => {
    expect(MERCHANT_LOCAL_REJECT).toStrictEqual({
      merchantNotFound: '그런 사람은 없습니다.',
      itemNotFound: '그것은 여기 없습니다.',
    })
  })
})
