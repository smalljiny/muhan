import { describe, expect, it, vi } from 'vitest'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { FakeClock } from '../util/clock.testutil.js'
import { createFamilySweep } from './familySweep.js'
import { membershipOf, setupFamily, type FamilySetupOptions } from './handlers/family.testutil.js'
import { settle } from './handlers/mail.testutil.js'

/** 끝나지 않는 소속 점검의 포기(family-sweep-recovery 스펙 §3.1). */

const IN_1 = { family: { id: 1 } }
const IN_2 = { family: { id: 2 } }
/** 거울은 켜졌으나 소속 행이 없어 점검이 정리할 사람. */
const LEFT_BEHIND = { _id: 'a', name: '검객', ...IN_1 }

const SKIPPED = '앞 소속 점검이 끝나지 않아 이번 차례를 건너뛰었다'
const GAVE_UP = '끝나지 않는 앞 소속 점검을 포기하고 새로 시작한다'

type ReadMethod = 'findMembershipsIn' | 'findMembership' | 'getFamily'

function setup(options: FamilySetupOptions = {}) {
  const h = setupFamily({
    self: null,
    families: [makeFamily(), makeFamily({ id: 2, name: '사악', bossName: '나리' })],
    ...options,
  })
  const real = { ...h.store }
  const clock = new FakeClock()
  const onError = vi.fn()
  const sweep = createFamilySweep(
    { store: h.store, liveRegistry: h.liveRegistry, markCharacterDirty: h.deps.markCharacterDirty },
    clock,
  )
  sweep.start(onError)
  return {
    ...h,
    onError,
    sweep,
    /** 60초가 `times`번 지난 것처럼 차례마다 끝까지 돌린다. */
    tick: async (times = 1) => {
      for (let i = 0; i < times; i += 1) {
        clock.tick()
        await settle()
      }
    },
    /** 다음 읽기 하나를 멈춘다. 여러 번 부르면 부른 순서대로 멈춘다. 값은 읽은 시점의 것이다. */
    stall: (method: ReadMethod) => {
      const original = real[method] as (...args: unknown[]) => Promise<unknown>
      let release = (): void => undefined
      let fail = (_error: Error): void => undefined
      const gate = new Promise<void>((resolve, reject) => {
        release = resolve
        fail = reject
      })
      vi.spyOn(h.store, method).mockImplementationOnce((async (...args: unknown[]) => {
        const value = await original(...args)
        await gate
        return value
      }) as never)
      return { release, fail }
    },
    /** 지금까지 알린 문구와 대상. */
    notices: () =>
      onError.mock.calls.map(([error, target]) => [(error as Error).message, target] as const),
    /** 점검이 바꿀 수 있는 모든 상태. */
    state: () => ({
      mirrors: h.liveRegistry.list().map(({ character }) => [character._id, character.family]),
      marks: [...h.marks],
      unverified: h.store.tracker.unverifiedIds(),
      rows: [...h.memberships.values()],
    }),
  }
}

