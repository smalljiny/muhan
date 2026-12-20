import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { RoomNode } from 'shared'
import type { BankGoldCoordinatorDeps } from '../bank/bankGoldCoordinator.js'
import { createBankLane } from '../bank/bankLane.js'
import type { FenceHandle, FenceKey } from '../save/keyFence.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleBankDeps, type BankWiringInputs } from './bankDeps.js'

/**
 * 은행 명령 의존 묶음 — 시전·아이템 deps 인스턴스를 참조 그대로 싣고(`assembleShopDeps` 선례), 금화 조정기와
 * 직렬 레인은 조립 호출마다 한 번씩 만든다(스펙 D13).
 */

// 조정기 생성 기록 — 생성자 인자(deps)와 만든 인스턴스를 남긴다.
const coordinatorRecord = vi.hoisted(() => ({
  deps: [] as unknown[],
  instances: [] as unknown[],
}))

vi.mock('../bank/bankGoldCoordinator.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../bank/bankGoldCoordinator.js')>()
  class RecordingCoordinator extends mod.BankGoldCoordinator {
    constructor(deps: BankGoldCoordinatorDeps) {
      super(deps)
      coordinatorRecord.deps.push(deps)
      coordinatorRecord.instances.push(this)
    }
  }
  return { ...mod, BankGoldCoordinator: RecordingCoordinator }
})

vi.mock('../bank/bankLane.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../bank/bankLane.js')>()
  return { ...mod, createBankLane: vi.fn(mod.createBankLane) }
})

function makeInputs(): BankWiringInputs {
  return {
    transactions: {
      deposit: vi.fn(() => Promise.resolve({ bankGold: 0 })),
      withdraw: vi.fn(() => Promise.resolve({ bankGold: 0 })),
      readBankGold: vi.fn(() => Promise.resolve(0)),
    },
    bankAccounts: {
      findByOwner: vi.fn(() => Promise.resolve(null)),
      ensureForOwner: vi.fn(() =>
        Promise.resolve({
          account: { _id: 'bank-1', owner: 'char-1', gold: 0, schemaVersion: 1 },
          created: true,
        }),
      ),
    },
    openFence: vi.fn((_keys: readonly FenceKey[]): Promise<FenceHandle> =>
      Promise.resolve({ release: vi.fn() } as unknown as FenceHandle),
    ),
    peekPending: vi.fn((): unknown => ({ marker: 'pending' })),
    markDirty: vi.fn(),
    newBankAccountId: () => 'bank-new',
    findObjectsByOwner: vi.fn(() => Promise.resolve([])),
    peekPendingObjects: vi.fn((): ReadonlyArray<unknown> => []),
  }
}

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  const wiring = createLiveWorldWiring(h.bundle)
  // 레인 오류 보고를 관찰하려고 로거만 spy로 바꾼다 — 나머지 필드는 같은 인스턴스다.
  const logger = { error: vi.fn() }
  const castDeps = { ...wiring.castDeps, logger }
  return { castDeps, itemDeps: wiring.itemDeps, logger }
}

function lastCoordinatorDeps(): BankGoldCoordinatorDeps {
  const deps = coordinatorRecord.deps.at(-1)
  if (deps === undefined) throw new Error('조정기가 만들어지지 않았다')
  return deps as BankGoldCoordinatorDeps
}

beforeEach(() => {
  coordinatorRecord.deps.length = 0
  coordinatorRecord.instances.length = 0
  vi.mocked(createBankLane).mockClear()
})

describe('assembleBankDeps — 공유 인스턴스', () => {
  it('시전 deps·아이템 deps·입력의 인스턴스를 참조 그대로 싣는다', () => {
    const { castDeps, itemDeps } = makeWiring()
    const inputs = makeInputs()

    const deps = assembleBankDeps(castDeps, itemDeps, inputs)

    expect(deps.liveRegistry).toBe(castDeps.liveRegistry)
    expect(deps.resolveRoom).toBe(castDeps.resolveRoom)
    expect(deps.sendToCharacter).toBe(castDeps.sendToCharacter)
    expect(deps.sendToRoom).toBe(castDeps.sendToRoom)
    expect(deps.resolveCharacterName).toBe(castDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(castDeps.resolveActorFlags)
    expect(deps.logger).toBe(castDeps.logger)
    // 비동기 정착의 character:stats 시각 — 시전 deps의 틱 시계 그대로(상점 선례).
    expect(deps.now).toBe(castDeps.now)
    expect(deps.markCharacterDirty).toBe(itemDeps.markCharacterDirty)
    // 물품 소유 이동·툼스톤 — 아이템 명령 묶음의 인스턴스 그대로(상점 선례).
    expect(deps.markObjectDirty).toBe(itemDeps.markObjectDirty)
    expect(deps.markObjectDeleted).toBe(itemDeps.markObjectDeleted)
    expect(deps.bankAccounts).toBe(inputs.bankAccounts)
    expect(deps.newBankAccountId).toBe(inputs.newBankAccountId)
    // 보관 집합 읽기 — 조립 입력 그대로.
    expect(deps.findObjectsByOwner).toBe(inputs.findObjectsByOwner)
    expect(deps.peekPendingObjects).toBe(inputs.peekPendingObjects)
  })

  it('정해진 필드만 싣는다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleBankDeps(castDeps, itemDeps, makeInputs())

    expect(Object.keys(deps).sort()).toEqual(
      [
        'liveRegistry',
        'resolveRoom',
        'sendToCharacter',
        'sendToRoom',
        'resolveCharacterName',
        'resolveActorFlags',
        'logger',
        'now',
        'markCharacterDirty',
        'markObjectDirty',
        'markObjectDeleted',
        'bankAccounts',
        'newBankAccountId',
        'findObjectsByOwner',
        'peekPendingObjects',
        'coordinator',
        'lane',
      ].sort(),
    )
  })
})

