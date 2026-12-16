// 문 명령(열어·닫아·풀어·잠궈·따, #272 G6·T10.1)의 입력란 해석 — 동사 5개 × (인자 없음·출구만·출구 서수 2·
// 범위 밖 출구 서수), 풀어·잠궈는 (열쇠 있음·열쇠 서수 2·범위 밖 열쇠 서수·열쇠 없음)을 더 단정한다.
// 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { DOOR_LOCAL_REJECT } from './interpretDoorCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'

const LONG_NAME = 'ㄱ'.repeat(40)
const TRUNCATED = 'ㄱ'.repeat(32)

describe('interpretCommandLine — 문 명령 동사', () => {
  it.each<[string, ClientCommand]>([
    // 열어 — 인자가 없으면 빈 출구로 보내 서버가 "무엇을 열고 싶으세요?"(command6.c:377)를 돌려준다.
    ['열어', { type: 'world:door', action: 'open', exit: '' }],
    ['문 열어', { type: 'world:door', action: 'open', exit: '문' }],
    ['문 2 열어', { type: 'world:door', action: 'open', exit: '문', exitOrdinal: 2 }],
    ['문 열쇠 열어', { type: 'world:door', action: 'open', exit: '문' }],
    // 닫아
    ['닫아', { type: 'world:door', action: 'close', exit: '' }],
    ['문 닫아', { type: 'world:door', action: 'close', exit: '문' }],
    ['문 2 닫아', { type: 'world:door', action: 'close', exit: '문', exitOrdinal: 2 }],
    // 따 — 열쇠를 받지 않아 둘째 인자를 버린다.
    ['따', { type: 'world:door', action: 'pick', exit: '' }],
    ['문 따', { type: 'world:door', action: 'pick', exit: '문' }],
    ['문 2 따', { type: 'world:door', action: 'pick', exit: '문', exitOrdinal: 2 }],
    ['문 열쇠 따', { type: 'world:door', action: 'pick', exit: '문' }],
    // 풀어 — 둘째 인자가 열쇠다. 열쇠가 없으면 key를 싣지 않는다(서버가 "뭘 가지고 열려구요?", :503).
    ['풀어', { type: 'world:door', action: 'unlock', exit: '' }],
    ['문 풀어', { type: 'world:door', action: 'unlock', exit: '문' }],
    ['문 2 풀어', { type: 'world:door', action: 'unlock', exit: '문', exitOrdinal: 2 }],
    ['문 열쇠 풀어', { type: 'world:door', action: 'unlock', exit: '문', key: '열쇠' }],
    [
      '문 열쇠 2 풀어',
      { type: 'world:door', action: 'unlock', exit: '문', key: '열쇠', keyOrdinal: 2 },
    ],
    [
      '문 3 열쇠 2 풀어',
      {
        type: 'world:door',
        action: 'unlock',
        exit: '문',
        exitOrdinal: 3,
        key: '열쇠',
        keyOrdinal: 2,
      },
    ],
    ['문 열쇠 생쥐 풀어', { type: 'world:door', action: 'unlock', exit: '문', key: '열쇠' }],
    // 잠궈
    ['잠궈', { type: 'world:door', action: 'lock', exit: '' }],
    ['문 잠궈', { type: 'world:door', action: 'lock', exit: '문' }],
    ['문 2 잠궈', { type: 'world:door', action: 'lock', exit: '문', exitOrdinal: 2 }],
    ['문 열쇠 잠궈', { type: 'world:door', action: 'lock', exit: '문', key: '열쇠' }],
    [
      '문 열쇠 2 잠궈',
      { type: 'world:door', action: 'lock', exit: '문', key: '열쇠', keyOrdinal: 2 },
    ],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it('출구 이름과 열쇠 이름을 와이어 상한 32자로 자른다', () => {
    const expected: ClientCommand = {
      type: 'world:door',
      action: 'unlock',
      exit: TRUNCATED,
      key: TRUNCATED,
    }
    expect(interpretCommandLine(`${LONG_NAME} ${LONG_NAME} 풀어`)).toStrictEqual({
      kind: 'command',
      command: expected,
    })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it('서수 1은 생략한다', () => {
    const expected: ClientCommand = { type: 'world:door', action: 'lock', exit: '문', key: '열쇠' }
    expect(interpretCommandLine('문 1 열쇠 1 잠궈')).toStrictEqual({
      kind: 'command',
      command: expected,
    })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it.each([
    ['문 0 열어', DOOR_LOCAL_REJECT.exitNotFound],
    ['문 100 닫아', DOOR_LOCAL_REJECT.exitNotFound],
    ['문 -1 풀어', DOOR_LOCAL_REJECT.unlockNothing],
    ['문 0 잠궈', DOOR_LOCAL_REJECT.lockNothing],
    ['문 0 따', DOOR_LOCAL_REJECT.pickNotFound],
    // 출구를 열쇠보다 먼저 본다(오라클 :489-512·:570-593 순서).
    ['문 0 열쇠 0 풀어', DOOR_LOCAL_REJECT.unlockNothing],
  ])('출구 서수가 와이어 범위 밖인 %j는 원문으로 로컬 거부한다', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })

  it.each([
    ['문 열쇠 0 풀어', DOOR_LOCAL_REJECT.unlockKeyMissing],
    ['문 열쇠 100 잠궈', DOOR_LOCAL_REJECT.lockKeyMissing],
  ])('열쇠 서수가 와이어 범위 밖인 %j는 원문으로 로컬 거부한다', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })

  it('로컬 거부 문구는 원본 원문이다', () => {
    expect(DOOR_LOCAL_REJECT).toStrictEqual({
      exitNotFound: '그런 출구는 없습니다.',
      unlockNothing: '무엇을 풀고 싶으세요?',
      lockNothing: '무엇을 잠굴려구요?',
      pickNotFound: '그런건 여기 없습니다.',
      unlockKeyMissing: '당신은 그런것을 갖고 있지 않습니다.',
      lockKeyMissing: '당신은 그런것을 가지고 있지 않습니다.',
    })
  })
})
