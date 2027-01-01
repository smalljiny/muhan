import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { MAIL_TEXT } from 'shared'
import { createKeyedSerial } from '../util/keyedSerial.js'
import {
  INBOX_CAP_EXAMPLES,
  RECIPIENTS,
  SENDERS,
  delaysArb,
  seedArb,
  sendsArb,
  yieldingInbox,
} from './inboxCap.testutil.js'
import type { MailLetterInput, MailStore } from './mailStore.js'
import { sendMail } from './mailService.js'

/**
 * 편지 보내기 property — 여러 보낸이가 한꺼번에 보내도 받는 사람당 20통, 보낸이별 5통을 넘지 않는다.
 * 저장소는 조회와 저장마다 임의의 횟수만큼 양보해 보내기들이 서로 끼어들게 한다. 받는 사람별 차례가
 * 없으면 이 테스트는 실패한다. 상한은 스펙 숫자로 적어 제품 상수가 바뀌면 드러난다.
 */

const RUNS = { numRuns: 500 }

/** 개수를 센 뒤와 저장하기 전에 양보하는 메모리 저장소. */
function yieldingStore(letters: MailLetterInput[], delays: readonly number[]): MailStore {
  const { insert, ...inbox } = yieldingInbox(letters, delays)
  return {
    ...inbox,
    insertLetter: insert,
    listForRecipient: () => Promise.resolve([]),
    hasLetters: () => Promise.resolve(false),
    deleteAllForRecipient: () => Promise.resolve(),
    deleteLetters: () => Promise.resolve(),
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
      { ...RUNS, examples: INBOX_CAP_EXAMPLES },
    )
    expect([...reached].sort()).toEqual(
      ['sent', MAIL_TEXT.mailboxFull, MAIL_TEXT.senderFull].sort(),
    )
  })
})
