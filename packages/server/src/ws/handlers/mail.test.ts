import { describe, it, expect, vi } from 'vitest'
import type { ClientCommand } from 'shared'
import { BANK_LANE_MAX_QUEUED } from '../../bank/bankLane.js'
import {
  CHAR_ID,
  KIM_ID,
  NOW,
  OTHER_ID,
  otherActor,
  ruleError,
  settle,
  setupMail,
  storeCalls,
  storedLetter,
  type MailHarness,
} from './mail.testutil.js'
import { MAIL_INTERNAL_MESSAGE } from './mail.js'

/**
 * 우편 명령 핸들러(post-office-mail 계획 Story 5, 스펙과 다르게 정한 점 1·2).
 *
 * 동기 게이트(①우체국 ②받는 사람 인자)는 반환값으로 바로 답하고, 저장소 단계는 캐릭터별 직렬 레인에서 돌려
 * `sendToCharacter`로 답한다. 기대 문구는 원문 리터럴이다(구현 상수로 만들지 않는다).
 */

const compose = (recipient?: string, id = 'm1'): ClientCommand =>
  recipient === undefined ? { type: 'mail:compose', id } : { type: 'mail:compose', recipient, id }
const send = (recipient: string, lines: string[], id = 'm1'): ClientCommand => ({
  type: 'mail:send',
  recipient,
  lines,
  id,
})
const read = (id = 'm1'): ClientCommand => ({ type: 'mail:read', id })
const del = (id = 'm1'): ClientCommand => ({ type: 'mail:delete', id })
const delLetters = (letterIds: string[], id = 'm1'): ClientCommand => ({
  type: 'mail:delete',
  letterIds,
  id,
})

describe('createMailHandler — 동기 거부', () => {
  const cases = [
    {
      line: 'post.c:40',
      name: '우체국 밖 보내기 시작',
      postOffice: false,
      command: compose('kim'),
      message: '여기는 우체국이 아닙니다.',
    },
    {
      line: 'post.c:45',
      name: '우체국 안 받는 사람 없는 보내기 시작',
      postOffice: true,
      command: compose(),
      message: '누구한테 편지를 보내시려구요?',
    },
    {
      line: 'post.c:144',
      name: '우체국 밖 읽기',
      postOffice: false,
      command: read(),
      message: '이곳은 우체국이 아닙니다.',
    },
    {
      line: 'post.c:183',
      name: '우체국 밖 지우기',
      postOffice: false,
      command: del(),
      message: '이곳은 우체국이 아닙니다.',
    },
    {
      line: 'post.c:40',
      name: '우체국 밖 보내기 확정',
      postOffice: false,
      command: send('kim', ['안녕']),
      message: '여기는 우체국이 아닙니다.',
    },
  ] as const

  it.each(cases)('$line $name → 반환값 거부, 저장소 호출 0회', async (c) => {
    const h = setupMail({ postOffice: c.postOffice })

    const result = h.run(c.command)
    await settle()

    expect(result).toEqual(ruleError(c.message))
    expect(storeCalls(h)).toBe(0)
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })
})

