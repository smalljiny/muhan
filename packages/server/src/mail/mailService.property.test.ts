import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { MAIL_TEXT } from 'shared'
import { createKeyedSerial } from '../util/keyedSerial.js'
import type { MailLetterInput, MailStore } from './mailStore.js'
import { sendMail } from './mailService.js'

/**
 * 편지 보내기 property — 여러 보낸이가 한꺼번에 보내도 받는 사람당 20통, 보낸이별 5통을 넘지 않는다.
 * 저장소는 조회와 저장마다 임의의 횟수만큼 양보해 보내기들이 서로 끼어들게 한다. 받는 사람별 차례가
 * 없으면 이 테스트는 실패한다. 상한은 스펙 숫자로 적어 제품 상수가 바뀌면 드러난다.
 */

const RUNS = { numRuns: 500 }
const RECIPIENTS = ['c-kim', 'c-lee'] as const
const SENDERS = ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'] as const

interface Send {
  readonly to: string
  readonly from: string
}

/** 시작 편지 — 보낸이마다 0~5통, 합쳐서 20통까지만 넣는다. */
const seedArb = fc
  .array(fc.integer({ min: 0, max: 5 }), {
    minLength: SENDERS.length,
    maxLength: SENDERS.length,
  })
  .map((perSender) =>
    perSender.flatMap((n, i) => Array.from({ length: n }, () => SENDERS[i]!)).slice(0, 20),
  )

const sendsArb: fc.Arbitrary<Send[]> = fc.array(
  fc.record({ to: fc.constantFrom(...RECIPIENTS), from: fc.constantFrom(...SENDERS) }),
  { minLength: 2, maxLength: 30 },
)

/** 저장소 호출마다 돌아가며 쓰는 양보 횟수. */
const delaysArb = fc.array(fc.integer({ min: 1, max: 6 }), { minLength: 1, maxLength: 12 })

/** 난수와 무관하게 늘 도는 경계 — 19통에 두 보낸이, 4통을 보낸 사람이 두 통. */
const FULL_BUT_ONE = SENDERS.slice(0, 4).flatMap((s) => Array.from({ length: 5 }, () => s))
const EXAMPLES: [string[], Send[], number[]][] = [
  [
    FULL_BUT_ONE.slice(1),
    [
      { to: 'c-kim', from: 's6' },
      { to: 'c-kim', from: 's7' },
    ],
    [1],
  ],
  [
    ['s0', 's0', 's0', 's0'],
    [
      { to: 'c-kim', from: 's0' },
      { to: 'c-kim', from: 's0' },
    ],
    [1],
  ],
]

/** 개수를 센 뒤와 저장하기 전에 양보하는 메모리 저장소. */
function yieldingStore(letters: MailLetterInput[], delays: readonly number[]): MailStore {
  let calls = 0
  const pause = async (): Promise<void> => {
    const turns = delays[calls % delays.length] ?? 1
    calls += 1
    for (let i = 0; i < turns; i += 1) await Promise.resolve()
  }
  const countWhere = async (match: (l: MailLetterInput) => boolean): Promise<number> => {
    const count = letters.filter(match).length
    await pause()
    return count
  }
  return {
    findActiveByName: async (name) => {
      await pause()
      return { _id: name, name }
    },
    insertLetter: async (letter) => {
      await pause()
      letters.push(letter)
    },
    countForRecipient: (to) => countWhere((l) => l.recipientId === to),
    countFromSender: (to, from) => countWhere((l) => l.recipientId === to && l.senderId === from),
    listForRecipient: () => Promise.resolve([]),
    hasLetters: () => Promise.resolve(false),
    deleteAllForRecipient: () => Promise.resolve(),
  }
}

describe('sendMail property', () => {
  it('한꺼번에 보내도 받는 사람당 20통, 보낸이별 5통을 넘지 않고 자리가 있으면 거부하지 않는다', async () => {
    const reached = new Set<string>()
    await fc.assert(
      fc.asyncProperty(seedArb, sendsArb, delaysArb, async (seed, sends, delays) => {
        // 시작 편지는 c-kim에게만 있다. c-lee는 빈 우편함에서 시작한다.
        const letters: MailLetterInput[] = seed.map((from) => ({
          recipientId: 'c-kim',
          senderId: from,
          senderName: from,
          sentAt: new Date(0),
          lines: ['시작'],
        }))
        const store = yieldingStore(letters, delays)
        const perRecipient = createKeyedSerial()

        const results = await Promise.all(
          sends.map(({ to, from }) =>
            sendMail(
              store,
              { id: from, name: from },
              { recipient: to, lines: ['안녕'] },
              new Date(1),
              perRecipient,
            ),
          ),
        )

        const total = (to: string) => letters.filter((l) => l.recipientId === to).length
        const own = (to: string, from: string) =>
          letters.filter((l) => l.recipientId === to && l.senderId === from).length
        for (const to of RECIPIENTS) {
          expect(total(to)).toBeLessThanOrEqual(20)
          for (const from of SENDERS) expect(own(to, from)).toBeLessThanOrEqual(5)
        }
        // 보냈다고 답한 만큼만 저장되고, 거부는 그 상한이 실제로 찼을 때만 나온다.
        expect(letters).toHaveLength(seed.length + results.filter((r) => r.ok).length)
        results.forEach((result, i) => {
          const { to, from } = sends[i]!
          reached.add(result.ok ? 'sent' : result.message)
          if (result.ok) return
          if (result.message === MAIL_TEXT.mailboxFull) expect(total(to)).toBe(20)
          else {
            expect(result.message).toBe(MAIL_TEXT.senderFull)
            expect(own(to, from)).toBe(5)
          }
        })
        expect(perRecipient.size()).toBe(0)
      }),
      { ...RUNS, examples: EXAMPLES },
    )
    expect([...reached].sort()).toEqual(
      ['sent', MAIL_TEXT.mailboxFull, MAIL_TEXT.senderFull].sort(),
    )
  })
})
