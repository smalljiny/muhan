import { describe, expect, it, vi } from 'vitest'
import type { FamilyMembership, FamilyMembershipStatus } from '../repo/familyRepository.js'
import {
  createFamilyStore,
  type FamilyStoreCharacters,
  type FamilyStoreFamilies,
} from './familyStore.js'

/** 명부와 추방의 이름 찾기는 인원과 무관하게 DB를 두 번만 읽는다(family-sweep-recovery 스펙 §3.2). */

const row = (
  characterId: string,
  seconds: number,
  status: FamilyMembershipStatus = 'member',
): FamilyMembership => ({
  characterId,
  familyId: 1,
  status,
  since: new Date(Date.UTC(2026, 11, 23, 0, 0, seconds)),
})

const ENTRIES = [
  { _id: 'c-1', name: 'Abc', class: 8 },
  { _id: 'c-2', name: '나래', class: 3 },
  { _id: 'c-3', name: 'abc', class: 1 },
  { _id: 'c-4', name: 'ABC', class: 5 },
]

/** 가입 순서는 c-3, c-1, c-4, c-2이고 캐릭터 저장소는 그와 다른 순서로 돌려준다. */
const MEMBERS = [row('c-3', 0), row('c-1', 10), row('c-4', 20), row('c-2', 30)]

function open(rows: readonly FamilyMembership[]) {
  const listMembershipsOf = vi.fn(() => Promise.resolve(rows))
  const findActiveRosterEntries = vi.fn((ids: readonly string[]) =>
    Promise.resolve(ENTRIES.filter(({ _id }) => ids.includes(_id))),
  )
  // 부르지 않는 메서드는 두지 않는다 — 다른 읽기를 쓰면 바로 실패한다.
  const store = createFamilyStore(
    { listMembershipsOf } as Partial<FamilyStoreFamilies> as FamilyStoreFamilies,
    { findActiveRosterEntries } as Partial<FamilyStoreCharacters> as FamilyStoreCharacters,
  )
  return { store, listMembershipsOf, findActiveRosterEntries }
}

describe('명부 일괄 읽기', () => {
  it('listRoster는 두 번만 읽고 가입 순서로 싣는다', async () => {
    const { store, listMembershipsOf, findActiveRosterEntries } = open(MEMBERS)

    expect(await store.listRoster(1)).toStrictEqual([
      { name: 'abc', class: 1 },
      { name: 'Abc', class: 8 },
      { name: 'ABC', class: 5 },
      { name: '나래', class: 3 },
    ])
    expect(listMembershipsOf).toHaveBeenCalledExactlyOnceWith(1)
    expect(findActiveRosterEntries).toHaveBeenCalledTimes(1)
  })

  it('findMembersByName은 두 번만 읽고 같은 이름을 가입 순서로 모두 싣는다', async () => {
    const { store, listMembershipsOf, findActiveRosterEntries } = open(MEMBERS)

    expect(await store.findMembersByName(1, 'aBC')).toStrictEqual([
      { _id: 'c-3', name: 'abc' },
      { _id: 'c-1', name: 'Abc' },
      { _id: 'c-4', name: 'ABC' },
    ])
    expect(listMembershipsOf).toHaveBeenCalledExactlyOnceWith(1)
    expect(findActiveRosterEntries).toHaveBeenCalledTimes(1)
  })

  it('신청자의 id는 넘기지 않고 싣지도 않는다', async () => {
    const { store, findActiveRosterEntries } = open([
      row('c-2', 0),
      row('c-1', 10, 'applicant'),
      row('c-3', 20),
    ])

    expect(await store.listRoster(1)).toStrictEqual([
      { name: '나래', class: 3 },
      { name: 'abc', class: 1 },
    ])
    expect(await store.findMembersByName(1, 'abc')).toStrictEqual([{ _id: 'c-3', name: 'abc' }])
    expect(findActiveRosterEntries.mock.calls).toEqual([[['c-2', 'c-3']], [['c-2', 'c-3']]])
  })

  it('저장소가 돌려주지 않은 캐릭터는 뺀다', async () => {
    const { store } = open([row('c-2', 0), row('c-gone', 10), row('c-1', 20)])

    expect(await store.listRoster(1)).toStrictEqual([
      { name: '나래', class: 3 },
      { name: 'Abc', class: 8 },
    ])
  })

  it.each([
    ['소속 행이 없으면', []],
    ['신청자만 있으면', [row('c-1', 0, 'applicant')]],
  ])('%s 빈 명부다', async (_label, rows) => {
    const { store } = open(rows)

    expect(await store.listRoster(1)).toStrictEqual([])
    expect(await store.findMembersByName(1, 'abc')).toStrictEqual([])
  })

  it('캐릭터 읽기의 오류를 그대로 낸다', async () => {
    const { store, findActiveRosterEntries } = open(MEMBERS)
    const err = new Error('boom')
    findActiveRosterEntries.mockRejectedValue(err)

    await expect(store.listRoster(1)).rejects.toBe(err)
    await expect(store.findMembersByName(1, 'abc')).rejects.toBe(err)
  })
})
