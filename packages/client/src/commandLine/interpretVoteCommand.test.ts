// 투표 입력란 해석 표 테스트(vote-booth-ballot 스펙 §3.7) — 원본 command11.c vote(:184-249)는 cmnd 인자를
// 읽지 않으므로 인자와 무관하게 vote:open으로 보내고 로컬 거부가 없다.
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'
import { interpretVoteCommand } from './interpretVoteCommand.js'

describe('interpretCommandLine — 투표 와이어 명령 (command11.c:184-249)', () => {
  it.each(['투표', '아무거나 투표', 'a b 투표'])('%s → vote:open', (line) => {
    const result = interpretCommandLine(line)
    expect(result).toStrictEqual({ kind: 'command', command: { type: 'vote:open' } })
    if (result.kind !== 'command') throw new Error('command expected')
    expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
  })
})

describe('interpretVoteCommand — 직접 호출', () => {
  it('vote:open 하나, 거부 없음', () => {
    expect(interpretVoteCommand()).toStrictEqual({
      kind: 'command',
      command: { type: 'vote:open' },
    })
  })
})
