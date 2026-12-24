import type { Collection, Db, Filter } from 'mongodb'
import { objectSchemaV1, objectSchemaV2, type ObjectInstance, type ObjectOwner } from 'shared'
import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import { promoteV1 } from './objectPromotion.js'
import { READ_TIMEOUT_MS, SINGLE_BATCH_SIZE, readLimit } from './readLimit.js'
import { DocumentNotFoundError, type IRepository } from './types.js'

const COLLECTION_NAME = 'objects'

/**
 * 부분 갱신이 허용하는 필드 — v1·v2 문서가 같은 의미·같은 제약으로 공유하는 필드만이다.
 * `schemaVersion`·`contains`·이름·스탯 같은 v2 전용 필드는 여기 없으므로 strict 검증에서 거부된다.
 */
const PATCHABLE_FIELDS = {
  owner: true,
  slot: true,
  equipped: true,
  type: true,
  value: true,
  shotscur: true,
} as const

// 부분 갱신 검증 스키마 — v1·v2 각각의 공통 필드 strict partial. 패치는 **두 스키마를 모두** 통과해야
// 한다(값 범위의 교집합). 그래야 v1 문서는 갱신 뒤에도 v1으로, v2 문서는 v2로 읽힌다. 호출마다 재구성하지
// 않도록 모듈 스코프에서 1회 파생한다. strictObject의 pick·partial은 unknown 키를 여전히 거부한다.
const patchSchemaV1 = objectSchemaV1.pick(PATCHABLE_FIELDS).partial()
const patchSchemaV2 = objectSchemaV2.pick(PATCHABLE_FIELDS).partial()

/** 저장소 경고 로거 — 승격 불가 문서를 남긴다(pino `warn(obj, msg)` 형태). */
export interface ObjectRepositoryLogger {
  warn(context: Record<string, unknown>, message: string): void
}

/** 컬렉션 원시 문서 — v1·v2가 섞여 있으므로 `_id`만 가정하고 경계에서 검증한다. */
interface StoredObjectDocument {
  _id: string
}

/**
 * 영속 아이템 인스턴스 저장소.
 *
 * ObjectInstance의 `_id`(합성 문자열)를 Mongo `_id`로 그대로 매핑한다 — 별도 매핑 계층
 * 없이 Mongo 문서가 곧 ObjectInstance(v2)다. 단일 소유권은 `owner`(discriminated union)로
 * 표현하며, `findByOwner`가 이를 역참조해 소유 집합을 조회한다.
 *
 * 경계 검증: 저장(insert) 직전은 v2 스키마로 검증한다. 조회(findById·findByOwner) 직후에는
 * v2 → v1 순으로 검증하고, v1 문서는 템플릿 인덱스로 v2로 승격한다(`promoteV1`, 저장값 우선).
 * 템플릿이 없어 승격할 수 없는 v1 문서는 조회 결과에서 빠지고 경고 1건을 남긴다. 두 스키마를 모두
 * 통과하지 못한 문서는 손상으로 보고 던진다 — 조용히 새어 나가지 않고 시끄럽게 드러나게 한다.
 *
 * 인덱스 수명주기는 이 저장소가 담당한다 — init()이 owner 복합 인덱스를 보장한다.
 */
export class ObjectRepository implements IRepository<ObjectInstance> {
  // 생성자 주입: Db·템플릿 인덱스·로거는 외부에서 주입받는다(전역·서비스 로케이터 미사용).
  // 템플릿 인덱스는 v1 문서 승격의 출처다 — 부팅이 저장소 생성 전에 로드해 넘긴다.
  constructor(
    private readonly db: Db,
    private readonly templates: ObjectTemplateIndex,
    private readonly logger: ObjectRepositoryLogger,
    private readonly readTimeoutMs: number = READ_TIMEOUT_MS,
  ) {}

  private get collection(): Collection<StoredObjectDocument> {
    return this.db.collection<StoredObjectDocument>(COLLECTION_NAME)
  }

  /**
   * 원시 문서를 v2로 읽는다. v2면 그대로, v1이면 승격한 뒤 v2로 재검증한다. 승격할 템플릿이 없으면 경고 후
   * `undefined`. 두 스키마 모두 실패하거나 승격 결과가 v2를 통과하지 못하면 v2 검증 오류를 던진다.
   */
  private readStored(doc: unknown): ObjectInstance | undefined {
    const v2 = objectSchemaV2.safeParse(doc)
    if (v2.success) return v2.data
    const v1 = objectSchemaV1.safeParse(doc)
    if (!v1.success) throw v2.error
    const promoted = promoteV1(v1.data, this.templates)
    if (promoted === undefined) {
      this.logger.warn(
        { objectId: v1.data._id, objnum: v1.data.objnum },
        'objects: v1 문서의 템플릿이 없어 승격하지 못했다 — 조회에서 제외한다',
      )
      return undefined
    }
    // 승격 결과도 v2로 재검증한다 — 템플릿 필드(flags 등)가 어긋나면 읽기 경계에서 시끄럽게 실패한다.
    return objectSchemaV2.parse(promoted)
  }

