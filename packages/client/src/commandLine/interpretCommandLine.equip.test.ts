// 명령 입력란 진입점의 착용 동사 해석(스펙 §3.4) — 동사 표 접두 해석으로 `입`·`무`·`쥐`·`벗`·`장`이
// 착용 명령이 되고, `잡`은 표에서 잡담(broadsend)이 먼저 정확 일치하므로 착용이 아니라 잡담이다.
import { describe, expect, it } from 'vitest'
import type { ClientCommand } from 'shared/protocol'
import { interpretCommandLine } from './interpretCommandLine.js'

describe('interpretCommandLine — 착용 동사', () => {
  it.each<[string, ClientCommand]>([
    ['사과 입어', { type: 'item:wear', target: '사과' }],
    ['사과 입', { type: 'item:wear', target: '사과' }],
    ['사과 벗어', { type: 'item:remove', target: '사과' }],
    ['사과 벗', { type: 'item:remove', target: '사과' }],
    ['사과 무장', { type: 'item:wield', target: '사과' }],
    ['사과 무', { type: 'item:wield', target: '사과' }],
    ['사과 쥐어', { type: 'item:hold', target: '사과' }],
    ['사과 쥐', { type: 'item:hold', target: '사과' }],
    ['사과 잡아', { type: 'item:hold', target: '사과' }],
    ['장비', { type: 'equipment:list' }],
    ['장', { type: 'equipment:list' }],
    ['모두 입어', { type: 'item:wear', all: true }],
    ['모두 벗어', { type: 'item:remove', all: true }],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toEqual({ kind: 'command', command: expected })
  })

  it('`잡`은 broadsend라 착용이 아니라 잡담이다', () => {
    expect(interpretCommandLine('사과 잡')).toEqual({
      kind: 'command',
      command: { type: 'chat:global', channel: 'broadcast', text: '사과' },
    })
  })

  it.each([
    ['입어', '뭘 입으실려구요?'],
    ['벗어', '뭘 벗고 싶으세요?'],
    ['무장', '무엇을 무장하시려구요?'],
    ['쥐어', '무엇을 쥐실려구요?'],
    ['잡아', '무엇을 쥐실려구요?'],
  ])('%j는 원문으로 로컬 거부한다', (line, message) => {
    expect(interpretCommandLine(line)).toEqual({ kind: 'reject', message })
  })
})
