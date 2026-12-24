import type { Collection, Db } from 'mongodb'
import { z } from 'zod'
import { VOTE_QUESTION_MAX, VOTE_QUESTION_TEXT_MAX } from 'shared'
import { readLimit, READ_TIMEOUT_MS, SINGLE_BATCH_SIZE } from './readLimit.js'

const AGENDA_COLLECTION = 'voteAgendas'
const BALLOT_COLLECTION = 'voteBallots'

/** 안건은 늘 0건 또는 1건이다 — 고정 `_id`(D8). */
const AGENDA_ID = 'current'

/** 지운 안건 가운데 가장 큰 revision을 남기는 문서의 고정 `_id`. 안건과 같은 컬렉션에 둔다. */
const LAST_REVISION_ID = 'lastRevision'

/** 안건·투표 문서의 현재 schemaVersion. */
const VOTE_SCHEMA_VERSION = 1

const revisionSchema = z.int().min(1)

/** 필터에 들어갈 캐릭터 id — 문자열만 통과시켜 operator 객체가 필터로 가지 않게 한다. */
const characterIdSchema = z.string().min(1)

/**
 * 안건 문서 경계 스키마(서버 전용). 와이어 스키마를 재사용하지 않는다 — 와이어를 좁히면 이미 저장된 문서를
 * 읽지 못한다(`memoRepository.ts` 선례). 제어 문자 같은 내용 검사는 안건 텍스트 해석기가 맡는다.
 */
const agendaDocSchema = z.strictObject({
  _id: z.literal(AGENDA_ID),
  schemaVersion: z.literal(VOTE_SCHEMA_VERSION),
  revision: revisionSchema,
  open: z.boolean(),
  questions: z.array(z.string().min(1).max(VOTE_QUESTION_TEXT_MAX)).min(1).max(VOTE_QUESTION_MAX),
  updatedAt: z.date(),
})

/** 지운 안건의 가장 큰 revision(서버 전용). 0건 또는 1건이고, 안건을 지울 때만 쓴다. */
const lastRevisionDocSchema = z.strictObject({
  _id: z.literal(LAST_REVISION_ID),
  schemaVersion: z.literal(VOTE_SCHEMA_VERSION),
  revision: revisionSchema,
})

/** 투표 문서 경계 스키마(서버 전용). 위와 같은 이유로 선택 형식을 와이어 `vote:cast`와 따로 적는다. */
const ballotDocSchema = z.strictObject({
  _id: characterIdSchema,
  schemaVersion: z.literal(VOTE_SCHEMA_VERSION),
  revision: revisionSchema,
  choices: z.string().regex(/^[A-G]{1,79}$/),
  castAt: z.date(),
})

type AgendaDoc = z.infer<typeof agendaDocSchema>
type LastRevisionDoc = z.infer<typeof lastRevisionDocSchema>
type BallotDoc = z.infer<typeof ballotDocSchema>

/** 현재 안건. `revision`은 교체할 때마다 1 오르고, 지웠다 새로 등록해도 이어진다(D10). */
export interface VoteAgenda {
  readonly revision: number
  readonly open: boolean
  readonly questions: readonly string[]
}

/** 투표 한 건. `choices`의 글자 하나가 문항 하나의 선택(A~G)이다. */
export interface VoteBallot {
  readonly revision: number
  readonly choices: string
  readonly castAt: Date
}

/** 게임 서버가 쓰는 저장소 면. */
export interface VoteStore {
  readAgenda(): Promise<VoteAgenda | null>
  readBallot(characterId: string): Promise<VoteBallot | null>
  writeBallot(characterId: string, revision: number, choices: string): Promise<void>
}

function toAgenda(raw: unknown): VoteAgenda {
  const { revision, open, questions } = agendaDocSchema.parse(raw)
  return { revision, open, questions }
}

function toBallot(raw: unknown): VoteBallot {
  const { revision, choices, castAt } = ballotDocSchema.parse(raw)
  return { revision, choices, castAt }
}

