import type { Collection, Db } from 'mongodb'
import { z } from 'zod'
import { FAMILY_ID_MAX, FAMILY_ID_MIN, FAMILY_SUBSIDY_UNITS_MAX, familyNameSchema } from 'shared'

const FAMILY_COLLECTION = 'families'
const MEMBER_COLLECTION = 'familyMembers'

/** MongoDB 중복 키 오류 코드(unique 인덱스 위반). */
const DUPLICATE_KEY_CODE = 11000

const familyIdSchema = z.int().min(FAMILY_ID_MIN).max(FAMILY_ID_MAX)

/** 필터에 들어갈 캐릭터 id — 문자열만 통과시켜 operator 객체가 필터로 가지 않게 한다. */
const characterIdSchema = z.string().min(1)

/** 패거리 문서 경계 스키마. 원본 `family_list`의 한 줄이다(`command11.c:474-492`). */
const familyDocSchema = z.strictObject({
  _id: familyIdSchema,
  name: familyNameSchema,
  bossName: z.string().min(1),
  subsidyUnits: z.int().min(0).max(FAMILY_SUBSIDY_UNITS_MAX),
  dissolved: z.boolean(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

/** 소속 문서 경계 스키마. `_id`가 캐릭터 id라 한 캐릭터는 많아야 한 패거리에 속하거나 신청한다. */
const memberDocSchema = z.strictObject({
  _id: characterIdSchema,
  familyId: familyIdSchema,
  status: z.enum(['member', 'applicant']),
  since: z.date(),
})

type FamilyDoc = z.infer<typeof familyDocSchema>
type MemberDoc = z.infer<typeof memberDocSchema>

/** 패거리. 가입보조금은 `subsidyUnits × FAMILY_SUBSIDY_UNIT`냥이고, 해체해도 문서를 남긴다(D7). */
export interface Family {
  readonly id: number
  readonly name: string
  readonly bossName: string
  readonly subsidyUnits: number
  readonly dissolved: boolean
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** `member`가 원본 PFAMIL, `applicant`가 PRDFML이다. */
export type FamilyMembershipStatus = MemberDoc['status']

/** 소속 행. `since`는 신청자면 신청 시각, 패거리원이면 가입 시각이다. */
export interface FamilyMembership {
  readonly characterId: string
  readonly familyId: number
  readonly status: FamilyMembershipStatus
  readonly since: Date
}

function toFamily(raw: unknown): Family {
  const { _id, ...rest } = familyDocSchema.parse(raw)
  return { id: _id, ...rest }
}

function toMembership(raw: unknown): FamilyMembership {
  const { _id, ...rest } = memberDocSchema.parse(raw)
  return { characterId: _id, ...rest }
}

/** 한 행만 가리키는 조건부 쓰기 필터 — 세 값이 모두 맞아야 하므로 경쟁해도 한 번만 성공한다. */
function rowFilter(characterId: string, familyId: number, status: FamilyMembershipStatus) {
  return {
    _id: characterIdSchema.parse(characterId),
    familyId: familyIdSchema.parse(familyId),
    status,
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === DUPLICATE_KEY_CODE
  )
}

/** 쓰기가 `_id` 중복으로 막히면 false로 바꾸고, 다른 오류는 그대로 던진다. */
async function falseOnDuplicate(write: Promise<unknown>): Promise<boolean> {
  try {
    await write
    return true
  } catch (error) {
    if (isDuplicateKeyError(error)) return false
    throw error
  }
}

/**
 * 패거리·소속 영속 저장소(family-guild-membership 스펙 §3.2).
 *
 * 원본의 `family_list` 파일이 `families`, `family_member_N` 파일과 캐릭터의 PFAMIL·PRDFML 플래그가
 * `familyMembers`다. 소속의 기준은 `familyMembers`이고 이 저장소는 캐릭터 문서를 읽지도 쓰지도 않는다(D3).
 *
 * 쓰기는 주기 저장을 거치지 않고 즉시 한다. 읽은 문서와 필터·쓰기 값은 모두 경계 스키마로 검증하고,
 * 검증 실패는 throw다. 조건부 쓰기의 반환값은 이번 호출이 행을 바꿨는지 여부다.
 */
export class FamilyRepository {
  constructor(private readonly db: Db) {}

  private get families(): Collection<FamilyDoc> {
    return this.db.collection<FamilyDoc>(FAMILY_COLLECTION)
  }

  private get members(): Collection<MemberDoc> {
    return this.db.collection<MemberDoc>(MEMBER_COLLECTION)
  }

  /** 이름 유일성과 명부 조회용 인덱스를 보장한다. createIndex는 멱등이다. */
  async init(): Promise<void> {
    await this.families.createIndex({ name: 1 }, { unique: true })
    await this.members.createIndex({ familyId: 1, since: 1 })
  }

  // ── 읽기 ──────────────────────────────────────────────────────────────

  /** 해체한 패거리까지 번호 순서로 모두 읽는다. */
  async listFamilies(): Promise<readonly Family[]> {
    const docs = await this.families.find().sort({ _id: 1 }).toArray()
    return docs.map(toFamily)
  }

  async getFamily(id: number): Promise<Family | null> {
    const raw = await this.families.findOne({ _id: familyIdSchema.parse(id) })
    return raw === null ? null : toFamily(raw)
  }

  /** 이름 완전 일치(`strcmp`, `command11.c:547`). 이름 규칙에 어긋난 문자열은 못 찾은 것으로 본다. */
  async findFamilyByName(name: string): Promise<Family | null> {
    const raw = await this.families.findOne({ name: z.string().parse(name) })
    return raw === null ? null : toFamily(raw)
  }

  async findMembership(characterId: string): Promise<FamilyMembership | null> {
    const raw = await this.members.findOne({ _id: characterIdSchema.parse(characterId) })
    return raw === null ? null : toMembership(raw)
  }

  /** 그 패거리의 패거리원·신청자 전부를 `since` 순서(원본 명부 순서)로 읽는다. */
  async listMembershipsOf(familyId: number): Promise<readonly FamilyMembership[]> {
    const docs = await this.members
      .find({ familyId: familyIdSchema.parse(familyId) })
      .sort({ since: 1, _id: 1 })
      .toArray()
    return docs.map(toMembership)
  }

  /** 준 캐릭터 가운데 그 패거리의 행만 한 번에 읽는다. 순서는 정하지 않는다. */
  async findMembershipsIn(
    familyId: number,
    characterIds: readonly string[],
  ): Promise<readonly FamilyMembership[]> {
    const docs = await this.members
      .find({
        _id: { $in: z.array(characterIdSchema).parse(characterIds) },
        familyId: familyIdSchema.parse(familyId),
      })
      .toArray()
    return docs.map(toMembership)
  }

  async countMemberships(familyId: number): Promise<{ members: number; applicants: number }> {
    const id = familyIdSchema.parse(familyId)
    const [members, applicants] = await Promise.all([
      this.members.countDocuments({ familyId: id, status: 'member' }),
      this.members.countDocuments({ familyId: id, status: 'applicant' }),
    ])
    return { members, applicants }
  }

  // ── 조건부 쓰기 ───────────────────────────────────────────────────────

  /** 신청 행을 넣는다. 소속·신청 행이 이미 있으면 어느 패거리든 false. */
  async insertApplicant(characterId: string, familyId: number, now: Date): Promise<boolean> {
    return this.insertMembership(characterId, familyId, 'applicant', now)
  }

  async cancelApplication(characterId: string, familyId: number): Promise<boolean> {
    return this.deleteMembership(characterId, familyId, 'applicant')
  }

  /**
   * 신청자를 패거리원으로 올린다. 원본이 허가할 때 명부 끝에 붙이므로(`command11.c:636`) `since`를
   * 허가 시각으로 바꾼다 — 그대로 두면 명부가 신청 순서가 된다.
   */
  async promoteApplicant(characterId: string, familyId: number, now: Date): Promise<boolean> {
    return this.moveMembership(characterId, familyId, 'applicant', 'member', now)
  }

  /** 허가 보상 전용 — 패거리원을 신청자로 되돌린다. `since`는 허가 전 신청 행의 값이다. */
  async demoteMember(characterId: string, familyId: number, since: Date): Promise<boolean> {
    return this.moveMembership(characterId, familyId, 'member', 'applicant', since)
  }

  async removeMember(characterId: string, familyId: number): Promise<boolean> {
    return this.deleteMembership(characterId, familyId, 'member')
  }

  /** 탈퇴 보상 전용 — 지운 패거리원 행을 원래 `since`로 되살린다. 그 사이 다른 행이 생겼으면 false. */
  async restoreMember(characterId: string, familyId: number, since: Date): Promise<boolean> {
    return this.insertMembership(characterId, familyId, 'member', since)
  }

  // ── 운영 쓰기(ops:family 전용) ─────────────────────────────────────────

  /** 그 번호의 문서를 통째로 넣거나 바꾼다. 다른 번호가 같은 이름을 쓰면 throw한다. */
  async putFamily(family: Family): Promise<void> {
    const { id, ...rest } = family
    const doc = familyDocSchema.parse({ _id: id, ...rest })
    await this.families.replaceOne({ _id: doc._id }, doc, { upsert: true })
  }

  /** 두목 이름을 바꾼다. 없는 번호면 false. 소속 행은 `upsertBossMembership`이 따로 맞춘다. */
  async setBoss(id: number, bossName: string, now: Date): Promise<boolean> {
    return this.patchFamily(id, { bossName: familyDocSchema.shape.bossName.parse(bossName) }, now)
  }

  /** 가입보조금 표 값을 바꾼다. 없는 번호면 false. */
  async setSubsidy(id: number, units: number, now: Date): Promise<boolean> {
    const subsidyUnits = familyDocSchema.shape.subsidyUnits.parse(units)
    return this.patchFamily(id, { subsidyUnits }, now)
  }

  /**
   * 해체 표시를 남기고 그 번호의 소속·신청 행을 모두 지워 지운 수를 돌려준다(D7).
   *
   * 두 쓰기는 트랜잭션이 아니다. 표시를 먼저 하므로 사이에 멈추거나 겹친 신청이 뒤늦게 들어와도 남은
   * 행은 소속 정리가 지운다. 번호를 다시 쓸 때는 이 메서드로 남은 행부터 지운다. 없는 번호면 문서를
   * 만들지 않으며, 번호가 있는지는 호출자가 먼저 확인한다.
   */
  async dissolveFamily(id: number, now: Date): Promise<number> {
    await this.patchFamily(id, { dissolved: true }, now)
    const { deletedCount } = await this.members.deleteMany({ familyId: familyIdSchema.parse(id) })
    return deletedCount
  }

  /**
   * 두목의 패거리원 행을 보장한다. 행이 없으면 `now`로 넣고, 같은 패거리의 행이면 `since`를 둔 채
   * 패거리원으로 올린다. 다른 패거리의 행이 있으면 바꾸지 않고 false.
   */
  async upsertBossMembership(characterId: string, familyId: number, now: Date): Promise<boolean> {
    // 삽입을 먼저 해 보므로 같은 패거리 신청과 겹쳐도 아래 갱신이 그 행을 올린다.
    if (await this.insertMembership(characterId, familyId, 'member', now)) return true
    const { matchedCount } = await this.members.updateOne(
      { _id: characterIdSchema.parse(characterId), familyId: familyIdSchema.parse(familyId) },
      { $set: { status: 'member' } },
    )
    return matchedCount > 0
  }

  // ── 내부 ──────────────────────────────────────────────────────────────

  private async insertMembership(
    characterId: string,
    familyId: number,
    status: FamilyMembershipStatus,
    since: Date,
  ): Promise<boolean> {
    const doc = memberDocSchema.parse({ _id: characterId, familyId, status, since })
    return falseOnDuplicate(this.members.insertOne(doc))
  }

  private async deleteMembership(
    characterId: string,
    familyId: number,
    status: FamilyMembershipStatus,
  ): Promise<boolean> {
    const { deletedCount } = await this.members.deleteOne(rowFilter(characterId, familyId, status))
    return deletedCount > 0
  }

  private async moveMembership(
    characterId: string,
    familyId: number,
    from: FamilyMembershipStatus,
    to: FamilyMembershipStatus,
    since: Date,
  ): Promise<boolean> {
    const { matchedCount } = await this.members.updateOne(rowFilter(characterId, familyId, from), {
      $set: { status: to, since: memberDocSchema.shape.since.parse(since) },
    })
    return matchedCount > 0
  }

  private async patchFamily(
    id: number,
    patch: Partial<Pick<FamilyDoc, 'bossName' | 'subsidyUnits' | 'dissolved'>>,
    now: Date,
  ): Promise<boolean> {
    const { matchedCount } = await this.families.updateOne(
      { _id: familyIdSchema.parse(id) },
      { $set: { ...patch, updatedAt: familyDocSchema.shape.updatedAt.parse(now) } },
    )
    return matchedCount > 0
  }
}
