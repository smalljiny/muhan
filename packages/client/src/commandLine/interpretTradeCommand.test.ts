// 교환 입력란 해석 표 테스트(item-trade-command 스펙 §3.6·D12) — 원본 command10.c trade(:664-790)의
// 로컬 거부 문구와 와이어 명령 형태를 행마다 고정한다.
import { describe, expect, it } from 'vitest'
import { clientCommandSchema, TRADE_TEXT, type ClientCommand } from 'shared/protocol'
import { interpretCommandLine } from './interpretCommandLine.js'
import { interpretTradeCommand, TRADE_LOCAL_REJECT } from './interpretTradeCommand.js'
import { resolveVerb } from './resolveVerb.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const LONG_NAME = 'ㄱ'.repeat(40)
const TRUNCATED = 'ㄱ'.repeat(32)

/** 진입점(interpretCommandLine)으로 command 결과를 정확히 단언하고 와이어 스키마 통과도 확인한다. */
function expectCommand(line: string, expected: ClientCommand): void {
  expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
  expect(clientCommandSchema.safeParse(expected).success).toBe(true)
}

function expectReject(line: string, message: string): void {
  expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
}

describe('TRADE_LOCAL_REJECT — 원본 문구', () => {
  it('문구가 TRADE_TEXT 값과 같다', () => {
    expect(TRADE_LOCAL_REJECT).toStrictEqual({
      noArgs: TRADE_TEXT.noArgs,
      usage: TRADE_TEXT.usage,
      notHere: TRADE_TEXT.notHere,
      notCarried: TRADE_TEXT.notCarried,
    })
  })
})

describe('interpretCommandLine — 교환 로컬 거부', () => {
  it.each<[string, string]>([
    // command10.c:678 — 인자 0개
    ['교환', '누구와 교환하시려구요?'],
    // 첫 숫자는 동사 값이라 인자가 아니다.
    ['2 교환', '누구와 교환하시려구요?'],
    // command10.c:683 — 인자 1개(서수 범위보다 먼저 본다)
    ['사과 교환', '사용법: <물건> <괴물이름> 교환'],
    ['사과 2 교환', '사용법: <물건> <괴물이름> 교환'],
    ['사과 0 교환', '사용법: <물건> <괴물이름> 교환'],
    // command10.c:691 — 몬스터 서수 범위 밖
    ['사과 상인 0 교환', '그것은 여기 없습니다.'],
    ['사과 상인 -1 교환', '그것은 여기 없습니다.'],
    ['사과 상인 100 교환', '그것은 여기 없습니다.'],
    // command10.c:705 — 아이템 서수 범위 밖
    ['사과 0 상인 교환', '당신은 그런 물건을 갖고 있지 않습니다.'],
    ['사과 -1 상인 교환', '당신은 그런 물건을 갖고 있지 않습니다.'],
    ['사과 100 상인 99 교환', '당신은 그런 물건을 갖고 있지 않습니다.'],
    // 둘 다 범위 밖이면 몬스터가 먼저다.
    ['사과 0 상인 0 교환', '그것은 여기 없습니다.'],
    ['사과 100 상인 100 교환', '그것은 여기 없습니다.'],
  ])('%s → %s', (line, message) => {
    expectReject(line, message)
  })
})

describe('interpretCommandLine — 교환 와이어 명령', () => {
  it.each<[string, ClientCommand]>([
    ['사과 상인 교환', { type: 'item:trade', target: '사과', trader: '상인' }],
    // 서수 1은 생략 기본값과 같아 싣지 않는다.
    ['사과 1 상인 1 교환', { type: 'item:trade', target: '사과', trader: '상인' }],
    ['사과 2 상인 교환', { type: 'item:trade', target: '사과', ordinal: 2, trader: '상인' }],
    ['사과 상인 3 교환', { type: 'item:trade', target: '사과', trader: '상인', traderOrdinal: 3 }],
    [
      '사과 99 상인 99 교환',
      { type: 'item:trade', target: '사과', ordinal: 99, trader: '상인', traderOrdinal: 99 },
    ],
    // 셋째 이후 인자와 그 서수는 버린다(원본 str[1]·str[2]만 읽는다).
    ['사과 상인 칼 0 방패 교환', { type: 'item:trade', target: '사과', trader: '상인' }],
    // 동사 값은 버린다.
    ['0 사과 상인 교환', { type: 'item:trade', target: '사과', trader: '상인' }],
    // 원본에 전체 지목·금화 갈래가 없어 이름으로 보낸다.
    ['모두 상인 교환', { type: 'item:trade', target: '모두', trader: '상인' }],
    ['모든사과 모두 교환', { type: 'item:trade', target: '모든사과', trader: '모두' }],
    ['100냥 상인 교환', { type: 'item:trade', target: '100냥', trader: '상인' }],
  ])('%s', (line, expected) => {
    expectCommand(line, expected)
  })

  it('두 이름을 각각 32자로 자른다', () => {
    expectCommand(`${LONG_NAME} 3 ${LONG_NAME} 4 교환`, {
      type: 'item:trade',
      target: TRUNCATED,
      ordinal: 3,
      trader: TRUNCATED,
      traderOrdinal: 4,
    })
  })
})

describe('교 한 글자 동사', () => {
  it('앞선 접두 항목 교란(circle)으로 풀려 교환이 되지 않는다', () => {
    expect(resolveVerb('교')).toBe('circle')
    expect(interpretCommandLine('사과 상인 교')).toStrictEqual(
      interpretCommandLine('사과 상인 교란'),
    )
    expect(interpretCommandLine('사과 상인 교')).not.toMatchObject({
      command: { type: 'item:trade' },
    })
  })
})

describe('interpretTradeCommand — 직접 호출', () => {
  it('토크나이즈 결과의 앞 두 인자를 접는다', () => {
    expect(interpretTradeCommand(tokenizeCommandLine('사과 2 상인 3 교환'))).toStrictEqual({
      kind: 'command',
      command: {
        type: 'item:trade',
        target: '사과',
        ordinal: 2,
        trader: '상인',
        traderOrdinal: 3,
      },
    })
  })
})
