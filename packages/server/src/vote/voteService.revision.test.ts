import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { VOTE_TEXT } from 'shared'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { VoteRepository } from '../repo/voteRepository.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { RELECT } from '../world/roomFlags.js'
import { castVote, openVote, type VoteServiceDeps } from './voteService.js'

/** 안건을 지웠다 새로 올린 뒤의 확정(vote-revision-continuity 스펙 §3.1) — 실제 저장소로 본다. */

const VOTER = 'vote-revision-voter'
const BOOTH = 1999

describe('투표 흐름 — 안건 삭제 뒤 새 등록 (실 Mongo)', () => {
  let harness: MongoTestDb
  let votes: VoteRepository
  let deps: VoteServiceDeps

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_vote_revision_test')
    votes = new VoteRepository(harness.db)
    const liveRegistry = createLiveCharacterRegistry()
    liveRegistry.register({
      // 21세가 되는 누적 초(3일)를 줘 나이 게이트를 통과한다.
      character: makeCharacter({ _id: VOTER, playedSeconds: 3 * 86_400, currentRoom: BOOTH }),
      inventory: [],
    })
    const booth = makeRoom({ roomId: BOOTH, flags: roomFlags(RELECT) })
    deps = {
      liveRegistry,
      resolveRoomById: (roomId) => (roomId === BOOTH ? booth : undefined),
      store: votes,
    }
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await Promise.all(
      ['voteAgendas', 'voteBallots'].map((name) => harness.db.collection(name).deleteMany({})),
    )
  })

  it('지우기 전에 받은 문항의 확정은 문항 수가 같아도 거부하고 투표를 남기지 않는다', async () => {
    await votes.replaceAgenda(['옛 첫째', '옛 둘째'])
    expect(await openVote(deps, VOTER)).toMatchObject({
      kind: 'done',
      event: { type: 'vote:composing', revision: 1 },
    })
    await votes.removeAgenda()
    await votes.replaceAgenda(['새 첫째', '새 둘째'])

    expect(await castVote(deps, VOTER, { revision: 1, choices: 'AB' })).toEqual({
      kind: 'rejected',
      message: VOTE_TEXT.agendaChanged,
    })
    expect(VOTE_TEXT.agendaChanged).toBe('투표 안건이 바뀌었습니다. 다시 투표하세요.')
    expect(await votes.countBallots()).toBe(0)
  })

  it('새 안건의 문항을 다시 받으면 그 번호로 확정된다', async () => {
    await votes.replaceAgenda(['옛 문항'])
    await votes.removeAgenda()
    const { revision } = await votes.replaceAgenda(['새 문항'])

    expect(await openVote(deps, VOTER)).toMatchObject({ kind: 'done', event: { revision } })
    expect(await castVote(deps, VOTER, { revision, choices: 'A' })).toEqual({
      kind: 'done',
      event: { type: 'vote:recorded' },
    })
    expect(await votes.readBallot(VOTER)).toMatchObject({ revision, choices: 'A' })
  })
})
