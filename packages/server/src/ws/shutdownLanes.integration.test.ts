import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createMailStore } from '../mail/mailStore.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { runShutdownSequence } from '../shutdownSequence.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { RPOSTO } from '../world/roomFlags.js'
import { COMMAND_LANE_WAIT_MS } from './commandLanes.js'
import { useFamilyLiveWorld } from './familyLiveWorld.testutil.js'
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
import { buildSeededApp, waitFor } from './wsTestClient.testutil.js'

/**
 * 종료가 직렬 레인의 명령을 기다리는지 보는 실 소켓·실 Mongo 통합(shutdown-waits-for-commands 스펙 §3.3).
 *
 * 저장소 쓰기를 붙잡은 채 종료 순서를 돌린다. 연결 닫기만 기록으로 바꾼다 — 연결은 파일이 함께 쓴다. 대기
 * 중에는 세션이 이미 종결됐으므로, 남은 명령은 접속을 끊은 사람의 명령과 같은 길로 끝난다.
 */

/** 테스트가 열 때까지 붙잡는 문. */
function createGate() {
  let open = (): void => {}
  const opened = new Promise<void>((resolve) => {
    open = resolve
  })
  return { open: () => open(), opened }
}

/** `index.ts`처럼 종료 순서를 돌리고 지나간 단계를 `log`에 남긴다. */
function shutDown({ app, saveEngine }: MongoSocketApp, log: string[]): Promise<void> {
  return runShutdownSequence({
    stopIntake: () => app.wsShutdown.markShuttingDown(),
    convergeSessions: () => app.wsShutdown.converge(),
    closeApp: async () => {
      await app.close()
      log.push('앱 닫힘')
    },
    waitForCommands: () => app.commandLanes.waitUntilIdle(),
    flushSaves: async () => {
      log.push('저장')
      await saveEngine.shutdown()
    },
    closeDb: () => {
      log.push('연결 닫기')
      return Promise.resolve()
    },
  })
}