describe('assembleBankDeps — 조정기·레인 1회 생성', () => {
  it('호출 1회에 조정기 1개·레인 1개를 만들고 그 인스턴스를 싣는다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleBankDeps(castDeps, itemDeps, makeInputs())

    expect(coordinatorRecord.instances).toHaveLength(1)
    expect(deps.coordinator).toBe(coordinatorRecord.instances[0])
    expect(createBankLane).toHaveBeenCalledTimes(1)
    expect(deps.lane).toBe(vi.mocked(createBankLane).mock.results[0]?.value)
  })

  it('조립을 두 번 하면 묶음마다 별개 인스턴스다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const first = assembleBankDeps(castDeps, itemDeps, makeInputs())
    const second = assembleBankDeps(castDeps, itemDeps, makeInputs())

    expect(coordinatorRecord.instances).toHaveLength(2)
    expect(createBankLane).toHaveBeenCalledTimes(2)
    expect(first.coordinator).not.toBe(second.coordinator)
    expect(first.lane).not.toBe(second.lane)
  })
})

describe('assembleBankDeps — 조정기 의존 출처', () => {
  it('transactions·liveRegistry·markCharacterDirty·logger를 같은 참조로 넘긴다', () => {
    const { castDeps, itemDeps } = makeWiring()
    const inputs = makeInputs()

    assembleBankDeps(castDeps, itemDeps, inputs)
    const coordinatorDeps = lastCoordinatorDeps()

    expect(coordinatorDeps.transactions).toBe(inputs.transactions)
    expect(coordinatorDeps.liveRegistry).toBe(castDeps.liveRegistry)
    expect(coordinatorDeps.markCharacterDirty).toBe(itemDeps.markCharacterDirty)
    expect(coordinatorDeps.logger).toBe(castDeps.logger)
  })

  it('fence.openFence는 inputs.openFence에 키를 그대로 넘기고 결과를 돌려준다', async () => {
    const { castDeps, itemDeps } = makeWiring()
    const inputs = makeInputs()
    assembleBankDeps(castDeps, itemDeps, inputs)
    const keys: FenceKey[] = [
      { collection: 'characters', id: 'char-1' },
      { collection: 'bankAccounts', id: 'bank-1' },
    ]

    const opened = lastCoordinatorDeps().fence.openFence(keys)

    expect(inputs.openFence).toHaveBeenCalledExactlyOnceWith(keys)
    expect(opened).toBe(vi.mocked(inputs.openFence).mock.results[0]?.value)
    await opened
  })

  it("peekPendingCharacter는 inputs.peekPending('characters', id)를 읽는다", () => {
    const { castDeps, itemDeps } = makeWiring()
    const inputs = makeInputs()
    assembleBankDeps(castDeps, itemDeps, inputs)

    const pending = lastCoordinatorDeps().peekPendingCharacter('char-1')

    expect(inputs.peekPending).toHaveBeenCalledExactlyOnceWith('characters', 'char-1')
    expect(pending).toEqual({ marker: 'pending' })
  })

  it('rebaseCharacterSnapshotGold는 원시 markDirty·시전 logger로 만든다 — 손상 스냅샷은 error만 남긴다', () => {
    const { castDeps, itemDeps, logger } = makeWiring()
    const inputs = makeInputs()
    assembleBankDeps(castDeps, itemDeps, inputs)

    const ok = lastCoordinatorDeps().rebaseCharacterSnapshotGold('char-1', 'not-a-snapshot', 10)

    expect(ok).toBe(false)
    expect(inputs.markDirty).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledTimes(1)
  })

  it('rebaseCharacterSnapshotGold는 유효한 스냅샷을 원시 markDirty로 재마킹한다', () => {
    const { castDeps, itemDeps } = makeWiring()
    const inputs = makeInputs()
    assembleBankDeps(castDeps, itemDeps, inputs)
    const pending = { ...makeCharacter('char-1', 7) }

    const ok = lastCoordinatorDeps().rebaseCharacterSnapshotGold('char-1', pending, 42)

    expect(ok).toBe(true)
    expect(inputs.markDirty).toHaveBeenCalledExactlyOnceWith(
      'characters',
      'char-1',
      expect.objectContaining({ gold: 42 }),
    )
  })
})

describe('assembleBankDeps — 레인 오류 보고', () => {
  it('레인 작업이 던지면 시전 logger.error로 남기고 레인은 계속 돈다', async () => {
    const { castDeps, itemDeps, logger } = makeWiring()
    const deps = assembleBankDeps(castDeps, itemDeps, makeInputs())
    const boom = new Error('boom')
    const after = vi.fn()

    deps.lane.submit('char-1', () => {
      throw boom
    })
    deps.lane.submit('char-1', after)
    await vi.waitFor(() => expect(after).toHaveBeenCalledTimes(1))

    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: boom, characterId: 'char-1' }),
      expect.any(String),
    )
  })
})
