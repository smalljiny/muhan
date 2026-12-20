import { describe, it, expect, vi } from 'vitest'
import type { Db, MongoClient } from 'mongodb'
import { DocumentNotFoundError } from '../repo/types.js'
import {
  BankTransactionService,
  assertDocumentId,
  assertPositiveIntAmount,
} from './bankTransactionService.js'

/** 공급 함수 기본값 — 가드 테스트에서는 호출되지 않아야 한다. */
const supplyGold = (): number => 0

/**
 * 입력 가드 단위 테스트 — amount·id 검증은 트랜잭션(startSession) 시작 전에 throw하므로 Mongo가
 * 필요 없다. client.startSession을 절대 호출하면 안 됨을 spy로 확인해, 가드가 money 경로 진입점에서
 * 먼저 작동함을 검증한다. CAS 트랜잭션 동작 자체는 integration 테스트가 담당한다.
 */
describe('BankTransactionService 입력 가드 (unit)', () => {
  function makeService(): { service: BankTransactionService; startSession: ReturnType<typeof vi.fn> } {
    const startSession = vi.fn(() => {
      throw new Error('startSession이 호출되면 안 된다 — 가드가 먼저 throw해야 한다')
    })
    const client = { startSession } as unknown as MongoClient
    const db = {} as unknown as Db
    return { service: new BankTransactionService(client, db), startSession }
  }

  const badAmounts: Array<[string, number]> = [
    ['0', 0],
    ['음수', -5],
    ['소수', 1.5],
    ['NaN', Number.NaN],
  ]

  const injectionIds = [
    ['빈 문자열', ''],
    ['객체($ne 주입)', { $ne: '' }],
    ['객체($gt 주입)', { $gt: '' }],
    ['null', null],
    ['number', 42],
  ] as const

  describe('deposit', () => {
    it.each(badAmounts)('amount가 %s면 throw하고 트랜잭션을 시작하지 않는다', async (_label, amount) => {
      const { service, startSession } = makeService()
      await expect(service.deposit('c1', 'b1', amount, supplyGold)).rejects.toThrow('양의 정수')
      expect(startSession).not.toHaveBeenCalled()
    })

    it.each(injectionIds)('characterId가 %s면 throw한다(연산자 주입 차단)', async (_label, id) => {
      const { service, startSession } = makeService()
      await expect(service.deposit(id as unknown as string, 'b1', 100, supplyGold)).rejects.toThrow(
        'characterId',
      )
      expect(startSession).not.toHaveBeenCalled()
    })

    it.each(injectionIds)('bankAccountId가 %s면 throw한다(연산자 주입 차단)', async (_label, id) => {
      const { service, startSession } = makeService()
      await expect(
        service.deposit('c1', id as unknown as string, 100, supplyGold),
      ).rejects.toThrow('bankAccountId')
      expect(startSession).not.toHaveBeenCalled()
    })
  })

  describe('withdraw', () => {
    it.each(badAmounts)('amount가 %s면 throw하고 트랜잭션을 시작하지 않는다', async (_label, amount) => {
      const { service, startSession } = makeService()
      await expect(service.withdraw('c1', 'b1', amount, supplyGold)).rejects.toThrow('양의 정수')
      expect(startSession).not.toHaveBeenCalled()
    })

    it.each(injectionIds)('characterId가 %s면 throw한다(연산자 주입 차단)', async (_label, id) => {
      const { service, startSession } = makeService()
      await expect(
        service.withdraw(id as unknown as string, 'b1', 100, supplyGold),
      ).rejects.toThrow('characterId')
      expect(startSession).not.toHaveBeenCalled()
    })

    it.each(injectionIds)('bankAccountId가 %s면 throw한다(연산자 주입 차단)', async (_label, id) => {
      const { service, startSession } = makeService()
      await expect(
        service.withdraw('c1', id as unknown as string, 100, supplyGold),
      ).rejects.toThrow('bankAccountId')
      expect(startSession).not.toHaveBeenCalled()
    })
  })
})

describe('export된 가드 (조정기 재사용)', () => {
  it('assertPositiveIntAmount는 양의 정수만 통과시킨다', () => {
    expect(() => assertPositiveIntAmount(1)).not.toThrow()
    expect(() => assertPositiveIntAmount(0)).toThrow('양의 정수')
    expect(() => assertPositiveIntAmount(1.5)).toThrow('양의 정수')
  })

  it('assertDocumentId는 비어 있지 않은 문자열만 통과시킨다', () => {
    expect(() => assertDocumentId('c1', 'characterId')).not.toThrow()
    expect(() => assertDocumentId('', 'characterId')).toThrow('characterId')
    expect(() => assertDocumentId({ $ne: '' } as unknown as string, 'bankAccountId')).toThrow(
      'bankAccountId',
    )
  })
})

/**
 * 트랜잭션 콜백 단위 테스트 — mock 세션의 withTransaction이 콜백을 `runs`번 실행해 드라이버의
 * transient 재시도를 모사한다. 은행 쪽 CAS 결과와 캐릭터 updateOne의 matchedCount를 제어한다.
 */
