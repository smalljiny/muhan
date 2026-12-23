import { describe, expect, it, vi } from 'vitest'
import type { Character } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import { reconcileActor } from './familyActor.js'
import { membershipOf, setupFamily, type FamilySetupOptions } from './family.testutil.js'
import { SELF } from './follow.testutil.js'
import { settle } from './mail.testutil.js'

/** 소속 정리는 읽은 소속이 낡지 않았을 때만 거울을 바꾼다(family-membership-hardening 스펙 §3.2). */

const SINCE = new Date(Date.UTC(2026, 0, 1))
const ON = { family: { id: 1 } }

/** `registered`에는 준비가 끝난 뒤 본인이 라이브에 등록될 때마다 그 거울이 남는다. */
function setup(options: FamilySetupOptions = {}) {
  const h = setupFamily({ families: [makeFamily()], ...options })
  const registered: Character['family'][] = []
  const register = h.liveRegistry.register.bind(h.liveRegistry)
  vi.spyOn(h.liveRegistry, 'register').mockImplementation((live) => {
    if (live.character._id === SELF) registered.push(live.character.family)
    return register(live)
  })
  const read = h.store.findMembership
  const readRow = vi.spyOn(h.store, 'findMembership')
  const readFamily = vi.spyOn(h.store, 'getFamily')
  return { ...h, registered, read, readRow, readFamily }
}

/** 소속 행을 읽은 직후, 정리가 이어지기 전에 `work`를 끼운다. 읽은 값은 그대로 돌려준다. */
function duringReads(
  { read, readRow }: ReturnType<typeof setup>,
  ...works: (() => unknown)[]
): void {
  for (const work of works) {
    readRow.mockImplementationOnce(async (characterId) => {
      const row = await read(characterId)
      await work()
      return row
    })
  }
}

