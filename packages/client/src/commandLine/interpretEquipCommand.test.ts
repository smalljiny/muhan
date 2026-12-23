// 착용 동사 해석 표 테스트(스펙 §3.4) — 입어·벗어·무장·쥐어·장비의 인자를 와이어 명령 또는 원문 로컬
// 거부로 푼다. 오라클 wear·remove_obj·ready·hold(command3.c)는 첫 인자(str[1])만 쓴다.
import { describe, expect, it } from 'vitest'
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import {
  EQUIP_LOCAL_REJECT,
  interpretEquipCommand,
  type EquipHandler,
} from './interpretEquipCommand.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

function interpretLine(handler: EquipHandler, line: string) {
  return interpretEquipCommand(handler, tokenizeCommandLine(line))
}

/** command 결과를 객체 전체로 단언하고 와이어 스키마 통과도 함께 확인한다. */
function expectCommand(handler: EquipHandler, line: string, expected: ClientCommand): void {
  const result = interpretLine(handler, line)
  expect(result).toEqual({ kind: 'command', command: expected })
  if (result.kind === 'command') {
    expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
  }
}

function expectReject(handler: EquipHandler, line: string, message: string): void {
  expect(interpretLine(handler, line)).toEqual({ kind: 'reject', message })
}

const NAME_32 = '가'.repeat(32)

describe('interpretEquipCommand — 인자 0개 거부(command3.c num < 2)', () => {
  it.each<[EquipHandler, string, string]>([
    ['wear', '입어', '뭘 입으실려구요?'],
    ['remove_obj', '벗어', '뭘 벗고 싶으세요?'],
    ['ready', '무장', '무엇을 무장하시려구요?'],
    ['hold', '쥐어', '무엇을 쥐실려구요?'],
    // 숫자 조각만 있으면 동사의 서수가 되어 인자가 0개다.
    ['wear', '3 입어', '뭘 입으실려구요?'],
  ])('%s: %j → %j', (handler, line, message) => {
    expectReject(handler, line, message)
  })

  it('고정 문구 표가 네 문구를 담는다', () => {
    expect(EQUIP_LOCAL_REJECT).toMatchObject({
      wearNothing: '뭘 입으실려구요?',
      removeNothing: '뭘 벗고 싶으세요?',
      readyNothing: '무엇을 무장하시려구요?',
      holdNothing: '무엇을 쥐실려구요?',
    })
  })
})

describe('interpretEquipCommand — 장비', () => {
  it.each(['장비', '사과 장비', '사과 0 배 장비'])(
    '%j는 인자와 무관하게 equipment:list다',
    (line) => {
      expectCommand('equipment', line, { type: 'equipment:list' })
    },
  )
})

describe('interpretEquipCommand — 이름 지목', () => {
  it.each<[EquipHandler, string, ClientCommand]>([
    ['wear', '사과 입어', { type: 'item:wear', target: '사과' }],
    ['remove_obj', '사과 벗어', { type: 'item:remove', target: '사과' }],
    ['ready', '검 무장', { type: 'item:wield', target: '검' }],
    ['hold', '횃불 쥐어', { type: 'item:hold', target: '횃불' }],
    // 첫 인자만 쓴다 — 둘째 이후 인자는 버린다(오라클 str[1]).
    ['wear', '사과 배 입어', { type: 'item:wear', target: '사과' }],
    ['remove_obj', '사과 2 배 3 벗어', { type: 'item:remove', target: '사과', ordinal: 2 }],
    // 서수 1은 생략, 2 이상은 싣는다.
    ['wear', '사과 1 입어', { type: 'item:wear', target: '사과' }],
    ['wear', '사과 2 입어', { type: 'item:wear', target: '사과', ordinal: 2 }],
    ['ready', '검 99 무장', { type: 'item:wield', target: '검', ordinal: 99 }],
    ['hold', '횃불 3 쥐어', { type: 'item:hold', target: '횃불', ordinal: 3 }],
    // 32자 절단 — 와이어 target 상한.
    ['wear', `${NAME_32}나 입어`, { type: 'item:wear', target: NAME_32 }],
    ['ready', `${NAME_32}나 무장`, { type: 'item:wield', target: NAME_32 }],
  ])('%s: %j', (handler, line, expected) => {
    expectCommand(handler, line, expected)
  })
})