describe('BankTransactionService 캐릭터 쪽 공급 값 $set (unit)', () => {
  interface Harness {
    service: BankTransactionService
    bankFindOneAndUpdate: ReturnType<typeof vi.fn>
    charUpdateOne: ReturnType<typeof vi.fn>
    endSession: ReturnType<typeof vi.fn>
  }

  function makeHarness(
    opts: { runs?: number; bankDoc?: unknown; matchedCount?: number } = {},
  ): Harness {
    const runs = opts.runs ?? 1
    const bankDoc = 'bankDoc' in opts ? opts.bankDoc : { _id: 'b1', gold: 1000 }
    const bankFindOneAndUpdate = vi.fn(() => Promise.resolve(bankDoc))
    const charUpdateOne = vi.fn(() => Promise.resolve({ matchedCount: opts.matchedCount ?? 1 }))
    const endSession = vi.fn(() => Promise.resolve())
    const session = {
      withTransaction: async (fn: () => Promise<void>): Promise<void> => {
        for (let i = 0; i < runs; i++) await fn()
      },
      endSession,
    }
    const client = { startSession: () => session } as unknown as MongoClient
    const db = {
      collection: (name: string) =>
        name === 'bankAccounts'
          ? { findOneAndUpdate: bankFindOneAndUpdate }
          : { updateOne: charUpdateOne },
    } as unknown as Db
    return {
      service: new BankTransactionService(client, db),
      bankFindOneAndUpdate,
      charUpdateOne,
      endSession,
    }
  }

  it.each(['deposit', 'withdraw'] as const)(
    '%s: 캐릭터 gold를 공급 값으로 $set한다(은행 쪽 먼저)',
    async (method) => {
      const h = makeHarness()
      await h.service[method]('c1', 'b1', 100, () => 777)
      expect(h.charUpdateOne).toHaveBeenCalledTimes(1)
      const [filter, update] = h.charUpdateOne.mock.calls[0] as [unknown, unknown]
      expect(filter).toEqual({ _id: 'c1' })
      expect(update).toEqual({ $set: { gold: 777 } })
      expect(h.bankFindOneAndUpdate.mock.invocationCallOrder[0]).toBeLessThan(
        h.charUpdateOne.mock.invocationCallOrder[0] ?? 0,
      )
      expect(h.endSession).toHaveBeenCalledTimes(1)
    },
  )

  it.each(['deposit', 'withdraw'] as const)(
    '%s: 콜백 재시도 시 공급 함수를 다시 호출한다',
    async (method) => {
      const h = makeHarness({ runs: 2 })
      const values = [10, 20]
      const supplier = vi.fn(() => values.shift() ?? -1)
      await h.service[method]('c1', 'b1', 100, supplier)
      expect(supplier).toHaveBeenCalledTimes(2)
      expect(h.charUpdateOne.mock.calls.map((c) => (c as unknown[])[1])).toEqual([
        { $set: { gold: 10 } },
        { $set: { gold: 20 } },
      ])
    },
  )

  const badSupplied: Array<[string, number]> = [
    ['음수', -1],
    ['소수', 1.5],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
  ]

  it.each(badSupplied)('공급 값이 %s면 캐릭터를 쓰지 않고 throw한다', async (_label, value) => {
    for (const method of ['deposit', 'withdraw'] as const) {
      const h = makeHarness()
      await expect(h.service[method]('c1', 'b1', 100, () => value)).rejects.toThrow('비음수 정수')
      expect(h.charUpdateOne).not.toHaveBeenCalled()
      expect(h.endSession).toHaveBeenCalledTimes(1)
    }
  })

  it('공급 값 0은 허용한다', async () => {
    const h = makeHarness()
    await h.service.deposit('c1', 'b1', 100, () => 0)
    expect(h.charUpdateOne.mock.calls[0]?.[1]).toEqual({ $set: { gold: 0 } })
  })

  it.each(['deposit', 'withdraw'] as const)(
    '%s: 공급 함수의 throw를 그대로 전파한다',
    async (method) => {
      const h = makeHarness()
      const boom = new Error('기준 문서 없음')
      await expect(
        h.service[method]('c1', 'b1', 100, () => {
          throw boom
        }),
      ).rejects.toBe(boom)
      expect(h.charUpdateOne).not.toHaveBeenCalled()
    },
  )

  it.each(['deposit', 'withdraw'] as const)(
    '%s: 캐릭터 문서가 없으면(matchedCount 0) DocumentNotFoundError',
    async (method) => {
      const h = makeHarness({ matchedCount: 0 })
      await expect(h.service[method]('c1', 'b1', 100, () => 5)).rejects.toThrow(
        DocumentNotFoundError,
      )
    },
  )

  it.each(['deposit', 'withdraw'] as const)(
    '%s: 은행 쪽 매칭 0이면 공급 함수를 부르지 않는다',
    async (method) => {
      const h = makeHarness({ bankDoc: null })
      const supplier = vi.fn(() => 5)
      await expect(h.service[method]('c1', 'b1', 100, supplier)).rejects.toThrow()
      expect(supplier).not.toHaveBeenCalled()
      expect(h.charUpdateOne).not.toHaveBeenCalled()
    },
  )
})

