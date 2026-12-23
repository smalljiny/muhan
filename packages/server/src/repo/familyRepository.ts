import type { Collection, Db } from 'mongodb'
import { z } from 'zod'
import {
  FAMILY_ID_MAX,
  FAMILY_ID_MIN,
  FAMILY_NEWS_LINE_MAX_BYTES,
  FAMILY_NEWS_MAX_LINES,
  FAMILY_NEWS_WRITE_MAX_LINES,
  FAMILY_SUBSIDY_UNITS_MAX,
  familyNameSchema,
  legacyBytesSchema,
  storedFamilyNameSchema,
} from 'shared'

const FAMILY_COLLECTION = 'families'
const MEMBER_COLLECTION = 'familyMembers'
const NEWS_COLLECTION = 'familyNews'

/** MongoDB 중복 키 오류 코드(unique 인덱스 위반). */
const DUPLICATE_KEY_CODE = 11000

/** 읽기 하나의 상한. 응답하지 않는 읽기가 연결을 끝없이 잡지 않게 한다. */
export const FAMILY_READ_TIMEOUT_MS = 30_000

/**
 * 소속 행을 한 번의 응답으로 다 받는 묶음 크기. 드라이버는 `signal`을 첫 명령에만 넘기고 다음 묶음을 받는
 * `getMore`에는 넘기지 않아, 기본값(101건)이면 긴 명부의 둘째 묶음이 제한 없이 기다린다.
 */
const MEMBER_READ_BATCH_SIZE = 10_000

const familyIdSchema = z.int().min(FAMILY_ID_MIN).max(FAMILY_ID_MAX)

/** 필터에 들어갈 캐릭터 id — 문자열만 통과시켜 operator 객체가 필터로 가지 않게 한다. */
const characterIdSchema = z.string().min(1)

/**
 * 패거리 문서 경계 스키마. 원본 `family_list`의 한 줄이다(`command11.c:474-492`). 이름의 금지 문자는 보지
 * 않는다 — 규칙이 넓어지기 전에 저장된 이름 하나가 표 전체를 막지 않게 하고, 보낼 때 지운다(`toShownFamilyName`).
 */
