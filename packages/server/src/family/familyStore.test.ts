import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { CharacterRepository } from '../repo/characterRepository.js'
import {
  FamilyRepository,
  type FamilyMembership,
  type FamilyMembershipStatus,
} from '../repo/familyRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createFamilyStore, type FamilyStore } from './familyStore.js'
import {
  createFakeFamilyStore,
  makeFamily,
  type FakeFamilyStoreOptions,
} from './fakeFamilyStore.testutil.js'

const NOW = new Date(Date.UTC(2026, 11, 22))
const at = (seconds: number): Date => new Date(NOW.getTime() + seconds * 1000)

type Seed = Omit<FakeFamilyStoreOptions, 'beforeWrite'>

const row = (
  characterId: string,
  status: FamilyMembershipStatus = 'member',
  since = NOW,
  familyId = 1,
): FamilyMembership => ({ characterId, familyId, status, since })

describe('FamilyStore 계약', () => {
  let harness: MongoTestDb
  let families: FamilyRepository
  let characters: CharacterRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_family_store_test')
    const objects = new ObjectRepository(harness.db, makeTemplateIndex([]), { warn: vi.fn() })
    families = new FamilyRepository(harness.db)
    characters = new CharacterRepository(harness.db, objects)
    await Promise.all([families.init(), characters.init()])
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await Promise.all(
      ['families', 'familyMembers', 'characters'].map((name) =>
        harness.db.collection(name).deleteMany({}),
      ),
    )
  })

  const real = async (seed: Seed): Promise<FamilyStore> => {
    for (const family of seed.families ?? []) await families.putFamily(family)
    // 이 변경 전에 만든 캐릭터 — 대소문자만 다른 이름은 이제 insert로 함께 만들 수 없다.
    for (const character of seed.characters ?? []) {
      await harness.db.collection<{ _id: string }>('characters').insertOne(character)
    }
    const rows = (seed.memberships ?? []).map(({ characterId, ...rest }) => ({
      _id: characterId,
      ...rest,
    }))
    if (rows.length > 0) {
      await harness.db.collection<{ _id: string }>('familyMembers').insertMany(rows)
    }
    return createFamilyStore(families, characters)
  }
  const fake = (seed: Seed): Promise<FamilyStore> =>
    Promise.resolve(createFakeFamilyStore(seed).store)

  describe.each([
    { name: '실 저장소', open: real },
    { name: '가짜 저장소', open: fake },
  ])('$name', ({ open }) => {
    it('listRoster는 패거리원만 가입 순서로 현재 이름·직업을 싣고 삭제·없는 캐릭터를 뺀다', async () => {
      const store = await open({
        characters: [
          makeCharacter({ _id: 'c-late', name: '나래', class: 3 }),
          makeCharacter({ _id: 'c-early', name: '가람', class: 8 }),
          makeCharacter({ _id: 'c-dead', name: '다솜', status: 'deleted' }),
          makeCharacter({ _id: 'c-applicant', name: '라온' }),
          makeCharacter({ _id: 'c-other', name: '마루' }),
        ],
        memberships: [
          row('c-late', 'member', at(20)),
          row('c-gone', 'member', at(15)),
          row('c-dead', 'member', at(10)),
          row('c-applicant', 'applicant', at(5)),
          row('c-early', 'member', at(0)),
          row('c-other', 'member', at(0), 2),
        ],
      })

      expect(await store.listRoster(1)).toEqual([
        { name: '가람', class: 8 },
        { name: '나래', class: 3 },
      ])
      expect(await store.listRoster(3)).toEqual([])
    })

    it('findMembersByName은 대소문자만 다른 패거리원을 모두 싣고 신청자·삭제·다른 패거리를 뺀다', async () => {
      const store = await open({
        characters: [
          makeCharacter({ _id: 'c-abc', name: 'abc' }),
          makeCharacter({ _id: 'c-Abc', name: 'Abc' }),
          makeCharacter({ _id: 'c-ABC', name: 'ABC', status: 'deleted' }),
          makeCharacter({ _id: 'c-aBc', name: 'aBc' }),
          makeCharacter({ _id: 'c-abC', name: 'abC' }),
          makeCharacter({ _id: 'c-abcd', name: 'abcd' }),
        ],
        memberships: [
          row('c-abc', 'member', at(20)),
          row('c-Abc', 'member', at(10)),
          row('c-ABC'),
          row('c-aBc', 'applicant'),
          row('c-abC', 'member', at(0), 2),
          row('c-abcd'),
        ],
      })

      const twins = [
        { _id: 'c-Abc', name: 'Abc' },
        { _id: 'c-abc', name: 'abc' },
      ]
      expect(await store.findMembersByName(1, 'abc')).toEqual(twins)
      expect(await store.findMembersByName(1, 'ABC')).toEqual(twins)
      expect(await store.findMembersByName(2, 'abc')).toEqual([{ _id: 'c-abC', name: 'abC' }])
      expect(await store.findMembersByName(1, 'nobody')).toEqual([])
    })

    it('listFamilies는 번호 순서로 읽고 디렉터리를 그 결과로 바꾼다', async () => {
      const first = makeFamily({ id: 1, name: '낭인' })
      const second = makeFamily({ id: 2, name: '무영문', dissolved: true })
      const store = await open({ families: [second, first] })
      store.directory.upsert(makeFamily({ id: 9, name: '옛이름' }))

      expect(await store.listFamilies()).toEqual([first, second])
      expect(store.directory.list()).toEqual([first, second])
    })

    it('getFamily·findFamilyByName은 읽은 문서만 디렉터리에 넣고, 없으면 그대로 둔다', async () => {
      const first = makeFamily({ id: 1, name: '낭인' })
      const second = makeFamily({ id: 2, name: 'Ronin' })
      const store = await open({ families: [first, second] })

      expect(await store.getFamily(1)).toEqual(first)
      expect(store.directory.list()).toEqual([first])
      expect(await store.findFamilyByName('Ronin')).toEqual(second)
      expect(store.directory.list()).toEqual([first, second])

      expect(await store.getFamily(3)).toBeNull()
      expect(await store.findFamilyByName('ronin')).toBeNull()
      expect(store.directory.list()).toEqual([first, second])
    })

    it('디렉터리 start는 저장소에서 표를 읽는다', async () => {
      const store = await open({ families: [makeFamily()] })
      const onError = vi.fn()
      store.directory.start(onError)
      try {
        await vi.waitFor(() => expect(store.directory.get(1)).toEqual(makeFamily()))
      } finally {
        store.directory.stop()
      }
      expect(onError).not.toHaveBeenCalled()
    })

    it('findActiveCharacter는 findActiveByName 규칙으로 삭제되지 않은 캐릭터를 찾는다', async () => {
      const store = await open({
        characters: [
          makeCharacter({ _id: 'c-Kim', name: 'Kim' }),
          makeCharacter({ _id: 'c-LEE', name: 'LEE' }),
          makeCharacter({ _id: 'c-dead', name: '다솜', status: 'deleted' }),
        ],
      })

      expect(await store.findActiveCharacter('kIM')).toEqual({ _id: 'c-Kim', name: 'Kim' })
      expect(await store.findActiveCharacter('LEE')).toEqual({ _id: 'c-LEE', name: 'LEE' })
      expect(await store.findActiveCharacter('lee')).toBeNull()
      expect(await store.findActiveCharacter('다솜')).toBeNull()
    })

    it('소속 행 읽기는 그 패거리의 행만 돌려준다', async () => {
      const rows = [row('c-b', 'applicant'), row('c-a'), row('c-first', 'member', at(-1))]
      const store = await open({ memberships: [...rows, row('c-other', 'member', NOW, 2)] })

      expect(await store.findMembership('c-b')).toEqual(rows[0])
      expect(await store.findMembership('c-none')).toBeNull()
      expect(await store.listMembershipsOf(1)).toEqual([rows[2], rows[1], rows[0]])
      expect(await store.findMembershipsIn(1, ['c-a', 'c-other', 'c-none'])).toEqual([rows[1]])
      expect(await store.countMemberships(1)).toEqual({ members: 2, applicants: 1 })
    })

    // 조건부 쓰기 여섯 × 기존 행 네 가지. `after`가 없으면 행을 바꾸지 않는다.
    type Write = (store: FamilyStore) => Promise<boolean>
    const LATER = at(60)
    const states = {
      none: undefined,
      member: row('c-a'),
      applicant: row('c-a', 'applicant'),
      otherMember: row('c-a', 'member', NOW, 2),
      otherApplicant: row('c-a', 'applicant', NOW, 2),
    }
    it.each<{
      name: string
      write: Write
      succeedsOn: keyof typeof states
      after: FamilyMembership | null
    }>([
      {
        name: 'insertApplicant',
        write: (store) => store.insertApplicant('c-a', 1, LATER),
        succeedsOn: 'none',
        after: row('c-a', 'applicant', LATER),
      },
      {
        name: 'cancelApplication',
        write: (store) => store.cancelApplication('c-a', 1),
        succeedsOn: 'applicant',
        after: null,
      },
      {
        name: 'promoteApplicant',
        write: (store) => store.promoteApplicant('c-a', 1, LATER),
        succeedsOn: 'applicant',
        after: row('c-a', 'member', LATER),
      },
      {
        name: 'demoteMember',
        write: (store) => store.demoteMember('c-a', 1, LATER),
        succeedsOn: 'member',
        after: row('c-a', 'applicant', LATER),
      },
      {
        name: 'removeMember',
        write: (store) => store.removeMember('c-a', 1),
        succeedsOn: 'member',
        after: null,
      },
      {
        name: 'restoreMember',
        write: (store) => store.restoreMember('c-a', 1, LATER),
        succeedsOn: 'none',
        after: row('c-a', 'member', LATER),
      },
    ])('$name은 $succeedsOn 상태에서만 행을 바꾼다', async ({ write, succeedsOn, after }) => {
      for (const [state, before] of Object.entries(states)) {
        await harness.db.collection('familyMembers').deleteMany({})
        const store = await open({ memberships: before === undefined ? [] : [before] })
        const succeeds = state === succeedsOn

        expect(await write(store), state).toBe(succeeds)
        expect(await store.findMembership('c-a'), state).toEqual(
          succeeds ? after : (before ?? null),
        )
      }
    })
  })
})