describe('reconcileActor', () => {
  it('바뀐 것이 없으면 한 번만 읽고 거울을 다시 등록하지 않는다', async () => {
    const h = setup({ self: ON, memberships: [membershipOf(SELF)] })

    const actor = await reconcileActor(h.deps, SELF)

    expect(actor?.standing).toMatchObject({ status: 'member', family: { id: 1 } })
    expect(actor?.live).toBe(h.liveRegistry.get(SELF))
    expect(h.readRow).toHaveBeenCalledTimes(1)
    expect(h.readFamily).toHaveBeenCalledTimes(1)
    expect(h.registered).toEqual([])
    expect(h.marks).toEqual([])
  })

  it('거울을 켠 뒤 확인하려고 다시 읽지 않는다', async () => {
    const h = setup({ memberships: [membershipOf(SELF)] })

    const actor = await reconcileActor(h.deps, SELF)

    expect(actor?.live.character.family).toEqual({ id: 1 })
    expect(actor?.live).toBe(h.liveRegistry.get(SELF))
    expect(h.registered).toEqual([{ id: 1 }])
    expect(h.readRow).toHaveBeenCalledTimes(1)
  })

  it('거울이 꺼진 사람의 행을 읽는 동안 추방되면 거울을 한 번도 켜지 않는다', async () => {
    const h = setup({
      memberships: [membershipOf(SELF), membershipOf('boss')],
      others: [{ _id: 'boss', name: '가람', ...ON }],
    })
    duringReads(h, async () => {
      expect(h.run({ type: 'family:expel', target: '무한도사' }, 'boss')).toEqual([])
      await settle()
      expect(h.memberships.has(SELF)).toBe(false)
    })

    const actor = await reconcileActor(h.deps, SELF)

    expect(actor?.standing).toEqual({ status: 'none' })
    expect(h.registered.filter((family) => family != null)).toEqual([])
    expect(h.mirrorOf()).toBeNull()
  })

  it('추방의 응답을 기다리는 사이 정리가 거울을 켜도 응답을 받은 추방이 바로 끈다', async () => {
    const h = setup({
      memberships: [membershipOf(SELF), membershipOf('boss')],
      others: [{ _id: 'boss', name: '가람', ...ON }],
    })
    let respond = (): void => undefined
    const response = new Promise<void>((resolve) => (respond = resolve))
    // DB에는 바로 반영되고 응답만 늦다. 판은 응답을 받은 뒤에 오른다.
    vi.spyOn(h.store, 'removeMember').mockImplementationOnce(async (characterId) => {
      h.memberships.delete(characterId)
      await response
      h.store.tracker.bumpRevision(characterId)
      return true
    })
    duringReads(h, async () => {
      expect(h.run({ type: 'family:expel', target: '무한도사' }, 'boss')).toEqual([])
      await settle()
      expect(h.memberships.has(SELF)).toBe(false)
    })

    await reconcileActor(h.deps, SELF)
    expect(h.mirrorOf()).toEqual({ id: 1 })
    respond()
    await settle()

    expect(h.mirrorOf()).toBeNull()
  })

  it('추방 쓰기의 응답이 오류여도 낡은 행으로 거울을 켜지 않는다', async () => {
    const h = setup({ memberships: [membershipOf(SELF)] })
    const { tracker } = h.store
    duringReads(h, () => {
      // DB에는 반영됐으나 응답을 받지 못한 쓰기 — 저장소 묶음이 판만 올린다.
      h.memberships.delete(SELF)
      tracker.bumpRevision(SELF)
    })

    const actor = await reconcileActor(h.deps, SELF)

    expect(actor?.standing).toEqual({ status: 'none' })
    expect(h.registered).toEqual([])
  })

  it('행이 지워졌다 되살아나는 사이 읽어도 거울이 켜진 채 남는다', async () => {
    const h = setup({ self: ON, memberships: [membershipOf(SELF)] })
    await h.store.removeMember(SELF, 1)
    duringReads(h, () => h.store.restoreMember(SELF, 1, SINCE))

    const actor = await reconcileActor(h.deps, SELF)

    expect(actor?.standing).toMatchObject({ status: 'member', since: SINCE })
    expect(h.registered).toEqual([])
    expect(h.mirrorOf()).toEqual({ id: 1 })
    expect(h.readRow).toHaveBeenCalledTimes(2)
  })

  it('다른 사람의 소속이 바뀐 것으로는 다시 읽지 않는다', async () => {
    const h = setup({ memberships: [membershipOf(SELF), membershipOf('other')] })
    duringReads(h, () => h.store.removeMember('other', 1))

    await reconcileActor(h.deps, SELF)

    expect(h.readRow).toHaveBeenCalledTimes(1)
    expect(h.mirrorOf()).toEqual({ id: 1 })
  })

  it.each(['member', 'applicant'] as const)(
    '해체된 패거리의 %s 행은 지우고 거울을 끈다',
    async (status) => {
      const h = setup({
        self: ON,
        families: [makeFamily({ dissolved: true })],
        memberships: [membershipOf(SELF, status)],
      })

      const actor = await reconcileActor(h.deps, SELF)

      expect(actor?.standing).toEqual({ status: 'none' })
      expect(h.memberships.has(SELF)).toBe(false)
      expect(h.registered.filter((family) => family != null)).toEqual([])
      expect(h.mirrorOf()).toBeNull()
      // 정리 자신이 지운 것도 판을 올리므로 한 번 더 읽는다.
      expect(h.readRow).toHaveBeenCalledTimes(2)
    },
  )

  it('판이 다섯 번 계속 바뀌면 오류로 끝나고 거울은 그대로다', async () => {
    const h = setup({ self: ON })
    const bump = () => h.store.tracker.bumpRevision(SELF)
    duringReads(h, bump, bump, bump, bump, bump)

    await expect(reconcileActor(h.deps, SELF)).rejects.toThrow()

    expect(h.readRow).toHaveBeenCalledTimes(5)
    expect(h.registered).toEqual([])
    expect(h.mirrorOf()).toEqual({ id: 1 })
  })

  it('다섯 번째 읽기에서 판이 그대로면 적용한다', async () => {
    const h = setup({ self: ON })
    const bump = () => h.store.tracker.bumpRevision(SELF)
    duringReads(h, bump, bump, bump, bump)

    const actor = await reconcileActor(h.deps, SELF)

    expect(actor?.standing).toEqual({ status: 'none' })
    expect(h.readRow).toHaveBeenCalledTimes(5)
    expect(h.mirrorOf()).toBeNull()
  })

  it('읽는 동안 나가면 적용하지 않고 undefined다', async () => {
    const h = setup({ memberships: [membershipOf(SELF)] })
    duringReads(h, () => h.liveRegistry.remove(SELF))

    await expect(reconcileActor(h.deps, SELF)).resolves.toBeUndefined()

    expect(h.registered).toEqual([])
    expect(h.readRow).toHaveBeenCalledTimes(1)
  })

  it('읽는 동안 그 배치가 끝나면 적용하지 않고 undefined다', async () => {
    const h = setup({ memberships: [membershipOf(SELF)] })
    let placed = true
    duringReads(h, () => (placed = false))

    await expect(reconcileActor(h.deps, SELF, () => placed)).resolves.toBeUndefined()

    expect(h.registered).toEqual([])
  })

  it('접속해 있지 않으면 읽지 않고 undefined다', async () => {
    const h = setup({ self: null })

    await expect(reconcileActor(h.deps, SELF)).resolves.toBeUndefined()

    expect(h.readRow).not.toHaveBeenCalled()
  })
})
