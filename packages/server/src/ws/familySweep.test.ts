import { describe, expect, it, vi } from 'vitest'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { FakeClock } from '../util/clock.testutil.js'
import { createFamilySweep } from './familySweep.js'
import {
  holdOnce,
  membershipOf,
  setupFamily,
  type FamilySetupOptions,
} from './handlers/family.testutil.js'
import { settle } from './handlers/mail.testutil.js'

/** 주기 소속 점검(family-membership-hardening 스펙 §3.4). 실제 소속 정리를 메모리 저장소로 돌린다. */

const IN_1 = { family: { id: 1 } }
const IN_2 = { family: { id: 2 } }
const FAMILIES = [makeFamily(), makeFamily({ id: 2, name: '사악', bossName: '나리' })]

function setup(options: FamilySetupOptions = {}) {
  const h = setupFamily({ self: null, families: FAMILIES, ...options })
  const clock = new FakeClock()
  const onError = vi.fn()
  const sweep = createFamilySweep(
    { store: h.store, liveRegistry: h.liveRegistry, markCharacterDirty: h.deps.markCharacterDirty },
    clock,
  )
  return {
    ...h,
    clock,
    onError,
    sweep,
    start: () => sweep.start(onError),
    /** 60초가 지난 것처럼 한 차례를 돌리고 끝까지 기다린다. */
    tick: async () => {
      clock.tick()
      await settle()
    },
    readsOf: (method: string) => h.calls.filter((call) => call.method === method),
  }
}

/** 첫 `findMembershipsIn`이 `release` 전까지 끝나지 않게 한다. 값은 부른 시점의 것이다. */
function holdSweepRead(store: ReturnType<typeof setup>['store']): () => void {
  const original = store.findMembershipsIn
  let release = (): void => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  vi.spyOn(store, 'findMembershipsIn').mockImplementationOnce(async (...args) => {
    const rows = await original(...args)
    await gate
    return rows
  })
  return release
}

describe('한 번의 점검', () => {
  it('행이 사라진 접속자의 거울만 끄고 마킹하며, 정상 패거리원은 번호마다 한 번만 읽는다', async () => {
    const h = setup({
      others: [
        { _id: 'a', name: '검객', ...IN_1 },
        { _id: 'gone', name: '떠난이', ...IN_1 },
        { _id: 'b', name: '도객', ...IN_2 },
        { _id: 'none', name: '무소속' },
      ],
      memberships: [membershipOf('a'), membershipOf('b', 'member', 2)],
    })
    const before = h.liveRegistry.get('a')
    h.start()
    await h.tick()

    expect(h.mirrorOf('gone')).toBeNull()
    expect(h.marks).toEqual([{ kind: 'dirty', id: 'gone' }])
    expect(h.liveRegistry.get('a')).toBe(before)
    expect(h.mirrorOf('b')).toEqual({ id: 2 })
    expect(h.calls).toEqual([
      { method: 'findMembershipsIn', args: [1, ['a', 'gone']] },
      { method: 'findMembershipsIn', args: [2, ['b']] },
      { method: 'findMembership', args: ['gone'] },
    ])
    expect(h.sent).toEqual([])
    expect(h.onError).not.toHaveBeenCalled()
  })

  it('신청 행만 있는데 거울이 켜진 사람을 정리하고 신청은 남긴다', async () => {
    const h = setup({
      others: [{ _id: 'a', name: '검객', ...IN_1 }],
      memberships: [membershipOf('a', 'applicant')],
    })
    h.start()
    await h.tick()

    expect(h.mirrorOf('a')).toBeNull()
    expect(h.memberships.get('a')?.status).toBe('applicant')
  })

  it('다른 패거리로 옮긴 사람의 거울은 끄지 않고 새 번호로 맞춘다', async () => {
    const h = setup({
      others: [{ _id: 'a', name: '검객', ...IN_1 }],
      memberships: [membershipOf('a', 'member', 2)],
    })
    h.start()
    await h.tick()

    expect(h.mirrorOf('a')).toEqual({ id: 2 })
  })

  it('점검이 읽은 뒤 다시 가입한 사람의 거울은 끄지 않는다', async () => {
    const h = setup({ others: [{ _id: 'a', name: '검객', ...IN_1 }] })
    const release = holdSweepRead(h.store)
    h.start()
    await h.tick()
    await h.store.restoreMember('a', 1, membershipOf('a').since)
    release()
    await settle()

    expect(h.mirrorOf('a')).toEqual({ id: 1 })
    expect(h.marks).toEqual([])
  })

  it('해체가 행을 지우기 전에 끊겼으면 남은 행을 지우고 거울을 끈다', async () => {
    const h = setup({
      others: [{ _id: 'a', name: '검객', ...IN_1 }],
      memberships: [membershipOf('a')],
      families: [makeFamily({ dissolved: true })],
    })
    // 부팅의 주기 갱신이 해체를 읽어 온 상태.
    await h.store.listFamilies()
    h.start()
    await h.tick()

    expect(h.mirrorOf('a')).toBeNull()
    expect(h.memberships.has('a')).toBe(false)
  })

  it('패거리 표가 낡아 해체로 보여도 정상 패거리원의 거울은 그대로다', async () => {
    const h = setup({
      others: [{ _id: 'a', name: '검객', ...IN_1 }],
      memberships: [membershipOf('a')],
    })
    h.store.directory.upsert(makeFamily({ dissolved: true }))
    h.start()
    await h.tick()

    expect(h.mirrorOf('a')).toEqual({ id: 1 })
    expect(h.marks).toEqual([])
  })

  it('접속자가 없으면 아무것도 읽지 않는다', async () => {
    const h = setup()
    h.start()
    await h.tick()

    expect(h.calls).toEqual([])
  })
})

