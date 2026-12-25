import fc from 'fast-check'
import { CHAT_TEXT_MAX, type AliasEntry } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { expectAllSeen, resolveSeed } from '../test/property.testutil.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { isRoomSay } from './roomSay.js'

describe('isRoomSay', () => {
  it.each(['북 ', '쥐 공격 ', '안녕.', '안녕!', '안녕?', '안녕 말'])(
    '`%s`은 방 말하기로 나간다',
    (line) => {
      expect(isRoomSay(line, [])).toBe(true)
    },
  )

  it.each(['북', '쥐 공격', '', ' ', '   ', '!', '!안녕.', '말', '안녕 잡담', '안녕 외쳐'])(
    '`%s`은 방 말하기로 나가지 않는다',
    (line) => {
      expect(isRoomSay(line, [])).toBe(false)
    },
  )

  it('말하기의 상한까지는 참이고 넘으면 거짓이다', () => {
    const longest = `${'가'.repeat(CHAT_TEXT_MAX - 1)}.`

    expect(isRoomSay(longest, [])).toBe(true)
    expect(isRoomSay(`가${longest}`, [])).toBe(false)
  })

  it('이름이 `말`인 줄임말이 있으면 말하기 줄도 거짓이다', () => {
    const aliases: readonly AliasEntry[] = [{ name: '말', body: '북' }]

    expect(isRoomSay('안녕.', aliases)).toBe(false)
    expect(isRoomSay('안녕 말', aliases)).toBe(false)
  })

  it('줄임말은 말하기로 펼쳐져도 거짓이고, 이름이 다른 줄임말은 상관없다', () => {
    const aliases: readonly AliasEntry[] = [{ name: '인사', body: '안녕하세요.' }]

    expect(isRoomSay('인사', aliases)).toBe(false)
    expect(isRoomSay('안녕.', aliases)).toBe(true)
  })
})

describe('isRoomSay property', () => {
  const piece = fc.constantFrom('북', '쥐', '공격', '말', '"', '외쳐', '안녕', ' ', '.', '?', '!')
  const line = fc.oneof(
    fc.array(piece, { maxLength: 6 }).map((pieces) => pieces.join('')),
    fc.fullUnicodeString({ maxLength: 40 }),
    fc
      .tuple(fc.integer({ min: -3, max: 3 }), fc.constantFrom('', ' ', '.', ' 말'))
      .map(([extra, ending]) => '가'.repeat(CHAT_TEXT_MAX + extra) + ending),
  )

  it('줄임말이 없으면 방 말하기 명령으로 풀리는 줄에서만 참이다', () => {
    const seed = resolveSeed()
    const seen = { say: 0, other: 0 }
    fc.assert(
      fc.property(line, (text) => {
        const result = interpretCommandLine(text)
        const isSay =
          result.kind === 'command' &&
          result.command.type === 'chat:message' &&
          result.command.channel === 'say'
        seen[isSay ? 'say' : 'other'] += 1
        expect(isRoomSay(text, [])).toBe(isSay)
      }),
      { seed, numRuns: 1000 },
    )
    expectAllSeen(seen, seed)
  })
})