const familyDocSchema = z.strictObject({
  _id: familyIdSchema,
  name: storedFamilyNameSchema,
  bossName: z.string().min(1),
  subsidyUnits: z.int().min(0).max(FAMILY_SUBSIDY_UNITS_MAX),
  dissolved: z.boolean(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

/** 새로 쓰는 패거리 문서 — 이름의 금지 문자까지 거부한다. */
const familyWriteSchema = familyDocSchema.extend({ name: familyNameSchema })

/** 소속 문서 경계 스키마. `_id`가 캐릭터 id라 한 캐릭터는 많아야 한 패거리에 속하거나 신청한다. */
const memberDocSchema = z.strictObject({
  _id: characterIdSchema,
  familyId: familyIdSchema,
  status: z.enum(['member', 'applicant']),
  since: z.date(),
})

/**
 * 저장용 공지 줄 — 바이트 폭만 본다. 와이어 금지 집합을 넓혀도 저장된 공지의 로드가 깨지지 않게
 * 금지 문자는 보지 않고(#338), 우편처럼 송출 단계(`toNewsView`)가 지운다.
 */
const storedNewsLineSchema = legacyBytesSchema(FAMILY_NEWS_LINE_MAX_BYTES, '공지 줄')

/** 공지 문서 경계 스키마. `_id`가 패거리 번호다. 원본 파일 `family_news_<번호>`(`post.c:311`). */
const newsDocSchema = z.strictObject({
  _id: familyIdSchema,
  lines: z.array(storedNewsLineSchema).max(FAMILY_NEWS_MAX_LINES),
  updatedAt: z.date(),
})

/** 한 번에 덧붙이는 줄 묶음. */
const newsAppendSchema = z.array(storedNewsLineSchema).min(1).max(FAMILY_NEWS_WRITE_MAX_LINES)

type FamilyDoc = z.infer<typeof familyDocSchema>
type MemberDoc = z.infer<typeof memberDocSchema>
type NewsDoc = z.infer<typeof newsDocSchema>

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
  constructor(
    private readonly db: Db,
    private readonly readTimeoutMs: number = FAMILY_READ_TIMEOUT_MS,
  ) {}

  private get families(): Collection<FamilyDoc> {
    return this.db.collection<FamilyDoc>(FAMILY_COLLECTION)
  }

  private get members(): Collection<MemberDoc> {
    return this.db.collection<MemberDoc>(MEMBER_COLLECTION)
  }

  private get news(): Collection<NewsDoc> {
    return this.db.collection<NewsDoc>(NEWS_COLLECTION)
  }

  /** 이름 유일성과 명부 조회용 인덱스를 보장한다. createIndex는 멱등이다. */
  async init(): Promise<void> {
    await this.families.createIndex({ name: 1 }, { unique: true })
    await this.members.createIndex({ familyId: 1, since: 1 })
  }

  // ── 읽기 ──────────────────────────────────────────────────────────────

  /** 해체한 패거리까지 번호 순서로 모두 읽는다. */
  async listFamilies(): Promise<readonly Family[]> {
    const docs = await this.families.find({}, this.readOptions()).sort({ _id: 1 }).toArray()
    return docs.map(toFamily)
  }

  async getFamily(id: number): Promise<Family | null> {
    const raw = await this.families.findOne({ _id: familyIdSchema.parse(id) }, this.readOptions())
    return raw === null ? null : toFamily(raw)
  }

  /** 이름 완전 일치(`strcmp`, `command11.c:547`). 입력은 이름 규칙으로 검사하지 않고 저장된 값과만 견준다. */
  async findFamilyByName(name: string): Promise<Family | null> {
    const raw = await this.families.findOne({ name: z.string().parse(name) }, this.readOptions())
    return raw === null ? null : toFamily(raw)
  }

  async findMembership(characterId: string): Promise<FamilyMembership | null> {
    const raw = await this.members.findOne(
      { _id: characterIdSchema.parse(characterId) },
      this.readOptions(),
    )
    return raw === null ? null : toMembership(raw)
  }

  /** 그 패거리의 패거리원·신청자 전부를 `since` 순서(원본 명부 순서)로 읽는다. */
  async listMembershipsOf(familyId: number): Promise<readonly FamilyMembership[]> {
    const docs = await this.members
      .find(
        { familyId: familyIdSchema.parse(familyId) },
        { ...this.readOptions(), batchSize: MEMBER_READ_BATCH_SIZE },
      )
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
      .find(
        {
          _id: { $in: z.array(characterIdSchema).parse(characterIds) },
          familyId: familyIdSchema.parse(familyId),
        },
        { ...this.readOptions(), batchSize: MEMBER_READ_BATCH_SIZE },
      )
      .toArray()
    return docs.map(toMembership)
  }

  async countMemberships(familyId: number): Promise<{ members: number; applicants: number }> {
    const id = familyIdSchema.parse(familyId)
    const options = this.readOptions()
    const [members, applicants] = await Promise.all([
      this.members.countDocuments({ familyId: id, status: 'member' }, options),
      this.members.countDocuments({ familyId: id, status: 'applicant' }, options),
    ])
    return { members, applicants }
  }

  /** 공지 줄을 쓴 순서로 읽는다. 빈 배열은 공지가 없다는 뜻이다. */
  async readNews(familyId: number): Promise<readonly string[]> {
    const raw = await this.news.findOne({ _id: familyIdSchema.parse(familyId) }, this.readOptions())
    return raw === null ? [] : newsDocSchema.parse(raw).lines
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

  /**
   * 공지 끝에 1~40줄을 한 번에 붙인다. 모두 100줄을 넘길 쓰기는 일부도 붙이지 않고 false다(D6). 상한 조건과
   * 덧붙이기가 갱신 하나라 동시에 써도 넘지 않는다.
   */
  async appendNews(familyId: number, lines: readonly string[], now: Date): Promise<boolean> {
    const _id = familyIdSchema.parse(familyId)
    const added = newsAppendSchema.parse(lines)
    const updatedAt = newsDocSchema.shape.updatedAt.parse(now)
    // 동시에 처음 쓰면 중복 키가 날 수 있다. 상대가 빈 문서를 만든 것이라 그대로 덧붙인다.
    await falseOnDuplicate(
      this.news.updateOne({ _id }, { $setOnInsert: { lines: [], updatedAt } }, { upsert: true }),
    )
    const { matchedCount } = await this.news.updateOne(
      { _id, [`lines.${FAMILY_NEWS_MAX_LINES - added.length}`]: { $exists: false } },
      { $push: { lines: { $each: added } }, $set: { updatedAt } },
    )
    return matchedCount > 0
  }

  /** 공지를 지운다. 없어도 성공이다(`post.c:329-331`). */
  async clearNews(familyId: number): Promise<void> {
    await this.news.deleteOne({ _id: familyIdSchema.parse(familyId) })
  }

  // ── 운영 쓰기(ops:family 전용) ─────────────────────────────────────────

  /** 그 번호의 문서를 통째로 넣거나 바꾼다. 이름에 금지 문자가 있거나 다른 번호가 같은 이름을 쓰면 throw한다. */
  async putFamily(family: Family): Promise<void> {
    const { id, ...rest } = family
    const doc = familyWriteSchema.parse({ _id: id, ...rest })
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
   * 세 쓰기는 트랜잭션이 아니다. 표시를 먼저 하므로 사이에 멈추거나 겹친 신청이 뒤늦게 들어와도 남은
   * 행은 소속 정리가 지운다. 번호를 다시 쓸 때는 이 메서드로 남은 행부터 지운다. 없는 번호면 문서를
   * 만들지 않으며, 번호가 있는지는 호출자가 먼저 확인한다. 번호를 다시 쓴 패거리가 옛 공지를 물려받지 않게
   * 공지도 지운다. 지우기 전에 멈춰도 해체된 패거리의 공지는 읽을 길이 없다.
   */
  async dissolveFamily(id: number, now: Date): Promise<number> {
    await this.patchFamily(id, { dissolved: true }, now)
    const { deletedCount } = await this.members.deleteMany({ familyId: familyIdSchema.parse(id) })
    await this.clearNews(id)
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

  /**
   * 읽기 메서드 한 번의 제한. 시계가 만든 때부터 가므로 부를 때마다 새로 만든다. 드라이버의 `timeoutMS`는
   * 폐기된 옵션이라 걸어도 끊기지 않는다. 쓰기에는 걸지 않는다 — 끊긴 쓰기는 반영됐는지 알 수 없다.
   */
  private readOptions(): { signal: AbortSignal } {
    return { signal: AbortSignal.timeout(this.readTimeoutMs) }
  }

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