describe('미확인', () => {
  it('거울이 꺼져 있어도 정리해 거울과 표시를 맞춘다', async () => {
    const h = setup({
      others: [
        { _id: 'a', name: '검객' },
        { _id: 'none', name: '무소속' },
      ],
      memberships: [membershipOf('a')],
    })
    h.store.tracker.markUnverified('a')
    h.store.tracker.markUnverified('none')
    h.start()
    await h.tick()

    expect(h.mirrorOf('a')).toEqual({ id: 1 })
    expect(h.mirrorOf('none')).toBeNull()
    expect(h.store.tracker.unverifiedIds()).toEqual([])
    expect(h.sent).toEqual([])
  })

  it('행이 없고 미확인이기도 한 사람은 한 번만 정리한다', async () => {
    const h = setup({ others: [{ _id: 'a', name: '검객', ...IN_1 }] })
    h.store.tracker.markUnverified('a')
    h.start()
    await h.tick()

    expect(h.mirrorOf('a')).toBeNull()
    expect(h.store.tracker.isUnverified('a')).toBe(false)
    expect(h.readsOf('findMembership')).toHaveLength(1)
  })

  it('접속하지 않은 사람의 표시는 읽지 않고 지운다', async () => {
    const h = setup()
    h.store.tracker.markUnverified('gone')
    h.start()
    await h.tick()

    expect(h.store.tracker.unverifiedIds()).toEqual([])
    expect(h.calls).toEqual([])
  })
})

describe('실패', () => {
  const failure = new Error('db down')

  it('한 번호를 읽지 못해도 다른 번호와 미확인인 사람은 정리한다', async () => {
    const h = setup({
      others: [
        { _id: 'a', name: '검객', ...IN_1 },
        { _id: 'late', name: '늦은이', ...IN_1 },
        { _id: 'b', name: '도객', ...IN_2 },
      ],
    })
    h.store.tracker.markUnverified('late')
    vi.spyOn(h.store, 'findMembershipsIn').mockRejectedValueOnce(failure)
    h.start()
    await h.tick()

    expect(h.onError.mock.calls).toEqual([[failure, { familyId: 1 }]])
    // 읽지 못한 번호의 사람을 행이 없다고 보지 않는다.
    expect(h.readsOf('findMembership').map(({ args }) => args)).toEqual([['b'], ['late']])
    expect(['a', 'late', 'b'].map((id) => h.mirrorOf(id))).toEqual([{ id: 1 }, null, null])

    await h.tick()
    expect(h.mirrorOf('a')).toBeNull()
  })

  it('한 사람의 정리가 실패해도, onError가 던져도 나머지를 정리하고 다음 차례에 다시 한다', async () => {
    const h = setup({
      others: [
        { _id: 'a', name: '검객', ...IN_1 },
        { _id: 'b', name: '도객', ...IN_1 },
      ],
    })
    h.onError.mockImplementation(() => {
      throw new Error('log boom')
    })
    vi.spyOn(h.store, 'findMembership').mockRejectedValueOnce(failure)
    h.start()
    await h.tick()

    expect(h.onError.mock.calls).toEqual([[failure, { characterId: 'a' }]])
    expect([h.mirrorOf('a'), h.mirrorOf('b')]).toEqual([{ id: 1 }, null])

    await h.tick()
    expect(h.mirrorOf('a')).toBeNull()
    expect(h.onError).toHaveBeenCalledTimes(1)
  })

  it('번호를 읽지 못했을 때 onError가 던져도 점검을 잇는다', async () => {
    const h = setup({
      others: [
        { _id: 'a', name: '검객', ...IN_1 },
        { _id: 'b', name: '도객', ...IN_2 },
      ],
    })
    h.onError.mockImplementation(() => {
      throw new Error('log boom')
    })
    vi.spyOn(h.store, 'findMembershipsIn').mockRejectedValueOnce(failure)
    h.start()
    await h.tick()

    expect([h.mirrorOf('a'), h.mirrorOf('b')]).toEqual([{ id: 1 }, null])
  })
})