describe('createMailHandler — 레인 결과', () => {
  it('보내기 시작은 찾은 저장 이름으로 mail:composing을 보낸다', async () => {
    const h = setupMail()

    expect(h.run(compose('kim'))).toBeUndefined()
    await settle()

    expect(h.sentTo()).toEqual([{ type: 'mail:composing', recipient: 'Kim' }])
  })

  it('post.c:54 없는 이름이면 "그런 사용자는 없습니다."를 보낸다', async () => {
    const h = setupMail()

    expect(h.run(compose('park'))).toBeUndefined()
    await settle()

    expect(h.sentTo()).toEqual([ruleError('그런 사용자는 없습니다.')])
  })

  it('시작 없이 바로 온 확정도 같은 게이트를 탄다 — 없는 이름은 거부하고 저장하지 않는다(D4)', async () => {
    const h = setupMail()

    expect(h.run(send('park', ['안녕']))).toBeUndefined()
    await settle()

    expect(h.sentTo()).toEqual([ruleError('그런 사용자는 없습니다.')])
    expect(h.store.insertLetter).not.toHaveBeenCalled()
  })

  it('확정은 보낸이 이름·고정 시각으로 저장하고 mail:sent를 보낸다', async () => {
    const h = setupMail()

    h.run(send('kim', ['안녕', '']))
    await settle()

    expect(h.sentTo()).toEqual([{ type: 'mail:sent' }])
    expect(h.store.insertLetter).toHaveBeenCalledWith({
      recipientId: KIM_ID,
      senderId: CHAR_ID,
      senderName: '철수',
      sentAt: NOW,
      lines: ['안녕', ''],
    })
  })

  it('줄 없는 확정은 mail:sent로 답하고 저장하지 않는다', async () => {
    const h = setupMail()

    h.run(send('kim', []))
    await settle()

    expect(h.sentTo()).toEqual([{ type: 'mail:sent' }])
    expect(h.store.insertLetter).not.toHaveBeenCalled()
  })

  it('port 받는 사람 우편함 20통이면 "그 사람의 우편함이 가득 찼습니다."', async () => {
    const h = setupMail({ kimLetters: 20 })

    h.run(send('kim', ['안녕']))
    await settle()

    expect(h.sentTo()).toEqual([ruleError('그 사람의 우편함이 가득 찼습니다.')])
    expect(h.store.insertLetter).not.toHaveBeenCalled()
  })

  it('post.c:152 받은 편지가 0통이면 "받은 편지가 없습니다."', async () => {
    const h = setupMail()

    expect(h.run(read())).toBeUndefined()
    await settle()

    expect(h.sentTo()).toEqual([ruleError('받은 편지가 없습니다.')])
  })

  it('받은 편지 2통이면 mail:letters에 보낸 순서로 싣는다', async () => {
    const h = setupMail({
      ownLetters: [storedLetter(['첫째'], new Date(1000)), storedLetter(['둘째'], new Date(2000))],
    })

    h.run(read())
    await settle()

    expect(h.sentTo()).toEqual([
      {
        type: 'mail:letters',
        letters: [
          { id: 'l-첫째', sender: 'Kim', sentAt: 1000, lines: ['첫째'] },
          { id: 'l-둘째', sender: 'Kim', sentAt: 2000, lines: ['둘째'] },
        ],
      },
    ])
  })

  it('편지가 0통이어도 지우기는 mail:deleted다', async () => {
    const h = setupMail()

    expect(h.run(del())).toBeUndefined()
    await settle()

    expect(h.sentTo()).toEqual([{ type: 'mail:deleted' }])
    expect(h.store.deleteAllForRecipient).toHaveBeenCalledWith(CHAR_ID)
  })
})

describe('createMailHandler — 고른 편지만 지우기(letterIds)', () => {
  const two = () => [storedLetter(['첫째']), storedLetter(['둘째'])]

  it('letterIds를 저장소까지 그대로 넘기고 나머지 편지는 남긴다', async () => {
    const h = setupMail({ ownLetters: two() })

    expect(h.run(delLetters(['l-첫째']))).toBeUndefined()
    await settle()

    expect(h.sentTo()).toEqual([{ type: 'mail:deleted' }])
    expect(h.store.deleteLetters.mock.calls).toEqual([[CHAR_ID, ['l-첫째']]])
    expect(h.store.deleteAllForRecipient).not.toHaveBeenCalled()
    expect(h.lettersOf(CHAR_ID).map((letter) => letter._id)).toEqual(['l-둘째'])
  })

  it('남이 받은 편지의 id와 없는 id뿐이라 0통이 지워져도 답은 mail:deleted다', async () => {
    const h = setupMail({ ownLetters: two(), kimLetters: 1 })

    h.run(delLetters(['l-old 0', '없는-id']))
    await settle()

    expect(h.sentTo()).toEqual([{ type: 'mail:deleted' }])
    expect(h.lettersOf(CHAR_ID)).toHaveLength(2)
    expect(h.lettersOf(KIM_ID)).toHaveLength(1)
  })

  it('대기열을 거쳐도 letterIds가 남아 그 편지만 지운다', async () => {
    const h = setupMail({ ownLetters: two() })
    const release = h.hold('listForRecipient')

    h.run(read('r'))
    expect(h.run(delLetters(['l-첫째'], 'd'))).toBeUndefined()
    release()
    await settle()

    expect(h.sentTo().map((event) => event.type)).toEqual(['mail:letters', 'mail:deleted'])
    expect(h.store.deleteAllForRecipient).not.toHaveBeenCalled()
    expect(h.lettersOf(CHAR_ID).map((letter) => letter._id)).toEqual(['l-둘째'])
  })

  it('저장소가 실패하면 error{internal}로 답하고 편지가 모두 남는다', async () => {
    const h = setupMail({ ownLetters: two() })
    h.store.deleteLetters.mockRejectedValueOnce(new Error('mongo down'))

    h.run(delLetters(['l-첫째']))
    await settle()

    expect(h.sentTo()).toEqual([
      {
        type: 'error',
        code: 'internal',
        message: '우편 일을 처리할 수 없습니다',
        correlationId: 'm1',
      },
    ])
    expect(h.store.deleteAllForRecipient).not.toHaveBeenCalled()
    expect(h.lettersOf(CHAR_ID)).toHaveLength(2)
  })

  // 처음부터 통과하는 회귀 시험이다.
  it('우체국 밖이면 거절하고 저장소를 부르지 않는다', async () => {
    const h = setupMail({ postOffice: false, ownLetters: two() })

    expect(h.run(delLetters(['l-첫째']))).toEqual(ruleError('이곳은 우체국이 아닙니다.'))
    await settle()

    expect(storeCalls(h)).toBe(0)
  })

  // 처음부터 통과하는 회귀 시험이다.
  it('앞 명령이 끝나지 않고 대기열이 찼으면 처리 중 답을 동기로 돌려준다', () => {
    const h = setupMail({ ownLetters: two() })
    h.hold('listForRecipient')
    h.run(read())
    for (let i = 0; i < BANK_LANE_MAX_QUEUED; i += 1) expect(h.run(read())).toBeUndefined()

    expect(h.run(delLetters(['l-첫째'], 'full'))).toEqual(
      ruleError('우편 일을 보고 있습니다. 잠시 후 다시 하세요.', 'full'),
    )
    expect(h.store.deleteLetters).not.toHaveBeenCalled()
  })
})

