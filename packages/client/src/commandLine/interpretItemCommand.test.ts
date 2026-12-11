import { describe, it, expect } from 'vitest'
import { clientCommandSchema, COMMAND_ORDINAL_MAX, type ClientCommand } from 'shared/protocol'
import { interpretItemCommand, ITEM_LOCAL_REJECT } from './interpretItemCommand.js'
import { tokenizeCommandLine, type ParsedCommandLine } from './tokenizeCommandLine.js'

type Handler = 'get' | 'drop'

/** 줄을 토큰화해 아이템 해석에 넘긴다(동사 해석은 이 테스트 범위 밖이라 핸들러를 직접 고른다). */
function interpretLine(handler: Handler, line: string) {
  return interpretItemCommand(handler, tokenizeCommandLine(line))
}

/** command 결과를 정확히 단언하고 와이어 스키마 통과도 함께 확인한다. */
function expectCommand(handler: Handler, line: string, expected: ClientCommand): void {
  const result = interpretLine(handler, line)
  expect(result).toStrictEqual({ kind: 'command', command: expected })
  if (result.kind === 'command') {
    expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
  }
}

function expectReject(handler: Handler, line: string, message: string): void {
  expect(interpretLine(handler, line)).toStrictEqual({ kind: 'reject', message })
}

describe('interpretItemCommand — 완료 기준 7문장', () => {
  it.each<[Handler, string, ClientCommand]>([
    ['drop', '사과 버려', { type: 'item:drop', target: '사과' }],
    ['drop', '100냥 버려', { type: 'item:dropGold', amount: 100 }],
    ['drop', '모두 버려', { type: 'item:drop', all: true }],
    ['drop', '사과 보따리 넣어', { type: 'item:put', target: '사과', containerTarget: '보따리' }],
    ['get', '보따리 사과 꺼내', { type: 'item:take', target: '사과', containerTarget: '보따리' }],
    ['get', '모든사과 주워', { type: 'item:get', all: true, target: '사과' }],
    ['drop', '사과 2 버려', { type: 'item:drop', target: '사과', ordinal: 2 }],
  ])('%s: %s', (handler, line, expected) => {
    expectCommand(handler, line, expected)
  })
})

describe('interpretItemCommand — get 표', () => {
  it('인자 0개는 "뭘 주우시게요?"로 거부한다', () => {
    expectReject('get', '주워', '뭘 주우시게요?')
  })

  it.each<[string, ClientCommand]>([
    ['모두 주워', { type: 'item:get', all: true }],
    ['모든 주워', { type: 'item:get', all: true }],
    ['모든사과 주워', { type: 'item:get', all: true, target: '사과' }],
    ['모든모두 주워', { type: 'item:get', all: true }],
    ['사과 주워', { type: 'item:get', target: '사과' }],
    ['사과 3 주워', { type: 'item:get', target: '사과', ordinal: 3 }],
    // 동사가 아니라 인자 수로 가른다 — 꺼내 1인자도 바닥 줍기다.
    ['사과 꺼내', { type: 'item:get', target: '사과' }],
  ])('1인자 %s', (line, expected) => {
    expectCommand('get', line, expected)
  })

  it.each<[string, ClientCommand]>([
    ['보따리 모두 꺼내', { type: 'item:take', all: true, containerTarget: '보따리' }],
    [
      '보따리 2 모든사과 꺼내',
      {
        type: 'item:take',
        all: true,
        target: '사과',
        containerTarget: '보따리',
        containerOrdinal: 2,
      },
    ],
    ['보따리 모든모두 꺼내', { type: 'item:take', all: true, containerTarget: '보따리' }],
    ['보따리 모든 꺼내', { type: 'item:take', all: true, containerTarget: '보따리' }],
    ['보따리 사과 꺼내', { type: 'item:take', target: '사과', containerTarget: '보따리' }],
    [
      '보따리 3 사과 2 꺼내',
      {
        type: 'item:take',
        target: '사과',
        ordinal: 2,
        containerTarget: '보따리',
        containerOrdinal: 3,
      },
    ],
    // 동사가 아니라 인자 수로 가른다 — 주워 2인자도 꺼내기다.
    ['보따리 사과 주워', { type: 'item:take', target: '사과', containerTarget: '보따리' }],
  ])('2인자 이상 %s', (line, expected) => {
    expectCommand('get', line, expected)
  })
})

