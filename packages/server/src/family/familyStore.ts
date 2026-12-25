import { foldAscii } from '../info/whoList.js'
import type { CharacterRepository } from '../repo/characterRepository.js'
import type { Family, FamilyRepository } from '../repo/familyRepository.js'
import { createFamilyDirectory, type FamilyDirectory } from './familyDirectory.js'
import { createFamilyTracker, type FamilyTracker } from './familyTracker.js'
import { createFamilyWar, type FamilyWar } from './familyWar.js'

/**
 * 패거리 저장소 계약(family-guild-membership 스펙 §3.1).
 *
 * 패거리 흐름이 쓰는 소속 저장소 메서드와 캐릭터 이름·직업 조회, 표 캐시를 한 묶음으로 둔다
 * (`mailStore.ts` 선례). 운영 쓰기(창설·두목·보조금·해체)는 `ops:family`만 하므로 싣지 않는다.
 */

/** 패거리 저장소에서 쓰는 읽기. */
type FamilyStoreReads = Pick<
  FamilyRepository,
  | 'listFamilies'
  | 'getFamily'
  | 'findFamilyByName'
  | 'findMembership'
  | 'listMembershipsOf'
  | 'findMembershipsIn'
  | 'countMemberships'
  | 'readNews'
>

/** 패거리 저장소에서 쓰는 조건부 쓰기. */
export type FamilyStoreWrites = Pick<
  FamilyRepository,
  | 'insertApplicant'
  | 'cancelApplication'
  | 'promoteApplicant'
  | 'demoteMember'
  | 'removeMember'
  | 'restoreMember'
  | 'appendNews'
  | 'clearNews'
>

export type FamilyStoreFamilies = FamilyStoreReads & FamilyStoreWrites

/** 캐릭터 저장소에서 쓰는 메서드. */
export type FamilyStoreCharacters = Pick<
  CharacterRepository,
  'findActiveByName' | 'findActiveRosterEntries'
>

/** 명부 한 줄 — 읽는 시점의 캐릭터 이름과 직업. */
interface FamilyRosterMember {
  readonly name: string
  readonly class: number
}

/**
 * 모든 메서드는 저장소 오류를 그대로 throw한다. 패거리 문서를 읽는 세 메서드(`listFamilies`·
 * `getFamily`·`findFamilyByName`)는 읽은 결과로 `directory`를 갱신한다(§3.3).
 * 소속 쓰기 여섯은 끝날 때마다 `tracker`의 소속 판을 올린다(family-membership-hardening 스펙 §3.1).
 */
export interface FamilyStore extends FamilyStoreFamilies {
  /** 이름으로 삭제되지 않은 캐릭터를 찾는다. 후보 규칙은 findActiveByName과 같다. 없으면 null. */
  findActiveCharacter(name: string): Promise<{ _id: string; name: string } | null>
  /** 패거리원만 가입 순서로 싣는다. 신청자와 삭제된 캐릭터는 뺀다. */
  listRoster(familyId: number): Promise<readonly FamilyRosterMember[]>
  /**
   * 이름이 ASCII 대소문자를 무시하고 같은 패거리원을 모두 싣는다. 신청자와 삭제된 캐릭터는 뺀다. 둘 이상이면
   * 이름만으로 누구인지 가릴 수 없다.
   */
  findMembersByName(
    familyId: number,
    name: string,
  ): Promise<readonly { readonly _id: string; readonly name: string }[]>
  readonly directory: FamilyDirectory
  readonly tracker: FamilyTracker
  readonly war: FamilyWar
}

/** 부팅 조립 — 주기 갱신은 걸지 않는다. 시작과 멈춤은 `ws/familyUpkeep.ts`의 `startFamilyUpkeep`이 맡는다. */
export function createFamilyStore(
  families: FamilyStoreFamilies,
  characters: FamilyStoreCharacters,
): FamilyStore {
  const directory = createFamilyDirectory(() => families.listFamilies())
  const tracker = createFamilyTracker()
  /**
   * 소속 쓰기를 감싸 호출자에게 돌아가기 전에 그 캐릭터의 소속 판을 올린다. 실패해도 DB에는 반영됐을 수 있어
   * 결과와 상관없이 올린다.
   */
  const tracked =
    <Rest extends readonly unknown[]>(
      write: (characterId: string, ...rest: Rest) => Promise<boolean>,
    ) =>
    async (characterId: string, ...rest: Rest): Promise<boolean> => {
      try {
        return await write(characterId, ...rest)
      } finally {
        tracker.bumpRevision(characterId)
      }
    }
  const remember = (family: Family | null): Family | null => {
    if (family !== null) directory.upsert(family)
    return family
  }
  /** 삭제되지 않은 패거리원을 가입 순서로 읽는다. 캐릭터 조회는 순서를 약속하지 않아 소속 행에 맞춘다. */
  const readMembers = async (familyId: number) => {
    const rows = await families.listMembershipsOf(familyId)
    const ids = rows
      .filter(({ status }) => status === 'member')
      .map(({ characterId }) => characterId)
    const entries = new Map(
      (await characters.findActiveRosterEntries(ids)).map((entry) => [entry._id, entry]),
    )
    return ids.map((id) => entries.get(id)).filter((entry) => entry !== undefined)
  }

  return {
    directory,
    tracker,
    war: createFamilyWar(directory, tracker),
    listFamilies: async () => {
      const listed = await families.listFamilies()
      directory.replace(listed)
      return listed
    },
    getFamily: async (id) => remember(await families.getFamily(id)),
    findFamilyByName: async (name) => remember(await families.findFamilyByName(name)),
    findMembership: (characterId) => families.findMembership(characterId),
    listMembershipsOf: (familyId) => families.listMembershipsOf(familyId),
    findMembershipsIn: (familyId, characterIds) =>
      families.findMembershipsIn(familyId, characterIds),
    countMemberships: (familyId) => families.countMemberships(familyId),
    insertApplicant: tracked((characterId, familyId: number, now: Date) =>
      families.insertApplicant(characterId, familyId, now),
    ),
    cancelApplication: tracked((characterId, familyId: number) =>
      families.cancelApplication(characterId, familyId),
    ),
    promoteApplicant: tracked((characterId, familyId: number, now: Date) =>
      families.promoteApplicant(characterId, familyId, now),
    ),
    demoteMember: tracked((characterId, familyId: number, since: Date) =>
      families.demoteMember(characterId, familyId, since),
    ),
    removeMember: tracked((characterId, familyId: number) =>
      families.removeMember(characterId, familyId),
    ),
    restoreMember: tracked((characterId, familyId: number, since: Date) =>
      families.restoreMember(characterId, familyId, since),
    ),
    readNews: (familyId) => families.readNews(familyId),
    appendNews: (familyId, lines, now) => families.appendNews(familyId, lines, now),
    clearNews: (familyId) => families.clearNews(familyId),
    findActiveCharacter: (name) => characters.findActiveByName(name),
    listRoster: async (familyId) =>
      (await readMembers(familyId)).map((doc) => ({ name: doc.name, class: doc.class })),
    findMembersByName: async (familyId, name) => {
      const wanted = foldAscii(name)
      return (await readMembers(familyId))
        .filter((doc) => foldAscii(doc.name) === wanted)
        .map((doc) => ({ _id: doc._id, name: doc.name }))
    },
  }
}
