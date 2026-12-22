import type { CharacterRepository } from '../repo/characterRepository.js'
import type { Family, FamilyRepository } from '../repo/familyRepository.js'
import { createFamilyDirectory, type FamilyDirectory } from './familyDirectory.js'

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
>

export type FamilyStoreFamilies = FamilyStoreReads & FamilyStoreWrites

/** 캐릭터 저장소에서 쓰는 메서드. */
export type FamilyStoreCharacters = Pick<CharacterRepository, 'findActiveByName' | 'findById'>

/** 명부 한 줄 — 읽는 시점의 캐릭터 이름과 직업. */
export interface FamilyRosterMember {
  readonly name: string
  readonly class: number
}

/**
 * 모든 메서드는 저장소 오류를 그대로 throw한다. 패거리 문서를 읽는 세 메서드(`listFamilies`·
 * `getFamily`·`findFamilyByName`)는 읽은 결과로 `directory`를 갱신한다(§3.3).
 */
export interface FamilyStore extends FamilyStoreFamilies {
  /** 이름으로 삭제되지 않은 캐릭터를 찾는다. 후보 규칙은 findActiveByName과 같다. 없으면 null. */
  findActiveCharacter(name: string): Promise<{ _id: string; name: string } | null>
  /** 패거리원만 가입 순서로 싣는다. 신청자와 삭제된 캐릭터는 뺀다. */
  listRoster(familyId: number): Promise<readonly FamilyRosterMember[]>
  readonly directory: FamilyDirectory
}

/** 부팅 조립 — 주기 갱신은 걸지 않는다. 부팅이 `directory.start`, 종료가 `directory.stop`을 부른다. */
export function createFamilyStore(
  families: FamilyStoreFamilies,
  characters: FamilyStoreCharacters,
): FamilyStore {
  const directory = createFamilyDirectory(() => families.listFamilies())
  const remember = (family: Family | null): Family | null => {
    if (family !== null) directory.upsert(family)
    return family
  }

  return {
    directory,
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
    insertApplicant: (characterId, familyId, now) =>
      families.insertApplicant(characterId, familyId, now),
    cancelApplication: (characterId, familyId) => families.cancelApplication(characterId, familyId),
    promoteApplicant: (characterId, familyId, now) =>
      families.promoteApplicant(characterId, familyId, now),
    demoteMember: (characterId, familyId, since) =>
      families.demoteMember(characterId, familyId, since),
    removeMember: (characterId, familyId) => families.removeMember(characterId, familyId),
    restoreMember: (characterId, familyId, since) =>
      families.restoreMember(characterId, familyId, since),
    findActiveCharacter: (name) => characters.findActiveByName(name),
    listRoster: async (familyId) => {
      const rows = await families.listMembershipsOf(familyId)
      const docs = await Promise.all(
        rows
          .filter(({ status }) => status === 'member')
          .map(({ characterId }) => characters.findById(characterId)),
      )
      return docs.flatMap((doc) =>
        doc === null || doc.status === 'deleted' ? [] : [{ name: doc.name, class: doc.class }],
      )
    },
  }
}