describe('interpretItemCommand — drop 표', () => {
  it('인자 0개는 "무엇을 버리실려구요?"로 거부한다', () => {
    expectReject('drop', '버려', '무엇을 버리실려구요?')
  })

  describe('냥', () => {
    it.each<[string, number]>([
      ['100냥 버려', 100],
      ['+5냥 버려', 5],
      ['10개냥 버려', 10],
      // 냥 인자에 붙은 서수는 버린다(drop_money는 val을 보지 않는다).
      ['100냥 3 버려', 100],
      ['100냥 0 버려', 100],
      // atol처럼 앞 공백류(isspace)는 건너뛴다 — 토크나이저는 공백·#로만 자르므로 탭은 조각에 남는다.
      ['\t100냥 버려', 100],
      ['\t\v\f\r+7냥 버려', 7],
    ])('%j → item:dropGold %d', (line, amount) => {
      expectCommand('drop', line, { type: 'item:dropGold', amount })
    })

    it.each(['0냥 버려', '-5냥 버려', '모든냥 버려', 'abc냥 버려', '-99999999999999999냥 버려'])(
      '%s → "돈의 단위는 음수가 될수 없습니다."',
      (line) => {
        expectReject('drop', line, '돈의 단위는 음수가 될수 없습니다.')
      },
    )

    it('안전 정수 초과 금액은 "당신은 그만큼의 돈을 가지고 있지 않습니다."로 거부한다', () => {
      expectReject('drop', '9007199254740992냥 버려', '당신은 그만큼의 돈을 가지고 있지 않습니다.')
    })

    it('안전 정수 상한 금액은 그대로 보낸다', () => {
      expectCommand('drop', `${Number.MAX_SAFE_INTEGER}냥 버려`, {
        type: 'item:dropGold',
        amount: Number.MAX_SAFE_INTEGER,
      })
    })

    it('냥 단독(글자 수 1)은 이름 냥으로 버린다', () => {
      expectCommand('drop', '냥 버려', { type: 'item:drop', target: '냥' })
    })

    it('넣기 1인자(동사 넣어)도 냥이면 금화 버리기다', () => {
      expectCommand('drop', '100냥 넣어', { type: 'item:dropGold', amount: 100 })
    })
  })

  it.each<[string, ClientCommand]>([
    ['모두 버려', { type: 'item:drop', all: true }],
    ['모든 버려', { type: 'item:drop', all: true }],
    ['모든사과 버려', { type: 'item:drop', all: true, target: '사과' }],
    ['모든모두 버려', { type: 'item:drop', all: true }],
    ['사과 버려', { type: 'item:drop', target: '사과' }],
    ['사과 2 버려', { type: 'item:drop', target: '사과', ordinal: 2 }],
  ])('1인자 %s', (line, expected) => {
    expectCommand('drop', line, expected)
  })

  it.each<[string, ClientCommand]>([
    ['모두 보따리 넣어', { type: 'item:put', all: true, containerTarget: '보따리' }],
    [
      '모든사과 보따리 2 넣어',
      {
        type: 'item:put',
        all: true,
        target: '사과',
        containerTarget: '보따리',
        containerOrdinal: 2,
      },
    ],
    ['모든모두 보따리 넣어', { type: 'item:put', all: true, containerTarget: '보따리' }],
    ['모든 보따리 넣어', { type: 'item:put', all: true, containerTarget: '보따리' }],
    ['사과 보따리 넣어', { type: 'item:put', target: '사과', containerTarget: '보따리' }],
    [
      '사과 2 보따리 3 넣어',
      {
        type: 'item:put',
        target: '사과',
        ordinal: 2,
        containerTarget: '보따리',
        containerOrdinal: 3,
      },
    ],
    // 동사가 아니라 인자 수로 가른다 — 버려 2인자도 넣기다.
    ['사과 보따리 버려', { type: 'item:put', target: '사과', containerTarget: '보따리' }],
  ])('2인자 이상 %s', (line, expected) => {
    expectCommand('drop', line, expected)
  })
})

