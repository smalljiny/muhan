import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { legacyByteWidth } from '../naming/legacyByteWidth.js'
import { containsForbiddenNameChars } from './chatText.js'
import { ITEM_RENAME_MAX_BYTES, itemRenameCommandSchema } from './renameRememberCommands.js'

/**
 * 명명 이름 수락 규칙(스펙 D5·D7): 와이어는 원본 바이트 폭 79 안이고 이름 금지 문자가 없는 이름만,
 * 그리고 그런 이름은 모두 받는다. 단, 공백만 있는 이름은 받지 않는다(name-invisible-char-hardening D7).
 */

const accepts = (name: string) =>
  itemRenameCommandSchema.safeParse({ type: 'item:rename', target: '검', name }).success

const expected = (name: string) =>
  legacyByteWidth(name) <= ITEM_RENAME_MAX_BYTES &&
  !containsForbiddenNameChars(name) &&
  (name === '' || name.trim() !== '')

// 금지 문자·한글·ASCII가 섞이도록 고른 문자 집합
const CHARS = ['a', ' ', '7', '(', '{', '가', '힣', '\u200c', '\u200d', '\u200e', '\n', '\u3164']

describe('itemRenameCommandSchema — 이름 수락 규칙 property', () => {
  it('임의 유니코드 이름은 폭 79 이하이고 금지 문자가 없을 때만 통과한다', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 120 }), (name) => {
        expect(accepts(name)).toBe(expected(name))
      }),
    )
  })

  it('경계 근처 길이의 혼합 이름도 같은 규칙을 따른다', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...CHARS), { minLength: 30, maxLength: 90 }),
        (chars) => {
          const name = chars.join('')
          expect(accepts(name)).toBe(expected(name))
        },
      ),
    )
  })
})
