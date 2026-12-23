import { describe, expect, it, vi } from 'vitest'
import {
  createFamilyStore,
  type FamilyStore,
  type FamilyStoreCharacters,
  type FamilyStoreFamilies,
} from './familyStore.js'
import { createFakeFamilyStore, makeFamily } from './fakeFamilyStore.testutil.js'

/** 소속 쓰기가 끝날 때마다 그 캐릭터의 소속 판을 올린다(family-membership-hardening 스펙 §3.1). */

const NOW = new Date(Date.UTC(2026, 11, 23))
const WHO = 'c-1'
const OTHER = 'c-2'

const WRITES = [
  ['insertApplicant', (s: FamilyStore) => s.insertApplicant(WHO, 1, NOW)],
  ['cancelApplication', (s: FamilyStore) => s.cancelApplication(WHO, 1)],
  ['promoteApplicant', (s: FamilyStore) => s.promoteApplicant(WHO, 1, NOW)],
  ['demoteMember', (s: FamilyStore) => s.demoteMember(WHO, 1, NOW)],
  ['removeMember', (s: FamilyStore) => s.removeMember(WHO, 1)],
  ['restoreMember', (s: FamilyStore) => s.restoreMember(WHO, 1, NOW)],
] as const

const READS_AND_NEWS = [
  ['listFamilies', (s: FamilyStore) => s.listFamilies()],
  ['getFamily', (s: FamilyStore) => s.getFamily(1)],
  ['findFamilyByName', (s: FamilyStore) => s.findFamilyByName('낭인')],
  ['findMembership', (s: FamilyStore) => s.findMembership(WHO)],
  ['listMembershipsOf', (s: FamilyStore) => s.listMembershipsOf(1)],
  ['findMembershipsIn', (s: FamilyStore) => s.findMembershipsIn(1, [WHO])],
  ['countMemberships', (s: FamilyStore) => s.countMemberships(1)],
  ['readNews', (s: FamilyStore) => s.readNews(1)],
  ['appendNews', (s: FamilyStore) => s.appendNews(1, ['소식'], NOW)],
  ['clearNews', (s: FamilyStore) => s.clearNews(1)],
  ['findActiveCharacter', (s: FamilyStore) => s.findActiveCharacter('무한도사')],
  ['listRoster', (s: FamilyStore) => s.listRoster(1)],
  ['findMembersByName', (s: FamilyStore) => s.findMembersByName(1, '무한도사')],
] as const

const noCharacters: FamilyStoreCharacters = {
  findActiveByName: () => Promise.resolve(null),
  findActiveRosterEntries: () => Promise.resolve([]),
}

/** 쓰기 하나만 바꾼 저장소 — 나머지 메서드는 부르지 않는다. */
const storeWith = (families: Partial<FamilyStoreFamilies>): FamilyStore =>
  createFamilyStore(families as FamilyStoreFamilies, noCharacters)

describe.each(WRITES)('%s', (method, write) => {
  it.each([true, false])('%s로 끝나면 이어지기 전에 그 캐릭터의 판만 올린다', async (written) => {
    const inner = vi.fn(() => Promise.resolve(written))
    const store = storeWith({ [method]: inner })
    const before = store.tracker.revisionOf(WHO)
    const other = store.tracker.revisionOf(OTHER)

    const seen = await write(store).then((result) => ({
      result,
      revision: store.tracker.revisionOf(WHO),
    }))

    expect(seen.result).toBe(written)
    expect(seen.revision).toBeGreaterThan(before)
    expect(store.tracker.revisionOf(OTHER)).toBe(other)
    expect(inner).toHaveBeenCalledTimes(1)
  })

  it('reject돼도 이어지기 전에 판을 올리고 같은 오류를 낸다', async () => {
    const err = new Error('응답을 받지 못했다')
    const store = storeWith({ [method]: () => Promise.reject(err) })
    const before = store.tracker.revisionOf(WHO)

    let seen = before
    const writing = write(store).catch((caught: unknown) => {
      seen = store.tracker.revisionOf(WHO)
      return caught
    })

    expect(await writing).toBe(err)
    expect(seen).toBeGreaterThan(before)
  })

  it('동기로 던져도 reject로 바꾸고 판을 올린다', async () => {
    const err = new Error('boom')
    const store = storeWith({
      [method]: () => {
        throw err
      },
    })
    const before = store.tracker.revisionOf(WHO)

    await expect(write(store)).rejects.toBe(err)

    expect(store.tracker.revisionOf(WHO)).toBeGreaterThan(before)
  })

  it('쓰기가 끝나기 전에는 올리지 않는다', async () => {
    let finish = (_written: boolean): void => undefined
    const pending = new Promise<boolean>((resolve) => (finish = resolve))
    const store = storeWith({ [method]: () => pending })
    const before = store.tracker.revisionOf(WHO)

    const writing = write(store)
    expect(store.tracker.revisionOf(WHO)).toBe(before)
    finish(true)
    await writing

    expect(store.tracker.revisionOf(WHO)).toBeGreaterThan(before)
  })

  it('가짜 저장소도 같은 추적기의 판을 올린다', async () => {
    const { store, calls } = createFakeFamilyStore({ families: [makeFamily()] })
    const before = store.tracker.revisionOf(WHO)

    await write(store)

    expect(store.tracker.revisionOf(WHO)).toBeGreaterThan(before)
    expect(calls.map((call) => call.method)).toEqual([method])
  })
})

it.each(READS_AND_NEWS)('%s는 판을 올리지 않는다', async (_method, call) => {
  const { store } = createFakeFamilyStore({
    families: [makeFamily()],
    memberships: [{ characterId: WHO, familyId: 1, status: 'member', since: NOW }],
  })
  const before = store.tracker.revisionOf(WHO)

  await call(store)

  expect(store.tracker.revisionOf(WHO)).toBe(before)
})
