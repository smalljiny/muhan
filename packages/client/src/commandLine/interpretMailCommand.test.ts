// 우편 동사 SOV 해석(post-office-mail 스펙 §3.6, 계획 Story 7). interpretCommandLine을 거쳐
// 동사 표(oracleVerbTable `편지보내기`·`편지삭제`·`편지받기`)가 고른 handler로 해석되는지 본다.
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { resolveVerbEntry } from './resolveVerb.js'

describe('interpretCommandLine mail verbs', () => {
  it.each([
    ['철수 편지보내기', { type: 'mail:compose', recipient: '철수' }],
    // 토크나이저가 ASCII를 소문자로 바꾼다 — 대문자화는 서버가 맡는다.
    ['Kim 편지보내기', { type: 'mail:compose', recipient: 'kim' }],
    // 서수는 보지 않는다.
    ['철수 2 편지보내기', { type: 'mail:compose', recipient: '철수' }],
    // 첫 인자만 받는 사람이다.
    ['철수 영희 편지보내기', { type: 'mail:compose', recipient: '철수' }],
    ['편지받기', { type: 'mail:read' }],
    ['아무개 편지받기', { type: 'mail:read' }],
    ['편지삭제', { type: 'mail:delete' }],
    ['다 편지삭제', { type: 'mail:delete' }],
  ])('%s', (line, expected) => {
    expect(interpretCommandLine(line)).toEqual({ kind: 'command', command: expected })
  })

  it('sends compose without a recipient key when there is no argument', () => {
    const result = interpretCommandLine('편지보내기')
    expect(result).toEqual({ kind: 'command', command: { type: 'mail:compose' } })
    if (result.kind !== 'command') throw new Error('command 결과가 아니다')
    expect('recipient' in result.command).toBe(false)
  })

  it('resolves the bare prefix 편지 through the verb table (first prefix entry)', () => {
    expect(resolveVerbEntry('편지')?.handler).toBe('postsend')
    expect(interpretCommandLine('철수 편지')).toEqual({
      kind: 'command',
      command: { type: 'mail:compose', recipient: '철수' },
    })
  })

  it('truncates a 65-character name to 64 characters', () => {
    const name = 'a'.repeat(65)
    expect(interpretCommandLine(`${name} 편지보내기`)).toEqual({
      kind: 'command',
      command: { type: 'mail:compose', recipient: 'a'.repeat(64) },
    })
  })

  it('keeps a 64-character name as is', () => {
    const name = '가'.repeat(64)
    expect(interpretCommandLine(`${name} 편지보내기`)).toEqual({
      kind: 'command',
      command: { type: 'mail:compose', recipient: name },
    })
  })

  it('removes forbidden name characters from the recipient', () => {
    expect(interpretCommandLine('철\u200d수 편지보내기')).toEqual({
      kind: 'command',
      command: { type: 'mail:compose', recipient: '철수' },
    })
  })

  it('sends compose without a recipient when only forbidden characters remain', () => {
    expect(interpretCommandLine('\u200b\u200c 편지보내기')).toEqual({
      kind: 'command',
      command: { type: 'mail:compose' },
    })
  })

  it('always builds commands that pass the client command schema', () => {
    const word = fc.oneof(
      fc.stringMatching(/^[가-힣]{1,8}$/),
      fc.stringMatching(/^[A-Za-z]{1,70}$/),
      fc.stringMatching(/^[0-9]{1,3}$/),
      fc.constant('#'),
      fc.string({ minLength: 1, maxLength: 4 }),
    )
    fc.assert(
      fc.property(fc.array(word, { minLength: 0, maxLength: 4 }), (words) => {
        const line = [...words, '편지보내기'].join(' ')
        const result = interpretCommandLine(line)
        if (result.kind === 'command') {
          expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
          expect(result.command.type).toBe('mail:compose')
        }
      }),
    )
  })
})