describe('interpretEquipCommand — 모두', () => {
  it.each<[EquipHandler, string, ClientCommand]>([
    ['wear', '모두 입어', { type: 'item:wear', all: true }],
    ['remove_obj', '모두 벗어', { type: 'item:remove', all: true }],
    // 정확한 `모두`면 서수는 범위와 관계없이 버린다.
    ['wear', '모두 0 입어', { type: 'item:wear', all: true }],
    ['remove_obj', '모두 2 벗어', { type: 'item:remove', all: true }],
    ['wear', '모두 100 입어', { type: 'item:wear', all: true }],
    // `모든X` 필터는 없다 — 그냥 이름이다(D10).
    ['wear', '모든검 입어', { type: 'item:wear', target: '모든검' }],
    ['remove_obj', '모든 벗어', { type: 'item:remove', target: '모든' }],
    // 무장·쥐어에는 `모두` 형태가 없다 — 이름으로 보낸다.
    ['ready', '모두 무장', { type: 'item:wield', target: '모두' }],
    ['hold', '모두 쥐어', { type: 'item:hold', target: '모두' }],
  ])('%s: %j', (handler, line, expected) => {
    expectCommand(handler, line, expected)
  })
})

describe('interpretEquipCommand — 범위 밖 서수 거부', () => {
  it.each<[EquipHandler, string, string]>([
    ['wear', '사과 0 입어', '당신은 사과를 가지고 있지 않습니다.'],
    ['wear', '단검 0 입어', '당신은 단검을 가지고 있지 않습니다.'],
    ['wear', '사과 100 입어', '당신은 사과를 가지고 있지 않습니다.'],
    ['wear', '사과 -1 입어', '당신은 사과를 가지고 있지 않습니다.'],
    ['remove_obj', '사과 0 벗어', '당신은 그것을 입고 있지 않습니다.'],
    ['ready', '사과 0 무장', '당신은 그런 물건을 가지고 있지 않습니다.'],
    ['hold', '사과 0 쥐어', '당신은 그런 것을 가지고 있지 않습니다.'],
    // 무장·쥐어의 `모두`는 이름이라 서수 범위 판정을 받는다.
    ['ready', '모두 0 무장', '당신은 그런 물건을 가지고 있지 않습니다.'],
    ['hold', '모두 100 쥐어', '당신은 그런 것을 가지고 있지 않습니다.'],
  ])('%s: %j → %j', (handler, line, message) => {
    expectReject(handler, line, message)
  })
})

describe('interpretEquipCommand — 착용 이름 보간 회귀(줄 구분자·33자 이름)', () => {
  it.each<[string, string]>([
    ['사과\u2028나무 0 입어', '당신은 사과\u2028나무를 가지고 있지 않습니다.'],
    ['사과\u2029나무 100 입어', '당신은 사과\u2029나무를 가지고 있지 않습니다.'],
    ['사과\n나무 0 입어', '당신은 사과\n나무를 가지고 있지 않습니다.'],
    // 33자 이름은 32자로 자른 이름이 문구에 들어간다(끝의 `나`가 잘린다).
    ['가'.repeat(32) + '나 0 입어', `당신은 ${'가'.repeat(32)}를 가지고 있지 않습니다.`],
  ])('%j → %j', (line, message) => {
    expectReject('wear', line, message)
  })

  it('33자 이름의 범위 안 서수는 같은 잘린 이름을 target으로 보낸다', () => {
    expectCommand('wear', '가'.repeat(32) + '나 입어', { type: 'item:wear', target: NAME_32 })
  })

  it('줄 구분자가 든 이름은 그대로 target이 된다', () => {
    expectCommand('wear', '사과\u2028나무 입어', { type: 'item:wear', target: '사과\u2028나무' })
  })
})