describe('interpretItemCommand — 범위 밖 서수', () => {
  it.each<[Handler, string, string]>([
    ['get', '사과 0 주워', '그런건 여기 없어요.'],
    ['drop', '사과 100 버려', '당신은 그런것을 갖고 있지 않습니다.'],
    ['get', '보따리 0 사과 꺼내', '그런것은 보이지 않습니다.'],
    ['get', '보따리 사과 -1 꺼내', '그 안에 그런것은 없어요.'],
    ['drop', '사과 보따리 100 넣어', '그런 물건은 없습니다.'],
    ['drop', '사과 0 보따리 넣어', '당신은 그런것을 갖고 있지 않습니다.'],
  ])('%s: %s → %s', (handler, line, message) => {
    expectReject(handler, line, message)
  })

  it.each<[Handler, string, string]>([
    ['get', '사과 - 주워', '그런건 여기 없어요.'],
    ['get', '사과 -3 주워', '그런건 여기 없어요.'],
    ['drop', '사과 99999999999999999 버려', '당신은 그런것을 갖고 있지 않습니다.'],
    ['drop', '사과 -99999999999999999 버려', '당신은 그런것을 갖고 있지 않습니다.'],
  ])('0·음수·안전 정수 밖도 범위 밖이다 — %s: %s', (handler, line, message) => {
    expectReject(handler, line, message)
  })

  it('상한 서수(COMMAND_ORDINAL_MAX)는 범위 안이다', () => {
    expectCommand('drop', `사과 ${COMMAND_ORDINAL_MAX} 버려`, {
      type: 'item:drop',
      target: '사과',
      ordinal: COMMAND_ORDINAL_MAX,
    })
  })

  it('컨테이너·물건 둘 다 범위 밖이면 컨테이너 문구다', () => {
    expectReject('get', '보따리 0 사과 0 꺼내', '그런것은 보이지 않습니다.')
    expectReject('drop', '사과 0 보따리 0 넣어', '그런 물건은 없습니다.')
  })

  it('컨테이너 서수 0은 버리지 않고 컨테이너 문구로 거부한다', () => {
    expectReject('get', '보따리 - 모두 꺼내', '그런것은 보이지 않습니다.')
    expectReject('drop', '모두 보따리 0 넣어', '그런 물건은 없습니다.')
  })

  it('모두·모든X에 붙은 서수는 범위 밖 판정보다 먼저 버린다', () => {
    expectCommand('drop', '모두 0 버려', { type: 'item:drop', all: true })
    expectCommand('get', '모든사과 0 주워', { type: 'item:get', all: true, target: '사과' })
    expectCommand('get', '보따리 모두 100 꺼내', {
      type: 'item:take',
      all: true,
      containerTarget: '보따리',
    })
    expectCommand('drop', '모든사과 -1 보따리 넣어', {
      type: 'item:put',
      all: true,
      target: '사과',
      containerTarget: '보따리',
    })
  })
})

