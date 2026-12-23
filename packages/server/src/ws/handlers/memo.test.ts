import { describe, it, expect, vi } from 'vitest'
import { BANK_LANE_MAX_QUEUED } from '../../bank/bankLane.js'
import { CHAR_ID, KIM_ID, NOW, ruleError, settle } from './mail.testutil.js'
import { memoCommand, setupMemo } from './memo.testutil.js'

/**
 * 메모 명령 핸들러(offline-memo-notes 스펙 §3.3) — 모든 단계를 캐릭터별 직렬 레인에서 돌리고 정착 시점에
 * `sendToCharacter`로 답한다. 기대 문구는 원문 리터럴이다(구현 상수로 만들지 않는다).
 */

const internalError = {
  type: 'error',
  code: 'internal',
  message: '메모를 처리할 수 없습니다',
  correlationId: 'm1',
}

describe('createMemoHandler — 정착 결과', () => {
  it('undefined를 돌려주고 정착 뒤 본인에게만 memo:written 1건을 보낸다(받는 사람은 접속 중)', async () => {
    const h = setupMemo()

    expect(h.run(memoCommand('kim', '안녕'))).toBeUndefined()
    expect(h.sentTo()).toEqual([])
    await settle()

    expect(h.sentTo()).toEqual([{ type: 'memo:written' }])
    expect(h.sentTo(KIM_ID)).toEqual([])
    expect(h.store.insertMemo).toHaveBeenCalledExactlyOnceWith({
      recipientId: KIM_ID,
      senderId: CHAR_ID,
      senderName: '철수',
      sentAt: NOW,
      text: '안녕',
    })
  })

  it.each([
    { name: '없는 사람', recipient: 'park', text: '안녕', message: '그런 사용자는 없습니다.' },
    {
      name: '길이',
      recipient: 'kim',
      text: 'a'.repeat(77),
      message: '메모의 내용이 너무 깁니다.',
    },
    { name: '빈 본문', recipient: 'kim', text: '', message: '무슨 말을 남기시려고요?' },
    {
      name: '상한',
      recipient: 'kim',
      text: '안녕',
      count: 20,
      message: '그 사람에게 남긴 메모가 너무 많습니다.',
    },
  ])('$name 거부는 원문과 correlationId로 답한다', async ({ recipient, text, count, message }) => {
    const h = setupMemo({ count })

    expect(h.run(memoCommand(recipient, text, 'corr'))).toBeUndefined()
    await settle()

    expect(h.sentTo()).toEqual([ruleError(message, 'corr')])
    expect(h.store.insertMemo).not.toHaveBeenCalled()
  })
})

describe('createMemoHandler — 레인', () => {
  it(`진행 1 + 대기 ${BANK_LANE_MAX_QUEUED}이 차면 다음 명령은 포트 문구를 동기로 돌려준다`, async () => {
    const h = setupMemo()
    for (let i = 0; i < 1 + BANK_LANE_MAX_QUEUED; i += 1) {
      expect(h.run(memoCommand('kim', `메모 ${i}`))).toBeUndefined()
    }

    expect(h.run(memoCommand('kim', '넘침', 'full'))).toEqual(
      ruleError('메모를 남기고 있습니다. 잠시 후 다시 하세요.', 'full'),
    )
    await settle()

    expect(h.store.insertMemo.mock.calls.map(([memo]) => memo.text)).toEqual([
      '메모 0',
      '메모 1',
      '메모 2',
      '메모 3',
      '메모 4',
    ])
  })

  it('메모 4건인 보낸이가 잇달아 두 번 남기면 하나만 저장하고 하나는 보낸이별 상한으로 거부한다', async () => {
    const h = setupMemo()
    // 건수가 저장을 따라 는다. 저장은 한 박자 늦게 끝나, 두 명령이 겹쳐 돌면 둘 다 4건을 본다.
    let stored = 4
    h.store.countForRecipient.mockImplementation(() => Promise.resolve(stored))
    h.store.countFromSender.mockImplementation(() => Promise.resolve(stored))
    h.store.insertMemo.mockImplementation(async () => {
      await Promise.resolve()
      stored += 1
    })

    expect(h.run(memoCommand('kim', '다섯째', 'c5'))).toBeUndefined()
    expect(h.run(memoCommand('kim', '여섯째', 'c6'))).toBeUndefined()
    await settle()

    expect(h.store.insertMemo.mock.calls.map(([memo]) => memo.text)).toEqual(['다섯째'])
    expect(h.sentTo()).toEqual([
      { type: 'memo:written' },
      ruleError('그 사람에게는 메모를 다섯 건까지만 남겨 둘 수 있습니다.', 'c6'),
    ])
  })

  it('차례가 왔을 때 라이브가 빠졌으면 저장소를 부르지 않고 보내지도 않는다', async () => {
    const h = setupMemo()
    let release = (): void => undefined
    h.deps.lane.submit(CHAR_ID, () => new Promise<void>((resolve) => (release = resolve)))

    expect(h.run(memoCommand('kim', '안녕'))).toBeUndefined()
    h.registry.remove(CHAR_ID)
    release()
    await settle()

    expect(h.store.findActiveByName).not.toHaveBeenCalled()
    expect(h.store.insertMemo).not.toHaveBeenCalled()
    expect(h.sentTo()).toEqual([])
    // 예외로 끊긴 것이 아니라 조용히 끝났다.
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})

describe('createMemoHandler — 오류', () => {
  it('라이브 미등록이면 error{internal}을 동기로 돌려준다', async () => {
    const h = setupMemo({ live: false })

    expect(h.run(memoCommand('kim', '안녕'))).toEqual(internalError)
    await settle()

    expect(h.store.findActiveByName).not.toHaveBeenCalled()
    expect(h.sentTo()).toEqual([])
  })

  it.each([
    {
      name: 'reject',
      fail: (err: Error) => Promise.reject(err),
    },
    {
      name: '동기 throw',
      fail: (err: Error): Promise<never> => {
        throw err
      },
    },
  ])('저장소 $name는 본문·받는 사람 없이 기록하고 error{internal}로 답한다', async ({ fail }) => {
    const h = setupMemo()
    const err = new Error('저장소 끊김')
    h.store.insertMemo.mockImplementationOnce(() => fail(err))

    h.run(memoCommand('kim', '비밀 본문'))
    await settle()

    expect(h.sentTo()).toEqual([internalError])
    // 키 집합까지 고정한다 — 본문(text)·받는 사람(recipient)이 로그에 실리지 않는다.
    expect(h.logger.error).toHaveBeenCalledExactlyOnceWith(
      { err, characterId: CHAR_ID, type: 'memo:write' },
      expect.not.stringMatching(/비밀 본문|kim/i),
    )

    h.run(memoCommand('kim', '다음'))
    await settle()
    expect(h.sentTo().at(-1)).toEqual({ type: 'memo:written' })
  })

  it('저장 뒤 송신이 던지면 저장소 오류로 답하지 않고 레인이 기록한다', async () => {
    const h = setupMemo()
    const err = new Error('송신 실패')
    vi.mocked(h.deps.sendToCharacter).mockImplementationOnce(() => {
      throw err
    })

    h.run(memoCommand('kim', '안녕'))
    await settle()

    expect(h.store.insertMemo).toHaveBeenCalledOnce()
    expect(h.sentTo()).toEqual([{ type: 'memo:written' }])
    expect(h.logger.error).toHaveBeenCalledExactlyOnceWith({ err, characterId: CHAR_ID }, 'lane')
  })
})
