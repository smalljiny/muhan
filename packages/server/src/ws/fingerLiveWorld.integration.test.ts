import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { ClientCommand, ServerEvent } from 'shared'
import { resetConfigForTests } from '../config/env.js'
import { createFingerStore } from '../finger/fingerStore.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createMailStore } from '../mail/mailStore.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { RPOSTO } from '../world/roomFlags.js'
import { DEFAULT_TEST_ORIGIN, waitFor } from './wsTestClient.testutil.js'
import {
  buildMongoSocketApp,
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
 * 사용자정보 라이브 월드 통합 테스트(user-finger-lookup 스펙 §3.10) — 실 소켓·실 Mongo 하네스에 사용자정보
 * 저장소(`createFingerStore(characters, mails)`)를 얹고 프로덕션 조립 경로(`buildApp` → `finger:lookup`)를 탄다.
 *
 * 재접속 grace를 길게 잡는다 — B가 레지스트리에서 빠지는 것은 link-dead 유예 만료가 아니라 `session:quit` 때문이다.
 */

const ROOM = 1040
const A = 'finger-live-a'
const B = 'finger-live-b'
const A_NAME = '찾으미'
const B_NAME = '찾기미'
const HEAD = { type: 'finger:result', name: B_NAME, race: 1, class: 4 }

const ACCOUNTS: readonly HarnessAccount[] = [
  { id: A, name: A_NAME },
  { id: B, name: B_NAME },
].map(({ id, name }) => ({
  cookie: `${id}-cookie`,
  accountId: `${id}-account`,
  character: { characterId: id, name, class: 4, race: 1, level: 7 },
}))

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_finger_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('사용자정보 — 접속·비접속 조회 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all(
      ['characters', 'objects', 'mails'].map((name) => mongo.db.collection(name).deleteMany({})),
    )
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_RECONNECT_GRACE_MS = '60000'
    resetConfigForTests()
    apps = []
    for (const { accountId, character } of ACCOUNTS) {
      const { characterId: _id, name } = character
      await repos.characters.insert(makeCharacter({ _id, name, accountId, currentRoom: ROOM }))
    }
  })

  afterEach(async () => {
    await closeApps(apps)
    process.env = savedEnv
    resetConfigForTests()
    vi.clearAllMocks()
  })

  async function start(withFinger = true) {
    const h = buildMongoSocketApp(
      repos,
      [makeRoom({ roomId: ROOM, name: '우체국', flags: roomFlags(RPOSTO) })],
      ACCOUNTS,
      { warn: vi.fn(), error: vi.fn() },
      undefined,
      { store: createMailStore(repos.mails, repos.characters) },
      undefined,
      undefined,
      undefined,
      withFinger ? { store: createFingerStore(repos.characters, repos.mails) } : undefined,
    )
    apps.push(h)
    const url = await listen(h)
    const enter = async (id: string) => {
      const client = connect(url, `${id}-cookie`)
      const { reader, entered } = await enterWorld(client, id)
      expect(entered).toMatchObject({ type: 'session:entered', characterId: id })
      const send = (command: ClientCommand): void => client.send(JSON.stringify(command))
      /** 조회하고 결과나 오류 프레임을 돌려준다. */
      const finger = async (name: string): Promise<ServerEvent> => {
        send({ type: 'finger:lookup', name, id: 'f1' })
        for (;;) {
          const frame = await reader.next()
          if (frame.type === 'finger:result' || frame.type === 'error') return frame
        }
      }
      return { reader, send, finger }
    }
    return { h, enter }
  }

  it('접속 중인 B는 접속 중으로, 편지가 없으면 none으로 보인다', async () => {
    const { enter } = await start()
    const a = await enter(A)
    await enter(B)

    expect(await a.finger(B_NAME)).toEqual({
      ...HEAD,
      presence: { kind: 'online' },
      mail: { kind: 'none' },
    })
  })

  it('B가 끝낸 뒤 저장되면 마지막 접속 시각이 종료 직전과 직후 사이다', async () => {
    const { h, enter } = await start()
    const a = await enter(A)
    const b = await enter(B)

    const before = Date.now()
    b.send({ type: 'session:quit', id: 'q1' })
    await waitFor(() => h.liveRegistry.get(B) === undefined, 2000)
    const after = Date.now()
    h.clock.tick() // 주기 flush 한 번 — 종료 스냅샷을 저장한다.
    await vi.waitFor(
      async () => {
        const saved = await repos.characters.findFingerProfileByName(B_NAME)
        expect(saved?.lastSeenAtMs).toBeGreaterThanOrEqual(before)
      },
      { timeout: 5000 },
    )

    const result = await a.finger(B_NAME)
    expect(result).toEqual({
      ...HEAD,
      presence: { kind: 'offline', lastSeenAt: expect.any(Number) as number },
      mail: { kind: 'none' },
    })
    if (result.type !== 'finger:result' || result.presence.kind !== 'offline') {
      throw new Error('비접속 결과가 아니다')
    }
    expect(result.presence.lastSeenAt).toBeGreaterThanOrEqual(before)
    expect(result.presence.lastSeenAt).toBeLessThanOrEqual(after)
  })

  it('A가 보낸 편지의 시각이 새 편지 도착 시각으로 보인다', async () => {
    const { enter } = await start()
    const a = await enter(A)
    a.send({ type: 'mail:compose', recipient: B_NAME, id: 'c1' })
    await nextOfType(a.reader, 'mail:composing')
    a.send({ type: 'mail:send', recipient: B_NAME, lines: ['안녕'], id: 's1' })
    await nextOfType(a.reader, 'mail:sent')
    const [letter] = await repos.mails.listForRecipient(B)
    if (letter === undefined) throw new Error('저장된 편지가 없다')

    expect(await a.finger(B_NAME)).toMatchObject({
      ...HEAD,
      mail: { kind: 'arrived', at: letter.sentAt.getTime() },
    })
  })

  it('lastSeenAtMs가 없는 옛 문서는 lastSeenTick으로 마지막 접속 시각을 보인다', async () => {
    await repos.characters.insert(
      makeCharacter({
        _id: 'finger-live-old',
        name: '옛사람',
        accountId: 'finger-live-old-account',
        lastSeenTick: 1_765_000_123,
      }),
    )
    const { enter } = await start()
    const a = await enter(A)

    expect(await a.finger('옛사람')).toMatchObject({
      type: 'finger:result',
      name: '옛사람',
      presence: { kind: 'offline', lastSeenAt: 1_765_000_123_000 },
    })
  })

  it('사용자정보 저장소 없이 조립한 앱에서는 unknown_type이다', async () => {
    const { enter } = await start(false)
    const a = await enter(A)

    expect(await a.finger(B_NAME)).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
