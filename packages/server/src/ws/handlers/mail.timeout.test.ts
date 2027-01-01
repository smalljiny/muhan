import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ClientCommand } from 'shared'
import { MongoOperationTimeoutError } from 'mongodb'
import { createBlockedReplies } from '../../repo/blockedReplies.testutil.js'
import { MailRepository } from '../../repo/mailRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../../repo/mongoTestDb.testutil.js'
import { CHAR_ID, KIM_ID, NOW, setupMail } from './mail.testutil.js'

/**
 * 우편 명령의 읽기가 제한에 끊긴 뒤. 편지 목록 읽기만 실제 저장소이고 나머지는 우편 하네스 그대로다. 응답을
 * 막는 시간은 읽기 제한보다 넉넉히 길다.
 */
const LIMIT_MS = 400
const READ_BLOCK_MS = 1_300

const read = (id: string): ClientCommand => ({ type: 'mail:read', id })

describe('우편 명령의 읽기가 끊길 때 (integration)', () => {
  let harness: MongoTestDb
  let mails: MailRepository
  let replies: ReturnType<typeof createBlockedReplies>

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_mail_handler_timeout_test', {
      enableTestCommands: true,
    })
    replies = createBlockedReplies(harness)
    mails = new MailRepository(harness.db, undefined, LIMIT_MS)
    await mails.init()
  }, 60_000)

  afterEach(async () => {
    await replies.unblockReplies()
  })

  afterAll(async () => {
    await harness.cleanup()
  })

  it('DB 오류의 답이 가고 기다리던 같은 캐릭터의 다음 명령이 정상으로 돈다', async () => {
    await mails.insertLetter({
      recipientId: CHAR_ID,
      senderId: KIM_ID,
      senderName: 'Kim',
      sentAt: NOW,
      lines: ['안녕'],
    })
    const h = setupMail()
    h.store.listForRecipient.mockImplementation((id) => mails.listForRecipient(id))
    // 끊긴 읽기의 연결은 버려진다. 둘째 읽기의 제한에 연결을 맺는 시간이 들지 않게 한다.
    await replies.warmPool(2)
    await replies.blockReplies(['find'], READ_BLOCK_MS, 1)

    expect(h.run(read('m1'))).toBeUndefined()
    expect(h.lane.isIdle(CHAR_ID)).toBe(false)
    expect(h.run(read('m2'))).toBeUndefined()
    await vi.waitFor(() => expect(h.sentTo()).toHaveLength(2), { timeout: 3_000, interval: 5 })

    expect(h.sentTo()).toEqual([
      {
        type: 'error',
        code: 'internal',
        message: '우편 일을 처리할 수 없습니다',
        correlationId: 'm1',
      },
      {
        type: 'mail:letters',
        letters: [
          {
            id: expect.any(String) as unknown,
            sender: 'Kim',
            sentAt: NOW.getTime(),
            lines: ['안녕'],
          },
        ],
      },
    ])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error.mock.calls[0]?.[0]).toMatchObject({
      err: expect.any(MongoOperationTimeoutError) as unknown,
      characterId: CHAR_ID,
      type: 'mail:read',
    })
  })
})
