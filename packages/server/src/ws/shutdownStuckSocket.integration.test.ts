import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebSocket } from 'ws'
import { closeWithDeadline, trackUpgradeSockets } from '../closeWithDeadline.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { runShutdownSequence } from '../shutdownSequence.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeExitTo, makeRoom } from '../world/roomFixtures.testutil.js'
import { framesUntilEcho, send } from './followLiveWorld.testutil.js'
import {
  buildMongoSocketApp,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'
import { useLiveWorldTestEnv } from './multiAccountLiveWorld.testutil.js'
import { waitFor } from './wsTestClient.testutil.js'

/**
 * 닫기에 답하지 않는 소켓이 있어도 종료가 저장까지 가는지 보는 실 소켓·실 Mongo 통합
 * (shutdown-cuts-stuck-connections 스펙 §3.2).
 */

const CLOSE_TIMEOUT_MS = 200
const START = 1040
const NORTH = 1041
const PERSON = { id: 'stuck-person', name: '멈추미' }
const ACCOUNT = `${PERSON.id}-account`
const COOKIE = 'stuck-cookie'

describe('종료와 답하지 않는 소켓 (실 소켓 · 실 Mongo)', () => {
  let mongo: MongoTestDb
  let repos: MongoRepos
  let apps: MongoSocketApp[]
  let clients: WebSocket[]

  beforeAll(async () => {
    mongo = await createMongoTestDb('muhan_shutdown_stuck_socket_test')
    repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  }, 60_000)

  afterAll(async () => {
    await mongo.cleanup()
  })

  useLiveWorldTestEnv()

  beforeEach(async () => {
    apps = []
    clients = []
    await mongo.db.collection('characters').deleteMany({})
    await repos.characters.insert(
      makeCharacter({ _id: PERSON.id, name: PERSON.name, accountId: ACCOUNT, currentRoom: START }),
    )
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    // 멈춘 상대를 먼저 끊어 앱 닫기가 붙잡히지 않게 한다.
    for (const client of clients) client.terminate()
    await closeApps(apps)
  })

  async function start() {
    const h = buildMongoSocketApp(
      repos,
      [makeRoom({ roomId: START, exits: [makeExitTo('북', NORTH)] }), makeRoom({ roomId: NORTH })],
      [
        {
          cookie: COOKIE,
          accountId: ACCOUNT,
          character: { characterId: PERSON.id, name: PERSON.name, class: 4, race: 1, level: 7 },
        },
      ],
      { warn: vi.fn(), error: vi.fn() },
    )
    apps.push(h)
    const upgradeSockets = trackUpgradeSockets(h.app)
    const client = connect(await listen(h), COOKIE)
    clients.push(client)
    const { reader } = await enterWorld(client, PERSON.id)
    return { h, upgradeSockets, joined: { client, reader } }
  }

  it('소켓을 끊고 저장하지 않은 변경을 저장한다', { timeout: 15_000 }, async () => {
    const { h, upgradeSockets, joined } = await start()
    const { app, saveEngine } = h
    send(joined, { type: 'world:move', direction: '북' })
    await framesUntilEcho(joined)
    expect(h.liveRegistry.get(PERSON.id)?.character.currentRoom).toBe(NORTH)
    expect((await repos.characters.findById(PERSON.id))?.currentRoom).toBe(START)
    const sessionEnd = vi.spyOn(app.wsLifecyclePort, 'onSessionEnd')
    const linkDead = vi.spyOn(app.wsSessionRegistry, 'markLinkDead')
    const warn = vi.fn()
    // 읽기를 멈춘 상대는 닫기 프레임에 답하지 않는다.
    joined.client.pause()

    const log: string[] = []
    const done = runShutdownSequence({
      stopIntake: () => app.wsShutdown.markShuttingDown(),
      convergeSessions: () => app.wsShutdown.converge(),
      closeApp: async () => {
        await closeWithDeadline(app, {
          timeoutMs: CLOSE_TIMEOUT_MS,
          logger: { warn, error: vi.fn() },
          upgradeSockets,
        })
        log.push('앱 닫힘')
      },
      waitForCommands: () => app.commandLanes.waitUntilIdle(),
      flushSaves: async () => {
        await saveEngine.shutdown()
        log.push('저장')
      },
      closeDb: () => {
        log.push('연결 닫기')
        return Promise.resolve()
      },
    })
    // 붙잡히면 여기서 실패한다. 남은 종료는 afterEach가 상대를 끊어 끝낸다.
    await waitFor(() => log.includes('연결 닫기'), 5_000)
    await done

    expect(log).toEqual(['앱 닫힘', '저장', '연결 닫기'])
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      { timeoutMs: CLOSE_TIMEOUT_MS, websockets: 1 },
      expect.any(String),
    )
    expect((await repos.characters.findById(PERSON.id))?.currentRoom).toBe(NORTH)
    expect(linkDead).not.toHaveBeenCalled()
    expect(app.wsSessionRegistry.listBindings()).toEqual([])
    expect(sessionEnd).toHaveBeenCalledExactlyOnceWith({
      accountId: ACCOUNT,
      characterId: PERSON.id,
      reason: 'shutdown',
    })
  })
})
