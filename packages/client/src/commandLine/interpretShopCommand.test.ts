// 상점 명령(품목·사·팔아·가치·가격·수리, shop-commands 스펙 §3.6·플랜 P5)의 입력란 해석 — 동사별 (인자 없음·
// 물건만·물건 서수 2·둘째 이후 인자 버림), 범위 밖 서수의 원문 로컬 거부, 32자 자르기를 단정한다.
// 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { SHOP_LOCAL_REJECT } from './interpretShopCommand.js'

const LONG_NAME = 'ㄱ'.repeat(33)
const TRUNCATED = 'ㄱ'.repeat(32)

describe('interpretCommandLine — 상점 명령 동사', () => {
  it.each<[string, ClientCommand]>([
    // 품목 — 인자를 버린다.
    ['품목', { type: 'item:shop', action: 'list' }],
    ['칼 품목', { type: 'item:shop', action: 'list' }],
    ['칼 0 품목', { type: 'item:shop', action: 'list' }],
    // 사
    ['사', { type: 'item:shop', action: 'buy' }],
    ['칼 사', { type: 'item:shop', action: 'buy', target: '칼' }],
    ['칼 2 사', { type: 'item:shop', action: 'buy', target: '칼', ordinal: 2 }],
    ['칼 방패 사', { type: 'item:shop', action: 'buy', target: '칼' }],
    // 팔아
    ['팔아', { type: 'item:shop', action: 'sell' }],
    ['칼 팔아', { type: 'item:shop', action: 'sell', target: '칼' }],
    ['칼 2 팔아', { type: 'item:shop', action: 'sell', target: '칼', ordinal: 2 }],
    // 가치·가격 — 둘 다 value다.
    ['가치', { type: 'item:shop', action: 'value' }],
    ['칼 가치', { type: 'item:shop', action: 'value', target: '칼' }],
    ['칼 가격', { type: 'item:shop', action: 'value', target: '칼' }],
    ['칼 3 가격', { type: 'item:shop', action: 'value', target: '칼', ordinal: 3 }],
    // 33자 이름은 와이어 상한 32자로 자른다. 서수 1은 생략한다.
    [`${LONG_NAME} 사`, { type: 'item:shop', action: 'buy', target: TRUNCATED }],
    ['칼 1 팔아', { type: 'item:shop', action: 'sell', target: '칼' }],
    // 와이어 상한 서수(99)는 그대로 보낸다.
    ['칼 99 사', { type: 'item:shop', action: 'buy', target: '칼', ordinal: 99 }],
    // 수리 — 인자가 없으면 target 없이 보내 서버가 "무엇을 …" 원문을 돌려준다.
    ['수리', { type: 'item:shop', action: 'repair' }],
    ['칼 수리', { type: 'item:shop', action: 'repair', target: '칼' }],
    ['칼 2 갑옷 수리', { type: 'item:shop', action: 'repair', target: '칼', ordinal: 2 }],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it.each([
    ['칼 0 사', SHOP_LOCAL_REJECT.buyNotFound],
    ['칼 100 사', SHOP_LOCAL_REJECT.buyNotFound],
    ['칼 0 팔아', SHOP_LOCAL_REJECT.notCarried],
    ['칼 100 팔아', SHOP_LOCAL_REJECT.notCarried],
    ['칼 0 가치', SHOP_LOCAL_REJECT.notCarried],
    ['칼 100 가격', SHOP_LOCAL_REJECT.notCarried],
    ['칼 0 수리', SHOP_LOCAL_REJECT.notCarried],
    ['칼 -1 수리', SHOP_LOCAL_REJECT.notCarried],
  ])('서수가 와이어 범위 밖인 %j는 원문으로 로컬 거부한다', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })

  it('로컬 거부 문구는 원본 원문이다', () => {
    expect(SHOP_LOCAL_REJECT).toStrictEqual({
      buyNotFound: '그런 물건은 팔지 않습니다.',
      notCarried: '당신은 그런 물건을 갖고 있지 않습니다.',
    })
  })
})
