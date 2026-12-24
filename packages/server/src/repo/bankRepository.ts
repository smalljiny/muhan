import type { Collection, Db, Filter } from 'mongodb'
import { bankAccountSchema, type BankAccount, type ObjectInstance } from 'shared'
import { READ_TIMEOUT_MS, readLimit } from './readLimit.js'
import { DocumentNotFoundError, type IRepository } from './types.js'
import type { ObjectRepository } from './objectRepository.js'

const COLLECTION_NAME = 'bankAccounts'

/** 은행 계좌 문서의 현재 schemaVersion. ensureForOwner가 새 계좌에 싣는다. */
export const BANK_ACCOUNT_SCHEMA_VERSION = 1

/** MongoDB 중복 키 오류 코드(unique 인덱스 위반). */
const DUPLICATE_KEY_CODE = 11000

/** ensureForOwner 결과 — 계좌 문서와 이번 호출이 새로 만들었는지 여부. */
export interface EnsureAccountResult {
  readonly account: BankAccount
  readonly created: boolean
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === DUPLICATE_KEY_CODE
  )
}

// 부분 갱신 검증 스키마 — updateById마다 재구성하지 않도록 모듈 스코프에서 1회 파생한다.
// gold가 patch에 있으면 partial parse가 int 0..300_000_000 경계를 검증한다(불변식 6).
const bankAccountPatchSchema = bankAccountSchema.partial()

/**
 * 은행 계좌 영속 저장소.
 *
 * BankAccount의 `_id`(문자열)를 Mongo `_id`로 매핑한다. 보관 아이템(holdings)는 계좌
 * 문서에 배열로 저장하지 않고, ObjectRepository.findByOwner({type:'bank'})로 역참조해
 * 파생한다(hydrateHoldings). 은행 보관 아이템의 owner.id 관례는 은행 계좌의 `_id`다 —
 * hydrateHoldings가 bankAccountId로 조회하는 값과 저장 시 object.owner.id가 일치한다.
 *
 * Gold-integrity guard(불변식 6): 경계 스키마(gold int 0..300_000_000)가 insert와
 * updateById(partial parse) 양쪽에서 범위 밖 gold를 거부한다. 별도 임계값을 중복 정의하지
 * 않고 스키마를 단일 출처로 삼는다.
 *
 * 인덱스 수명주기는 이 저장소가 담당한다 — init()이 owner unique 인덱스(계좌 1:1)를 보장한다.
 */
export class BankRepository implements IRepository<BankAccount> {
  // 생성자 주입: Db와 ObjectRepository(holdings hydration용)를 외부에서 주입받는다.
  constructor(
    private readonly db: Db,
    private readonly objects: ObjectRepository,
    private readonly readTimeoutMs: number = READ_TIMEOUT_MS,
  ) {}

  private get collection(): Collection<BankAccount> {
    return this.db.collection<BankAccount>(COLLECTION_NAME)
  }

  /**
   * owner unique 인덱스를 보장한다(캐릭터당 계좌 1개). createIndex는 멱등이다.
   */
  async init(): Promise<void> {
    await this.collection.createIndex({ owner: 1 }, { unique: true })
  }

  async findById(id: string): Promise<BankAccount | null> {
    const doc = await this.collection.findOne(
      { _id: id } as Filter<BankAccount>,
      readLimit(this.readTimeoutMs),
    )
    if (doc === null) return null
    return bankAccountSchema.parse(doc)
  }

  /** 캐릭터 id로 계좌를 찾는다(owner unique 인덱스). 없으면 null. */
  async findByOwner(owner: string): Promise<BankAccount | null> {
    const doc = await this.collection.findOne({ owner }, readLimit(this.readTimeoutMs))
    if (doc === null) return null
    return bankAccountSchema.parse(doc)
  }

  /**
   * 캐릭터의 계좌를 보장한다(지연 생성, 스펙 §3.4·D6). 이미 있으면 그 문서를 그대로 돌려주고
   * newId는 쓰지 않는다(멱등). 넣을 문서를 먼저 스키마로 검증해 잘못된 입력은 쓰기 전에 throw한다.
   * 동시 upsert가 owner unique 인덱스에서 중복 키(11000)로 실패하면 한 번 다시 읽어 흡수한다.
   */
  async ensureForOwner(owner: string, newId: string): Promise<EnsureAccountResult> {
    const fresh = bankAccountSchema.parse({
      _id: newId,
      owner,
      gold: 0,
      schemaVersion: BANK_ACCOUNT_SCHEMA_VERSION,
    })
    try {
      const result = await this.collection.findOneAndUpdate(
        { owner },
        { $setOnInsert: { _id: fresh._id, gold: fresh.gold, schemaVersion: fresh.schemaVersion } },
        { upsert: true, returnDocument: 'after', includeResultMetadata: true },
      )
      if (result.value === null) throw new DocumentNotFoundError(COLLECTION_NAME, owner)
      const created = result.lastErrorObject?.upserted !== undefined
      return { account: bankAccountSchema.parse(result.value), created }
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err
      // 경합에서 진 쪽 — 이긴 쪽이 넣은 문서를 한 번 다시 읽는다.
      const existing = await this.findByOwner(owner)
      if (existing === null) throw err
      return { account: existing, created: false }
    }
  }

  async insert(doc: BankAccount): Promise<void> {
    // 저장 경계 검증 — gold 범위(불변식 6) 포함 유효성을 강제한다.
    const validated = bankAccountSchema.parse(doc)
    await this.collection.insertOne(validated)
  }

  async updateById(id: string, patch: Partial<Omit<BankAccount, '_id'>>): Promise<void> {
    // 부분 갱신도 경계 검증한다 — gold가 있으면 int 0..300_000_000를 강제(불변식 6).
    const validated = bankAccountPatchSchema.parse(patch)
    // matchedCount로 판정 — 0건 매칭(stale 계좌 id)이면 fail-loud로 lost write를 막는다.
    const result = await this.collection.updateOne({ _id: id }, { $set: validated })
    if (result.matchedCount === 0) throw new DocumentNotFoundError(COLLECTION_NAME, id)
  }

  async deleteById(id: string): Promise<void> {
    const result = await this.collection.deleteOne({ _id: id })
    if (result.deletedCount === 0) throw new DocumentNotFoundError(COLLECTION_NAME, id)
  }

  /**
   * 은행 보관 아이템 뷰 — object.owner={type:'bank', id: bankAccountId}를 역참조한다.
   * owner.id 관례는 은행 계좌의 `_id`(bankAccountId)다.
   */
  async hydrateHoldings(bankAccountId: string): Promise<ObjectInstance[]> {
    return this.objects.findByOwner({ type: 'bank', id: bankAccountId })
  }
}
