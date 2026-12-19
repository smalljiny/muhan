// 가르쳐(teach, magic1.c:125-249) 입력란 해석 — `<대상>[ 서수] <주문명> 가르쳐`를 progress:teach로 푼다.
// 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import { COMMAND_ORDINAL_MAX, clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretTeachCommand, TEACH_LOCAL_REJECT } from './interpretTeachCommand.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const LONG_NAME = 'ㄱ'.repeat(40)
const TRUNCATED = 'ㄱ'.repeat(32)

function interpret(line: string) {
  return interpretTeachCommand(tokenizeCommandLine(line))
}

describe('interpretTeachCommand', () => {
  it('원문 문구를 디코드 값 그대로 둔다(magic1.c:137·:163, 앞뒤 줄바꿈만 뺀다)', () => {
    expect(TEACH_LOCAL_REJECT).toStrictEqual({
      missingArgs: '누구에게 비법을 전수시키실겁니까?',
      targetNotFound: '그런 사람은 존재하지 않습니다.',
    })
  })

  it.each<[string, ClientCommand]>([
    ['철수 회복 가르쳐', { type: 'progress:teach', target: '철수', spell: '회복' }],
    ['철수 2 회복 가르쳐', { type: 'progress:teach', target: '철수', ordinal: 2, spell: '회복' }],
    ['철수 1 회복 가르쳐', { type: 'progress:teach', target: '철수', spell: '회복' }],
    [
      `철수 ${COMMAND_ORDINAL_MAX} 회복 가르쳐`,
      { type: 'progress:teach', target: '철수', ordinal: COMMAND_ORDINAL_MAX, spell: '회복' },
    ],
    // 주문명 뒤 숫자(주문 인자의 서수)와 셋째 이후 인자는 무시한다 — 원본은 str[2]만 비교한다.
    ['철수 회복 3 가르쳐', { type: 'progress:teach', target: '철수', spell: '회복' }],
    ['철수 회복 화염 영희 가르쳐', { type: 'progress:teach', target: '철수', spell: '회복' }],
    ['CHUL HOI 가르쳐', { type: 'progress:teach', target: 'chul', spell: 'hoi' }],
  ])('%j → 명령', (line, expected) => {
    expect(interpret(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it('대상과 주문명을 와이어 상한 32자로 잘라 보낸다', () => {
    const result = interpret(`${LONG_NAME} ${LONG_NAME} 가르쳐`)
    expect(result).toStrictEqual({
      kind: 'command',
      command: { type: 'progress:teach', target: TRUNCATED, spell: TRUNCATED },
    })
    expect(result.kind === 'command' && clientCommandSchema.safeParse(result.command).success).toBe(
      true,
    )
  })

  it.each(['가르쳐', '철수 가르쳐', '철수 2 가르쳐', '3 가르쳐'])(
    '인자가 둘 미만인 %j는 인자 부족 원문으로 로컬 거부한다',
    (line) => {
      expect(interpret(line)).toStrictEqual({
        kind: 'reject',
        message: '누구에게 비법을 전수시키실겁니까?',
      })
    },
  )

  it.each([
    '철수 0 회복 가르쳐',
    '철수 -1 회복 가르쳐',
    `철수 ${COMMAND_ORDINAL_MAX + 1} 회복 가르쳐`,
  ])('대상 서수가 범위 밖인 %j는 대상 없음 원문으로 로컬 거부한다', (line) => {
    expect(interpret(line)).toStrictEqual({
      kind: 'reject',
      message: '그런 사람은 존재하지 않습니다.',
    })
  })

  it('인자 부족 판정이 서수 판정보다 먼저다(원본 cmnd->num 검사가 첫 단계)', () => {
    expect(interpret('철수 0 가르쳐')).toStrictEqual({
      kind: 'reject',
      message: TEACH_LOCAL_REJECT.missingArgs,
    })
  })
})
