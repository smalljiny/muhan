import { describe, it, expect, vi } from 'vitest'
import {
  BankCommitUnknownError,
  BankOperationInProgressError,
  CharacterNotLiveError,
} from '../../bank/bankGoldCoordinator.js'
import { BANK_LANE_MAX_QUEUED, BankLaneFullError } from '../../bank/bankLane.js'
import { BankCapExceededError, InsufficientFundsError } from '../../bank/bankTransactionService.js'
import { SaveEngineShuttingDownError } from '../../save/keyFence.js'
import { BANK_MESSAGES } from '../bankGates.js'
import {
  ACCOUNT_ID,
  CHAR_ID,
  NEW_ACCOUNT_ID,
  balance,
  deposit,
  ruleError,
  settle,
  setupBank,
  withdraw,
} from './bankCommand.testutil.js'

/**
 * 은행 금화 명령(잔액·입금·출금) 핸들러 — 동기 거부는 반환값, 비동기 결과·거부는 정착 시점 `sendToCharacter`
 * (bank-command-wiring 스펙 §3.3·§3.4, D3·D6·D14·D17).
 */

const M = BANK_MESSAGES

const stats = (gold: number): unknown => expect.objectContaining({ type: 'character:stats', gold })

describe('createBankHandler — 라우팅', () => {
  it('item:bank가 아닌 명령은 undefined다', () => {
    const h = setupBank()
    const handler = h.run as (command: unknown) => unknown
    expect(handler({ type: 'chat:say', text: '안녕' })).toBeUndefined()
    expect(h.submit).not.toHaveBeenCalled()
  })
})

describe('동기 거부 — 반환값, 전송·레인 0건', () => {
  it.each([
    ['잔액 · 은행 아님', { bankRoom: false }, balance(), M.notBank],
    ['입금 · 은행 아님', { bankRoom: false }, deposit(10), M.notBank],
    ['입금 · 금액 없음', {}, deposit(undefined), M.depositHowMuch],
    ['입금 · 소지금 초과', { character: { gold: 100 } }, deposit(101), M.depositNoGold],
    ['출금 · 은행 아님', { bankRoom: false }, withdraw(10), M.notBank],
    ['출금 · 금액 없음', {}, withdraw(undefined), M.withdrawHowMuch],
  ])('%s', async (_label, options, command, message) => {
    const h = setupBank(options)
    expect(h.run(command)).toEqual(ruleError(message))
    await settle()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.submit).not.toHaveBeenCalled()
    expect(h.findByOwner).not.toHaveBeenCalled()
    expect(h.ensureForOwner).not.toHaveBeenCalled()
  })
})

describe('잔액', () => {
  it('계좌가 없으면 0냥이고 계좌를 만들지 않는다', async () => {
    const h = setupBank({ bankGold: null })
    expect(h.run(balance())).toBeUndefined()
    await settle()
    expect(h.sent()).toEqual([{ type: 'bank:result', action: 'balance', bankGold: 0 }])
    expect(h.findByOwner).toHaveBeenCalledWith(CHAR_ID)
    expect(h.ensureForOwner).not.toHaveBeenCalled()
  })

  it('계좌가 있으면 그 잔고다', async () => {
    const h = setupBank({ bankGold: 1234 })
    h.run(balance())
    await settle()
    expect(h.sent()).toEqual([{ type: 'bank:result', action: 'balance', bankGold: 1234 }])
  })

  it('조회 실패는 error 로그 + error{internal}', async () => {
    const h = setupBank()
    h.findByOwner.mockRejectedValueOnce(new Error('db down'))
    h.run(balance())
    await settle()
    expect(h.sent()).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'b1' }),
    ])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('입금', () => {
  it('계좌 보장 → 조정기 입금 → character:stats → bank:result 순서', async () => {
    const h = setupBank({ bankGold: 50 })
    expect(h.run(deposit(300))).toBeUndefined()
    await settle()
    expect(h.ensureForOwner).toHaveBeenCalledTimes(1)
    expect(h.ensureForOwner).toHaveBeenCalledWith(CHAR_ID, NEW_ACCOUNT_ID)
    expect(h.coordinator.deposit).toHaveBeenCalledWith(CHAR_ID, ACCOUNT_ID, 300)
    expect(h.sent()).toEqual([
      stats(700),
      { type: 'bank:result', action: 'deposit', amount: 300, bankGold: 350 },
    ])
  })

  it('계좌가 없으면 새 id로 만들고 그 계좌에 넣는다', async () => {
    const h = setupBank({ bankGold: null })
    h.run(deposit(10))
    await settle()
    expect(h.coordinator.deposit).toHaveBeenCalledWith(CHAR_ID, NEW_ACCOUNT_ID, 10)
    expect(h.sent().at(-1)).toEqual({
      type: 'bank:result',
      action: 'deposit',
      amount: 10,
      bankGold: 10,
    })
  })

  it('모두는 그 시점 라이브 소지금이다', async () => {
    const h = setupBank({ character: { gold: 777 } })
    h.run(deposit('all'))
    await settle()
    expect(h.coordinator.deposit).toHaveBeenCalledWith(CHAR_ID, ACCOUNT_ID, 777)
    expect(h.sent()).toEqual([
      stats(0),
      { type: 'bank:result', action: 'deposit', amount: 777, bankGold: 777 },
    ])
  })

  it('소지금 0의 입금 모두는 트랜잭션 없이 0냥 결과다', async () => {
    const h = setupBank({ character: { gold: 0 }, bankGold: 40 })
    h.run(deposit('all'))
    await settle()
    expect(h.coordinator.deposit).not.toHaveBeenCalled()
    expect(h.ensureForOwner).toHaveBeenCalledTimes(1)
    expect(h.sent()).toEqual([{ type: 'bank:result', action: 'deposit', amount: 0, bankGold: 40 }])
  })
})

