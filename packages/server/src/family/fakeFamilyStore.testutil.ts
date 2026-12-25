import { FAMILY_NEWS_MAX_LINES, type Character } from 'shared'
import { foldAscii } from '../info/whoList.js'
import type { Family, FamilyMembership, FamilyMembershipStatus } from '../repo/familyRepository.js'
import {
  createFamilyStore,
  type FamilyStore,
  type FamilyStoreCharacters,
  type FamilyStoreFamilies,
  type FamilyStoreWrites,
} from './familyStore.js'

/**
 * 메모리 `FamilyStore`(test-only) — 패거리 핸들러·접속 정리 테스트가 쓴다.
 *
 * 두 저장소만 메모리로 바꾸고 조립은 실 `createFamilyStore`를 쓰므로 명부·표 캐시 규칙이 갈라지지 않는다.
 * 조건부 쓰기 의미가 실 저장소와 같은지는 `familyStore.test.ts`의 계약 대조가 지킨다. 입력 검증(zod)은
 * 흉내 내지 않는다.
 */

/** 표 캐시와 소속 추적기, 전쟁 상태를 뺀 저장소 메서드 이름. */
type FamilyStoreMethod = Exclude<keyof FamilyStore, 'directory' | 'tracker' | 'war'>

type FamilyStoreWriteMethod = keyof FamilyStoreWrites

/** 계약에 쓰기가 늘면 여기서 컴파일이 막힌다 — 훅을 건너뛰는 쓰기가 생기지 않게 한다. */
const WRITE_METHODS: Readonly<Record<FamilyStoreWriteMethod, true>> = {
  insertApplicant: true,
  cancelApplication: true,
  promoteApplicant: true,
  demoteMember: true,
  removeMember: true,
  restoreMember: true,
  appendNews: true,
  clearNews: true,
}

type FamilyStoreCall = {
  readonly method: FamilyStoreMethod
  readonly args: readonly unknown[]
}

export interface FakeFamilyStoreOptions {
  readonly families?: readonly Family[]
  readonly memberships?: readonly FamilyMembership[]
  readonly characters?: readonly Character[]
  /** 패거리 번호별 공지 줄. */
  readonly news?: Readonly<Record<number, readonly string[]>>
  /**
   * 조건부 쓰기를 반영하기 직전에 await한다. 이 안에서 라이브 상태를 바꾸면 "쓰기를 기다리는 동안 바뀐"
   * 상황이 되고, 던지면 그 쓰기가 반영되지 않은 채 같은 오류로 reject된다.
   */
  readonly beforeWrite?: (method: FamilyStoreWriteMethod) => void | Promise<void>
}

export interface FakeFamilyStore {
  readonly store: FamilyStore
  /** `store`에 들어온 메서드 호출 — 부른 순서, `beforeWrite` 이전에 적는다. */
  readonly calls: readonly FamilyStoreCall[]
  /** 현재 상태. 테스트가 읽어 확인하거나 직접 고쳐 운영 CLI의 쓰기를 흉내 낸다. */
  readonly families: Map<number, Family>
  readonly memberships: Map<string, FamilyMembership>
  readonly characters: Map<string, Character>
  readonly news: Map<number, readonly string[]>
}

const FIXTURE_TIME = new Date(Date.UTC(2026, 11, 22))

/** 유효한 패거리 문서. 테스트의 근거가 되는 값은 `overrides`로 적는다. */
export function makeFamily(overrides: Partial<Family> = {}): Family {
  return {
    id: 1,
    name: '낭인',
    bossName: '가람',
    subsidyUnits: 10,
    dissolved: false,
    createdAt: FIXTURE_TIME,
    updatedAt: FIXTURE_TIME,
    ...overrides,
  }
}

