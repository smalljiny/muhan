import { ObjectId, type Collection, type Db, type Filter } from 'mongodb'
import { z } from 'zod'
import {
  CHARACTER_NAME_MAX,
  MAILBOX_READ_LIMIT,
  MAIL_LINE_MAX_BYTES,
  MAIL_MAX_LINES,
  legacyBytesSchema,
} from 'shared'
import { readLimit, READ_TIMEOUT_MS } from './readLimit.js'

const COLLECTION_NAME = 'mails'

/** 편지 문서의 현재 schemaVersion. insertLetter가 새 문서에 싣는다. */
const MAIL_LETTER_SCHEMA_VERSION = 1

/**
 * 저장용 편지 줄 — 원본 바이트 폭 79 이하인 문자열(빈 줄 허용).
 *
 * 와이어 `mailLineSchema`를 재사용하지 않는다: 저장 경계는 구조·길이만 보고 금지 문자 검사
 * (`containsForbiddenChatChars`)를 하지 않는다. 와이어 금지 집합을 넓혀도 이미 저장된 문서의
 * 로드가 깨지지 않게 하기 위해서다(#338). 금지 문자 정규화는 송출 단계(readMail)가 맡는다.
 */
const storedMailLineSchema = legacyBytesSchema(MAIL_LINE_MAX_BYTES, '편지 줄')

/**
 * 편지 문서 경계 스키마(서버 전용). senderName도 이름 금지 문자를 검사하지 않고 길이만 본다(#338).
 */
const mailLetterDocSchema = z.strictObject({
  _id: z.string().min(1),
  schemaVersion: z.literal(MAIL_LETTER_SCHEMA_VERSION),
  recipientId: z.string().min(1),
  senderId: z.string().min(1),
  senderName: z.string().min(1).max(CHARACTER_NAME_MAX),
  sentAt: z.date(),
  lines: z.array(storedMailLineSchema).min(1).max(MAIL_MAX_LINES),
})

/**
 * latestSentAt이 돌려줄 시각 — 편지 문서의 날짜 규칙에 1970년 이후 조건을 더한다.
 * 이 값을 싣는 `finger:result` 스키마가 0 이상의 정수(epoch ms)만 받기 때문이다.
 */
const latestSentAtSchema = mailLetterDocSchema.shape.sentAt.min(new Date(0))

type MailLetterDoc = z.infer<typeof mailLetterDocSchema>

/** insertLetter 입력 — `_id`·`schemaVersion`은 저장소가 채운다. */
export type MailLetterInsert = Omit<MailLetterDoc, '_id' | 'schemaVersion'>

/** listForRecipient가 돌려주는 편지 한 통. */
export interface MailLetter {
  readonly _id: string
  readonly senderId: string
  readonly senderName: string
  readonly sentAt: Date
  readonly lines: string[]
}

/** 필터에 들어갈 캐릭터 id(받는 사람·보낸이) — 문자열만 통과시켜 operator 객체가 필터로 가지 않게 한다. */
const characterIdSchema = z.string().min(1)

/** 삭제 필터에 들어갈 편지 id 목록 — 비지 않은 문자열만, 한 번에 읽는 최대 통수까지만 받는다. */
const letterIdsSchema = z.array(z.string().min(1)).min(1).max(MAILBOX_READ_LIMIT)

/**
 * 우편 영속 저장소 — 편지 한 통 = `mails` 문서 하나(post-office-mail D2·D3).
 *
 * 원본은 받는 사람 이름 파일(`POSTPATH/<이름>`)에 편지를 이어 썼다(`post.c:28-194`). 포트는
 * 이어 쓰기 대신 통마다 문서를 넣고, 받는 사람별로 보낸 시각 순 조회·개수·일괄 삭제·고른 편지 삭제를 한다.
 *
 * 쓰기는 SaveEngine 밖에서 즉시 한다 — `insertLetter`가 풀리면 문서가 이미 컬렉션에 있다.
 * 넣기 전에 경계 스키마로 검증해 잘못된 문서는 쓰기 전에 throw한다(`bankRepository` 관례).
 *
 * 필터에는 검증한 값만 넣는다(`persistence.md` 제약사항): 모든 메서드가 `recipientId`를,
 * `countFromSender`는 `senderId`도 비지 않은 문자열로 검증한 뒤 필터에 쓴다. 사용자가 준 값은
 * `deleteLetters`의 편지 id뿐이다. 검증한 문자열로만 `_id`의 `$in`에 들어가고, 받는 사람 조건이 늘 함께
 * 걸려 남의 편지에 닿지 않는다.
 *
 * 인덱스 수명주기는 이 저장소가 담당한다 — init()이 `{ recipientId, sentAt, _id }` 인덱스를 보장한다.
 */
