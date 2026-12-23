import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'
import { containsForbiddenChatChars, legacyByteWidth, normalizeChatText } from 'shared'
import type { MemoInput, MemoStore } from './memoStore.js'
import { writeMemo } from './memoService.js'

/**
 * 메모 쓰기 property — 거부면 저장이 없고, 성공이면 저장 본문이 이미 정규화된 80바이트 이하 값이다.
 * 와이어 스키마를 거치지 않은 임의 입력에서도 성립한다.
 */

const RUNS = { numRuns: 1000 }

/** 금지 문자·결합 문자·서로게이트·공백이 자주 나오는 본문. 80바이트 경계 양쪽을 만든다. */
const textArb = fc
  .array(
    fc.oneof(
      fc.constantFrom('\u0007', '\n', '\u0085', '\u200B', '\u200D', '\u202E', '\u3164', '\uD800'),
      fc.constantFrom(' ', 'a', '가', '😀'),
      fc.string({ unit: 'binary', minLength: 1, maxLength: 1 }),
    ),
    { maxLength: 60, size: 'max' },
  )
  .map((chars) => chars.join(''))

const recipientArb = fc.oneof(
  fc.constantFrom('a', '철수'),
  fc.string({ unit: 'binary', minLength: 1, maxLength: 64 }),
)

async function runWrite(recipient: string, text: string, exists: boolean, count: number) {
  const insertMemo = vi.fn<(memo: MemoInput) => Promise<void>>(() => Promise.resolve())
  const store: MemoStore = {
    findActiveByName: (name) => Promise.resolve(exists ? { _id: 'c-to', name } : null),
    insertMemo,
    countForRecipient: () => Promise.resolve(count),
    countFromSender: () => Promise.resolve(0),
    listForRecipient: () => Promise.resolve([]),
    deleteDelivered: () => Promise.resolve(),
  }
  const result = await writeMemo(
    store,
    { id: 'c-me', name: '나' },
    { recipient, text },
    new Date(0),
  )
  return { result, inserted: insertMemo.mock.calls.map(([memo]) => memo) }
}

describe('writeMemo property', () => {
  it('거부면 삽입 0회, 성공이면 정규화된 본문을 한 건만 저장한다', async () => {
    await fc.assert(
      fc.asyncProperty(
        recipientArb,
        textArb,
        fc.boolean(),
        fc.integer({ min: 0, max: 25 }),
        async (recipient, text, exists, count) => {
          const { result, inserted } = await runWrite(recipient, text, exists, count)
          expect(inserted).toHaveLength(result.kind === 'written' ? 1 : 0)
          for (const { text: body } of inserted) {
            expect(body).not.toBe('')
            expect(containsForbiddenChatChars(body)).toBe(false)
            expect(legacyByteWidth(body)).toBeLessThanOrEqual(80)
            expect(normalizeChatText(body)).toBe(body)
          }
        },
      ),
      RUNS,
    )
  })
})