describe('셋째 차례의 포기', () => {
  it('첫째와 둘째 차례는 건너뛰고 셋째 차례에 포기를 알리고 새 점검이 정리한다', async () => {
    const h = setup({ others: [LEFT_BEHIND] })
    h.stall('findMembershipsIn')
    await h.tick(3)

    expect(h.notices()).toEqual([
      [SKIPPED, undefined],
      [SKIPPED, undefined],
    ])
    expect(h.store.findMembershipsIn).toHaveBeenCalledTimes(1)
    expect(h.mirrorOf('a')).toEqual({ id: 1 })

    await h.tick()
    expect(h.notices().slice(2)).toEqual([[GAVE_UP, undefined]])
    expect(h.store.findMembershipsIn).toHaveBeenCalledTimes(2)
    expect(h.mirrorOf('a')).toBeNull()

    await h.tick()
    expect(h.onError).toHaveBeenCalledTimes(3)
  })

  it('새 점검도 멈추면 다시 셋째 차례에 포기한다', async () => {
    const h = setup({ others: [LEFT_BEHIND] })
    h.stall('findMembershipsIn')
    h.stall('findMembershipsIn')
    await h.tick(6)
    expect(h.mirrorOf('a')).toEqual({ id: 1 })

    await h.tick()
    expect(h.notices().map(([message]) => message)).toEqual([
      SKIPPED,
      SKIPPED,
      GAVE_UP,
      SKIPPED,
      SKIPPED,
      GAVE_UP,
    ])
    expect(h.mirrorOf('a')).toBeNull()
  })

  it('알리지 못해도 셋째 차례에 새 점검을 시작한다', async () => {
    const h = setup({ others: [LEFT_BEHIND] })
    h.onError.mockImplementation(() => {
      throw new Error('log boom')
    })
    h.stall('findMembershipsIn')
    await h.tick(4)

    expect(h.onError).toHaveBeenCalledTimes(3)
    expect(h.mirrorOf('a')).toBeNull()
  })

  it('포기하기 전에 끝난 느린 점검은 그대로 정리하고, 건너뛴 수를 다음 점검에 넘기지 않는다', async () => {
    const h = setup({ others: [LEFT_BEHIND] })
    const slow = h.stall('findMembershipsIn')
    await h.tick(3)
    slow.release()
    await settle()
    expect(h.mirrorOf('a')).toBeNull()

    h.patchLive('a', IN_1)
    h.stall('findMembershipsIn')
    await h.tick(3)
    expect(h.notices().map(([message]) => message)).toEqual([SKIPPED, SKIPPED, SKIPPED, SKIPPED])
    expect(h.store.findMembershipsIn).toHaveBeenCalledTimes(2)
  })
})

