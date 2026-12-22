import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { ClientCommand, ServerEvent } from 'shared'
import { resetConfigForTests } from '../config/env.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { VoteRepository } from '../repo/voteRepository.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { RELECT } from '../world/roomFlags.js'
import { DEFAULT_TEST_ORIGIN } from './wsTestClient.testutil.js'
import {
  buildMongoSocketApp,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 투표 라이브 월드 통합 테스트(vote-booth-ballot 스펙 §3.11 실소켓 1~5) — 실 소켓·실 Mongo 하네스에 투표
 * 저장소(`VoteRepository`)를 얹고 프로덕션 조립 경로(`buildApp` → `vote:open`·`vote:cast`)를 탄다.
 */

const BOOTH = 1999
const PLAIN = 1
const VOTER = 'vote-live-voter'
const YOUNG = 'vote-live-young'
const OUTSIDER = 'vote-live-outsider'
const QUESTIONS = ['첫째 a) 예  b) 아니오', '둘째 a) 예  b) 아니오']

const CHARACTERS = [
  { id: VOTER, name: '어르니', room: BOOTH, playedSeconds: 259_200 },
  { id: YOUNG, name: '젊으니', room: BOOTH },
  { id: OUTSIDER, name: '바깥이', room: PLAIN, playedSeconds: 259_200 },
] as const

const ACCOUNTS: readonly HarnessAccount[] = CHARACTERS.map(({ id, name }) => ({
  cookie: `${id}-cookie`,
  accountId: `${id}-account`,
  character: { characterId: id, name, class: 0, race: 1, level: 7 },
}))

let mongo: MongoTestDb
let repos: MongoRepos
let votes: VoteRepository

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_vote_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  votes = new VoteRepository(mongo.db)
  await votes.init()
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('투표 — 열기·확정 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all(
      ['characters', 'objects', 'voteAgendas', 'voteBallots'].map((name) =>
        mongo.db.collection(name).deleteMany({}),
      ),
    )
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    resetConfigForTests()
    apps = []
    for (const { id: _id, name, room: currentRoom, ...age } of CHARACTERS) {
      const accountId = `${_id}-account`
      await repos.characters.insert(
        makeCharacter({ _id, name, accountId, class: 0, currentRoom, ...age }),
      )
    }
  })

  afterEach(async () => {
    await closeApps(apps)
    process.env = savedEnv
    resetConfigForTests()
    vi.clearAllMocks()
  })

  async function start(withVote = true) {
    const h = buildMongoSocketApp(
      repos,
      [
        makeRoom({ roomId: BOOTH, name: '투표소', flags: roomFlags(RELECT) }),
        makeRoom({ roomId: PLAIN }),
      ],
      ACCOUNTS,
      { warn: vi.fn(), error: vi.fn() },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      withVote ? { store: votes } : undefined,
    )
    apps.push(h)
    const url = await listen(h)
    /** 진입한 뒤 명령을 보내고 투표 결과나 오류 프레임을 돌려주는 함수를 만든다. */
    return async (id: string) => {
      const client = connect(url, `${id}-cookie`)
      const { reader, entered } = await enterWorld(client, id)
      expect(entered).toMatchObject({ type: 'session:entered', characterId: id })
      return async (command: ClientCommand): Promise<ServerEvent> => {
        client.send(JSON.stringify(command))
        for (;;) {
          const frame = await reader.next()
          if (frame.type.startsWith('vote:') || frame.type === 'error') return frame
        }
      }
    }
  }

  const composing = (revision: number, questions: string[], alreadyVoted: boolean) => ({
    type: 'vote:composing',
    revision,
    questions,
    alreadyVoted,
  })
  const rejected = (message: string) => ({ type: 'error', code: 'rule_rejected', message })

  it('열기 → 확정이 투표 문서를 남기고, 다시 열면 이미 투표로, 안건을 바꾸면 새로 투표하게 한다', async () => {
    await votes.replaceAgenda(QUESTIONS)
    const vote = await (await start())(VOTER)

    // 1. 열기와 확정(command11.c:266-287·374-387)
    expect(await vote({ type: 'vote:open' })).toEqual(composing(1, QUESTIONS, false))
    expect(await vote({ type: 'vote:cast', revision: 1, choices: 'AB' })).toEqual({
      type: 'vote:recorded',
    })
    const docs = await mongo.db.collection('voteBallots').find({}).toArray()
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({ _id: VOTER, revision: 1, choices: 'AB' })

    // 2. 다시 열기(:288-296)
    expect(await vote({ type: 'vote:open' })).toEqual(composing(1, QUESTIONS, true))

    // 3. 안건 교체 뒤 옛 revision 확정과 새 열기(D10)
    await votes.replaceAgenda(['새 문항', '새 문항 둘'])
    expect(await vote({ type: 'vote:cast', revision: 1, choices: 'AB', id: 'c2' })).toEqual({
      ...rejected('투표 안건이 바뀌었습니다. 다시 투표하세요.'),
      correlationId: 'c2',
    })
    expect(await mongo.db.collection('voteBallots').countDocuments({})).toBe(0)
    expect(await vote({ type: 'vote:open' })).toEqual(
      composing(2, ['새 문항', '새 문항 둘'], false),
    )
  })

  it('나이 → 투표소 순서로 원문 거부가 온다', async () => {
    await votes.replaceAgenda(QUESTIONS)
    const enter = await start()
    const young = await enter(YOUNG)
    const outsider = await enter(OUTSIDER)

    // command11.c:197-201
    expect(await young({ type: 'vote:open' })).toEqual(rejected('당신은 투표할 나이가 아닙니다.'))
    // command11.c:202-205
    expect(await outsider({ type: 'vote:open' })).toEqual(rejected('투표소가 아닙니다.'))
  })

  it('투표 저장소 없이 조립한 앱에서는 unknown_type이다', async () => {
    const vote = await (await start(false))(VOTER)

    expect(await vote({ type: 'vote:open' })).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
