// 가·들어가(go) 입력란 해석 표(exit-prefix-go-command 스펙 §3.4·D11) — 첫 인자를 world:go의 출구 이름
// 접두(exit)와 서수(exitOrdinal)로 싣는다. 와이어 밖 서수만 원문으로 로컬 거부하고, 방향어 정규화는 없다.
// 기대값은 리터럴로 적는다(구현 상수를 import해 만들지 않는다).
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretMovementCommand, MOVEMENT_LOCAL_REJECT } from './interpretMovementCommand.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const GO_VERBS = ['가', '들어가'] as const

function interpretGoLine(line: string) {
  return interpretMovementCommand('go', tokenizeCommandLine(line))
}

describe('interpretMovementCommand go', () => {
  describe.each(GO_VERBS)('동사 %s', (verb) => {
    it.each<[string, ClientCommand]>([
      // 인자 없음 — 서버가 "어디로 가고 싶으세요?"를 돌려준다.
      ['', { type: 'world:go' }],
      ['문', { type: 'world:go', exit: '문' }],
      ['문 2', { type: 'world:go', exit: '문', exitOrdinal: 2 }],
      // command1.c:505-580 동사 바로 뒤 숫자는 동사 값(val[0])이라 버린다 — 원본 go도 val[1]만 읽는다.
      ['2 문', { type: 'world:go', exit: '문' }],
      ['문 99', { type: 'world:go', exit: '문', exitOrdinal: 99 }],
      // 서수 1은 생략 시 기본값과 같아 싣지 않는다.
      ['문 1', { type: 'world:go', exit: '문' }],
      // 둘째 이후 인자는 버린다(원본은 str[1]·val[1]만 읽는다).
      ['문 열쇠', { type: 'world:go', exit: '문' }],
      ['문 2 열쇠 3', { type: 'world:go', exit: '문', exitOrdinal: 2 }],
      // 방향어 정규화 없음 — 원본 go는 str[1]을 그대로 find_ext에 넘긴다.
      ['ㄴ', { type: 'world:go', exit: 'ㄴ' }],
      ['동', { type: 'world:go', exit: '동' }],
      // `2 가`의 2는 동사 값이라 인자가 없다.
      ['2', { type: 'world:go' }],
      ['승강기', { type: 'world:go', exit: '승강기' }],
    ])(`%j + ${verb} → 명령`, (head, expected) => {
      const line = head === '' ? verb : `${head} ${verb}`
      expect(interpretGoLine(line)).toStrictEqual({ kind: 'command', command: expected })
      expect(clientCommandSchema.safeParse(expected).success).toBe(true)
    })

    it.each([
      ['문 0'], // command6.c:103
      ['문 100'], // command6.c:103
      ['문 -1'], // command6.c:103
    ])(`%j + ${verb} → 로컬 거부`, (head) => {
      expect(interpretGoLine(`${head} ${verb}`)).toStrictEqual({
        kind: 'reject',
        message: '그런 출구는 없습니다.', // command6.c:103
      })
    })

    it('33자 첫 인자를 와이어 상한 32자로 자른다', () => {
      const expected: ClientCommand = { type: 'world:go', exit: 'ㄱ'.repeat(32) }
      expect(interpretGoLine(`${'ㄱ'.repeat(33)} ${verb}`)).toStrictEqual({
        kind: 'command',
        command: expected,
      })
      expect(clientCommandSchema.safeParse(expected).success).toBe(true)
    })

    it('32자 첫 인자는 그대로 싣는다', () => {
      expect(interpretGoLine(`${'ㄱ'.repeat(32)} 3 ${verb}`)).toStrictEqual({
        kind: 'command',
        command: { type: 'world:go', exit: 'ㄱ'.repeat(32), exitOrdinal: 3 },
      })
    })
  })

  it('goExitNotFound는 원문 "그런 출구는 없습니다."다', () => {
    expect(MOVEMENT_LOCAL_REJECT.goExitNotFound).toBe('그런 출구는 없습니다.') // command6.c:103
  })
})
