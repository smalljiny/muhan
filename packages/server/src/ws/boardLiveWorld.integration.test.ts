import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { ClientCommand, RoomNode } from 'shared'
import { resetConfigForTests } from '../config/env.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { BoardRepository } from '../repo/boardRepository.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeItem, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { DEFAULT_TEST_ORIGIN } from './wsTestClient.testutil.js'
import {
  buildMongoSocketApp,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  nextOfType,
  type EnteredSession,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 게시판 라이브 월드 통합 테스트(room-bulletin-boards G2, D11) — 실 소켓·실 Mongo 하네스에 게시판 저장소
 * (`BoardRepository` 인스턴스 그대로)를 선택 인자로 얹는다. 명령은 프로덕션과 같은 조립 경로
 * (`buildApp` → `buildGameCommandDeps` → `board:*`)를 탄다. `mailLiveWorld.integration.test.ts` 모양.
 *
 * 글은 SaveEngine write-behind를 거치지 않고 곧바로 `boardPosts` 컬렉션에 쓰인다 — `saveEngine.shutdown()`
 * 전에 DB에서 확인한다.
 */

const BOARD_ROOM = 2100
const FAR_ROOM = 2101
const A = 'board-live-a'
const B = 'board-live-b'
const D = 'board-live-d'
const A_NAME = '글쓴이'
const B_NAME = '읽는이'
const D_NAME = '관리자'
const TITLE = '공지'
const LINES = ['첫 줄', '', '  들여쓰기']

function account(key: string, id: string, name: string, cls: number): HarnessAccount {
  return {
    cookie: `${key}-cookie`,
    accountId: `${key}-account`,
    character: { characterId: id, name, class: cls, race: 1, level: 7 },
  }
}

const ACCOUNTS: readonly HarnessAccount[] = [
  account('board-live-a', A, A_NAME, 4),
  account('board-live-b', B, B_NAME, 4),
  account('board-live-d', D, D_NAME, 12),
]

/** 두 방 모두 type 100(info) 게시판 — 서로 다른 방이 같은 글 묶음을 본다. 앱마다 새 그래프를 만든다. */
function rooms(): RoomNode[] {
  const board = (id: string) =>
    makeItem(id, '낡은 게시판', NO_FLAGS, [], { type: 100, special: 4, keys: ['게시판'] })
  return [
    makeRoom({ roomId: BOARD_ROOM, name: '광장', items: [board('board-near')] }),
    makeRoom({ roomId: FAR_ROOM, name: '마을 회관', items: [board('board-far')] }),
  ]
}

let mongo: MongoTestDb
let repos: MongoRepos
let boards: BoardRepository

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_board_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  boards = new BoardRepository(mongo.db)
  await boards.init()
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('게시판 — 쓰기·읽기·글삭제 흐름 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all([
      mongo.db.collection('characters').deleteMany({}),
      mongo.db.collection('objects').deleteMany({}),
      mongo.db.collection('boardPosts').deleteMany({}),
      mongo.db.collection('boardCounters').deleteMany({}),
    ])
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_RECONNECT_GRACE_MS = '1'
    resetConfigForTests()
    apps = []
  })

  afterEach(async () => {
    await closeApps(apps)
    process.env = savedEnv
    resetConfigForTests()
    vi.clearAllMocks()
  })

  async function seed(id: string, name: string, cls: number, room: number): Promise<void> {
    const accountId = ACCOUNTS.find((a) => a.character.characterId === id)?.accountId
    await repos.characters.insert(
      makeCharacter({ _id: id, name, accountId, class: cls, currentRoom: room }),
    )
  }

  async function startApp(withBoard = true): Promise<string> {
    const h = buildMongoSocketApp(
      repos,
      rooms(),
      ACCOUNTS,
      { warn: vi.fn(), error: vi.fn() },
      withBoard ? { boardStore: boards } : {},
    )
    apps.push(h)
    return listen(h)
  }

  async function enter(url: string, id: string) {
    const cookie = ACCOUNTS.find((a) => a.character.characterId === id)?.cookie ?? ''
    const client = connect(url, cookie)
    const s: EnteredSession = await enterWorld(client, id)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: id })
    return { client, reader: s.reader }
  }

  type Session = Awaited<ReturnType<typeof enter>>

  function send(session: Session, command: ClientCommand): void {
    session.client.send(JSON.stringify(command))
  }

  async function listOf(session: Session, id: string) {
    send(session, { type: 'board:list', id })
    return (await nextOfType(session.reader, 'board:listing')).entries
  }

  async function storedPost(number: number) {
    return mongo.db.collection('boardPosts').findOne({ _id: `100:${number}` } as never)
  }

  it('쓰기 → 읽기 → 글삭제가 실 Mongo에 곧바로 반영되고 관찰자에게 알린다', async () => {
    await seed(A, A_NAME, 4, BOARD_ROOM)
    await seed(B, B_NAME, 4, BOARD_ROOM)
    await seed(D, D_NAME, 12, FAR_ROOM)
    const url = await startApp()
    const a = await enter(url, A)
    const b = await enter(url, B)
    const d = await enter(url, D)

    // 쓰기 시작 — 본인은 composing, 같은 방 B는 쓰기 통지.
    send(a, { type: 'board:compose', id: 'c1' })
    expect(await nextOfType(a.reader, 'board:composing')).toEqual({ type: 'board:composing' })
    expect(await nextOfType(b.reader, 'board:observed')).toEqual({
      type: 'board:observed',
      actor: A_NAME,
      action: 'write',
    })

    // 확정 — SaveEngine flush 없이 번호 2 문서가 곧바로 있다.
    send(a, { type: 'board:post', title: TITLE, lines: LINES, id: 'p1' })
    await nextOfType(a.reader, 'board:posted')
    expect(await storedPost(2)).toMatchObject({ authorId: A, title: TITLE, lines: LINES })

    // 다른 방의 같은 type 게시판이 같은 글을 보여 준다.
    expect(await listOf(d, 'l0')).toMatchObject([{ number: 2, author: A_NAME, readnum: 0 }])

    // B 읽기 — 갱신 전 조회수 0으로 보이고 DB는 1, A는 읽기 통지를 받는다.
    send(b, { type: 'board:read', number: 2, id: 'r1' })
    expect(await nextOfType(b.reader, 'board:article')).toMatchObject({
      number: 2,
      author: A_NAME,
      title: TITLE,
      lines: LINES,
      readnum: 0,
    })
    expect(await storedPost(2)).toMatchObject({ readnum: 1 })
    expect(await nextOfType(a.reader, 'board:observed')).toEqual({
      type: 'board:observed',
      actor: B_NAME,
      action: 'read',
    })

    // 자기 글 읽기는 조회수를 올리지 않는다.
    send(a, { type: 'board:read', number: 2, id: 'r2' })
    await nextOfType(a.reader, 'board:article')
    expect(await storedPost(2)).toMatchObject({ readnum: 1 })

    // 남의 글 삭제 거부 → 글쓴이 삭제.
    send(b, { type: 'board:delete', number: 2, id: 'd1' })
    expect(await nextOfType(b.reader, 'error')).toMatchObject({
      code: 'rule_rejected',
      message: '당신에게는 삭제할 권한이 없습니다.',
      correlationId: 'd1',
    })
    send(a, { type: 'board:delete', number: 2, id: 'd2' })
    expect(await nextOfType(a.reader, 'board:deleted')).toEqual({ type: 'board:deleted' })

    // 비-DM 목록에서는 빠지고, DM 목록에는 음수 조회수(board.c:445 `readnum = -readnum`)로 남는다.
    expect(await listOf(b, 'l1')).toEqual([])
    expect(await listOf(d, 'l2')).toMatchObject([{ number: 2, readnum: -1 }])

    // 지운 글을 다시 지워도 되살아나지 않는다 — DM도 글쓴이도 같은 거부를 받는다.
    for (const [session, id] of [
      [d, 'd3'],
      [a, 'd4'],
    ] as const) {
      send(session, { type: 'board:delete', number: 2, id })
      expect(await nextOfType(session.reader, 'error')).toMatchObject({
        code: 'rule_rejected',
        message: '삭제된 게시물입니다.',
        correlationId: id,
      })
    }
    expect(await storedPost(2)).toMatchObject({ readnum: -1 })
    expect(await listOf(b, 'l3')).toEqual([])
  })

  it('게시판 봐는 info:result 대신 그 게시판 목록을 보내고 같은 방 관찰자에게 알린다', async () => {
    await seed(A, A_NAME, 4, BOARD_ROOM)
    await seed(B, B_NAME, 4, BOARD_ROOM)
    const url = await startApp()
    const a = await enter(url, A)
    const b = await enter(url, B)
    send(a, { type: 'board:post', title: TITLE, lines: LINES, id: 'p1' })
    await nextOfType(a.reader, 'board:posted')

    send(a, { type: 'info:query', action: 'look', target: '게시판', id: 'q1' })
    expect(await nextOfType(a.reader, 'board:listing')).toMatchObject({
      entries: [{ number: 2, author: A_NAME, title: TITLE }],
    })
    expect(await nextOfType(b.reader, 'board:observed')).toEqual({
      type: 'board:observed',
      actor: A_NAME,
      action: 'list',
    })
  })

  it('게시판 저장소 없이 조립한 앱의 게시판 봐는 일반 아이템 묘사다', async () => {
    await seed(A, A_NAME, 4, BOARD_ROOM)
    const a = await enter(await startApp(false), A)

    send(a, { type: 'info:query', action: 'look', target: '게시판', id: 'q1' })
    expect(await nextOfType(a.reader, 'info:result')).toMatchObject({
      action: 'look',
      kind: 'item',
      name: '낡은 게시판',
    })
  })

  it('41바이트 제목의 board:post는 bad_payload다', async () => {
    await seed(A, A_NAME, 4, BOARD_ROOM)
    const a = await enter(await startApp(), A)

    send(a, { type: 'board:post', title: 'a'.repeat(41), lines: [], id: 'p1' })
    expect(await nextOfType(a.reader, 'error')).toMatchObject({
      code: 'bad_payload',
      correlationId: 'p1',
    })
    expect(await mongo.db.collection('boardPosts').countDocuments({})).toBe(0)
  })

  it('게시판 저장소 없이 조립한 앱에서 board:list는 unknown_type이다', async () => {
    await seed(A, A_NAME, 4, BOARD_ROOM)
    const a = await enter(await startApp(false), A)

    send(a, { type: 'board:list', id: 'l1' })
    expect(await nextOfType(a.reader, 'error')).toMatchObject({ code: 'unknown_type' })
  })
})