function memoryFamilies(
  families: ReadonlyMap<number, Family>,
  memberships: Map<string, FamilyMembership>,
  news: Map<number, readonly string[]>,
): FamilyStoreFamilies {
  const rowsOf = (familyId: number) =>
    [...memberships.values()].filter((row) => row.familyId === familyId)
  const insert = (row: FamilyMembership): boolean => {
    if (memberships.has(row.characterId)) return false
    memberships.set(row.characterId, row)
    return true
  }
  const find = (characterId: string, familyId: number, status: FamilyMembershipStatus) => {
    const row = memberships.get(characterId)
    return row?.familyId === familyId && row.status === status ? row : undefined
  }
  const remove = (characterId: string, familyId: number, status: FamilyMembershipStatus): boolean =>
    find(characterId, familyId, status) !== undefined && memberships.delete(characterId)
  const move = (
    characterId: string,
    familyId: number,
    from: FamilyMembershipStatus,
    to: FamilyMembershipStatus,
    since: Date,
  ): boolean => {
    const row = find(characterId, familyId, from)
    if (row === undefined) return false
    memberships.set(characterId, { ...row, status: to, since })
    return true
  }

  const listed = (familyId: number) =>
    rowsOf(familyId).sort(
      (a, b) => a.since.getTime() - b.since.getTime() || (a.characterId < b.characterId ? -1 : 1),
    )
  const count = (familyId: number, status: FamilyMembershipStatus) =>
    rowsOf(familyId).filter((row) => row.status === status).length

  return {
    listFamilies: () => Promise.resolve([...families.values()].sort((a, b) => a.id - b.id)),
    getFamily: (id) => Promise.resolve(families.get(id) ?? null),
    findFamilyByName: (name) =>
      Promise.resolve([...families.values()].find((family) => family.name === name) ?? null),
    findMembership: (characterId) => Promise.resolve(memberships.get(characterId) ?? null),
    listMembershipsOf: (familyId) => Promise.resolve(listed(familyId)),
    findMembershipsIn: (familyId, characterIds) =>
      Promise.resolve(rowsOf(familyId).filter((row) => characterIds.includes(row.characterId))),
    countMemberships: (familyId) =>
      Promise.resolve({
        members: count(familyId, 'member'),
        applicants: count(familyId, 'applicant'),
      }),
    insertApplicant: (characterId, familyId, now) =>
      Promise.resolve(insert({ characterId, familyId, status: 'applicant', since: now })),
    cancelApplication: (characterId, familyId) =>
      Promise.resolve(remove(characterId, familyId, 'applicant')),
    promoteApplicant: (characterId, familyId, now) =>
      Promise.resolve(move(characterId, familyId, 'applicant', 'member', now)),
    demoteMember: (characterId, familyId, since) =>
      Promise.resolve(move(characterId, familyId, 'member', 'applicant', since)),
    removeMember: (characterId, familyId) =>
      Promise.resolve(remove(characterId, familyId, 'member')),
    restoreMember: (characterId, familyId, since) =>
      Promise.resolve(insert({ characterId, familyId, status: 'member', since })),
    readNews: (familyId) => Promise.resolve(news.get(familyId) ?? []),
    appendNews: (familyId, lines) => {
      const next = [...(news.get(familyId) ?? []), ...lines]
      if (next.length > FAMILY_NEWS_MAX_LINES) return Promise.resolve(false)
      news.set(familyId, next)
      return Promise.resolve(true)
    },
    clearNews: (familyId) => {
      news.delete(familyId)
      return Promise.resolve()
    },
  }
}

function memoryCharacters(characters: ReadonlyMap<string, Character>): FamilyStoreCharacters {
  return {
    findActiveRosterEntries: (ids) =>
      Promise.resolve(
        [...characters.values()]
          .filter((doc) => ids.includes(doc._id) && doc.status !== 'deleted')
          .map((doc) => ({ _id: doc._id, name: doc.name, class: doc.class })),
      ),
    // 후보 규칙은 CharacterRepository.findActiveByName과 같다(첫 ASCII 대문자화, 원문, 소문자화).
    findActiveByName: (name) => {
      const lower = foldAscii(name)
      const upFirst = lower.replace(/^[a-z]/, (ch) => ch.toUpperCase())
      const active = [...characters.values()].filter(({ status }) => status !== 'deleted')
      const hit = [upFirst, name, lower]
        .map((candidate) => active.find((character) => character.name === candidate))
        .find((character) => character !== undefined)
      return Promise.resolve(hit === undefined ? null : { _id: hit._id, name: hit.name })
    },
  }
}

const isWriteMethod = (method: FamilyStoreMethod): method is FamilyStoreWriteMethod =>
  Object.hasOwn(WRITE_METHODS, method)

export function createFakeFamilyStore(options: FakeFamilyStoreOptions = {}): FakeFamilyStore {
  const families = new Map((options.families ?? []).map((family) => [family.id, family]))
  const memberships = new Map((options.memberships ?? []).map((row) => [row.characterId, row]))
  const characters = new Map((options.characters ?? []).map((doc) => [doc._id, doc]))
  const news = new Map(
    Object.entries(options.news ?? {}).map(([familyId, lines]) => [Number(familyId), lines]),
  )
  const calls: FamilyStoreCall[] = []

  const { directory, tracker, war, ...methods } = createFamilyStore(
    memoryFamilies(families, memberships, news),
    memoryCharacters(characters),
  )
  const recorded = Object.fromEntries(
    (Object.keys(methods) as FamilyStoreMethod[]).map((method) => [
      method,
      async (...args: unknown[]) => {
        calls.push({ method, args })
        if (isWriteMethod(method)) await options.beforeWrite?.(method)
        return (methods[method] as (...a: unknown[]) => Promise<unknown>)(...args)
      },
    ]),
  ) as unknown as Omit<FamilyStore, 'directory' | 'tracker' | 'war'>

  return {
    store: { ...recorded, directory, tracker, war },
    calls,
    families,
    memberships,
    characters,
    news,
  }
}