describe('포기한 점검의 늦은 응답', () => {
  it('번호 읽기에서 멈췄으면 거울, 표시, 행을 바꾸지 않고 다음 번호도 읽지 않는다', async () => {
    const h = setup({
      others: [LEFT_BEHIND, { _id: 'b', name: '도객', ...IN_2 }],
      memberships: [membershipOf('b', 'member', 2)],
    })
    const stuck = h.stall('findMembershipsIn')
    await h.tick(4)
    expect(h.mirrorOf('a')).toBeNull()

    // 늦은 점검이 이어지면 모두 바뀔 상태 — 해체된 2번의 행, 어긋난 거울, 접속자와 끊긴 사람의 표시.
    h.families.set(2, makeFamily({ id: 2, dissolved: true }))
    h.memberships.set('a', membershipOf('a', 'member', 2))
    h.patchLive('a', IN_1)
    h.store.tracker.markUnverified('a')
    h.store.tracker.markUnverified('gone')
    const before = h.state()
    const reads = h.calls.length
    stuck.release()
    await settle()

    expect(h.state()).toEqual(before)
    expect(h.calls).toHaveLength(reads)
  })

  it('한 사람의 정리에서 멈췄으면 그 거울과 표시를 바꾸지 않고 다음 사람도 읽지 않는다', async () => {
    const h = setup({ others: [LEFT_BEHIND, { _id: 'b', name: '도객', ...IN_1 }] })
    h.store.tracker.markUnverified('a')
    const stuck = h.stall('findMembership')
    // 새 점검도 같은 사람에서 멈춰 표시와 거울이 처음 그대로다.
    h.stall('findMembership')
    await h.tick(4)
    expect(h.store.findMembership).toHaveBeenCalledTimes(2)
    const before = h.state()
    expect(before.unverified).toEqual(['a'])
    stuck.release()
    await settle()

    expect(h.state()).toEqual(before)
    expect(h.store.findMembership).toHaveBeenCalledTimes(2)
  })

  it.each(['member', 'applicant'] as const)(
    '해체된 패거리를 읽다 멈춘 사이 같은 번호의 새 패거리에 생긴 %s 행을 지우지 않는다',
    async (status) => {
      const h = setup({
        others: [LEFT_BEHIND],
        families: [makeFamily({ dissolved: true })],
        memberships: [membershipOf('a', status)],
      })
      await h.store.listFamilies()
      const stuck = h.stall('getFamily')
      await h.tick(4)
      // 새 점검이 옛 행을 지우고 거울을 껐다.
      expect(h.memberships.has('a')).toBe(false)
      expect(h.mirrorOf('a')).toBeNull()

      h.families.set(1, makeFamily({ name: '새벽', bossName: '나리' }))
      h.memberships.set('a', membershipOf('a', status, 1, 2))
      if (status === 'member') h.patchLive('a', IN_1)
      h.store.tracker.markUnverified('a')
      const before = h.state()
      stuck.release()
      await settle()

      expect(h.state()).toEqual(before)
      expect(h.memberships.get('a')).toEqual(membershipOf('a', status, 1, 2))
    },
  )

  it.each([
    ['번호 읽기', 'findMembershipsIn', { familyId: 1 }],
    ['한 사람의 정리', 'findMembership', { characterId: 'a' }],
  ] as const)(
    '%s가 뒤늦게 실패하면 그 오류를 알리고 아무것도 바꾸지 않는다',
    async (_name, method, target) => {
      const h = setup({ others: [LEFT_BEHIND] })
      const stuck = h.stall(method)
      await h.tick(4)
      // 실패를 알린 뒤 다음 단계로 이어지면 바뀔 상태.
      h.patchLive('a', IN_1)
      h.store.tracker.markUnverified('a')
      h.store.tracker.markUnverified('gone')
      const before = h.state()
      stuck.fail(new Error('socket closed'))
      await settle()

      expect(h.notices().slice(2)).toEqual([
        [GAVE_UP, undefined],
        ['socket closed', target],
      ])
      expect(h.state()).toEqual(before)
    },
  )

  it('새 점검이 도는 동안 끝나도 다음 차례가 새 점검과 겹쳐 돌지 않는다', async () => {
    const h = setup({ others: [LEFT_BEHIND] })
    const abandoned = h.stall('findMembershipsIn')
    const fresh = h.stall('findMembershipsIn')
    await h.tick(4)
    abandoned.release()
    await settle()
    await h.tick()

    expect(h.store.findMembershipsIn).toHaveBeenCalledTimes(2)
    expect(h.notices().slice(2)).toEqual([
      [GAVE_UP, undefined],
      [SKIPPED, undefined],
    ])

    fresh.release()
    await settle()
    expect(h.mirrorOf('a')).toBeNull()
  })
})

describe('멈춤과 접속 종료', () => {
  it('포기한 뒤 stop하면 새 점검도 거울, 표시, 해체된 패거리의 행을 바꾸지 않는다', async () => {
    const h = setup({
      others: [LEFT_BEHIND],
      families: [makeFamily({ dissolved: true })],
      memberships: [membershipOf('a')],
    })
    await h.store.listFamilies()
    h.store.tracker.markUnverified('a')
    const abandoned = h.stall('findMembershipsIn')
    const fresh = h.stall('getFamily')
    await h.tick(4)
    expect(h.store.getFamily).toHaveBeenCalledTimes(1)
    const before = h.state()
    h.sweep.stop()
    abandoned.release()
    fresh.release()
    await settle()

    expect(h.state()).toEqual(before)
    expect(h.memberships.has('a')).toBe(true)
  })

  it('포기되지 않은 점검은 읽는 동안 접속이 끊긴 사람의 해체된 소속 행도 지운다', async () => {
    const h = setup({
      others: [LEFT_BEHIND],
      families: [makeFamily({ dissolved: true })],
      memberships: [membershipOf('a')],
    })
    await h.store.listFamilies()
    const slow = h.stall('getFamily')
    await h.tick()
    h.liveRegistry.remove('a')
    slow.release()
    await settle()

    expect(h.memberships.has('a')).toBe(false)
  })
})