describe('createMailHandler — 보낸이별 상한(포트)', () => {
  const SENDER_FULL = '그 사람에게는 편지를 다섯 통까지만 보내 둘 수 있습니다.'

  /** 받는 사람 우편함에 한 보낸이의 편지 n통을 더 쌓는다. */
  async function fill(h: MailHarness, senderId: string, n: number): Promise<void> {
    for (let i = 0; i < n; i += 1) {
      const lines = [`${senderId} ${i}`]
      await h.store.insertLetter({
        recipientId: KIM_ID,
        senderId,
        senderName: '이름',
        sentAt: NOW,
        lines,
      })
    }
  }

  it('자기 것이 5통이면 보내기 시작을 거부한다', async () => {
    const h = setupMail()
    await fill(h, CHAR_ID, 5)

    expect(h.run(compose('kim'))).toBeUndefined()
    await settle()

    expect(h.sentTo()).toEqual([ruleError(SENDER_FULL)])
  })

  it('4통에서 확정 둘을 잇달아 보내면 하나만 저장한다', async () => {
    const h = setupMail()
    await fill(h, CHAR_ID, 4)

    h.run(send('kim', ['다섯째'], 'a'))
    h.run(send('kim', ['여섯째'], 'b'))
    await settle()

    expect(h.sentTo()).toEqual([{ type: 'mail:sent' }, ruleError(SENDER_FULL, 'b')])
    expect(h.lettersOf(KIM_ID)).toHaveLength(5)
    expect(h.lettersOf(KIM_ID).at(-1)?.lines).toEqual(['다섯째'])
  })

  it('시작 뒤 확정 전에 우편함이 20통이 되면 확정에서 거부한다', async () => {
    const h = setupMail({ kimLetters: 19 })

    h.run(compose('kim', 'c'))
    await settle()
    await fill(h, OTHER_ID, 1)
    h.run(send('kim', ['안녕'], 's'))
    await settle()

    expect(h.sentTo()).toEqual([
      { type: 'mail:composing', recipient: 'Kim' },
      ruleError('그 사람의 우편함이 가득 찼습니다.', 's'),
    ])
    expect(h.lettersOf(KIM_ID)).toHaveLength(20)
  })
})

