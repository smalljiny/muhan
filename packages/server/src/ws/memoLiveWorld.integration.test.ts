import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import {
  MEMO_LINE_MAX_BYTES,
  MEMO_TEXT,
  legacyByteWidth,
  type ClientCommand,
  type ServerEvent,
} from 'shared'
import { resetConfigForTests } from '../config/env.js'
import { MemoRepository } from '../repo/memoRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createMailStore } from '../mail/mailStore.js'
import { createMemoStore } from '../memo/memoStore.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { createMemoHandler } from './handlers/memo.js'
import { assembleMemoDeps } from './memoDeps.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { DEFAULT_TEST_ORIGIN, type MessageReader } from './wsTestClient.testutil.js'
import {
  buildMongoSocketApp,
  closeAndWaitForRelease,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  nextOfType,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 메모 라이브 월드 통합 테스트(offline-memo-notes G1~G3) — 실 소켓·실 Mongo 하네스에 메모 저장소와 우편
 * 저장소를 함께 얹는다. 명령은 프로덕션과 같은 조립 경로(`buildApp` → `memo:write`)를, 접속 전달은
 * `withMailNotice`의 메모 → 편지 사슬을 탄다.
 *
 * B 앞 편지 한 통을 늘 남겨 둔다. `mail:waiting`은 메모 단계가 끝난 뒤에만 나오므로, 그 프레임까지 읽으면
 * 메모 전달이 있었는지 없었는지가 시간 대기 없이 정해진다.
 */

const ROOM = 100
const A = 'memo-live-a'
const B = 'memo-live-b'
const A_NAME = '남기미'
const B_NAME = '받으미'
const TEXT = '내일 광장에서 보자'

const ACCOUNTS: readonly HarnessAccount[] = [
  {
    cookie: `${A}-cookie`,
    accountId: `${A}-account`,
    character: { characterId: A, name: A_NAME, class: 4, race: 1, level: 7 },
  },
  {
    cookie: `${B}-cookie`,
    accountId: `${B}-account`,
    character: { characterId: B, name: B_NAME, class: 4, race: 1, level: 7 },
  },
]

let mongo: MongoTestDb
let repos: MongoRepos
let memos: MemoRepository

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_memo_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  memos = new MemoRepository(repos.db)
  await memos.init()
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

/** `type` 프레임까지 읽어 그 사이 프레임을 포함해 도착 순서대로 돌려준다. */
async function framesUntil(
  reader: MessageReader,
  type: ServerEvent['type'],
): Promise<ServerEvent[]> {
  const frames: ServerEvent[] = []
  do frames.push(await reader.next())
  while (frames.at(-1)?.type !== type)
  return frames
}

function memoFrames(frames: readonly ServerEvent[]): ServerEvent[] {
  return frames.filter((frame) => frame.type.startsWith('memo:'))
}

describe('메모 — 남기기·접속 전달 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]
  let h: MongoSocketApp
  let url: string

  beforeEach(async () => {
    await Promise.all(
      ['characters', 'objects', 'mails', 'memos'].map((name) =>
        mongo.db.collection(name).deleteMany({}),
      ),
    )
    // 재접속 grace를 스키마 최소값(1ms)으로 낮춰 close 뒤 엔트리가 곧 해제되게 한다(형제 스위트 관례).
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_RECONNECT_GRACE_MS = '1'
    resetConfigForTests()
    apps = []

    for (const { accountId, character } of ACCOUNTS) {
      const { characterId: _id, name } = character
      await repos.characters.insert(makeCharacter({ _id, name, accountId, currentRoom: ROOM }))
    }
    await repos.mails.insertLetter({
      recipientId: B,
      senderId: A,
      senderName: A_NAME,
      sentAt: new Date(0),
      lines: ['편지'],
    })
    h = buildMongoSocketApp(
      repos,
      [makeRoom({ roomId: ROOM, name: '광장' })],
      ACCOUNTS,
      { warn: vi.fn(), error: vi.fn() },
      undefined,
      { store: createMailStore(repos.mails, repos.characters) },
      undefined,
      undefined,
      { store: createMemoStore(memos, repos.characters) },
    )
    apps.push(h)
    url = await listen(h)
  })

  afterEach(async () => {
    await closeApps(apps)
    process.env = savedEnv
    resetConfigForTests()
    vi.clearAllMocks()
  })

  async function enter(id: string) {
    const client = connect(url, `${id}-cookie`)
    const { reader, entered } = await enterWorld(client, id)
    expect(entered).toMatchObject({ type: 'session:entered', characterId: id })
    const send = (command: ClientCommand): void => client.send(JSON.stringify(command))
    return { client, reader, send }
  }

  function memoCount(filter: { recipientId?: string } = {}): Promise<number> {
    return mongo.db.collection('memos').countDocuments(filter)
  }

  it('오프라인 B에게 남긴 메모는 즉시 저장되고, 다음 접속 때 편지 알림보다 먼저 한 번만 온다', async () => {
    const a = await enter(A)
    a.send({ type: 'memo:write', recipient: B_NAME, text: TEXT, id: 'w1' })
    expect(await nextOfType(a.reader, 'memo:written')).toEqual({ type: 'memo:written' })
    // SaveEngine flush(shutdown) 없이 곧바로 영속돼 있다.
    expect(await memoCount({ recipientId: B })).toBe(1)

    // 진입 프레임(`session:entered` 등)은 enter가 이미 읽었다 — 전달은 그 뒤에 온다.
    const b = await enter(B)
    expect(memoFrames(await framesUntil(b.reader, 'mail:waiting'))).toEqual([
      {
        type: 'memo:delivered',
        memos: [{ sender: A_NAME, sentAt: expect.any(Number) as number, text: TEXT }],
      },
    ])
    await vi.waitFor(async () => expect(await memoCount()).toBe(0))

    await closeAndWaitForRelease(h, b.client, B, ROOM)
    const again = await enter(B)
    expect(memoFrames(await framesUntil(again.reader, 'mail:waiting'))).toEqual([])
  })

  it('접속 중인 B에게 남기면 문서만 남고 B에게는 메모 이벤트가 가지 않는다', async () => {
    const b = await enter(B)
    // 접속 때 메모 단계가 끝난 뒤에 남겨야 접속 전달과 섞이지 않는다.
    await framesUntil(b.reader, 'mail:waiting')
    const a = await enter(A)
    a.send({ type: 'memo:write', recipient: B_NAME, text: TEXT, id: 'w1' })
    await nextOfType(a.reader, 'memo:written')

    // 다음 명령의 응답까지 읽는다(우체국이 아닌 방이라 바로 거부된다).
    b.send({ type: 'mail:read', id: 'probe' })
    const frames = await framesUntil(b.reader, 'error')
    expect(frames.at(-1)).toMatchObject({ code: 'rule_rejected', correlationId: 'probe' })
    expect(memoFrames(frames)).toEqual([])
    expect(await memoCount({ recipientId: B })).toBe(1)
  })

  it.each([
    { label: '없는 이름', recipient: '없으미', text: TEXT, message: '그런 사용자는 없습니다.' },
    {
      label: '이름을 합쳐 81바이트인 본문',
      recipient: B_NAME,
      text: 'a'.repeat(MEMO_LINE_MAX_BYTES - legacyByteWidth(B_NAME)),
      message: '메모의 내용이 너무 깁니다.',
    },
  ])('$label 메모는 거부되고 저장되지 않는다', async ({ recipient, text, message }) => {
    const a = await enter(A)
    a.send({ type: 'memo:write', recipient, text, id: 'w1' })
    expect(await nextOfType(a.reader, 'error')).toMatchObject({
      code: 'rule_rejected',
      message,
      correlationId: 'w1',
    })
    expect(await memoCount()).toBe(0)
  })

  it('서로 다른 보낸이 30명이 한꺼번에 남겨도 정확히 20건이고 나머지는 가득 참을 받는다', async () => {
    // 저장소·레인·차례는 프로덕션 조립 그대로고, 라이브 조회와 송신만 가짜다.
    const senders = Array.from({ length: 30 }, (_, i) => `memo-live-crowd-${i}`)
    const answers: ServerEvent[] = []
    const castDeps = {
      liveRegistry: { get: (id: string) => ({ character: makeCharacter({ _id: id }) }) },
      sendToCharacter: (_id: string, event: ServerEvent) => answers.push(event),
      logger: { error: vi.fn() },
    } as unknown as CastHandlerDeps
    const deps = assembleMemoDeps(castDeps, createMemoStore(memos, repos.characters))
    if (deps === undefined) throw new Error('메모 묶음이 조립되지 않았다')
    const handler = createMemoHandler(deps)

    for (const characterId of senders) {
      const command: ClientCommand = { type: 'memo:write', recipient: B_NAME, text: TEXT, id: 'w1' }
      expect(handler(command, { accountId: characterId, characterId })).toBeUndefined()
    }
    await vi.waitFor(() => expect(answers).toHaveLength(senders.length), { timeout: 10_000 })

    expect(await memoCount({ recipientId: B })).toBe(20)
    const savedSenders = await mongo.db.collection('memos').distinct('senderId', { recipientId: B })
    expect(savedSenders).toHaveLength(20)
    expect(answers.filter((event) => event.type === 'memo:written')).toHaveLength(20)
    const refused = answers.filter((event) => event.type !== 'memo:written')
    expect(refused).toHaveLength(10)
    for (const event of refused) {
      expect(event).toMatchObject({ code: 'rule_rejected', message: MEMO_TEXT.inboxFull })
    }
    expect(deps.perRecipient.size()).toBe(0)
  })
})