describe('interpretItemCommand — 추가 규칙', () => {
  it('넣기·꺼내기의 100냥은 이름으로 보낸다', () => {
    expectCommand('drop', '100냥 보따리 넣어', {
      type: 'item:put',
      target: '100냥',
      containerTarget: '보따리',
    })
    expectCommand('get', '보따리 100냥 꺼내', {
      type: 'item:take',
      target: '100냥',
      containerTarget: '보따리',
    })
  })

  it('셋째 이후 인자는 버린다', () => {
    expectCommand('drop', '사과 보따리 상자 궤짝 넣어', {
      type: 'item:put',
      target: '사과',
      containerTarget: '보따리',
    })
    expectCommand('get', '보따리 사과 상자 0 꺼내', {
      type: 'item:take',
      target: '사과',
      containerTarget: '보따리',
    })
  })

  it('서수 1은 ordinal을 생략한다', () => {
    const result = interpretLine('drop', '사과 1 버려')
    expect(result).toStrictEqual({
      kind: 'command',
      command: { type: 'item:drop', target: '사과' },
    })
    const take = interpretLine('get', '보따리 1 사과 1 꺼내')
    expect(take).toStrictEqual({
      kind: 'command',
      command: { type: 'item:take', target: '사과', containerTarget: '보따리' },
    })
  })

  it('33자 인자는 앞 32자로 잘린다', () => {
    expectCommand('drop', `${'가'.repeat(33)} 버려`, { type: 'item:drop', target: '가'.repeat(32) })
    expectCommand('get', `${'a'.repeat(40)} ${'b'.repeat(33)} 꺼내`, {
      type: 'item:take',
      target: 'b'.repeat(32),
      containerTarget: 'a'.repeat(32),
    })
  })

  it('32자 인자는 그대로 둔다', () => {
    expectCommand('drop', `${'가'.repeat(32)} 버려`, { type: 'item:drop', target: '가'.repeat(32) })
  })

  it('서로게이트 쌍 글자는 쪼개지 않고 와이어 길이 안으로 자른다', () => {
    expectCommand('drop', `${'😀'.repeat(20)} 버려`, { type: 'item:drop', target: '😀'.repeat(16) })
    expectCommand('drop', `a${'😀'.repeat(20)} 버려`, {
      type: 'item:drop',
      target: `a${'😀'.repeat(15)}`,
    })
  })

  it('냥 판정은 절단 뒤 문자열로 한다', () => {
    // 33번째 글자 뒤로 밀린 냥은 잘려 나가 이름이 된다.
    expectCommand('drop', `${'가'.repeat(32)}냥 버려`, {
      type: 'item:drop',
      target: '가'.repeat(32),
    })
    // 절단으로 끝 글자가 냥이 되면 금화 버리기다.
    expectCommand('drop', `1${'가'.repeat(30)}냥나 버려`, { type: 'item:dropGold', amount: 1 })
  })

  it('모든 판정은 절단 뒤 문자열로 한다', () => {
    expectCommand('get', `모든${'가'.repeat(31)} 주워`, {
      type: 'item:get',
      all: true,
      target: '가'.repeat(30),
    })
  })

  it('직접 만든 ParsedCommandLine도 받는다(verbValue는 보지 않는다)', () => {
    const parsed: ParsedCommandLine = {
      verb: '버려',
      args: [{ word: '사과', ordinal: 4 }],
      verbValue: 7,
    }
    expect(interpretItemCommand('drop', parsed)).toStrictEqual({
      kind: 'command',
      command: { type: 'item:drop', target: '사과', ordinal: 4 },
    })
  })
})

describe('ITEM_LOCAL_REJECT', () => {
  it('원본 문구 아홉 개를 담는다', () => {
    expect(new Set(Object.values(ITEM_LOCAL_REJECT))).toStrictEqual(
      new Set([
        '뭘 주우시게요?',
        '무엇을 버리실려구요?',
        '돈의 단위는 음수가 될수 없습니다.',
        '당신은 그만큼의 돈을 가지고 있지 않습니다.',
        '그런건 여기 없어요.',
        '당신은 그런것을 갖고 있지 않습니다.',
        '그런것은 보이지 않습니다.',
        '그 안에 그런것은 없어요.',
        '그런 물건은 없습니다.',
      ]),
    )
  })
})