export class MailRepository {
  constructor(
    private readonly db: Db,
    private readonly newId: () => string = () => new ObjectId().toHexString(),
    private readonly readTimeoutMs: number = READ_TIMEOUT_MS,
  ) {}

  private get collection(): Collection<MailLetterDoc> {
    return this.db.collection<MailLetterDoc>(COLLECTION_NAME)
  }

  private filterFor(recipientId: string): Filter<MailLetterDoc> {
    return { recipientId: characterIdSchema.parse(recipientId) }
  }

  /** 받는 사람별 정렬 조회 인덱스를 보장한다. createIndex는 멱등이다. */
  async init(): Promise<void> {
    await this.collection.createIndex({ recipientId: 1, sentAt: 1, _id: 1 })
  }

  /** 편지 한 통을 검증한 뒤 바로 넣는다. */
  async insertLetter(letter: MailLetterInsert): Promise<void> {
    const doc = mailLetterDocSchema.parse({
      ...letter,
      _id: this.newId(),
      schemaVersion: MAIL_LETTER_SCHEMA_VERSION,
    })
    await this.collection.insertOne(doc)
  }

  /** 받는 사람의 편지를 보낸 시각·`_id` 오름차순으로 최대 MAILBOX_READ_LIMIT통 돌려준다. */
  async listForRecipient(recipientId: string): Promise<MailLetter[]> {
    const docs = await this.collection
      .find(this.filterFor(recipientId), readLimit(this.readTimeoutMs))
      .sort({ sentAt: 1, _id: 1 })
      .limit(MAILBOX_READ_LIMIT)
      .toArray()
    return docs.map((raw) => {
      const doc = mailLetterDocSchema.parse(raw)
      return {
        _id: doc._id,
        senderId: doc.senderId,
        senderName: doc.senderName,
        sentAt: doc.sentAt,
        lines: doc.lines,
      }
    })
  }

  /** 받는 사람에게 편지가 한 통이라도 있는지. */
  async hasLetters(recipientId: string): Promise<boolean> {
    const doc = await this.collection.findOne(this.filterFor(recipientId), {
      projection: { _id: 1 },
      ...readLimit(this.readTimeoutMs),
    })
    return doc !== null
  }

  /**
   * 가장 최근 편지의 보낸 시각(epoch ms, 0 이상). 없으면 null. init()의 인덱스를 역방향으로 읽는다.
   * 그 편지의 시각이 날짜가 아니거나 1970년 이전이면 편지가 없는 것으로 보지 않고 throw한다.
   */
  async latestSentAt(recipientId: string): Promise<number | null> {
    const doc = await this.collection.findOne(this.filterFor(recipientId), {
      sort: { sentAt: -1, _id: -1 },
      projection: { sentAt: 1 },
      ...readLimit(this.readTimeoutMs),
    })
    return doc === null ? null : latestSentAtSchema.parse(doc.sentAt).getTime()
  }

  /** 받는 사람의 편지 수. */
  async countForRecipient(recipientId: string): Promise<number> {
    return this.collection.countDocuments(
      this.filterFor(recipientId),
      readLimit(this.readTimeoutMs),
    )
  }

  /** 한 보낸이가 그 받는 사람 앞에 보낸 편지 수. */
  async countFromSender(recipientId: string, senderId: string): Promise<number> {
    return this.collection.countDocuments(
      {
        ...this.filterFor(recipientId),
        senderId: characterIdSchema.parse(senderId),
      },
      readLimit(this.readTimeoutMs),
    )
  }

  /** 받는 사람의 편지를 모두 지운다. 0통이어도 성공한다. */
  async deleteAllForRecipient(recipientId: string): Promise<void> {
    await this.collection.deleteMany(this.filterFor(recipientId))
  }

  /**
   * 받는 사람의 편지 중 `letterIds`의 편지만 지운다. 남의 편지나 없는 편지의 id는 조용히 지나간다.
   * 빈 목록은 throw한다 — 모두 지우기(`deleteAllForRecipient`)와 메서드를 나눠, 빠진 인자가 모두 지우기가 되지 않는다.
   */
  async deleteLetters(recipientId: string, letterIds: readonly string[]): Promise<void> {
    await this.collection.deleteMany({
      ...this.filterFor(recipientId),
      _id: { $in: letterIdsSchema.parse(letterIds) },
    })
  }
}
