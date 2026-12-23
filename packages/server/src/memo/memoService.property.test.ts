import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'
import { MEMO_TEXT, containsForbiddenChatChars, legacyByteWidth, normalizeChatText } from 'shared'
import type { MemoInput, MemoStore } from './memoStore.js'
import { writeMemo } from './memoService.js'

/**
 * 메모 쓰기 property — 거부면 저장이 없고, 성공이면 저장 본문이 이미 정규화된 80바이트 이하 값이다.
 * 와이어 스키마를 거치지 않은 임의 입력에서도 성립한다. 상한은 받는 사람당 20건을 먼저, 보낸이별
 * 5건을 다음에 본다.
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

/** 받는 사람 앞 전체 건수와 그중 이 보낸이의 건수. */
interface MemoCounts {
  readonly total: number
  readonly fromSender: number
}

/** 보낸이 건수는 전체 건수를 넘지 않는다. 두 상한(20·5)의 경계가 자주 나온다. */
const countsArb: fc.Arbitrary<MemoCounts> = fc
  .oneof(fc.integer({ min: 0, max: 25 }), fc.constantFrom(4, 5, 19, 20, 21))
  .chain((total) =>
    fc
      .oneof(fc.integer({ min: 0, max: total }), fc.constantFrom(4, 5, 6))
      .map((fromSender) => ({ total, fromSender: Math.min(fromSender, total) })),
  )

/** 난수와 무관하게 늘 도는 경계 — 세 갈래를 모두 지난다. */
const BOUNDARY_COUNTS: MemoCounts[] = [
  { total: 0, fromSender: 0 },
  { total: 4, fromSender: 4 },
  { total: 5, fromSender: 5 },
  { total: 19, fromSender: 4 },
  { total: 19, fromSender: 5 },
  { total: 20, fromSender: 4 },
  { total: 20, fromSender: 5 },
]

type LimitBranch = 'written' | 'inboxFull' | 'senderFull'

/** 스펙 숫자로 적은 기대 갈래. 제품 상수를 쓰지 않아 상한이 바뀌면 드러난다. */
function expectedBranch({ total, fromSender }: MemoCounts): LimitBranch {
  if (total >= 20) return 'inboxFull'
  return fromSender >= 5 ? 'senderFull' : 'written'
}

async function runWrite(recipient: string, text: string, exists: boolean, counts: MemoCounts) {
  const insertMemo = vi.fn<(memo: MemoInput) => Promise<void>>(() => Promise.resolve())
  const store: MemoStore = {
    findActiveByName: (name) => Promise.resolve(exists ? { _id: 'c-to', name } : null),
    insertMemo,
    countForRecipient: () => Promise.resolve(counts.total),
    countFromSender: () => Promise.resolve(counts.fromSender),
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
        countsArb,
        async (recipient, text, exists, counts) => {
          const { result, inserted } = await runWrite(recipient, text, exists, counts)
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

  it('받는 사람당 20건을 먼저, 보낸이별 5건을 다음에 거부하고 거부면 저장하지 않는다', async () => {
    // 앞선 판정(받는 사람·길이·빈 본문)을 모두 통과하는 본문만 만든다.
    const validTextArb = fc
      .array(fc.constantFrom('a', '가', '😀'), { minLength: 1, maxLength: 20 })
      .map((chars) => chars.join(''))
    const reached = new Set<LimitBranch>()
    await fc.assert(
      fc.asyncProperty(validTextArb, countsArb, async (text, counts) => {
        const { result, inserted } = await runWrite('철수', text, true, counts)
        const branch = expectedBranch(counts)
        reached.add(branch)
        if (branch === 'written') {
          expect(result).toEqual({ kind: 'written' })
          expect(inserted.map((memo) => memo.text)).toEqual([text])
        } else {
          expect(result).toEqual({ kind: 'rejected', message: MEMO_TEXT[branch] })
          expect(inserted).toEqual([])
        }
      }),
      { ...RUNS, examples: BOUNDARY_COUNTS.map((counts) => ['가', counts]) },
    )
    expect([...reached].sort()).toEqual(['inboxFull', 'senderFull', 'written'])
  })
})
