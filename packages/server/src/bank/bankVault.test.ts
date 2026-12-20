import { describe, it, expect, vi, type Mock } from 'vitest'
import { maxWeight, type CarrierState, type ObjectInstance, type ObjectOwner } from 'shared'
import { DM } from '../combat/constants.js'
import { carryState } from '../items/carryState.js'
import { OEVENT, ONEWEV } from '../items/flags.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { MONEY } from '../items/taxonomy.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import {
  F_ISSET,
  OCONTN,
  OHIDDN,
  OINVIS,
  ONOTAK,
  OPERM2,
  OPERMT,
  OSCENE,
  OTEMPP,
  OWTLES,
  PDINVI,
} from '../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import {
  BANK_SLOT_LIMIT,
  loadBankVault,
  overlayPendingBankHoldings,
  planRetrieveAll,
  planStoreAll,
  type LoadBankVaultDeps,
  type RetrieveAllInput,
  type StoreAllInput,
} from './bankVault.js'

/**
 * 은행 보관 집합 — 저장소 조회 위에 objects 보류 스냅샷을 겹쳐 읽고(스펙 §3.5, D11), `모두` 보관·인출의
 * 항목별 판정을 순수 함수로 둔다(오라클 bank.c `drop_all_bank`·`get_all_bank`).
 */
const BANK = 'bank-1'
const CHAR = 'char-1'

type LogFn = (context: Record<string, unknown>, message: string) => void

function makeLogger(): { error: Mock<LogFn> } {
  return { error: vi.fn<LogFn>() }
}

/** 이 계좌 소유 물건. */
function held(id: string, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: id, owner: { type: 'bank', id: BANK }, ...overrides })
}

/** 캐릭터 소유 소지품. */
function carried(
  id: string,
  name: string,
  overrides: Partial<ObjectInstance> = {},
): ObjectInstance {
  return makeObjectInstance({ _id: id, name, owner: { type: 'character', id: CHAR }, ...overrides })
}

describe('BANK_SLOT_LIMIT', () => {
  it('오라클 shotsmax와 같은 200이다', () => {
    expect(BANK_SLOT_LIMIT).toBe(200)
  })
})

