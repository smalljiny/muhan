import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { Collection, type Db } from 'mongodb'
import { VOTE_QUESTION_MAX, VOTE_QUESTION_TEXT_MAX } from 'shared'
import { VoteRepository } from './voteRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'

const NOW = new Date(Date.UTC(2026, 11, 22, 0, 0, 0))

type RawDoc = { _id: string } & Record<string, unknown>

const AGENDA_DOC: RawDoc = {
  _id: 'current',
  schemaVersion: 1,
  revision: 1,
  open: true,
  questions: ['첫째'],
  updatedAt: NOW,
}

const BALLOT_DOC: RawDoc = {
  _id: 'char-a',
  schemaVersion: 1,
  revision: 1,
  choices: 'A',
  castAt: NOW,
}

describe('VoteRepository (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: VoteRepository

  const agendas = () => db.collection<RawDoc>('voteAgendas')
  const ballots = () => db.collection<RawDoc>('voteBallots')

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_vote_repo_test')
    db = harness.db
    repo = new VoteRepository(db, () => NOW)
    await repo.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await Promise.all([agendas().deleteMany({}), ballots().deleteMany({})])
  })

  describe('init', () => {
    it('다시 호출해도 성공하고 voteBallots의 { revision: 1 } 인덱스가 정확히 하나다', async () => {
      await repo.init()

      const indexes = (await ballots().listIndexes().toArray()) as Array<{
        key: Record<string, number>
      }>
      const keys = indexes.map((index) => JSON.stringify(index.key))
      expect(keys.filter((key) => key === JSON.stringify({ revision: 1 }))).toHaveLength(1)
    })
  })

  describe('readAgenda', () => {
    it('안건 문서가 없으면 null이다(원본 ISSUE 파일 없음, command11.c:207-212)', async () => {
      expect(await repo.readAgenda()).toBeNull()
    })

    it.each<{ name: string; patch: Record<string, unknown> }>([
      { name: '모르는 schemaVersion', patch: { schemaVersion: 2 } },
      { name: 'revision 0', patch: { revision: 0 } },
      { name: '정수가 아닌 revision', patch: { revision: 1.5 } },
      { name: '불리언이 아닌 open', patch: { open: 'yes' } },
      { name: '빈 문항 목록', patch: { questions: [] } },
      { name: '여분 키', patch: { extra: 1 } },
    ])('$name인 문서를 읽으면 throw한다', async ({ patch }) => {
      await agendas().insertOne({ ...AGENDA_DOC, ...patch })

      await expect(repo.readAgenda()).rejects.toThrow()
    })
  })

  describe('replaceAgenda', () => {
    it('첫 등록은 revision 1이고 진행 중인 문서 한 건을 즉시 쓴다', async () => {
      expect(await repo.replaceAgenda(['첫째', ' 둘째 '])).toEqual({
        revision: 1,
        removedBallots: 0,
      })

      expect(await agendas().find().toArray()).toEqual([
        { ...AGENDA_DOC, questions: ['첫째', ' 둘째 '] },
      ])
      expect(await repo.readAgenda()).toEqual({
        revision: 1,
        open: true,
        questions: ['첫째', ' 둘째 '],
      })
    })

    it('교체하면 revision이 1 오르고 다시 진행 중이 되며 이전 투표를 지운 수를 돌려준다(D10)', async () => {
      await repo.replaceAgenda(['옛 문항'])
      await repo.writeBallot('char-a', 1, 'A')
      await repo.writeBallot('char-b', 1, 'B')
      await repo.setAgendaOpen(false)

      expect(await repo.replaceAgenda(['새 문항'])).toEqual({ revision: 2, removedBallots: 2 })

      expect(await repo.readAgenda()).toEqual({ revision: 2, open: true, questions: ['새 문항'] })
      expect(await agendas().countDocuments()).toBe(1)
      expect(await ballots().countDocuments()).toBe(0)
    })

    it('새 revision과 같은 투표는 지우지 않는다', async () => {
      await repo.replaceAgenda(['옛 문항'])
      await repo.writeBallot('char-a', 1, 'A')
      await repo.writeBallot('char-b', 2, 'B')

      expect(await repo.replaceAgenda(['새 문항'])).toEqual({ revision: 2, removedBallots: 1 })
      expect(await repo.readBallot('char-b')).not.toBeNull()
    })

    it('안건이 없을 때 남아 있던 투표는 새 revision과 같아도 지운다', async () => {
      await repo.replaceAgenda(['옛 문항'])
      await repo.removeAgenda()
      // 삭제와 겹친 확정이 남긴 투표.
      await repo.writeBallot('char-a', 1, 'A')

      expect(await repo.replaceAgenda(['새 문항'])).toEqual({ revision: 2, removedBallots: 1 })
      expect(await repo.countBallots()).toBe(0)
    })

    it('문항 수·길이 상한까지 저장한다', async () => {
      const questions = Array.from({ length: VOTE_QUESTION_MAX }, () =>
        '가'.repeat(VOTE_QUESTION_TEXT_MAX),
      )
      await repo.replaceAgenda(questions)

      expect((await repo.readAgenda())?.questions).toEqual(questions)
    })

    it.each<{ name: string; questions: string[] }>([
      { name: '문항 0개', questions: [] },
      { name: '문항 80개', questions: Array.from({ length: VOTE_QUESTION_MAX + 1 }, () => '가') },
      { name: '빈 문항', questions: [''] },
      { name: '501자 문항', questions: ['가'.repeat(VOTE_QUESTION_TEXT_MAX + 1)] },
    ])('$name은 throw하고 기존 안건과 투표를 그대로 둔다', async ({ questions }) => {
      await repo.replaceAgenda(['옛 문항'])
      await repo.writeBallot('char-a', 1, 'A')

      await expect(repo.replaceAgenda(questions)).rejects.toThrow()

      expect(await repo.readAgenda()).toEqual({ revision: 1, open: true, questions: ['옛 문항'] })
      expect(await repo.countBallots()).toBe(1)
    })
  })

  describe('setAgendaOpen', () => {
    it('안건이 없으면 null이고 문서를 만들지 않는다', async () => {
      expect(await repo.setAgendaOpen(true)).toBeNull()
      expect(await agendas().countDocuments()).toBe(0)
    })

    it('마감·재개가 진행 여부만 바꾸고 바뀐 안건을 돌려주며 투표를 남긴다(D11)', async () => {
      const closed = { revision: 1, open: false, questions: ['첫째'] }
      const opened = { ...closed, open: true }
      await repo.replaceAgenda(['첫째'])
      await repo.writeBallot('char-a', 1, 'A')

      expect(await repo.setAgendaOpen(false)).toEqual(closed)
      expect(await repo.readAgenda()).toEqual(closed)
      // 이미 마감된 안건을 다시 마감해도 그 안건을 돌려준다.
      expect(await repo.setAgendaOpen(false)).toEqual(closed)
      expect(await repo.setAgendaOpen(true)).toEqual(opened)
      expect(await repo.readAgenda()).toEqual(opened)
      expect(await repo.countBallots()).toBe(1)
    })

    it('바꾼 시각을 updatedAt에 싣는다', async () => {
      const later = new Date(NOW.getTime() + 60_000)
      await repo.replaceAgenda(['첫째'])

      await new VoteRepository(db, () => later).setAgendaOpen(false)

      expect(await agendas().findOne()).toEqual({ ...AGENDA_DOC, open: false, updatedAt: later })
    })

    it('저장된 안건이 스키마를 어기면 값은 바뀐 채 throw한다', async () => {
      await agendas().insertOne({ ...AGENDA_DOC, extra: 1 })

      await expect(repo.setAgendaOpen(false)).rejects.toThrow()

      expect(await agendas().findOne()).toEqual({ ...AGENDA_DOC, extra: 1, open: false })
    })
  })

  describe('removeAgenda', () => {
    it('안건과 모든 revision의 투표를 지우고 지운 수를 돌려준다', async () => {
      await repo.replaceAgenda(['첫째'])
      await repo.writeBallot('char-a', 1, 'A')
      await repo.writeBallot('char-b', 7, 'B')

      expect(await repo.removeAgenda()).toEqual({ removed: true, removedBallots: 2 })

      expect(await agendas().countDocuments({ _id: 'current' })).toBe(0)
      expect(await ballots().countDocuments()).toBe(0)
    })

    it('안건이 없으면 removed가 false다', async () => {
      expect(await repo.removeAgenda()).toEqual({ removed: false, removedBallots: 0 })
    })
  })

  describe('지운 안건의 번호(vote-revision-continuity 스펙 §3.1)', () => {
    const LAST_REVISION_DOC: RawDoc = { _id: 'lastRevision', schemaVersion: 1, revision: 3 }
    const lastRevision = () => agendas().findOne({ _id: 'lastRevision' })

    it('3번 안건을 지우고 등록하면 4번이고, 그 번호로 남아 있던 투표도 지운다', async () => {
      await agendas().insertOne({ ...AGENDA_DOC, revision: 3 })
      await repo.removeAgenda()
      expect(await lastRevision()).toEqual(LAST_REVISION_DOC)
      await repo.writeBallot('char-a', 4, 'A')

      expect(await repo.replaceAgenda(['새 문항'])).toEqual({ revision: 4, removedBallots: 1 })
      // 등록은 남긴 번호를 고치지 않는다(D2).
      expect(await lastRevision()).toEqual(LAST_REVISION_DOC)
      expect(await repo.replaceAgenda(['또 새 문항'])).toMatchObject({ revision: 5 })
    })

    it('등록하지 않고 두 번 지워도 번호가 내려가지 않는다', async () => {
      await agendas().insertOne({ ...AGENDA_DOC, revision: 3 })
      await repo.removeAgenda()

      expect(await repo.removeAgenda()).toEqual({ removed: false, removedBallots: 0 })

      expect(await repo.replaceAgenda(['새 문항'])).toMatchObject({ revision: 4 })
    })

    it('남긴 번호보다 작은 안건을 지워도 번호가 내려가지 않는다', async () => {
      await agendas().insertMany([LAST_REVISION_DOC, AGENDA_DOC])

      await repo.removeAgenda()

      expect(await lastRevision()).toEqual(LAST_REVISION_DOC)
    })

    it('안건이 없을 때 지우면 lastRevision 문서를 만들지 않고 다음 등록은 1번이다', async () => {
      await repo.removeAgenda()

      expect(await agendas().countDocuments()).toBe(0)
      expect(await repo.replaceAgenda(['첫째'])).toMatchObject({ revision: 1 })
    })

    it.each<{ name: string; patch: Record<string, unknown>; next: number }>([
      { name: '여분 키가 있고 revision이 5', patch: { revision: 5, extra: 1 }, next: 6 },
      { name: 'revision이 0', patch: { revision: 0 }, next: 4 },
      { name: 'revision이 정수가 아님', patch: { revision: 7.5 }, next: 4 },
      { name: 'revision이 문자열', patch: { revision: '9' }, next: 4 },
      { name: 'revision이 null', patch: { revision: null }, next: 4 },
    ])('깨진 안건($name)도 지우고 다음 번호는 $next이다', async ({ patch, next }) => {
      await agendas().insertMany([LAST_REVISION_DOC, { ...AGENDA_DOC, ...patch }])

      expect(await repo.removeAgenda()).toEqual({ removed: true, removedBallots: 0 })

      expect(await repo.replaceAgenda(['새 문항'])).toMatchObject({ revision: next })
    })

    it('번호를 쓴 뒤 안건 삭제가 실패해도 다시 지우고 등록하면 번호가 더 크다', async () => {
      await agendas().insertOne({ ...AGENDA_DOC, revision: 3 })
      const deleteOne = vi
        .spyOn(Collection.prototype, 'deleteOne')
        .mockRejectedValueOnce(new Error('삭제 실패'))
      try {
        await expect(repo.removeAgenda()).rejects.toThrow('삭제 실패')
      } finally {
        deleteOne.mockRestore()
      }
      expect(await repo.readAgenda()).toMatchObject({ revision: 3 })
      expect(await lastRevision()).toEqual(LAST_REVISION_DOC)

      expect(await repo.removeAgenda()).toMatchObject({ removed: true })
      expect(await repo.replaceAgenda(['새 문항'])).toMatchObject({ revision: 4 })
    })

    it.each<{ name: string; patch: Record<string, unknown> }>([
      { name: '모르는 schemaVersion', patch: { schemaVersion: 2 } },
      { name: 'revision 0', patch: { revision: 0 } },
      { name: '여분 키', patch: { extra: 1 } },
    ])('lastRevision 문서가 $name이면 등록이 던지고 안건을 쓰지 않는다', async ({ patch }) => {
      await agendas().insertOne({ ...LAST_REVISION_DOC, ...patch })
      await repo.writeBallot('char-a', 1, 'A')

      await expect(repo.replaceAgenda(['새 문항'])).rejects.toThrow()

      expect(await agendas().countDocuments({ _id: 'current' })).toBe(0)
      expect(await repo.countBallots()).toBe(1)
    })

    it('lastRevision 문서만 있으면 readAgenda는 null이다', async () => {
      await agendas().insertOne(LAST_REVISION_DOC)

      expect(await repo.readAgenda()).toBeNull()
    })
  })

  describe('writeBallot · readBallot', () => {
    it('투표가 없으면 null이다', async () => {
      expect(await repo.readBallot('char-a')).toBeNull()
    })

    it('Promise가 풀린 직후 문서가 컬렉션에 있다(SaveEngine 없이 즉시 쓰기)', async () => {
      await repo.writeBallot('char-a', 2, 'ABG')

      expect(await ballots().find().toArray()).toEqual([
        { ...BALLOT_DOC, revision: 2, choices: 'ABG' },
      ])
      expect(await repo.readBallot('char-a')).toEqual({ revision: 2, choices: 'ABG', castAt: NOW })
    })

    it('T15 — 다시 투표하면 한 문서를 덮어쓴다(command11.c:384, 꼬리를 남기지 않는다)', async () => {
      await repo.writeBallot('char-a', 2, 'AAA')
      await repo.writeBallot('char-a', 2, 'BBB')

      expect(await ballots().find().toArray()).toEqual([
        { ...BALLOT_DOC, revision: 2, choices: 'BBB' },
      ])
    })

    it('시계를 주입하지 않으면 현재 시각을 싣는다', async () => {
      const before = Date.now()
      await new VoteRepository(db).writeBallot('char-a', 1, 'A')

      const castAt = (await repo.readBallot('char-a'))?.castAt.getTime() ?? 0
      expect(castAt).toBeGreaterThanOrEqual(before)
      expect(castAt).toBeLessThanOrEqual(Date.now())
    })

    it('79자 선택을 저장한다(T23, command11.c:242)', async () => {
      const choices = 'G'.repeat(VOTE_QUESTION_MAX)
      await repo.writeBallot('char-a', 1, choices)

      expect((await repo.readBallot('char-a'))?.choices).toBe(choices)
    })

    it.each<{ name: string; args: [string, number, string] }>([
      { name: '빈 characterId', args: ['', 1, 'A'] },
      { name: '객체 characterId', args: [{ $ne: '' } as unknown as string, 1, 'A'] },
      { name: 'revision 0', args: ['char-a', 0, 'A'] },
      { name: '정수가 아닌 revision', args: ['char-a', 1.5, 'A'] },
      { name: '빈 선택', args: ['char-a', 1, ''] },
      { name: '소문자 선택', args: ['char-a', 1, 'a'] },
      { name: '범위 밖 선택', args: ['char-a', 1, 'H'] },
      { name: '80자 선택', args: ['char-a', 1, 'A'.repeat(VOTE_QUESTION_MAX + 1)] },
    ])('$name은 throw하고 아무것도 쓰지 않는다', async ({ args }) => {
      await expect(repo.writeBallot(...args)).rejects.toThrow()
      expect(await ballots().countDocuments()).toBe(0)
    })

    it('객체 characterId로 읽으면 throw한다(필터 주입 방지)', async () => {
      await repo.writeBallot('char-a', 1, 'A')

      await expect(repo.readBallot({ $ne: '' } as unknown as string)).rejects.toThrow()
    })

    it.each<{ name: string; patch: Record<string, unknown> }>([
      { name: '모르는 schemaVersion', patch: { schemaVersion: 2 } },
      { name: '형식이 틀린 choices', patch: { choices: 'AZ' } },
      { name: '날짜가 아닌 castAt', patch: { castAt: '2026-12-22' } },
      { name: '여분 키', patch: { extra: 1 } },
    ])('$name인 문서를 읽으면 throw한다', async ({ patch }) => {
      await ballots().insertOne({ ...BALLOT_DOC, ...patch })

      await expect(repo.readBallot('char-a')).rejects.toThrow()
      await expect(repo.listBallots(1)).rejects.toThrow()
    })
  })

  describe('listBallots · countBallots', () => {
    it('listBallots는 그 revision의 투표만, countBallots는 모든 투표를 센다', async () => {
      await repo.writeBallot('char-a', 1, 'A')
      await repo.writeBallot('char-b', 2, 'B')
      await repo.writeBallot('char-c', 2, 'C')

      const listed = await repo.listBallots(2)
      expect(listed).toHaveLength(2)
      expect(listed).toEqual(
        expect.arrayContaining([
          { revision: 2, choices: 'B', castAt: NOW },
          { revision: 2, choices: 'C', castAt: NOW },
        ]),
      )
      expect(await repo.listBallots(3)).toEqual([])
      expect(await repo.countBallots()).toBe(3)
    })

    it('투표가 없으면 0건이다', async () => {
      expect(await repo.countBallots()).toBe(0)
    })

    it('객체 revision은 throw한다(필터 주입 방지)', async () => {
      await expect(repo.listBallots({ $gt: 0 } as unknown as number)).rejects.toThrow()
    })
  })
})