  /**
   * owner 복합 인덱스를 보장한다. createIndex는 멱등이라 반복 호출해도 안전하다.
   * 인덱스 수명주기를 저장소가 자체 담당한다.
   *
   * `_id`를 뒤에 붙이는 이유는 `findByOwner`의 `sort({ _id: 1 })`을 인덱스가 그대로 제공하게
   * 하기 위해서다 — 없으면 IXSCAN 뒤에 blocking in-memory SORT 스테이지가 붙는다.
   *
   * 구 인덱스 `{owner.type, owner.id}`는 신 인덱스의 순수 prefix라 잉여지만 **여기서 드롭하지
   * 않는다**. 부팅 경로의 `dropIndex`는 (a) 롤링 배포 중 구버전 인스턴스가 다시 만들고 신버전이
   * 다시 지우는 thrash를 만들고, (b) 컬렉션 락을 잡는 DDL을 부팅 임계 경로에 두며, (c) 오퍼레이터가
   * 진단용으로 만든 인덱스를 조용히 지운다. 정리는 1회성 마이그레이션 담당이다.
   */
  async init(): Promise<void> {
    await this.collection.createIndex({ 'owner.type': 1, 'owner.id': 1, _id: 1 })
  }

  /** id로 조회한다. v1 문서는 승격해 돌려주고, 승격할 템플릿이 없으면 경고 후 `null`. */
  async findById(id: string): Promise<ObjectInstance | null> {
    const doc = await this.collection.findOne({ _id: id }, readLimit(this.readTimeoutMs))
    if (doc === null) return null
    // 조회 경계 검증·승격 — 손상 문서를 즉시 드러낸다.
    return this.readStored(doc) ?? null
  }

  /**
   * 소유 아이템 집합을 `_id` 오름차순으로 조회한다.
   *
   * 이 정렬은 인벤 서수(`비법서 2 연마`)의 **계약**이다. 근거·오라클 divergence는
   * `world/liveCharacterEntry.ts` 헤더가 단독으로 담당한다. 승격할 수 없는 v1 문서는 빠지며
   * 나머지의 순서는 그대로다.
   */
  async findByOwner(owner: ObjectOwner): Promise<ObjectInstance[]> {
    // dot-notation 필터: discriminated union에 대한 Filter<T> 타이핑이 dotted path를
    // 좁게 추론하지 못해 경계에서 narrow하게 캐스팅한다(any 아님).
    const filter = {
      'owner.type': owner.type,
      'owner.id': owner.id,
    } as Filter<StoredObjectDocument>
    const docs = await this.collection
      .find(filter, { batchSize: SINGLE_BATCH_SIZE, ...readLimit(this.readTimeoutMs) })
      .sort({ _id: 1 })
      .toArray()
    return docs.flatMap((doc) => {
      const read = this.readStored(doc)
      return read === undefined ? [] : [read]
    })
  }

  async insert(doc: ObjectInstance): Promise<void> {
    // 저장 경계 검증(v2) — 유효하지 않은 문서를 쓰기 전에 거부한다. 입력은 변형하지 않는다.
    const validated = objectSchemaV2.parse(doc)
    // _id가 string으로 선언돼 InferIdType이 string으로 좁혀지므로 캐스팅 없이 삽입된다.
    await this.collection.insertOne(validated)
  }

  /**
   * 부분 갱신($set). 대상 문서가 v1일 수도 v2일 수도 있으므로 패치는 두 버전의 공통 필드
   * (`owner`·`slot`·`equipped`·`type`·`value`·`shotscur`)만, 두 스키마가 모두 허용하는 값으로만 받는다.
   * 쓰기 전에 검증하고 실패하면 ZodError를 던져 아무것도 쓰지 않는다. v2 전용 필드 변경은 완전한 문서를
   * 쓰는 경로로만 한다.
   */
  async updateById(id: string, patch: Partial<Omit<ObjectInstance, '_id'>>): Promise<void> {
    patchSchemaV1.parse(patch)
    const validated = patchSchemaV2.parse(patch)
    const result = await this.collection.updateOne({ _id: id }, { $set: validated })
    // matchedCount(NOT modifiedCount)로 판정 — 멱등 갱신(matched=1, modified=0)은 성공이다.
    if (result.matchedCount === 0) throw new DocumentNotFoundError(COLLECTION_NAME, id)
  }

  /**
   * 완전한 문서를 쓴다 — 없으면 만들고, 있으면 통째로 교체한다(replaceOne + upsert).
   * 저장 경계 검증(v2)을 먼저 하므로 실패하면 아무것도 쓰지 않는다. v1 문서도 v2로 교체된다.
   * objects 저장 라우트의 문서 스냅샷 경로다(`SaveEngine` dispatch 참조).
   */
  async upsert(doc: ObjectInstance): Promise<void> {
    const validated = objectSchemaV2.parse(doc)
    await this.collection.replaceOne({ _id: validated._id }, validated, { upsert: true })
  }

  /**
   * IRepository 계약 — 대상 문서가 없으면 `DocumentNotFoundError`를 던진다.
   * 저장 라우트는 이 메서드가 아니라 멱등 삭제 `deleteIfExists`를 쓴다.
   */
  async deleteById(id: string): Promise<void> {
    const result = await this.collection.deleteOne({ _id: id })
    if (result.deletedCount === 0) throw new DocumentNotFoundError(COLLECTION_NAME, id)
  }

  /**
   * 멱등 삭제 — 문서가 없어도 성공한다. objects 저장 라우트의 툼스톤 경로다. 줍고 flush 전에
   * 소비한 아이템처럼 한 번도 영속되지 않은 문서의 삭제도 오류 없이 끝나야 하기 때문이다.
   */
  async deleteIfExists(id: string): Promise<void> {
    await this.collection.deleteOne({ _id: id })
  }
}