describe('overlayPendingBankHoldings', () => {
  it('pending이 없으면 저장소 보관 집합을 같은 내용·순서로 돌려준다', () => {
    const stored = [held('a'), held('b')]

    expect(overlayPendingBankHoldings(stored, [], BANK, makeLogger())).toEqual(stored)
  })

  it('owner가 이 계좌인 pending 문서는 새 id면 추가한다', () => {
    const added = held('b', { name: '새것' })

    const result = overlayPendingBankHoldings([held('a')], [added], BANK, makeLogger())

    expect(result).toEqual([held('a'), added])
  })

  it('owner가 이 계좌인 pending 문서는 같은 id의 저장소 문서를 교체한다', () => {
    const latest = held('a', { shotscur: 7 })

    const result = overlayPendingBankHoldings(
      [held('a', { shotscur: 1 })],
      [latest],
      BANK,
      makeLogger(),
    )

    expect(result).toEqual([latest])
  })

  it('owner가 캐릭터인 pending 문서는 저장소에 같은 id가 있어도 제외한다(인출된 물건)', () => {
    const withdrawn = held('a', { owner: { type: 'character', id: CHAR } })

    const result = overlayPendingBankHoldings(
      [held('a'), held('b')],
      [withdrawn],
      BANK,
      makeLogger(),
    )

    expect(result.map((o) => o._id)).toEqual(['b'])
  })

  it('owner가 다른 계좌인 pending 문서는 제외하고 추가하지 않는다', () => {
    const other: ObjectOwner = { type: 'bank', id: 'bank-2' }

    const result = overlayPendingBankHoldings(
      [held('a')],
      [held('a', { owner: other }), held('z', { owner: other })],
      BANK,
      makeLogger(),
    )

    expect(result).toEqual([])
  })

  it('툼스톤 id는 제외한다', () => {
    const result = overlayPendingBankHoldings(
      [held('a'), held('b')],
      [{ _id: 'a', deleted: true }],
      BANK,
      makeLogger(),
    )

    expect(result.map((o) => o._id)).toEqual(['b'])
  })

  it('스키마에 안 맞는 스냅샷은 error 1건을 남기고 그 건만 건너뛴다', () => {
    const logger = makeLogger()

    const result = overlayPendingBankHoldings(
      [held('a')],
      [{ _id: 'a', garbage: true }, held('b')],
      BANK,
      logger,
    )

    expect(result.map((o) => o._id)).toEqual(['a', 'b'])
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error.mock.calls[0]?.[0]).toMatchObject({ bankAccountId: BANK })
  })

  it('pending 순서대로 적용한다 — 같은 id의 뒤 스냅샷이 이긴다', () => {
    const result = overlayPendingBankHoldings(
      [],
      [
        held('a'),
        { _id: 'a', deleted: true },
        held('b'),
        held('b', { owner: { type: 'character', id: CHAR } }),
      ],
      BANK,
      makeLogger(),
    )

    expect(result).toEqual([])
  })

  it('결과는 _id 바이트 오름차순으로 정렬한다(보관함 순서, D12)', () => {
    const result = overlayPendingBankHoldings(
      [held('b'), held('d')],
      [held('c'), held('a'), held('B')],
      BANK,
      makeLogger(),
    )

    expect(result.map((o) => o._id)).toEqual(['B', 'a', 'b', 'c', 'd'])
  })

  it('입력 배열과 원소를 변경하지 않는다', () => {
    const stored = [held('b'), held('a')]
    const pending: unknown[] = [held('c'), { _id: 'b', deleted: true }]
    const storedSnapshot = structuredClone(stored)
    const pendingSnapshot = structuredClone(pending)

    overlayPendingBankHoldings(stored, pending, BANK, makeLogger())

    expect(stored).toEqual(storedSnapshot)
    expect(pending).toEqual(pendingSnapshot)
  })
})