/**
 * owner CAS·잔고 반환 단위 테스트(스펙 §3.4, D8) — 은행 쪽 필터에 owner가 들어가고, 반환은
 * `returnDocument:'after'` 문서의 gold(콜백 재시도 시 마지막 실행 값)다.
 */
describe('BankTransactionService owner CAS·bankGold 반환 (unit)', () => {
  function makeHarness(bankDocs: unknown[]): {
    service: BankTransactionService
    bankFindOneAndUpdate: ReturnType<typeof vi.fn>
  } {
    const queue = [...bankDocs]
    const runs = bankDocs.length
    const bankFindOneAndUpdate = vi.fn(() => Promise.resolve(queue.shift() ?? null))
    const session = {
      withTransaction: async (fn: () => Promise<void>): Promise<void> => {
        for (let i = 0; i < runs; i++) await fn()
      },
      endSession: () => Promise.resolve(),
    }
    const client = { startSession: () => session } as unknown as MongoClient
    const db = {
      collection: (name: string) =>
        name === 'bankAccounts'
          ? { findOneAndUpdate: bankFindOneAndUpdate }
          : { updateOne: () => Promise.resolve({ matchedCount: 1 }) },
    } as unknown as Db
    return { service: new BankTransactionService(client, db), bankFindOneAndUpdate }
  }

  it('deposit: 은행 쪽 필터에 owner: characterId가 들어간다', async () => {
    const h = makeHarness([{ _id: 'b1', gold: 1100 }])
    await h.service.deposit('c1', 'b1', 100, () => 0)
    const [filter, , options] = h.bankFindOneAndUpdate.mock.calls[0] as [unknown, unknown, unknown]
    expect(filter).toEqual({ _id: 'b1', owner: 'c1', gold: { $lte: expect.any(Number) as number } })
    expect(options).toMatchObject({ returnDocument: 'after' })
  })

  it('withdraw: 은행 쪽 필터에 owner: characterId가 들어간다', async () => {
    const h = makeHarness([{ _id: 'b1', gold: 900 }])
    await h.service.withdraw('c1', 'b1', 100, () => 100)
    const [filter, , options] = h.bankFindOneAndUpdate.mock.calls[0] as [unknown, unknown, unknown]
    expect(filter).toEqual({ _id: 'b1', owner: 'c1', gold: { $gte: 100 } })
    expect(options).toMatchObject({ returnDocument: 'after' })
  })

  it.each(['deposit', 'withdraw'] as const)(
    '%s: 갱신 뒤 문서의 gold를 { bankGold }로 돌려준다',
    async (method) => {
      const h = makeHarness([{ _id: 'b1', gold: 4321 }])
      await expect(h.service[method]('c1', 'b1', 100, () => 0)).resolves.toEqual({ bankGold: 4321 })
    },
  )

  it.each(['deposit', 'withdraw'] as const)(
    '%s: 콜백이 재시도되면 마지막 실행의 gold를 돌려준다',
    async (method) => {
      const h = makeHarness([
        { _id: 'b1', gold: 111 },
        { _id: 'b1', gold: 222 },
      ])
      await expect(h.service[method]('c1', 'b1', 100, () => 0)).resolves.toEqual({ bankGold: 222 })
    },
  )
})

describe('BankTransactionService.readBankGold (unit)', () => {
  function makeService(doc: unknown): {
    service: BankTransactionService
    findOne: ReturnType<typeof vi.fn>
  } {
    const findOne = vi.fn(() => Promise.resolve(doc))
    const client = {} as unknown as MongoClient
    const db = { collection: () => ({ findOne }) } as unknown as Db
    return { service: new BankTransactionService(client, db), findOne }
  }

  it('majority read concern으로 계좌를 읽어 gold를 돌려준다', async () => {
    const { service, findOne } = makeService({ _id: 'b1', owner: 'c1', gold: 777 })
    await expect(service.readBankGold('b1')).resolves.toBe(777)
    expect(findOne).toHaveBeenCalledWith({ _id: 'b1' }, { readConcern: { level: 'majority' } })
  })

  it('계좌가 없으면 DocumentNotFoundError', async () => {
    const { service } = makeService(null)
    await expect(service.readBankGold('b1')).rejects.toThrow(DocumentNotFoundError)
  })

  it('bankAccountId가 문자열이 아니면 조회 전에 throw한다(연산자 주입 차단)', async () => {
    const { service, findOne } = makeService(null)
    await expect(service.readBankGold({ $ne: '' } as unknown as string)).rejects.toThrow(
      'bankAccountId',
    )
    expect(findOne).not.toHaveBeenCalled()
  })
})