/** 앱이 닫힌 뒤에도 종료가 저장으로 넘어가지 않고 기다리는지 본다. */
async function expectWaiting(log: readonly string[]): Promise<void> {
  await waitFor(() => log.includes('앱 닫힘'), 2000)
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(log).not.toContain('저장')
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('종료와 우편 레인 (실 소켓 · 실 Mongo)', () => {
  const ROOM = 1040
  const SENDER = { id: 'lane-sender', name: '보내미' }
  const RECEIVER = { id: 'lane-receiver', name: '받으미' }
  const COOKIE = 'lane-cookie'
  let mongo: MongoTestDb
  let repos: MongoRepos
  let apps: MongoSocketApp[]

  beforeAll(async () => {
    mongo = await createMongoTestDb('muhan_shutdown_lanes_mail_test')
    repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  }, 60_000)

  afterAll(async () => {
    await mongo.cleanup()
  })

  useLiveWorldTestEnv()

  beforeEach(async () => {
    apps = []
    await Promise.all(
      ['characters', 'mails'].map((name) => mongo.db.collection(name).deleteMany({})),
    )
    for (const { id, name } of [SENDER, RECEIVER]) {
      await repos.characters.insert(
        makeCharacter({ _id: id, name, accountId: `${id}-account`, currentRoom: ROOM }),
      )
    }
  })

  afterEach(async () => {
    await closeApps(apps)
  })

  async function start() {
    const h = buildMongoSocketApp(
      repos,
      [makeRoom({ roomId: ROOM, flags: roomFlags(RPOSTO) })],
      [
        {
          cookie: COOKIE,
          accountId: `${SENDER.id}-account`,
          character: { characterId: SENDER.id, name: SENDER.name, class: 4, race: 1, level: 7 },
        },
      ],
      { warn: vi.fn(), error: vi.fn() },
      undefined,
      { store: createMailStore(repos.mails, repos.characters) },
    )
    apps.push(h)
    const client = connect(await listen(h), COOKIE)
    const { reader } = await enterWorld(client, SENDER.id)
    return { h, sender: { client, reader } }
  }

  it('보내던 편지와 대기 중이던 명령이 끝난 뒤 저장하고 연결을 닫는다', async () => {
    const { h, sender } = await start()
    const log: string[] = []
    const gate = createGate()
    const insert = repos.mails.insertLetter.bind(repos.mails)
    const insertSpy = vi.spyOn(repos.mails, 'insertLetter').mockImplementation(async (letter) => {
      await gate.opened
      await insert(letter)
      log.push('편지 저장')
    })
    send(sender, { type: 'mail:send', recipient: RECEIVER.name, lines: ['첫째'], id: 's1' })
    send(sender, { type: 'mail:send', recipient: RECEIVER.name, lines: ['둘째'], id: 's2' })
    // 두 명령이 모두 레인에 들어갔고, 첫 명령은 쓰기에서 멈췄다.
    await framesUntilEcho(sender)
    await waitFor(() => insertSpy.mock.calls.length === 1)

    const done = shutDown(h, log)
    try {
      await expectWaiting(log)
      // 대기하던 명령은 차례가 오면 라이브를 찾는다. 세션이 끝나 없으므로 쓰지 않고 끝난다.
      const find = h.liveRegistry.get
      vi.spyOn(h.liveRegistry, 'get').mockImplementation((id) => {
        log.push('둘째 차례')
        return find(id)
      })
    } finally {
      gate.open()
      await done
    }

    expect(log).toEqual(['앱 닫힘', '편지 저장', '둘째 차례', '저장', '연결 닫기'])
    expect(await repos.mails.listForRecipient(RECEIVER.id)).toMatchObject([{ lines: ['첫째'] }])
  })
})

describe('종료와 패거리 레인 (실 소켓 · 실 Mongo)', () => {
  const GOLD = 500_000
  const BOSS = { id: 'boss', name: '가람', member: true }
  const MEMBER = { id: 'member', name: '나래', member: true }
  const start = useFamilyLiveWorld('muhan_shutdown_lanes_family_test', [BOSS, MEMBER], {
    gold: GOLD,
  })

  /** 소속 행을 지운 직후에 명령을 붙잡는다. 되돌리는 쓰기도 기록한다. */
  function holdAfterRemoval(
    families: Awaited<ReturnType<typeof start>>['families'],
    log: string[],
  ) {
    const gate = createGate()
    const remove = families.removeMember.bind(families)
    vi.spyOn(families, 'removeMember').mockImplementation(async (...args) => {
      const removed = await remove(...args)
      log.push('소속 삭제')
      await gate.opened
      return removed
    })
    const restore = families.restoreMember.bind(families)
    vi.spyOn(families, 'restoreMember').mockImplementation(async (...args) => {
      const restored = await restore(...args)
      log.push('소속 되돌림')
      return restored
    })
    return gate
  }

  it('추방의 소속 변경 뒤 캐릭터 문서 마킹이 마지막 저장에 실린다', async () => {
    const { h, repos, families, enter } = await start()
    const boss = await enter(BOSS)
    // 대상은 세션 없이 라이브에만 둔다 — 세션이 있으면 종료가 먼저 내보내 명령이 마킹할 라이브가 없다.
    const target = await repos.characters.findById(MEMBER.id)
    if (target === null) throw new Error('심은 캐릭터가 없다')
    h.liveRegistry.register({ character: target, inventory: [] })
    const log: string[] = []
    const gate = holdAfterRemoval(families, log)
    const mark = h.saveEngine.markDirty.bind(h.saveEngine)
    vi.spyOn(h.saveEngine, 'markDirty').mockImplementation((collection, id, snapshot) => {
      if (id === MEMBER.id) log.push('대상 마킹')
      mark(collection, id, snapshot)
    })
    send(boss, { type: 'family:expel', target: MEMBER.name, id: 'e1' })
    await waitFor(() => log.includes('소속 삭제'))

    const done = shutDown(h, log)
    try {
      await expectWaiting(log)
    } finally {
      gate.open()
      await done
    }

    expect(log).toEqual(['소속 삭제', '앱 닫힘', '대상 마킹', '저장', '연결 닫기'])
    expect(await families.findMembership(MEMBER.id)).toBeNull()
    expect((await repos.characters.findById(MEMBER.id))?.family).toBeNull()
  })

  it('탈퇴하던 사람이 종료로 나가면 소속 행을 되돌린 뒤 저장한다', async () => {
    const { h, repos, families, enter } = await start()
    const member = await enter(MEMBER)
    const row = await families.findMembership(MEMBER.id)
    const log: string[] = []
    const gate = holdAfterRemoval(families, log)
    send(member, { type: 'family:leave', id: 'l1' })
    await waitFor(() => log.includes('소속 삭제'))

    const done = shutDown(h, log)
    try {
      await expectWaiting(log)
    } finally {
      gate.open()
      await done
    }

    expect(log).toEqual(['소속 삭제', '앱 닫힘', '소속 되돌림', '저장', '연결 닫기'])
    expect(await families.findMembership(MEMBER.id)).toEqual(row)
    expect(await repos.characters.findById(MEMBER.id)).toMatchObject({
      gold: GOLD,
      family: { id: 1 },
    })
  })

  it('명령이 끝나지 않으면 5초 뒤 남은 레인을 경고하고 대기를 끝낸다', async () => {
    const { h, families, enter } = await start()
    const member = await enter(MEMBER)
    const log: string[] = []
    const gate = holdAfterRemoval(families, log)
    send(member, { type: 'family:leave', id: 'l1' })
    await waitFor(() => log.includes('소속 삭제'))
    const warn = vi.spyOn(h.app.log, 'warn').mockImplementation(() => {})

    try {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const ended = vi.fn()
      const waiting = h.app.commandLanes.waitUntilIdle().then(ended)
      await vi.advanceTimersByTimeAsync(COMMAND_LANE_WAIT_MS - 1)
      expect(ended).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      await waiting
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        {
          timeoutMs: COMMAND_LANE_WAIT_MS,
          lanes: [
            { name: 'familyPerson', activeCount: 1 },
            { name: 'family', activeCount: 1 },
          ],
        },
        expect.any(String),
      )
    } finally {
      vi.useRealTimers()
      // 남은 명령을 마쳐 다음 테스트의 정리와 겹치지 않게 한다.
      gate.open()
      await h.app.commandLanes.waitUntilIdle()
    }
  })
})

describe('레인이 없는 앱', () => {
  useLiveWorldTestEnv()

  it('명령 묶음이 없으면 대기가 바로 끝난다', async () => {
    const app = buildSeededApp()
    await expect(app.commandLanes.waitUntilIdle()).resolves.toBeUndefined()
    await app.close()
  })
})
