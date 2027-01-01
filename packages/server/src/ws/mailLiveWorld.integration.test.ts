import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { MAIL_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { resetConfigForTests } from '../config/env.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createMailStore } from '../mail/mailStore.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { createMailHandler } from './handlers/mail.js'
import { assembleMailDeps } from './mailDeps.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { RPOSTO } from '../world/roomFlags.js'
import { DEFAULT_TEST_ORIGIN, type MessageReader } from './wsTestClient.testutil.js'
import {
  buildMongoSocketApp,
  closeAndWaitForRelease,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  type EnteredSession,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 우편 라이브 월드 통합 테스트(post-office-mail G1·G3, D5·D8) — 실 소켓·실 Mongo 하네스에 우편 저장소
 * (`createMailStore(repos.mails, repos.characters)`)를 선택 인자로 얹는다. 명령은 프로덕션과 같은 조립 경로
 * (`buildApp` → `buildGameCommandDeps` → `mail:*`)를, 접속 알림은 `withEntryWirings` → `withMailNotice`를 탄다.
 *
 * 편지는 SaveEngine write-behind를 거치지 않고 곧바로 `mails` 컬렉션에 쓰인다 — `saveEngine.shutdown()` 전에
 * DB에서 확인한다.
 */

const POST_ROOM = 1040
const PLAIN_ROOM = 100
const A = 'mail-live-a'
const B = 'mail-live-b'
const A_NAME = '보내미'
const B_NAME = '받으미'
const A_COOKIE = 'mail-live-a-cookie'
const B_COOKIE = 'mail-live-b-cookie'
const A_ACCOUNT = 'mail-live-a-account'
const B_ACCOUNT = 'mail-live-b-account'
const LINES = ['안녕', '', '  들여쓰기']

const ACCOUNTS: readonly HarnessAccount[] = [
  {
    cookie: A_COOKIE,
    accountId: A_ACCOUNT,
    character: { characterId: A, name: A_NAME, class: 4, race: 1, level: 7 },
  },
  {
    cookie: B_COOKIE,
    accountId: B_ACCOUNT,
    character: { characterId: B, name: B_NAME, class: 4, race: 1, level: 7 },
  },
]

const ROOMS = [
  makeRoom({ roomId: POST_ROOM, name: '우체국', flags: roomFlags(RPOSTO) }),
  makeRoom({ roomId: PLAIN_ROOM, name: '광장' }),
]

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_mail_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

/**
 * 리더에서 `type` 프레임이 나올 때까지 소비하고(하네스 `nextOfType`과 같다), 그 사이 건너뛴 프레임 type도
 * 돌려준다. `timeoutMs`는 프레임 하나를 기다리는 시간이다(기본은 리더 기본값).
 */
async function untilType<T extends ServerEvent['type']>(
  reader: MessageReader,
  type: T,
  timeoutMs?: number,
): Promise<{ frame: Extract<ServerEvent, { type: T }>; skipped: string[] }> {
  const skipped: string[] = []
  for (;;) {
    const frame = await reader.next(timeoutMs)
    if (frame.type === type) return { frame: frame as Extract<ServerEvent, { type: T }>, skipped }
    skipped.push(frame.type)
  }
}

describe('우편 — 오프라인 받는 사람 흐름 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all([
      mongo.db.collection('characters').deleteMany({}),
      mongo.db.collection('objects').deleteMany({}),
      mongo.db.collection('mails').deleteMany({}),
    ])
    // 재접속 grace를 스키마 최소값(1ms)으로 낮춰 close 뒤 엔트리가 곧 해제되게 한다(형제 스위트 관례).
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

  async function seed(id: string, name: string, accountId: string, room: number): Promise<void> {
    await repos.characters.insert(makeCharacter({ _id: id, name, accountId, currentRoom: room }))
  }

  async function startApp(withMail = true): Promise<{ h: MongoSocketApp; url: string }> {
    const h = buildMongoSocketApp(
      repos,
      ROOMS,
      ACCOUNTS,
      { warn: vi.fn(), error: vi.fn() },
      withMail ? { mailStore: createMailStore(repos.mails, repos.characters) } : {},
    )
    apps.push(h)
    return { h, url: await listen(h) }
  }

  async function enter(url: string, cookie: string, id: string) {
    const client = connect(url, cookie)
    const s: EnteredSession = await enterWorld(client, id)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: id })
    return { client, s }
  }

  function send(client: ReturnType<typeof connect>, command: ClientCommand): void {
    client.send(JSON.stringify(command))
  }

  it('A가 보낸 편지를 오프라인이던 B가 접속 알림 뒤 읽고 지우며, 지운 뒤 재접속하면 알림이 없다', async () => {
    await seed(A, A_NAME, A_ACCOUNT, POST_ROOM)
    await seed(B, B_NAME, B_ACCOUNT, POST_ROOM)
    const { h, url } = await startApp()

    // A만 접속해 오프라인 B에게 보낸다.
    const a = await enter(url, A_COOKIE, A)
    send(a.client, { type: 'mail:compose', recipient: B_NAME, id: 'c1' })
    expect((await untilType(a.s.reader, 'mail:composing')).frame).toEqual({
      type: 'mail:composing',
      recipient: B_NAME,
    })
    send(a.client, { type: 'mail:send', recipient: B_NAME, lines: LINES, id: 's1' })
    await untilType(a.s.reader, 'mail:sent')
    // SaveEngine flush(shutdown) 없이 곧바로 영속돼 있다.
    expect(await mongo.db.collection('mails').countDocuments({ recipientId: B })).toBe(1)

    // B 접속 — 진입 뷰 뒤에 편지 알림 1회.
    const b = await enter(url, B_COOKIE, B)
    expect(b.s.inventory).toMatchObject({ type: 'inventory:snapshot', reason: 'entry' })
    expect(b.s.stats).toMatchObject({ type: 'character:stats' })
    await untilType(b.s.reader, 'mail:waiting')

    send(b.client, { type: 'mail:read', id: 'r1' })
    const read = await untilType(b.s.reader, 'mail:letters')
    expect(read.skipped).not.toContain('mail:waiting')
    expect(read.frame.letters).toHaveLength(1)
    expect(read.frame.letters[0]).toMatchObject({ sender: A_NAME, lines: LINES })

    send(b.client, { type: 'mail:delete', id: 'd1' })
    expect((await untilType(b.s.reader, 'mail:deleted')).skipped).not.toContain('mail:waiting')
    expect(await mongo.db.collection('mails').countDocuments({ recipientId: B })).toBe(0)

    // 지운 뒤 재접속(새 배치) — 알림이 없다. 확인 명령의 답이 오기 전까지와 그 뒤 짧은 창에 오지 않는다.
    await closeAndWaitForRelease(h, b.client, B, POST_ROOM)
    const again = await enter(url, B_COOKIE, B)
    send(again.client, { type: 'mail:read', id: 'r2' })
    const probe = await untilType(again.s.reader, 'error')
    expect(probe.frame).toMatchObject({ code: 'rule_rejected', message: '받은 편지가 없습니다.' })
    expect(probe.skipped).not.toContain('mail:waiting')
    await expect(untilType(again.s.reader, 'mail:waiting', 200)).rejects.toThrow()
  })

  it('letterIds로 지우면 읽은 편지만 사라지고 읽은 뒤에 온 편지와 남의 편지는 남는다', async () => {
    await seed(B, B_NAME, B_ACCOUNT, POST_ROOM)
    /** 편지 한 통을 저장소에 심는다. */
    const plant = (recipientId: string, line: string) =>
      repos.mails.insertLetter({
        recipientId,
        senderId: 'mail-live-sender',
        senderName: A_NAME,
        sentAt: new Date(),
        lines: [line],
      })
    const linesOf = async (recipientId: string) =>
      (await repos.mails.listForRecipient(recipientId)).map((letter) => letter.lines[0]).sort()
    await plant(B, '읽은 편지 1')
    await plant(B, '읽은 편지 2')
    await plant(A, '남의 편지')
    const [others] = await repos.mails.listForRecipient(A)
    if (others === undefined) throw new Error('남의 편지가 심기지 않았다')
    const { url } = await startApp()
    const b = await enter(url, B_COOKIE, B)

    send(b.client, { type: 'mail:read', id: 'r1' })
    const { frame } = await untilType(b.s.reader, 'mail:letters')
    const readIds = frame.letters.map((letter) => letter.id)
    expect(readIds).toHaveLength(2)
    await plant(B, '새 편지')

    // 빈 배열은 형식 오류다 — 모두 지우기가 되지 않는다.
    send(b.client, { type: 'mail:delete', letterIds: [], id: 'd0' })
    expect((await untilType(b.s.reader, 'error')).frame).toMatchObject({
      code: 'bad_payload',
      correlationId: 'd0',
    })
    expect(await linesOf(B)).toEqual(['새 편지', '읽은 편지 1', '읽은 편지 2'])

    send(b.client, { type: 'mail:delete', letterIds: [...readIds, others._id], id: 'd1' })
    await untilType(b.s.reader, 'mail:deleted')
    expect(await linesOf(B)).toEqual(['새 편지'])
    expect(await linesOf(A)).toEqual(['남의 편지'])
  })

  it('일반 방의 mail:read는 "이곳은 우체국이 아닙니다."로 거부된다', async () => {
    await seed(B, B_NAME, B_ACCOUNT, PLAIN_ROOM)
    const { url } = await startApp()
    const b = await enter(url, B_COOKIE, B)

    send(b.client, { type: 'mail:read', id: 'r1' })
    expect((await untilType(b.s.reader, 'error')).frame).toMatchObject({
      code: 'rule_rejected',
      message: '이곳은 우체국이 아닙니다.',
      correlationId: 'r1',
    })
  })

  it('우편 저장소 없이 조립한 앱에서 mail:read는 unknown_type이다', async () => {
    await seed(B, B_NAME, B_ACCOUNT, POST_ROOM)
    const { url } = await startApp(false)
    const b = await enter(url, B_COOKIE, B)

    send(b.client, { type: 'mail:read', id: 'r1' })
    expect((await untilType(b.s.reader, 'error')).frame).toMatchObject({ code: 'unknown_type' })
  })

  it('서로 다른 보낸이 30명이 한꺼번에 보내도 정확히 20통이고 나머지는 가득 참을 받는다', async () => {
    await seed(B, B_NAME, B_ACCOUNT, POST_ROOM)
    // 저장소·레인·차례는 프로덕션 조립 그대로고, 라이브 조회와 송신만 가짜다.
    const senders = Array.from({ length: 30 }, (_, i) => `mail-live-crowd-${i}`)
    const answers: ServerEvent[] = []
    const castDeps = {
      liveRegistry: { get: (id: string) => ({ character: makeCharacter({ _id: id }) }) },
      resolveRoom: () => ROOMS[0],
      sendToCharacter: (_id: string, event: ServerEvent) => answers.push(event),
      logger: { error: vi.fn() },
    } as unknown as CastHandlerDeps
    const deps = assembleMailDeps(castDeps, createMailStore(repos.mails, repos.characters))
    if (deps === undefined) throw new Error('우편 묶음이 조립되지 않았다')
    const handler = createMailHandler(deps)

    for (const characterId of senders) {
      const command: ClientCommand = { type: 'mail:send', recipient: B_NAME, lines: LINES }
      expect(handler(command, { accountId: characterId, characterId })).toBeUndefined()
    }
    await vi.waitFor(() => expect(answers).toHaveLength(senders.length), { timeout: 10_000 })

    const mails = mongo.db.collection('mails')
    expect(await mails.countDocuments({ recipientId: B })).toBe(20)
    expect(await mails.distinct('senderId', { recipientId: B })).toHaveLength(20)
    expect(answers.filter((event) => event.type === 'mail:sent')).toHaveLength(20)
    const refused = answers.filter((event) => event.type !== 'mail:sent')
    expect(refused).toHaveLength(10)
    for (const event of refused) {
      expect(event).toMatchObject({ code: 'rule_rejected', message: MAIL_TEXT.mailboxFull })
    }
    expect(deps.perRecipient.size()).toBe(0)
  })
})
