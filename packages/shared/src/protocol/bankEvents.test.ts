import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'
import {
  bankListEventSchema,
  bankObservedEventSchema,
  bankResultEventSchema,
  MAX_BANK_GOLD,
} from '../index.js'

/**
 * 은행 이벤트(`bank:list`·`bank:result`·`bank:observed`) 와이어 계약 테스트(bank-command-wiring 스펙 §3.2,
 * D2·D14, v42).
 *
 * - balance — 잔고(bankGold)만 싣는다.
 * - deposit·withdraw — 옮긴 금액(amount)과 처리 뒤 잔고(bankGold). `모두`가 0냥이면 amount 0 성공(D14).
 * - store·retrieve — 물건 이름 목록(items). failed는 store·retrieve에서만, vanished·goldNow는 retrieve에서만.
 *   goldNow 원소는 비음수 안전 정수다.
 * - bank:list — 계좌 유무(hasAccount)와 보관 물건 이름 목록. bank:observed — store·retrieve 관찰(actor는 OccupantRef).
 * - bankGold는 0..MAX_BANK_GOLD 정수다. 상태 이벤트라 correlationId 등 여분 필드는 거부한다.
 */
function accepts(event: Record<string, unknown>): boolean {
  return serverEventSchema.safeParse(event).success
}

describe('serverEventSchema (bank:result balance)', () => {
  it('잔고를 받는다(0·상한 경계 포함)', () => {
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: 0 })).toBe(true)
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: 1234 })).toBe(true)
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: MAX_BANK_GOLD })).toBe(true)
  })

  it('잔고 범위 밖·소수·누락과 여분 필드를 거부한다', () => {
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: -1 })).toBe(false)
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: MAX_BANK_GOLD + 1 })).toBe(
      false,
    )
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: 1.5 })).toBe(false)
    expect(accepts({ type: 'bank:result', action: 'balance' })).toBe(false)
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: 1, amount: 1 })).toBe(false)
    expect(
      accepts({ type: 'bank:result', action: 'balance', bankGold: 1, correlationId: 'x' }),
    ).toBe(false)
  })
})

describe.each(['deposit', 'withdraw'] as const)('serverEventSchema (bank:result %s)', (action) => {
  it('금액과 잔고를 받는다(amount 0 허용, D14)', () => {
    expect(accepts({ type: 'bank:result', action, amount: 100, bankGold: 500 })).toBe(true)
    expect(accepts({ type: 'bank:result', action, amount: 0, bankGold: 0 })).toBe(true)
    expect(accepts({ type: 'bank:result', action, amount: 1, bankGold: MAX_BANK_GOLD })).toBe(true)
  })

  it('음수·소수 금액, 범위 밖 잔고, 누락과 여분 필드를 거부한다', () => {
    expect(accepts({ type: 'bank:result', action, amount: -1, bankGold: 0 })).toBe(false)
    expect(accepts({ type: 'bank:result', action, amount: 1.5, bankGold: 0 })).toBe(false)
    expect(accepts({ type: 'bank:result', action, amount: 1, bankGold: -1 })).toBe(false)
    expect(accepts({ type: 'bank:result', action, amount: 1, bankGold: MAX_BANK_GOLD + 1 })).toBe(
      false,
    )
    expect(accepts({ type: 'bank:result', action, bankGold: 0 })).toBe(false)
    expect(accepts({ type: 'bank:result', action, amount: 1 })).toBe(false)
    expect(accepts({ type: 'bank:result', action, amount: 1, bankGold: 0, all: true })).toBe(false)
  })
})

describe.each(['store', 'retrieve'] as const)('serverEventSchema (bank:result %s)', (action) => {
  it('물건 이름 목록을 받는다(빈 목록·failed: true 포함)', () => {
    expect(accepts({ type: 'bank:result', action, items: ['장검'] })).toBe(true)
    expect(accepts({ type: 'bank:result', action, items: ['장검', '방패'], failed: true })).toBe(
      true,
    )
    expect(accepts({ type: 'bank:result', action, items: [] })).toBe(true)
  })

  it('items 누락·빈 이름·failed: false·금화 필드·여분 필드를 거부한다', () => {
    expect(accepts({ type: 'bank:result', action })).toBe(false)
    expect(accepts({ type: 'bank:result', action, items: [''] })).toBe(false)
    expect(accepts({ type: 'bank:result', action, items: ['장검'], failed: false })).toBe(false)
    expect(accepts({ type: 'bank:result', action, items: ['장검'], bankGold: 0 })).toBe(false)
    expect(accepts({ type: 'bank:result', action, items: ['장검'], correlationId: 'x' })).toBe(
      false,
    )
  })
})