describe('createMailHandler — 직렬 레인', () => {
  it('같은 캐릭터의 읽기 뒤 지우기는 읽기 결과가 먼저 계산·송신된다', async () => {
    const h = setupMail({ ownLetters: [storedLetter(['남은 편지'])] })
    const release = h.hold('listForRecipient')

    h.run(read('r'))
    h.run(del('d'))
    await settle()

    expect(h.store.deleteAllForRecipient).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()

    release()
    await settle()

    expect(h.sentTo().map((e) => e.type)).toEqual(['mail:letters', 'mail:deleted'])
    expect(h.sentTo()[0]).toMatchObject({ letters: [{ lines: ['남은 편지'] }] })
  })

  it('다른 캐릭터 레인은 서로 막지 않는다', async () => {
    const h = setupMail({ ownLetters: [storedLetter(['남은 편지'])] })
    h.hold('listForRecipient')

    h.run(read())
    expect(h.run(del(), otherActor)).toBeUndefined()
    await settle()

    expect(h.sentTo(OTHER_ID)).toEqual([{ type: 'mail:deleted' }])
    expect(h.sentTo(CHAR_ID)).toEqual([])
  })

  it(`port 진행 1 + 대기 ${BANK_LANE_MAX_QUEUED}이면 "우편 일을 보고 있습니다. 잠시 후 다시 하세요."를 동기 반환한다`, () => {
    const h = setupMail()
    h.hold('deleteAllForRecipient')

    h.run(del())
    for (let i = 0; i < BANK_LANE_MAX_QUEUED; i += 1) expect(h.run(del())).toBeUndefined()

    expect(h.run(read('full'))).toEqual(
      ruleError('우편 일을 보고 있습니다. 잠시 후 다시 하세요.', 'full'),
    )
  })

  it('대기 중 차례가 왔을 때 우체국을 떠났으면 그때 상태로 거부를 보낸다', async () => {
    const h = setupMail()
    const release = h.hold('deleteAllForRecipient')

    h.run(del('d'))
    expect(h.run(compose('kim', 'c'))).toBeUndefined()
    h.setPostOffice(false)
    release()
    await settle()

    expect(h.sentTo()).toEqual([
      { type: 'mail:deleted' },
      ruleError('여기는 우체국이 아닙니다.', 'c'),
    ])
    expect(h.store.findActiveByName).not.toHaveBeenCalled()
  })

  it('대기 중 차례가 왔을 때 라이브가 없으면(세션 종료) 아무것도 보내지 않는다', async () => {
    const h = setupMail()
    const release = h.hold('deleteAllForRecipient')

    h.run(del('d'))
    h.run(compose('kim', 'c'))
    h.registry.remove(CHAR_ID)
    release()
    await settle()

    expect(h.sentTo()).toEqual([{ type: 'mail:deleted' }])
    expect(h.store.findActiveByName).not.toHaveBeenCalled()
  })
})

describe('createMailHandler — 오류', () => {
  it('저장소 throw는 error{internal}을 보내고 본문 없이 기록한다', async () => {
    const h = setupMail()
    const secret = '비밀 편지 본문 한 줄'
    h.store.insertLetter.mockRejectedValueOnce(new Error('mongo down'))

    h.run(send('kim', [secret, '둘째 줄']))
    await settle()

    expect(h.sentTo()).toEqual([
      { type: 'error', code: 'internal', message: MAIL_INTERNAL_MESSAGE, correlationId: 'm1' },
    ])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    const record = h.logger.error.mock.calls[0]?.[0] as Record<string, unknown>
    expect(record).toMatchObject({ characterId: CHAR_ID, type: 'mail:send' })
    expect(JSON.stringify(record)).not.toContain(secret)
    expect(JSON.stringify(h.logger.error.mock.calls)).not.toContain('둘째 줄')
  })

  it('MAIL_INTERNAL_MESSAGE는 원문 리터럴이다', () => {
    expect(MAIL_INTERNAL_MESSAGE).toBe('우편 일을 처리할 수 없습니다')
  })

  it('라이브 미등록이면 error{internal}을 반환한다', async () => {
    const h = setupMail({ live: false })

    const result = h.run(read())
    await settle()

    expect(result).toEqual({
      type: 'error',
      code: 'internal',
      message: '우편 일을 처리할 수 없습니다',
      correlationId: 'm1',
    })
    expect(storeCalls(h)).toBe(0)
  })

  it('우편이 아닌 type은 undefined다', () => {
    const h = setupMail()

    expect(h.run({ type: 'debug:echo', payload: 'x' } as unknown as ClientCommand)).toBeUndefined()
    expect(storeCalls(h)).toBe(0)
  })

  it('레인의 가득 참 밖 오류는 조립 오류라 그대로 던진다', () => {
    const h = setupMail()
    vi.spyOn(h.lane, 'submit').mockImplementation(() => {
      throw new Error('wiring')
    })

    expect(() => h.run(read())).toThrow('wiring')
  })
})
