import { ObjectId, type Collection, type Db, type Filter } from 'mongodb'
import { z } from 'zod'
import { CHARACTER_NAME_MAX, MEMO_LINE_MAX_BYTES, MEMO_READ_LIMIT, legacyBytesSchema } from 'shared'
import { readLimit, READ_TIMEOUT_MS } from './readLimit.js'

const COLLECTION_NAME = 'memos'

/** 메모 문서의 현재 schemaVersion. insertMemo가 새 문서에 싣는다. */
const MEMO_SCHEMA_VERSION = 1

/**
 * 메모 문서 경계 스키마(서버 전용).
 *
 * 와이어 `memoTextSchema`를 재사용하지 않는다: 저장 경계는 구조·길이만 보고 본문·이름의 금지
 * 문자를 검사하지 않는다. 와이어 금지 집합을 넓혀도 저장된 문서의 로드가 깨지지 않게 하기
 * 위해서다(#338). 금지 문자 정규화는 송출 단계가 맡는다.
 */
const memoDocSchema = z.strictObject({
  _id: z.string().min(1),
  schemaVersion: z.literal(MEMO_SCHEMA_VERSION),
  recipientId: z.string().min(1),
  senderId: z.string().min(1),
  senderName: z.string().min(1).max(CHARACTER_NAME_MAX),
  sentAt: z.date(),
  text: legacyBytesSchema(MEMO_LINE_MAX_BYTES, '메모 본문').min(1),
})

type MemoDoc = z.infer<typeof memoDocSchema>

/** insertMemo 입력 — `_id`·`schemaVersion`은 저장소가 채운다. */
export type MemoInsert = Omit<MemoDoc, '_id' | 'schemaVersion'>

/** listForRecipient가 돌려주는 메모 한 건. */
export type Memo = Readonly<Omit<MemoDoc, 'schemaVersion' | 'recipientId'>>

/** 필터에 들어갈 캐릭터 id(받는 사람·보낸이) — 문자열만 통과시켜 operator 객체가 필터로 가지 않게 한다. */
const characterIdSchema = z.string().min(1)

/** 삭제 필터에 들어갈 메모 id 목록 — 한 번에 읽는 최대 건수까지만 받는다. */
const deliveredIdsSchema = z.array(z.string().min(1)).min(1).max(MEMO_READ_LIMIT)

/**
 * 메모 영속 저장소 — 메모 한 건 = `memos` 문서 하나(offline-memo-notes 스펙 §3.5).
 *
 * 원본은 받는 사람 이름 파일에 메모를 덧붙이고 다음 접속 때 보여 준 뒤 파일째 지웠다
 * (`command12.c:84-149`, `player.c:243-248`). 포트는 보낸 `_id`만 지워 그 사이 들어온 메모를 남긴다.
 *
 * 쓰기는 주기 저장을 거치지 않고 즉시 한다 — `insertMemo`가 풀리면 문서가 이미 컬렉션에 있다.
 * 필터에는 검증한 서버 값만 넣는다(`persistence.md` 제약사항). 검증 실패는 throw다.
 */
export class MemoRepository {
  constructor(
    private readonly db: Db,
    private readonly newId: () => string = () => new ObjectId().toHexString(),
    private readonly readTimeoutMs: number = READ_TIMEOUT_MS,
  ) {}

  private get collection(): Collection<MemoDoc> {
    return this.db.collection<MemoDoc>(COLLECTION_NAME)
  }

  private filterFor(recipientId: string): Filter<MemoDoc> {
    return { recipientId: characterIdSchema.parse(recipientId) }
  }

  /** 받는 사람별 정렬 조회 인덱스를 보장한다. createIndex는 멱등이다. */
  async init(): Promise<void> {
    await this.collection.createIndex({ recipientId: 1, sentAt: 1, _id: 1 })
  }

  /** 메모 한 건을 검증한 뒤 바로 넣는다. */
  async insertMemo(memo: MemoInsert): Promise<void> {
    const doc = memoDocSchema.parse({
      ...memo,
      _id: this.newId(),
      schemaVersion: MEMO_SCHEMA_VERSION,
    })
    await this.collection.insertOne(doc)
  }

  /** 받는 사람의 메모 수. */
  async countForRecipient(recipientId: string): Promise<number> {
    return this.collection.countDocuments(
      this.filterFor(recipientId),
      readLimit(this.readTimeoutMs),
    )
  }

  /** 한 보낸이가 그 받는 사람 앞에 남긴 메모 수. */
  async countFromSender(recipientId: string, senderId: string): Promise<number> {
    return this.collection.countDocuments(
      {
        ...this.filterFor(recipientId),
        senderId: characterIdSchema.parse(senderId),
      },
      readLimit(this.readTimeoutMs),
    )
  }

  /** 받는 사람의 메모를 남긴 시각·`_id` 오름차순으로 최대 MEMO_READ_LIMIT건 돌려준다. */
  async listForRecipient(recipientId: string): Promise<Memo[]> {
    const docs = await this.collection
      .find(this.filterFor(recipientId), readLimit(this.readTimeoutMs))
      .sort({ sentAt: 1, _id: 1 })
      .limit(MEMO_READ_LIMIT)
      .toArray()
    return docs.map((raw) => {
      const { _id, senderId, senderName, sentAt, text } = memoDocSchema.parse(raw)
      return { _id, senderId, senderName, sentAt, text }
    })
  }

  /** 받는 사람 앞 메모 중 목록의 `_id`만 지운다. 조회 뒤 새로 들어온 메모는 남는다. */
  async deleteDelivered(recipientId: string, ids: readonly string[]): Promise<void> {
    await this.collection.deleteMany({
      ...this.filterFor(recipientId),
      _id: { $in: deliveredIdsSchema.parse(ids) },
    })
  }
}
