// 줘 입력란 해석 표 테스트(item-give-command 스펙 §3.4) — 원본 command8.c give(:28-134)·give_money(:143-193)
// 의 로컬 거부 문구와 와이어 명령 형태를 행마다 고정한다.
import { describe, it, expect } from 'vitest'
import { clientCommandSchema, COMMAND_ORDINAL_MAX, type ClientCommand } from 'shared/protocol'
import { GIVE_LOCAL_REJECT, interpretGiveCommand } from './interpretGiveCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

function interpretLine(line: string) {
  return interpretGiveCommand(tokenizeCommandLine(line))
}

/** command 결과를 정확히 단언하고 와이어 스키마 통과도 함께 확인한다. */
function expectCommand(line: string, expected: ClientCommand): void {
  const result = interpretLine(line)
  expect(result).toStrictEqual({ kind: 'command', command: expected })
  if (result.kind === 'command') {
    expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
  }
}

function expectReject(line: string, message: string): void {
  expect(interpretLine(line)).toStrictEqual({ kind: 'reject', message })
}

describe('GIVE_LOCAL_REJECT — 원본 문구', () => {
  it('문구 표가 원본 리터럴과 같다', () => {
    expect(GIVE_LOCAL_REJECT).toStrictEqual({
      // command8.c:42-45
      noRecipient: '누구에게 주시려구요?',
      // command8.c:155-158
      moneyNotPositive: '돈의 단위는 음수가 될수 없습니다.',
      // command8.c:160-163(item:dropGold 선례)
      moneyTooMuch: '당신은 그만큼의 돈을 가지고 있지 않습니다.',
      // command8.c:173-176·:71-73
      recipientMissing: '그런 사람은 여기 없어요!',
      // command8.c:56-59
      itemMissing: '당신은 그런것을 갖고 있지 않습니다.',
    })
    expect(Object.keys(GIVE_LOCAL_REJECT)).toHaveLength(5)
  })
})

describe('interpretGiveCommand — 인자 부족', () => {
  it.each(['줘', '사과 줘', '100냥 줘'])('%s → "누구에게 주시려구요?"', (line) => {
    expectReject(line, '누구에게 주시려구요?')
  })
})

describe('interpretGiveCommand — 금화', () => {
  it.each(['0냥 철수 줘', '-5냥 철수 줘', '냥냥 철수 줘'])('%s → 음수 문구', (line) => {
    expectReject(line, '돈의 단위는 음수가 될수 없습니다.')
  })

  it('금액이 MAX_SAFE_INTEGER를 넘으면 "그만큼의 돈" 문구로 거부한다', () => {
    expectReject(
      `${Number.MAX_SAFE_INTEGER + 2}냥 철수 줘`,
      '당신은 그만큼의 돈을 가지고 있지 않습니다.',
    )
  })

  it('금액이 MAX_SAFE_INTEGER와 같으면 보낸다', () => {
    expectCommand(`${Number.MAX_SAFE_INTEGER}냥 철수 줘`, {
      type: 'item:giveGold',
      amount: Number.MAX_SAFE_INTEGER,
      recipient: '철수',
    })
  })

  it.each([0, -1, COMMAND_ORDINAL_MAX + 1])('받는 쪽 서수 %i는 "그런 사람은 여기 없어요!"', (n) => {
    expectReject(`100냥 경비병 ${n} 줘`, '그런 사람은 여기 없어요!')
  })

  it.each<[string, ClientCommand]>([
    ['100냥 철수 줘', { type: 'item:giveGold', amount: 100, recipient: '철수' }],
    [
      '100냥 경비병 2 줘',
      { type: 'item:giveGold', amount: 100, recipient: '경비병', recipientOrdinal: 2 },
    ],
    ['100냥 경비병 1 줘', { type: 'item:giveGold', amount: 100, recipient: '경비병' }],
    [
      `100냥 경비병 ${COMMAND_ORDINAL_MAX} 줘`,
      {
        type: 'item:giveGold',
        amount: 100,
        recipient: '경비병',
        recipientOrdinal: COMMAND_ORDINAL_MAX,
      },
    ],
    // 냥 인자에 붙은 서수는 보지 않는다(drop 선례).
    ['100냥 0 철수 줘', { type: 'item:giveGold', amount: 100, recipient: '철수' }],
    ['100abc냥 철수 줘', { type: 'item:giveGold', amount: 100, recipient: '철수' }],
  ])('%s', (line, expected) => {
    expectCommand(line, expected)
  })

  it('금액 판정은 받는 쪽 서수보다 먼저다', () => {
    expectReject('0냥 철수 0 줘', '돈의 단위는 음수가 될수 없습니다.')
  })
})