describe('주기', () => {
  const LEFT_BEHIND = { others: [{ _id: 'a', name: '검객', ...IN_1 }] }

  it('시작할 때 바로 돌지 않고 60초 타이머 하나를 걸며 stop이 거둔다', async () => {
    const h = setup(LEFT_BEHIND)
    h.sweep.stop()
    h.start()
    h.start()
    await settle()
    expect(h.calls).toEqual([])
    expect([h.clock.lastMs, h.clock.activeCount]).toEqual([60_000, 1])

    h.sweep.stop()
    h.sweep.stop()
    expect(h.clock.activeCount).toBe(0)
    await h.tick()
    expect(h.calls).toEqual([])
  })

  it('기본 타이머는 프로세스 종료를 붙잡지 않는다', () => {
    const { store, liveRegistry, deps, onError } = setup()
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    const { markCharacterDirty } = deps
    const sweep = createFamilySweep({ store, liveRegistry, markCharacterDirty })
    sweep.start(onError)
    const [timer] = setIntervalSpy.mock.results
    expect((timer?.value as NodeJS.Timeout).hasRef()).toBe(false)

    sweep.stop()
    setIntervalSpy.mockRestore()
  })

  it('앞 점검이 끝나지 않았으면 알리고 건너뛰며 끝난 뒤에는 다시 돈다', async () => {
    const h = setup({ ...LEFT_BEHIND, memberships: [membershipOf('a')] })
    const release = holdSweepRead(h.store)
    h.start()
    await h.tick()
    h.onError.mockImplementationOnce(() => {
      throw new Error('log boom')
    })
    await h.tick()
    expect(h.store.findMembershipsIn).toHaveBeenCalledTimes(1)
    expect(h.onError).toHaveBeenCalledTimes(1)

    release()
    await settle()
    await h.tick()
    expect(h.store.findMembershipsIn).toHaveBeenCalledTimes(2)
    expect(h.onError).toHaveBeenCalledTimes(1)
  })

  it('번호를 읽는 동안 멈추면 정리를 시작하지 않고 표시도 두고 다음 번호도 읽지 않는다', async () => {
    const h = setup({ others: [...LEFT_BEHIND.others, { _id: 'b', name: '도객', ...IN_2 }] })
    h.store.tracker.markUnverified('gone')
    const release = holdSweepRead(h.store)
    h.start()
    await h.tick()
    h.sweep.stop()
    release()
    await settle()

    expect(h.store.findMembershipsIn).toHaveBeenCalledTimes(1)
    expect(h.readsOf('findMembership')).toEqual([])
    expect(h.mirrorOf('a')).toEqual({ id: 1 })
    expect(h.store.tracker.isUnverified('gone')).toBe(true)
  })

  it('한 사람을 정리하는 동안 멈추면 그 거울을 적용하지 않고 다음 사람도 읽지 않는다', async () => {
    const h = setup({ others: [...LEFT_BEHIND.others, { _id: 'b', name: '도객', ...IN_1 }] })
    const release = holdOnce(h.store, 'findMembership')
    h.start()
    await h.tick()
    h.sweep.stop()
    release()
    await settle()

    expect([h.mirrorOf('a'), h.mirrorOf('b')]).toEqual([{ id: 1 }, { id: 1 }])
    expect(h.marks).toEqual([])
    expect(h.store.findMembership).toHaveBeenCalledTimes(1)
  })

  it('멈췄다 다시 시작하면 앞 점검은 적용하지 않고 새 차례가 정리한다', async () => {
    const h = setup(LEFT_BEHIND)
    const release = holdSweepRead(h.store)
    h.start()
    await h.tick()
    h.start()
    release()
    await settle()
    expect(h.mirrorOf('a')).toEqual({ id: 1 })

    await h.tick()
    expect(h.mirrorOf('a')).toBeNull()
    expect(h.marks).toEqual([{ kind: 'dirty', id: 'a' }])
  })
})