describe('출금', () => {
  it('조정기 출금 → character:stats → bank:result', async () => {
    const h = setupBank({ bankGold: 500 })
    h.run(withdraw(200))
    await settle()
    expect(h.ensureForOwner).toHaveBeenCalledWith(CHAR_ID, NEW_ACCOUNT_ID)
    expect(h.coordinator.withdraw).toHaveBeenCalledWith(CHAR_ID, ACCOUNT_ID, 200)
    expect(h.sent()).toEqual([
      stats(1200),
      { type: 'bank:result', action: 'withdraw', amount: 200, bankGold: 300 },
    ])
  })

  it('모두는 계좌 잔고다', async () => {
    const h = setupBank({ bankGold: 321 })
    h.run(withdraw('all'))
    await settle()
    expect(h.coordinator.withdraw).toHaveBeenCalledWith(CHAR_ID, ACCOUNT_ID, 321)
    expect(h.sent().at(-1)).toEqual({
      type: 'bank:result',
      action: 'withdraw',
      amount: 321,
      bankGold: 0,
    })
  })

  it('잔고 0의 출금 모두는 트랜잭션 없이 0냥 결과다', async () => {
    const h = setupBank({ bankGold: null })
    h.run(withdraw('all'))
    await settle()
    expect(h.coordinator.withdraw).not.toHaveBeenCalled()
    expect(h.sent()).toEqual([{ type: 'bank:result', action: 'withdraw', amount: 0, bankGold: 0 }])
  })

  it('잔고 부족(은행 CAS InsufficientFundsError)은 저금 부족 문구다', async () => {
    const h = setupBank({ bankGold: 10 })
    h.run(withdraw(11))
    await settle()
    expect(h.sent()).toEqual([ruleError(M.withdrawNoBalance)])
    expect(h.live().gold).toBe(1000)
  })
})