describe('interpretGiveCommand — 물건', () => {
  it.each([0, -3, COMMAND_ORDINAL_MAX + 1])('물건 서수 %i는 "갖고 있지 않습니다"', (n) => {
    expectReject(`사과 ${n} 철수 줘`, '당신은 그런것을 갖고 있지 않습니다.')
  })

  it.each([0, COMMAND_ORDINAL_MAX + 1])('받는 사람 서수 %i는 "그런 사람은 여기 없어요!"', (n) => {
    expectReject(`사과 철수 ${n} 줘`, '그런 사람은 여기 없어요!')
  })

  it('물건 서수 판정이 받는 사람 서수보다 먼저다', () => {
    expectReject('사과 0 철수 0 줘', '당신은 그런것을 갖고 있지 않습니다.')
  })

  it.each<[string, ClientCommand]>([
    ['사과 철수 줘', { type: 'item:give', target: '사과', recipient: '철수' }],
    ['사과 2 철수 줘', { type: 'item:give', target: '사과', ordinal: 2, recipient: '철수' }],
    ['사과 1 철수 1 줘', { type: 'item:give', target: '사과', recipient: '철수' }],
    [
      '사과 3 철수 4 줘',
      { type: 'item:give', target: '사과', ordinal: 3, recipient: '철수', recipientOrdinal: 4 },
    ],
    // 원본 give에는 전체 지목이 없다 — 모두·모든X는 이름이다.
    ['모두 철수 줘', { type: 'item:give', target: '모두', recipient: '철수' }],
    ['모든사과 철수 줘', { type: 'item:give', target: '모든사과', recipient: '철수' }],
    // 냥 한 글자는 금액 형식이 아니다.
    ['냥 철수 줘', { type: 'item:give', target: '냥', recipient: '철수' }],
    // 셋째 이후 인자는 버린다.
    ['사과 철수 영희 줘', { type: 'item:give', target: '사과', recipient: '철수' }],
    ['사과 철수 영희 0 줘', { type: 'item:give', target: '사과', recipient: '철수' }],
  ])('%s', (line, expected) => {
    expectCommand(line, expected)
  })

  it('두 인자를 32자로 자른다', () => {
    const long = '가'.repeat(40)
    expectCommand(`${long} ${long} 줘`, {
      type: 'item:give',
      target: '가'.repeat(32),
      recipient: '가'.repeat(32),
    })
  })

  it('33자째가 냥인 긴 첫 인자는 잘린 뒤 금액이 아니다', () => {
    const word = `${'1'.repeat(32)}냥`
    expectCommand(`${word} 철수 줘`, {
      type: 'item:give',
      target: '1'.repeat(32),
      recipient: '철수',
    })
  })
})

describe('interpretCommandLine — 줘 등록', () => {
  it('줘 줄을 give 핸들러로 해석한다', () => {
    expect(interpretCommandLine('사과 철수 줘')).toStrictEqual({
      kind: 'command',
      command: { type: 'item:give', target: '사과', recipient: '철수' },
    })
    expect(interpretCommandLine('100냥 철수 줘')).toStrictEqual({
      kind: 'command',
      command: { type: 'item:giveGold', amount: 100, recipient: '철수' },
    })
    expect(interpretCommandLine('줘')).toStrictEqual({
      kind: 'reject',
      message: '누구에게 주시려구요?',
    })
  })
})