/**
 * 안건·투표 영속 저장소(vote-booth-ballot 스펙 §3.3).
 *
 * 원본의 `ISSUE` 파일이 `voteAgendas` 문서 한 건, `vote/<이름>_v` 파일(`command11.c:374-386`)이
 * 캐릭터마다 `voteBallots` 문서 한 건이다. 삭제된 캐릭터의 투표도 남겨 집계에 넣는다(D26).
 *
 * 쓰기는 주기 저장을 거치지 않고 즉시 한다. 읽기·쓰기 모두 경계 스키마로 검증하고 필터에는
 * 검증한 값만 넣는다(`persistence.md` 제약사항). 검증 실패는 throw다.
 */
export class VoteRepository implements VoteStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
    private readonly readTimeoutMs: number = READ_TIMEOUT_MS,
  ) {}

  private get agendas(): Collection<AgendaDoc> {
    return this.db.collection<AgendaDoc>(AGENDA_COLLECTION)
  }

  private get lastRevisions(): Collection<LastRevisionDoc> {
    return this.db.collection<LastRevisionDoc>(AGENDA_COLLECTION)
  }

  private get ballots(): Collection<BallotDoc> {
    return this.db.collection<BallotDoc>(BALLOT_COLLECTION)
  }

  /** 집계·정리용 revision 인덱스를 보장한다. createIndex는 멱등이다. */
  async init(): Promise<void> {
    await this.ballots.createIndex({ revision: 1 })
  }

  /** 현재 안건. 없으면 null. 캐시하지 않아 운영 변경이 다음 조회에 바로 보인다. */
  async readAgenda(): Promise<VoteAgenda | null> {
    const raw = await this.agendas.findOne({ _id: AGENDA_ID }, readLimit(this.readTimeoutMs))
    return raw === null ? null : toAgenda(raw)
  }

  /** 그 캐릭터의 투표. 지난 revision 투표일 수 있으므로 호출자가 revision을 비교한다(D10). */
  async readBallot(characterId: string): Promise<VoteBallot | null> {
    const raw = await this.ballots.findOne(
      { _id: characterIdSchema.parse(characterId) },
      readLimit(this.readTimeoutMs),
    )
    return raw === null ? null : toBallot(raw)
  }

  /** 투표를 바로 쓴다. 이미 있으면 문서를 통째로 덮어쓴다. */
  async writeBallot(characterId: string, revision: number, choices: string): Promise<void> {
    const doc = ballotDocSchema.parse({
      _id: characterId,
      schemaVersion: VOTE_SCHEMA_VERSION,
      revision,
      choices,
      castAt: this.now(),
    })
    await this.ballots.replaceOne({ _id: doc._id }, doc, { upsert: true })
  }

  /**
   * 안건을 다음 revision으로 등록·교체하고(진행 상태) 다른 revision의 투표를 지운다.
   *
   * 두 쓰기는 트랜잭션이 아니다. 사이에 들어온 옛 투표는 다음 교체·삭제가 지우고, 그 전까지는
   * 판정·집계가 revision으로 거른다(D10).
   *
   * 다음 revision은 현재 안건과 지운 안건(`lastRevision`)의 revision 가운데 큰 값 + 1이다. 그래서 삭제 뒤
   * 새로 등록해도 삭제 전 문항의 확정은 revision이 달라 거부된다. 안건이 없던 상태의 투표(삭제와 겹친 확정이
   * 남긴 것)는 등록 전에 모두 지운다.
   *
   * 한계: 등록·삭제를 동시에 돌리면 같은 revision이 다시 나올 수 있다 — 운영자는 한 번에 하나만 실행한다.
   */
  async replaceAgenda(
    questions: readonly string[],
  ): Promise<{ revision: number; removedBallots: number }> {
    const current = await this.readAgenda()
    const lastRevision = await this.readLastRevision()
    const doc = agendaDocSchema.parse({
      _id: AGENDA_ID,
      schemaVersion: VOTE_SCHEMA_VERSION,
      revision: Math.max(current?.revision ?? 0, lastRevision) + 1,
      open: true,
      questions,
      updatedAt: this.now(),
    })
    const orphans = current === null ? (await this.ballots.deleteMany({})).deletedCount : 0
    await this.agendas.replaceOne({ _id: AGENDA_ID }, doc, { upsert: true })
    const { deletedCount } = await this.ballots.deleteMany({ revision: { $ne: doc.revision } })
    return { revision: doc.revision, removedBallots: orphans + deletedCount }
  }

  /**
   * 진행·마감을 바꾸고 바뀐 안건을 돌려준다. 투표는 그대로 둔다(D11). 안건이 없으면 아무것도 쓰지 않고
   * null. 저장된 안건이 경계 스키마를 어기면 값은 바뀐 채 throw한다(`boardRepository.readAndCount`와 같다).
   */
  async setAgendaOpen(open: boolean): Promise<VoteAgenda | null> {
    const raw = await this.agendas.findOneAndUpdate(
      { _id: AGENDA_ID },
      { $set: { open: agendaDocSchema.shape.open.parse(open), updatedAt: this.now() } },
      { returnDocument: 'after' },
    )
    return raw === null ? null : toAgenda(raw)
  }

  /**
   * 안건 문서와 모든 투표 문서를 지운다. 지운 안건의 revision은 `lastRevision`에 남긴다.
   *
   * revision을 먼저 쓰므로 중간에 멈춰도 번호가 뒤로 가지 않고, 다시 실행하면 이어서 지운다.
   */
  async removeAgenda(): Promise<{ removed: boolean; removedBallots: number }> {
    await this.keepRevision()
    const agenda = await this.agendas.deleteOne({ _id: AGENDA_ID })
    const ballots = await this.ballots.deleteMany({})
    return { removed: agenda.deletedCount > 0, removedBallots: ballots.deletedCount }
  }

  /** 지운 안건의 가장 큰 revision. 지운 적이 없으면 0. */
  private async readLastRevision(): Promise<number> {
    const raw = await this.lastRevisions.findOne(
      { _id: LAST_REVISION_ID },
      readLimit(this.readTimeoutMs),
    )
    return raw === null ? 0 : lastRevisionDocSchema.parse(raw).revision
  }

  /**
   * 현재 안건의 revision까지 `lastRevision`을 올린다(내리지 않는다). 삭제는 스키마에 맞지 않는 안건의 유일한
   * 복구 방법이므로 `revision` 한 필드만 보고, 안건이 없거나 그 값이 틀리면 아무것도 쓰지 않는다.
   */
  private async keepRevision(): Promise<void> {
    const raw = await this.agendas.findOne(
      { _id: AGENDA_ID },
      { projection: { revision: 1 }, ...readLimit(this.readTimeoutMs) },
    )
    const revision = revisionSchema.safeParse(raw?.revision)
    if (!revision.success) return
    await this.lastRevisions.updateOne(
      { _id: LAST_REVISION_ID },
      { $max: { revision: revision.data }, $setOnInsert: { schemaVersion: VOTE_SCHEMA_VERSION } },
      { upsert: true },
    )
  }

  /** 그 revision의 투표 전부(집계용). */
  async listBallots(revision: number): Promise<readonly VoteBallot[]> {
    const docs = await this.ballots
      .find(
        { revision: revisionSchema.parse(revision) },
        { ...readLimit(this.readTimeoutMs), batchSize: SINGLE_BATCH_SIZE },
      )
      .toArray()
    return docs.map(toBallot)
  }

  /** revision을 가리지 않은 투표 수 — 교체·삭제 미리 보기용. */
  async countBallots(): Promise<number> {
    return this.ballots.countDocuments({}, readLimit(this.readTimeoutMs))
  }
}
