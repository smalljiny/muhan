import type { Collection, Db } from 'mongodb'
import { z } from 'zod'
import { CHARACTER_NAME_MAX, HOUSE_INVITES_MAX } from 'shared'
import { readLimit, READ_TIMEOUT_MS, SINGLE_BATCH_SIZE } from './readLimit.js'

const RESIDENT_COLLECTION = 'houseResidents'
const INVITE_COLLECTION = 'houseInvites'

/** 원본의 집 번호는 부호 있는 한 바이트이고, 0은 번호가 없다는 뜻이다. */
const HOUSE_ID_MIN = 1
const HOUSE_ID_MAX = 127

const houseIdSchema = z.int().min(HOUSE_ID_MIN).max(HOUSE_ID_MAX)

/** 필터에 들어갈 캐릭터 id — 문자열만 통과시켜 operator 객체가 필터로 가지 않게 한다. */
const characterIdSchema = z.string().min(1)

/** 거주자 문서 경계 스키마. `_id`가 캐릭터 id라 한 캐릭터는 번호를 하나만 가진다. */
const residentDocSchema = z.strictObject({
  _id: characterIdSchema,
  houseId: houseIdSchema,
  since: z.date(),
})

/** 명단 문서 경계 스키마. `_id`가 집 번호다. 원본 파일 `invite_<번호>`. 빈 명단은 문서를 두지 않는다. */
const invitesDocSchema = z.strictObject({
  _id: houseIdSchema,
  names: z.array(z.string().min(1).max(CHARACTER_NAME_MAX)).min(1).max(HOUSE_INVITES_MAX),
  updatedAt: z.date(),
})

type ResidentDoc = z.infer<typeof residentDocSchema>
type InvitesDoc = z.infer<typeof invitesDocSchema>

/** 집 번호를 받은 캐릭터. `since`는 그 번호를 받은 때다. */
export interface HouseResident {
  readonly characterId: string
  readonly houseId: number
  readonly since: Date
}

/** 한 번호의 초대 명단. 이름은 넣은 순서와 글자 그대로다. */
export interface HouseInvites {
  readonly houseId: number
  readonly names: readonly string[]
  readonly updatedAt: Date
}

/** 초대 명령이 쓰는 저장소 — 명단만 고친다(D2). */
export type HouseInviteStore = Pick<HouseRepository, 'saveInvites'>

function toResident(raw: unknown): HouseResident {
  const { _id, ...rest } = residentDocSchema.parse(raw)
  return { characterId: _id, ...rest }
}

function toInvites(raw: unknown): HouseInvites {
  const { _id, ...rest } = invitesDocSchema.parse(raw)
  return { houseId: _id, ...rest }
}

/**
 * 집 번호와 초대 명단 저장소(private-house-invite 스펙 §3.1).
 *
 * 거주자는 운영 CLI만, 명단은 서버만 쓴다(D2). 두 프로세스가 같은 문서를 쓰지 않아 잠금이 없다.
 * 읽은 문서와 쓰는 값은 모두 경계 스키마로 검증하고, 검증 실패는 throw다.
 */
export class HouseRepository {
  constructor(
    private readonly db: Db,
    private readonly readTimeoutMs: number = READ_TIMEOUT_MS,
  ) {}

  private get residents(): Collection<ResidentDoc> {
    return this.db.collection<ResidentDoc>(RESIDENT_COLLECTION)
  }

  private get invites(): Collection<InvitesDoc> {
    return this.db.collection<InvitesDoc>(INVITE_COLLECTION)
  }

  /** 모든 거주자를 번호 순서로, 같은 번호는 받은 순서로 읽는다. */
  async listResidents(): Promise<readonly HouseResident[]> {
    const docs = await this.residents
      .find({}, { ...readLimit(this.readTimeoutMs), batchSize: SINGLE_BATCH_SIZE })
      .sort({ houseId: 1, since: 1, _id: 1 })
      .toArray()
    return docs.map(toResident)
  }

  /** 번호를 준다. 이미 번호가 있으면 바꾼다. */
  async assignResident(characterId: string, houseId: number, now: Date): Promise<void> {
    const doc = residentDocSchema.parse({ _id: characterId, houseId, since: now })
    await this.residents.replaceOne({ _id: doc._id }, doc, { upsert: true })
  }

  /** 번호를 거둔다. 번호가 없던 캐릭터면 false. 명단은 번호에 붙은 것이라 남는다. */
  async releaseResident(characterId: string): Promise<boolean> {
    const { deletedCount } = await this.residents.deleteOne({
      _id: characterIdSchema.parse(characterId),
    })
    return deletedCount > 0
  }

  /** 모든 명단을 번호 순서로 읽는다. */
  async listInvites(): Promise<readonly HouseInvites[]> {
    const docs = await this.invites
      .find({}, { ...readLimit(this.readTimeoutMs), batchSize: SINGLE_BATCH_SIZE })
      .sort({ _id: 1 })
      .toArray()
    return docs.map(toInvites)
  }

  /** 그 번호의 명단을 통째로 바꾼다. 빈 명단이면 문서를 지운다. */
  async saveInvites(houseId: number, names: readonly string[], now: Date): Promise<void> {
    if (names.length === 0) {
      await this.invites.deleteOne({ _id: houseIdSchema.parse(houseId) })
      return
    }
    const doc = invitesDocSchema.parse({ _id: houseId, names, updatedAt: now })
    await this.invites.replaceOne({ _id: doc._id }, doc, { upsert: true })
  }
}