describe('serverEventSchema (bank:result retrieve 전용 필드)', () => {
  it('vanished·goldNow를 retrieve에서 받는다(goldNow 0·MAX_SAFE_INTEGER 경계)', () => {
    expect(
      accepts({ type: 'bank:result', action: 'retrieve', items: ['부적'], vanished: ['부적'] }),
    ).toBe(true)
    expect(
      accepts({
        type: 'bank:result',
        action: 'retrieve',
        items: ['금화', '금화'],
        goldNow: [0, Number.MAX_SAFE_INTEGER],
        failed: true,
      }),
    ).toBe(true)
  })

  it('goldNow 원소가 음수·소수·안전 정수 밖이면 거부한다', () => {
    for (const gold of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(
        accepts({ type: 'bank:result', action: 'retrieve', items: ['금화'], goldNow: [gold] }),
      ).toBe(false)
    }
  })

  it('vanished 빈 이름을 거부한다', () => {
    expect(
      accepts({ type: 'bank:result', action: 'retrieve', items: ['부적'], vanished: [''] }),
    ).toBe(false)
  })

  it('store에 vanished·goldNow가 오면 거부한다', () => {
    expect(
      accepts({ type: 'bank:result', action: 'store', items: ['장검'], vanished: ['장검'] }),
    ).toBe(false)
    expect(accepts({ type: 'bank:result', action: 'store', items: ['금화'], goldNow: [1] })).toBe(
      false,
    )
  })

  it('금화 action에 items·failed가 오면 거부한다', () => {
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: 0, failed: true })).toBe(
      false,
    )
    expect(
      accepts({ type: 'bank:result', action: 'deposit', amount: 1, bankGold: 1, items: [] }),
    ).toBe(false)
  })
})

describe('serverEventSchema (bank:list)', () => {
  it('계좌 유무와 이름 목록을 받는다', () => {
    expect(accepts({ type: 'bank:list', hasAccount: false, items: [] })).toBe(true)
    expect(accepts({ type: 'bank:list', hasAccount: true, items: [] })).toBe(true)
    expect(accepts({ type: 'bank:list', hasAccount: true, items: ['장검', '방패'] })).toBe(true)
  })

  it('누락·빈 이름·여분 필드를 거부한다', () => {
    expect(accepts({ type: 'bank:list', items: [] })).toBe(false)
    expect(accepts({ type: 'bank:list', hasAccount: true })).toBe(false)
    expect(accepts({ type: 'bank:list', hasAccount: true, items: [''] })).toBe(false)
    expect(accepts({ type: 'bank:list', hasAccount: 'yes', items: [] })).toBe(false)
    expect(accepts({ type: 'bank:list', hasAccount: true, items: [], correlationId: 'x' })).toBe(
      false,
    )
  })

  it('bankListEventSchema를 배럴로 노출한다', () => {
    expect(
      bankListEventSchema.safeParse({ type: 'bank:list', hasAccount: true, items: [] }).success,
    ).toBe(true)
  })
})

describe('serverEventSchema (bank:observed)', () => {
  const actor = { characterId: 'c1', name: '홍길동' }

  it.each(['store', 'retrieve'] as const)('%s 관찰을 받는다', (action) => {
    expect(accepts({ type: 'bank:observed', action, actor, items: ['장검'] })).toBe(true)
  })

  it('금화·목록 action, actor 형태 위반, 누락과 여분 필드를 거부한다', () => {
    for (const action of ['balance', 'deposit', 'withdraw', 'list']) {
      expect(accepts({ type: 'bank:observed', action, actor, items: ['장검'] })).toBe(false)
    }
    expect(
      accepts({ type: 'bank:observed', action: 'store', actor: { name: '홍길동' }, items: [] }),
    ).toBe(false)
    expect(
      accepts({
        type: 'bank:observed',
        action: 'store',
        actor: { ...actor, kind: 'player' },
        items: [],
      }),
    ).toBe(false)
    expect(accepts({ type: 'bank:observed', action: 'store', items: ['장검'] })).toBe(false)
    expect(accepts({ type: 'bank:observed', action: 'store', actor })).toBe(false)
    expect(
      accepts({ type: 'bank:observed', action: 'retrieve', actor, items: ['장검'], failed: true }),
    ).toBe(false)
  })

  it('bankObservedEventSchema를 배럴로 노출한다', () => {
    expect(
      bankObservedEventSchema.safeParse({
        type: 'bank:observed',
        action: 'store',
        actor,
        items: [],
      }).success,
    ).toBe(true)
  })
})

describe('serverEventSchema (bank:result 미지원 action)', () => {
  it.each(['list', 'unknown'])('action %s를 거부한다', (action) => {
    expect(accepts({ type: 'bank:result', action, bankGold: 0 })).toBe(false)
    expect(accepts({ type: 'bank:result', action, items: [] })).toBe(false)
  })

  it('bankResultEventSchema를 배럴로 노출한다', () => {
    expect(
      bankResultEventSchema.safeParse({ type: 'bank:result', action: 'balance', bankGold: 0 })
        .success,
    ).toBe(true)
  })
})