describe('오류 대응', () => {
  it('상한 초과는 환불된 금화의 character:stats와 상한 문구다', async () => {
    const h = setupBank()
    h.coordinator.deposit.mockImplementationOnce(() =>
      Promise.reject(new BankCapExceededError(ACCOUNT_ID, 300)),
    )
    h.run(deposit(300))
    await settle()
    expect(h.sent()).toEqual([stats(1000), ruleError(M.depositCap)])
  })

  it('입금의 조정기 동기 InsufficientFundsError는 소지금 부족 문구다', async () => {
    const h = setupBank()
    h.coordinator.deposit.mockImplementationOnce(() => {
      throw new InsufficientFundsError('characters', CHAR_ID, 300)
    })
    h.run(deposit(300))
    await settle()
    expect(h.sent()).toEqual([ruleError(M.depositNoGold)])
  })

  it.each([
    ['BankOperationInProgressError', () => new BankOperationInProgressError(CHAR_ID)],
    ['BankLaneFullError', () => new BankLaneFullError(CHAR_ID)],
  ])('%s는 포트 문구다', async (_label, makeError) => {
    const h = setupBank({ bankGold: 100 })
    h.coordinator.withdraw.mockImplementationOnce(() => {
      throw makeError()
    })
    h.run(withdraw(10))
    await settle()
    expect(h.sent()).toEqual([ruleError(M.laneFull)])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('CharacterNotLiveError는 아무것도 보내지 않는다', async () => {
    const h = setupBank()
    h.coordinator.deposit.mockImplementationOnce(() => {
      throw new CharacterNotLiveError(CHAR_ID)
    })
    h.run(deposit(10))
    await settle()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it.each([
    [
      'BankCommitUnknownError',
      () => new BankCommitUnknownError(CHAR_ID, ACCOUNT_ID, new Error('x')),
    ],
    ['SaveEngineShuttingDownError', () => new SaveEngineShuttingDownError()],
    ['그 밖의 오류', () => new Error('boom')],
  ])('%s는 error 로그 + error{internal}', async (_label, makeError) => {
    const h = setupBank()
    h.coordinator.deposit.mockImplementationOnce(() => Promise.reject(makeError()))
    h.run(deposit(10))
    await settle()
    expect(h.sent()).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'b1' }),
    ])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('계좌 보장 실패도 error{internal}이고 조정기를 부르지 않는다', async () => {
    const h = setupBank()
    h.ensureForOwner.mockRejectedValueOnce(new Error('dup'))
    h.run(withdraw(10))
    await settle()
    expect(h.coordinator.withdraw).not.toHaveBeenCalled()
    expect(h.sent()).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
  })
})

describe('직렬 레인', () => {
  it('바쁠 때 온 명령은 undefined이고 차례가 오면 그때 상태로 다시 판정한다', async () => {
    const h = setupBank()
    const resume = h.pause()
    expect(h.run(deposit(600, 'd1'))).toBeUndefined()
    // 도착 시점에는 예약 차감 뒤라 소지금 400 — 그래도 지금 판정하지 않고 기다린다.
    expect(h.run(deposit(600, 'd2'))).toBeUndefined()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    resume()
    await settle()
    expect(h.sent()).toEqual([
      stats(400),
      { type: 'bank:result', action: 'deposit', amount: 600, bankGold: 600 },
      ruleError(M.depositNoGold, 'd2'),
    ])
    expect(h.coordinator.deposit).toHaveBeenCalledTimes(1)
  })

  it('대기한 잔액은 앞 입금이 끝난 뒤 잔고를 본다', async () => {
    const h = setupBank({ bankGold: 5 })
    const resume = h.pause()
    h.run(deposit(100, 'd1'))
    h.run(balance('b2'))
    resume()
    await settle()
    expect(h.sent().at(-1)).toEqual({ type: 'bank:result', action: 'balance', bankGold: 105 })
  })

  it('대기 중 세션이 끝나면 그 명령은 아무것도 보내지 않는다', async () => {
    const h = setupBank()
    const resume = h.pause()
    h.run(deposit(100, 'd1'))
    h.run(withdraw(10, 'w2'))
    h.registry.remove(CHAR_ID)
    resume()
    await settle()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.coordinator.withdraw).not.toHaveBeenCalled()
  })

  it('대기한 명령의 판정이 던지면 error 로그 + error{internal}을 본인에게 보낸다', async () => {
    const h = setupBank()
    const resume = h.pause()
    h.run(deposit(100, 'd1'))
    h.run(balance('b2'))
    vi.spyOn(h.deps, 'resolveRoom').mockImplementation(() => {
      throw new Error('boom')
    })
    resume()
    await settle()
    expect(h.sent().at(-1)).toEqual(
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'b2' }),
    )
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.findByOwner).not.toHaveBeenCalled()
  })

  it('레인이 넘치면 포트 문구를 동기로 돌려준다', () => {
    const h = setupBank()
    h.pause()
    h.run(deposit(1, 'first'))
    for (let i = 0; i < BANK_LANE_MAX_QUEUED; i += 1) {
      expect(h.run(balance(`q${i}`))).toBeUndefined()
    }
    expect(h.run(balance('over'))).toEqual(ruleError(M.laneFull, 'over'))
  })
})

describe('세션 종료 뒤 정착', () => {
  it('입금 정착 때 라이브가 없으면 전송·마킹 0건', async () => {
    const h = setupBank()
    const resume = h.pause()
    h.run(deposit(300))
    h.registry.remove(CHAR_ID)
    resume()
    await settle()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.tracker.size).toBe(0)
  })

  it('잔액 조회 중 세션이 끝나면 전송 0건', async () => {
    const h = setupBank()
    h.run(balance())
    h.registry.remove(CHAR_ID)
    await settle()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('오류 정착 때 라이브가 없으면 전송 0건(로그는 남긴다)', async () => {
    const h = setupBank()
    h.coordinator.deposit.mockImplementationOnce(() => {
      h.registry.remove(CHAR_ID)
      return Promise.reject(new Error('boom'))
    })
    h.run(deposit(10))
    await settle()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('은신·관찰', () => {
  it('은신을 풀지 않고 방에 알리지 않는다(D17)', async () => {
    const h = setupBank({ character: { hidden: { until: 10_000 } }, bankGold: 100 })
    h.run(balance('b1'))
    h.run(deposit(10, 'd1'))
    h.run(withdraw(5, 'w1'))
    await settle()
    expect(h.sent()).toHaveLength(5)
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.live().hidden).toEqual({ until: 10_000 })
  })
})

describe('물품 action — 서버 연결 전 임시 응답(S12·S13이 걷어 낸다)', () => {
  it.each([
    ['list', { type: 'item:bank', action: 'list', id: 'i1' }],
    ['store', { type: 'item:bank', action: 'store', target: '장검', id: 'i1' }],
    ['retrieve', { type: 'item:bank', action: 'retrieve', all: true, id: 'i1' }],
  ] as const)(
    '%s는 error{unknown_type, correlationId}이고 레인·조회 0건',
    async (_action, command) => {
      const h = setupBank()
      expect(h.run(command)).toEqual(
        expect.objectContaining({ type: 'error', code: 'unknown_type', correlationId: 'i1' }),
      )
      await settle()
      expect(h.submit).not.toHaveBeenCalled()
      expect(h.sendToCharacter).not.toHaveBeenCalled()
      expect(h.findByOwner).not.toHaveBeenCalled()
      expect(h.ensureForOwner).not.toHaveBeenCalled()
    },
  )
})