describe('createFakeFamilyStore', () => {
  it('beforeWrite는 쓰기만 붙잡고, 기다리는 동안 행은 그대로다', async () => {
    let release = (): void => undefined
    const beforeWrite = vi.fn(() => new Promise<void>((resolve) => (release = resolve)))
    const { store, memberships } = createFakeFamilyStore({
      memberships: [row('c-a', 'applicant')],
      beforeWrite,
    })
    await store.findMembership('c-a')
    expect(beforeWrite).not.toHaveBeenCalled()

    const pending = store.promoteApplicant('c-a', 1, at(60))
    expect(beforeWrite.mock.calls).toEqual([['promoteApplicant']])
    expect(memberships.get('c-a')?.status).toBe('applicant')
    release()
    expect(await pending).toBe(true)
    expect(memberships.get('c-a')?.status).toBe('member')
  })

  it('beforeWrite가 던지면 쓰지 않고 reject한다', async () => {
    const failure = new Error('연결 끊김')
    const { store, memberships } = createFakeFamilyStore({
      beforeWrite: () => Promise.reject(failure),
    })

    await expect(store.insertApplicant('c-a', 1, NOW)).rejects.toBe(failure)
    expect(memberships.size).toBe(0)
  })

  it('calls는 부른 순서대로 메서드와 인자를 적는다', async () => {
    const { store, calls } = createFakeFamilyStore()
    await store.listRoster(1)
    await store.removeMember('c-a', 1)

    expect(calls).toEqual([
      { method: 'listRoster', args: [1] },
      { method: 'removeMember', args: ['c-a', 1] },
    ])
  })
})