describe('loadBankVault', () => {
  function makeDeps(overrides: Partial<LoadBankVaultDeps> = {}): {
    deps: LoadBankVaultDeps
    calls: string[]
  } {
    const calls: string[] = []
    const deps: LoadBankVaultDeps = {
      bankAccounts: {
        ensureForOwner: vi.fn((owner: string, newId: string) => {
          calls.push(`ensureForOwner:${owner}:${newId}`)
          return Promise.resolve({
            account: { _id: BANK, owner, gold: 0, schemaVersion: 1 },
            created: false,
          })
        }),
      },
      newBankAccountId: () => 'new-bank',
      peekPendingObjects: () => {
        calls.push('peekPendingObjects')
        return []
      },
      findObjectsByOwner: vi.fn((owner: ObjectOwner) => {
        calls.push(`findObjectsByOwner:${owner.type}:${owner.id}`)
        return Promise.resolve([])
      }),
      logger: makeLogger(),
      ...overrides,
    }
    return { deps, calls }
  }

  it('ensureForOwner → peekPendingObjects → findObjectsByOwner({type:bank, id}) 순서로 부른다', async () => {
    const { deps, calls } = makeDeps()

    await loadBankVault(deps, CHAR)

    expect(calls).toEqual([
      `ensureForOwner:${CHAR}:new-bank`,
      'peekPendingObjects',
      `findObjectsByOwner:bank:${BANK}`,
    ])
  })

  it('pending은 저장소 조회를 시작하기 전, 같은 동기 구간에서 읽는다', async () => {
    const calls: string[] = []
    let resolveFind: (value: ObjectInstance[]) => void = () => {}
    const { deps } = makeDeps({
      peekPendingObjects: () => {
        calls.push('peek')
        // peek 직후 마이크로태스크를 하나 건다 — find가 같은 동기 구간이면 이것보다 먼저 기록된다.
        queueMicrotask(() => calls.push('microtask'))
        return []
      },
      findObjectsByOwner: () => {
        calls.push('find')
        return new Promise((resolve) => {
          resolveFind = resolve
        })
      },
    })

    const pendingLoad = loadBankVault(deps, CHAR)
    await vi.waitFor(() => expect(calls).toContain('microtask'))
    expect(calls).toEqual(['peek', 'find', 'microtask'])
    resolveFind([])
    await pendingLoad
  })

  it('계좌 id·생성 여부와 겹친 보관 집합을 돌려준다', async () => {
    const { deps } = makeDeps({
      bankAccounts: {
        ensureForOwner: (owner: string) =>
          Promise.resolve({
            account: { _id: BANK, owner, gold: 0, schemaVersion: 1 },
            created: true,
          }),
      },
      findObjectsByOwner: () => Promise.resolve([held('b'), held('a')]),
      peekPendingObjects: () => [held('c'), { _id: 'b', deleted: true }],
    })

    const vault = await loadBankVault(deps, CHAR)

    expect(vault.bankAccountId).toBe(BANK)
    expect(vault.created).toBe(true)
    expect(vault.items.map((o) => o._id)).toEqual(['a', 'c'])
  })

  it('ensureForOwner가 실패하면 pending·저장소를 읽지 않고 그 오류로 reject한다', async () => {
    const failure = new Error('db down')
    const { deps, calls } = makeDeps({
      bankAccounts: { ensureForOwner: async () => Promise.reject(failure) },
    })

    await expect(loadBankVault(deps, CHAR)).rejects.toBe(failure)
    expect(calls).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// `모두` 보관 — 오라클 `drop_all_bank`(bank.c:389-482)
// ---------------------------------------------------------------------------

function storeInput(overrides: Partial<StoreAllInput> = {}): StoreAllInput {
  return {
    inventory: [],
    vaultSize: 0,
    observerFlags: NO_FLAGS,
    observerClass: 1,
    ...overrides,
  }
}

const names = (objects: readonly ObjectInstance[]): string[] => objects.map((o) => o.name)

describe('planStoreAll', () => {
  it('미착용 소지품을 소지품 순서대로 보관한다(착용품 제외)', () => {
    const inventory = [
      carried('o1', '장검'),
      carried('o2', '갑옷', { equipped: true, slot: 1 }),
      carried('o3', '방패'),
    ]

    const plan = planStoreAll(storeInput({ inventory }))

    expect(names(plan.stored)).toEqual(['장검', '방패'])
    expect(plan.failed).toEqual([])
    expect(plan.stored[0]).toBe(inventory[0])
  })

  it('PDINVI가 아니면 OINVIS 물건을 대상에서 뺀다', () => {
    const inventory = [carried('o1', '장검', { flags: flagsHex(OINVIS) }), carried('o2', '방패')]

    expect(names(planStoreAll(storeInput({ inventory })).stored)).toEqual(['방패'])
  })

  it('PDINVI면 OINVIS 물건도 보관한다', () => {
    const inventory = [carried('o1', '장검', { flags: flagsHex(OINVIS) })]

    const plan = planStoreAll(storeInput({ inventory, observerFlags: flagsHex(PDINVI) }))

    expect(names(plan.stored)).toEqual(['장검'])
  })

  it('모든X는 이름·별칭 접두로 거른다(matchesTargetName)', () => {
    const inventory = [
      carried('o1', '장검'),
      carried('o2', '방패'),
      carried('o3', '단도', { keys: ['장난감'] }),
    ]

    expect(names(planStoreAll(storeInput({ inventory, filter: '장' })).stored)).toEqual([
      '장검',
      '단도',
    ])
  })

  it('questnum 물건은 class < DM이면 안내 없이 건너뛴다', () => {
    const inventory = [carried('o1', '퀘스트', { questnum: 3 }), carried('o2', '방패')]

    const plan = planStoreAll(storeInput({ inventory, observerClass: DM - 1 }))

    expect(names(plan.stored)).toEqual(['방패'])
    expect(plan.failed).toEqual([])
  })

  it('questnum 물건도 class >= DM이면 보관한다', () => {
    const inventory = [carried('o1', '퀘스트', { questnum: 3 })]

    expect(names(planStoreAll(storeInput({ inventory, observerClass: DM })).stored)).toEqual([
      '퀘스트',
    ])
  })

  it('OEVENT 물건은 안내 없이 건너뛴다(DM이어도)', () => {
    const inventory = [carried('o1', '이벤트', { flags: flagsHex(OEVENT) })]

    const plan = planStoreAll(storeInput({ inventory, observerClass: DM }))

    expect(plan).toEqual({ stored: [], failed: [] })
  })

  it('questnum 건너뜀이 OCONTN 실패보다 먼저다', () => {
    const inventory = [carried('o1', '퀘스트자루', { questnum: 1, flags: flagsHex(OCONTN) })]

    expect(planStoreAll(storeInput({ inventory }))).toEqual({ stored: [], failed: [] })
  })

  it('OEVENT 건너뜀이 OCONTN 실패보다 먼저다', () => {
    const inventory = [carried('o1', '이벤트자루', { flags: flagsHex(OEVENT, OCONTN) })]

    expect(planStoreAll(storeInput({ inventory }))).toEqual({ stored: [], failed: [] })
  })

  it('OCONTN 물건(인스턴스 flags)은 실패로 세고 계속 본다', () => {
    const inventory = [carried('o1', '자루', { flags: flagsHex(OCONTN) }), carried('o2', '방패')]

    const plan = planStoreAll(storeInput({ inventory }))

    expect(names(plan.failed)).toEqual(['자루'])
    expect(names(plan.stored)).toEqual(['방패'])
  })

  it('OCONTN 실패는 slot이 가득 찬 경우보다 먼저 판정된다(실패로 한 번만 센다)', () => {
    const inventory = [carried('o1', '자루', { flags: flagsHex(OCONTN) })]

    const plan = planStoreAll(storeInput({ inventory, vaultSize: BANK_SLOT_LIMIT }))

    expect(names(plan.failed)).toEqual(['자루'])
  })

  it('보관 집합이 가득 차 있으면 나머지를 모두 실패로 센다', () => {
    const inventory = [carried('o1', '장검'), carried('o2', '방패')]

    const plan = planStoreAll(storeInput({ inventory, vaultSize: BANK_SLOT_LIMIT }))

    expect(plan.stored).toEqual([])
    expect(names(plan.failed)).toEqual(['장검', '방패'])
  })

  it('앞에서 보관한 수만큼 slot이 누적되어 200에서 멈추고 뒤는 실패로 센다', () => {
    const inventory = [carried('o1', '장검'), carried('o2', '방패'), carried('o3', '단도')]

    const plan = planStoreAll(storeInput({ inventory, vaultSize: BANK_SLOT_LIMIT - 2 }))

    expect(names(plan.stored)).toEqual(['장검', '방패'])
    expect(names(plan.failed)).toEqual(['단도'])
  })

  it('건너뛴 물건은 slot을 쓰지 않는다', () => {
    const inventory = [
      carried('o1', '이벤트', { flags: flagsHex(OEVENT) }),
      carried('o2', '자루', { flags: flagsHex(OCONTN) }),
      carried('o3', '장검'),
    ]

    const plan = planStoreAll(storeInput({ inventory, vaultSize: BANK_SLOT_LIMIT - 1 }))

    expect(names(plan.stored)).toEqual(['장검'])
  })

  it('대상이 없으면 둘 다 빈 배열이다', () => {
    expect(planStoreAll(storeInput())).toEqual({ stored: [], failed: [] })
  })

  it('입력을 변경하지 않는다', () => {
    const inventory = [carried('o1', '장검'), carried('o2', '자루', { flags: flagsHex(OCONTN) })]
    const snapshot = structuredClone(inventory)

    planStoreAll(storeInput({ inventory, vaultSize: 3 }))

    expect(inventory).toEqual(snapshot)
  })
})

// ---------------------------------------------------------------------------
// `모두` 인출 — 오라클 `get_all_bank`(bank.c:484-583)
// ---------------------------------------------------------------------------

/** 빈 소지품의 실제 소지 상태 — 무게·개수 모두 여유가 있다. */
const ROOMY: CarrierState = carryState({ character: makeCharacter(), inventory: [] }, NO_FLAGS)
const MAX = maxWeight(ROOMY.context)

function retrieveInput(overrides: Partial<RetrieveAllInput> = {}): RetrieveAllInput {
  return {
    vault: [],
    observerFlags: NO_FLAGS,
    gold: 100,
    carrier: ROOMY,
    ...overrides,
  }
}

function coin(id: string, value: number, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return held(id, { name: `${value}냥`, type: MONEY, value, weight: 1, ...overrides })
}

describe('planRetrieveAll', () => {
  it('보관함 순서대로 물건을 받는다', () => {
    const vault = [held('a', { name: '장검', weight: 1 }), held('b', { name: '방패', weight: 1 })]

    const plan = planRetrieveAll(retrieveInput({ vault }))

    expect(names(plan.taken)).toEqual(['장검', '방패'])
    expect(plan).toMatchObject({ money: [], heavy: [], goldNow: [] })
  })

  it('OSCENE·ONOTAK·OHIDDN 물건은 대상에서 뺀다', () => {
    const vault = [
      held('a', { name: '장면', flags: flagsHex(OSCENE) }),
      held('b', { name: '못집음', flags: flagsHex(ONOTAK) }),
      held('c', { name: '숨김', flags: flagsHex(OHIDDN) }),
      held('d', { name: '장검', weight: 1 }),
    ]

    expect(names(planRetrieveAll(retrieveInput({ vault })).taken)).toEqual(['장검'])
  })

  it('PDINVI가 아니면 OINVIS를 빼고, PDINVI면 넣는다', () => {
    const vault = [held('a', { name: '투명검', weight: 1, flags: flagsHex(OINVIS) })]

    expect(planRetrieveAll(retrieveInput({ vault })).taken).toEqual([])
    expect(
      names(planRetrieveAll(retrieveInput({ vault, observerFlags: flagsHex(PDINVI) })).taken),
    ).toEqual(['투명검'])
  })

  it('모든X는 이름·별칭 접두로 거른다', () => {
    const vault = [
      held('a', { name: '장검', weight: 1 }),
      held('b', { name: '방패', weight: 1 }),
      held('c', { name: '단도', weight: 1, keys: ['장난감'] }),
    ]

    expect(names(planRetrieveAll(retrieveInput({ vault, filter: '장' })).taken)).toEqual([
      '장검',
      '단도',
    ])
  })

  it('무게가 넘치는 물건은 heavy로 세고 계속 본다', () => {
    const carrier = { ...ROOMY, weightCarried: MAX - 5 }
    const vault = [held('a', { name: '바위', weight: 10 }), held('b', { name: '깃털', weight: 1 })]

    const plan = planRetrieveAll(retrieveInput({ vault, carrier }))

    expect(names(plan.heavy)).toEqual(['바위'])
    expect(names(plan.taken)).toEqual(['깃털'])
  })

  it('개수가 150을 넘으면 heavy로 센다', () => {
    const carrier = { ...ROOMY, invCount: 151 }
    const vault = [held('a', { name: '장검', weight: 0 })]

    const plan = planRetrieveAll(retrieveInput({ vault, carrier }))

    expect(names(plan.heavy)).toEqual(['장검'])
    expect(plan.taken).toEqual([])
  })

  it('앞 성공이 늘린 무게로 다음 물건을 다시 본다', () => {
    const carrier = { ...ROOMY, weightCarried: MAX - 10 }
    const vault = [
      held('a', { name: '장검', weight: 6 }),
      held('b', { name: '방패', weight: 6 }),
      held('c', { name: '반지', weight: 4 }),
    ]

    const plan = planRetrieveAll(retrieveInput({ vault, carrier }))

    expect(names(plan.taken)).toEqual(['장검', '반지'])
    expect(names(plan.heavy)).toEqual(['방패'])
  })

  it('앞 성공이 늘린 개수로 다음 물건을 다시 본다(150 경계)', () => {
    const carrier = { ...ROOMY, invCount: 150 }
    const vault = [held('a', { name: '장검', weight: 0 }), held('b', { name: '방패', weight: 0 })]

    const plan = planRetrieveAll(retrieveInput({ vault, carrier }))

    expect(names(plan.taken)).toEqual(['장검'])
    expect(names(plan.heavy)).toEqual(['방패'])
  })

  it('OWTLES 물건은 받은 뒤 무게를 늘리지 않는다', () => {
    const carrier = { ...ROOMY, weightCarried: MAX - 10 }
    const vault = [
      held('a', { name: '가벼운자루', weight: 8, flags: flagsHex(OWTLES) }),
      held('b', { name: '장검', weight: 8 }),
    ]

    expect(names(planRetrieveAll(retrieveInput({ vault, carrier })).taken)).toEqual([
      '가벼운자루',
      '장검',
    ])
  })

  it('OCONTN 물건도 받은 뒤 개수를 1만 늘린다(오라클 cnt++ — 내용물은 더하지 않는다)', () => {
    const carrier = { ...ROOMY, invCount: 149 }
    const vault = [
      held('a', { name: '자루', weight: 0, flags: flagsHex(OCONTN), shotscur: 10 }),
      held('b', { name: '장검', weight: 0 }),
      held('c', { name: '방패', weight: 0 }),
    ]

    const plan = planRetrieveAll(retrieveInput({ vault, carrier }))

    expect(names(plan.taken)).toEqual(['자루', '장검'])
    expect(names(plan.heavy)).toEqual(['방패'])
  })

  it('heavy 판정이 OEVENT 건너뜀보다 먼저다', () => {
    const carrier = { ...ROOMY, invCount: 151 }
    const vault = [held('a', { name: '이벤트', flags: flagsHex(OEVENT) })]

    expect(names(planRetrieveAll(retrieveInput({ vault, carrier })).heavy)).toEqual(['이벤트'])
  })

  it('heavy 판정이 MONEY 가산보다 먼저다', () => {
    const carrier = { ...ROOMY, invCount: 151 }
    const vault = [coin('a', 50)]

    const plan = planRetrieveAll(retrieveInput({ vault, carrier }))

    expect(plan.money).toEqual([])
    expect(names(plan.heavy)).toEqual(['50냥'])
    expect(plan.goldNow).toEqual([])
  })

  it('OTEMPP 물건은 OPERM2·OTEMPP를 해제하고, OPERMT는 OPERM2로 승격한다(takeAllTransition)', () => {
    const vault = [
      held('a', { name: '임시', weight: 1, flags: flagsHex(OTEMPP, OPERM2) }),
      held('b', { name: '영구', weight: 1, flags: flagsHex(OPERMT) }),
    ]

    const [temp, perm] = planRetrieveAll(retrieveInput({ vault })).taken

    expect(F_ISSET(temp!.flags, OTEMPP)).toBe(false)
    expect(F_ISSET(temp!.flags, OPERM2)).toBe(false)
    expect(F_ISSET(perm!.flags, OPERMT)).toBe(false)
    expect(F_ISSET(perm!.flags, OPERM2)).toBe(true)
  })

  it('OEVENT이고 ONEWEV가 아니면 건너뛴다(받지 않고 heavy도 아니다)', () => {
    const vault = [held('a', { name: '이벤트', weight: 1, flags: flagsHex(OEVENT) })]

    expect(planRetrieveAll(retrieveInput({ vault }))).toEqual({
      taken: [],
      money: [],
      heavy: [],
      goldNow: [],
      found: 1,
    })
  })

  it('OEVENT라도 ONEWEV면 받는다', () => {
    const vault = [held('a', { name: '귀속', weight: 1, flags: flagsHex(OEVENT, ONEWEV) })]

    expect(names(planRetrieveAll(retrieveInput({ vault })).taken)).toEqual(['귀속'])
  })

  it('MONEY 물건은 소지금에 더하고 money(툼스톤 대상)로 모은다 — goldNow는 항목마다 더한 뒤 소지금', () => {
    const vault = [coin('a', 30), held('b', { name: '장검', weight: 1 }), coin('c', 20)]

    const plan = planRetrieveAll(retrieveInput({ vault, gold: 100 }))

    expect(names(plan.money)).toEqual(['30냥', '20냥'])
    expect(plan.goldNow).toEqual([130, 150])
    expect(names(plan.taken)).toEqual(['장검'])
  })

  it('MONEY 가산이 안전한 정수 밖이면 건너뛴다', () => {
    const vault = [coin('a', 10), coin('b', 1)]

    const plan = planRetrieveAll(retrieveInput({ vault, gold: Number.MAX_SAFE_INTEGER - 10 }))

    expect(names(plan.money)).toEqual(['10냥'])
    expect(plan.goldNow).toEqual([Number.MAX_SAFE_INTEGER])
  })

  it('MONEY 물건은 무게를 늘리지 않는다(소지품에 들어가지 않는다)', () => {
    const carrier = { ...ROOMY, weightCarried: MAX - 5 }
    const vault = [coin('a', 10, { weight: 5 }), held('b', { name: '장검', weight: 5 })]

    const plan = planRetrieveAll(retrieveInput({ vault, carrier }))

    expect(names(plan.money)).toEqual(['10냥'])
    expect(names(plan.taken)).toEqual(['장검'])
  })

  it('MONEY 성공도 개수를 1 늘린다(오라클 cnt++, bank.c:542) — 뒤 물건의 150 판정이 달라진다', () => {
    const carrier = { ...ROOMY, invCount: 150 }
    const vault = [coin('a', 10), held('b', { name: '장검', weight: 0 })]

    const plan = planRetrieveAll(retrieveInput({ vault, carrier }))

    expect(names(plan.money)).toEqual(['10냥'])
    expect(plan.taken).toEqual([])
    expect(names(plan.heavy)).toEqual(['장검'])
  })

  it('가산이 안전한 정수 밖이라 건너뛴 MONEY는 개수를 늘리지 않는다', () => {
    const carrier = { ...ROOMY, invCount: 150 }
    const vault = [coin('a', 10), held('b', { name: '장검', weight: 0 })]

    const plan = planRetrieveAll(retrieveInput({ vault, carrier, gold: Number.MAX_SAFE_INTEGER }))

    expect(plan.money).toEqual([])
    expect(names(plan.taken)).toEqual(['장검'])
  })

  it('대상이 없으면 모두 빈 배열이고 found는 0이다', () => {
    expect(planRetrieveAll(retrieveInput())).toEqual({
      taken: [],
      money: [],
      heavy: [],
      goldNow: [],
      found: 0,
    })
  })

  it('found는 대상 수다 — heavy·건너뛴 물건을 포함하고 제외 물건·이름 불일치는 세지 않는다(bank.c:509-519)', () => {
    const carrier = { ...ROOMY, weightCarried: MAX - 5 }
    const vault = [
      held('a', { name: '장검', weight: 1 }),
      held('b', { name: '장바위', weight: 10 }),
      held('c', { name: '장부적', weight: 1, flags: flagsHex(OEVENT) }),
      held('d', { name: '장면', flags: flagsHex(OSCENE) }),
      held('e', { name: '방패', weight: 1 }),
    ]

    expect(planRetrieveAll(retrieveInput({ vault, carrier, filter: '장' })).found).toBe(3)
    expect(planRetrieveAll(retrieveInput({ vault, carrier })).found).toBe(4)
  })

  it('입력을 변경하지 않는다', () => {
    const vault = [held('a', { name: '임시', weight: 1, flags: flagsHex(OTEMPP) }), coin('b', 5)]
    const snapshot = structuredClone(vault)
    const carrier = { ...ROOMY }

    planRetrieveAll(retrieveInput({ vault, carrier }))

    expect(vault).toEqual(snapshot)
    expect(carrier).toEqual(ROOMY)
  })
})
