import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PROTOCOL_VERSION, type AdminRunCommand, type ServerEvent } from 'shared'
import { createAdminStore } from '../admin/adminStore.js'
import { buildApp } from '../app.js'
import { FirebaseSessionAuthAdapter } from '../auth/firebaseSessionAuthAdapter.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { AccountRepository } from '../repo/accountRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { runShutdownSequence } from '../shutdownSequence.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { framesUntilEcho, send, type Joined } from './followLiveWorld.testutil.js'
import { ConnectionState } from './fsm/sessionModel.js'
import {
  buildMongoSocketApp,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  nextOfType,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'
import { useLiveWorldTestEnv } from './multiAccountLiveWorld.testutil.js'
import {
  createMessageReader,
  waitFor,
  waitForClose,
  waitForOpen,
  waitForUnexpectedResponse,
} from './wsTestClient.testutil.js'

/**
 * 관리 명령을 실 소켓·실 Mongo와 실제 로그인 판정으로 잇는다(essential-admin-commands 스펙 §3.7).
 *
 * 쿠키를 푸는 일만 가짜다 — 쿠키 글자가 곧 계정 id다. 재접속을 기다리는 시간은 60초라, 그 기다림으로 끝나는
 * 세션은 테스트 안에서 끝나지 않는다.
 */

const ROOM = { roomId: 1, name: '광장' }
const GOLD = 100
const CLOSE_MS = 5_000
const OPERATOR = { id: 'admin-operator', name: '운영이', account: 'acct-operator' }
const TARGET = { id: 'admin-target', name: '막힐이', account: 'acct-target' }
const BYSTANDER = { id: 'admin-bystander', name: '구경이', account: 'acct-bystander' }
const PEOPLE = [OPERATOR, TARGET, BYSTANDER]

const BROADCAST = {
  type: 'admin:run',
  line: '곧 점검합니다 *방송',
  action: { kind: 'broadcast', text: '곧 점검합니다' },
  id: 'b1',
} satisfies AdminRunCommand
const USERS = {
  type: 'admin:run',
  line: '*누구',
  action: { kind: 'users' },
  id: 'u1',
} satisfies AdminRunCommand
const restrict = (...args: string[]) =>
  ({
    type: 'admin:run',
    line: `${args.join(' ')} *제한`,
    action: { kind: 'restrict', args },
    id: 'r1',
  }) satisfies AdminRunCommand
const restricted = (released: boolean): ServerEvent => ({
  type: 'admin:result',
  kind: 'restricted',
  name: TARGET.name,
  released,
})

let mongo: MongoTestDb
let repos: MongoRepos
let accounts: AccountRepository
let h: MongoSocketApp
let apps: MongoSocketApp[]
let url: string

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_admin_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  accounts = new AccountRepository(mongo.db)
}, 60_000)

afterAll(() => mongo.cleanup())

useLiveWorldTestEnv()

beforeEach(async () => {
  apps = []
  for (const name of ['accounts', 'characters']) await mongo.db.collection(name).deleteMany({})
  for (const { id, name, account } of PEOPLE) {
    await accounts.upsert({ _id: account })
    await repos.characters.insert(
      makeCharacter({
        _id: id,
        name,
        accountId: account,
        currentRoom: ROOM.roomId,
        gold: GOLD,
      }),
    )
  }
  await accounts.updateRole(OPERATOR.account, 'dm')

  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const adminStore = createAdminStore(accounts, repos.characters, logger)
  const base = buildMongoSocketApp(repos, [makeRoom(ROOM)], [], logger, { adminStore })
  const sessionAuth = new FirebaseSessionAuthAdapter(
    (cookie) => Promise.resolve({ uid: cookie }),
    accounts,
    repos.characters,
  )
  h = { ...base, app: buildApp({ sessionAuth, liveWorldDeps: base.bundle }) }
  apps = [h]
  url = await listen(h)
})

afterEach(async () => {
  vi.restoreAllMocks()
  await closeApps(apps)
})

type Person = (typeof PEOPLE)[number]

async function enter({ id, account }: Person): Promise<Joined & { entered: ServerEvent }> {
  const client = connect(url, account)
  const { reader, entered } = await enterWorld(client, id)
  return { client, reader, entered }
}

/** 캐릭터를 고르는 화면까지만 간다. */
async function openSelect({ account }: Person): Promise<Joined> {
  const client = connect(url, account)
  const reader = createMessageReader(client)
  await waitForOpen(client)
  await nextOfType(reader, 'system:hello')
  client.send(JSON.stringify({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION }))
  await nextOfType(reader, 'session:characterList')
  return { client, reader }
}

/** 그 계정의 서버 쪽 접속들. */
const serverSides = ({ account }: Person) =>
  [...h.app.wsConnections].filter(([, ctx]) => ctx.account?.accountId === account)

const isInWorld = ({ id }: Person): boolean =>
  h.app.wsSessionRegistry.get(id) !== undefined ||
  h.liveRegistry.get(id) !== undefined ||
  h.worldGraph.get(ROOM.roomId)?.occupants.has(id) === true

/** 테스트가 열 때까지 붙잡는 문. */
function createGate() {
  let open = (): void => {}
  const opened = new Promise<void>((resolve) => {
    open = resolve
  })
  return { open: () => open(), opened }
}

describe('방송과 접속자', () => {
  it('운영자의 방송은 모두에게 가고 접속자 표에는 둘이 나온다', async () => {
    const operator = await enter(OPERATOR)
    const bystander = await enter(BYSTANDER)
    await framesUntilEcho(operator)
    const announcement = {
      type: 'chat:notice',
      notice: { kind: 'announcement', text: '곧 점검합니다' },
    }

    send(operator, BROADCAST)
    expect(await operator.reader.next()).toEqual(announcement)
    expect(await bystander.reader.next()).toEqual(announcement)

    send(operator, USERS)
    expect(await operator.reader.next()).toMatchObject({
      type: 'admin:result',
      kind: 'users',
      users: [OPERATOR, BYSTANDER].map(({ name }) => ({ name, room: ROOM, disconnected: false })),
    })
    expect(await framesUntilEcho(bystander)).toEqual([])
  })

  it('권한 없는 사람은 세 명령 모두 없는 명령의 답만 받는다', async () => {
    const operator = await enter(OPERATOR)
    const bystander = await enter(BYSTANDER)
    await framesUntilEcho(operator)

    for (const command of [BROADCAST, USERS, restrict(TARGET.name)]) {
      send(bystander, command)
      expect(await bystander.reader.next()).toEqual({
        type: 'debug:echo:result',
        text: command.line,
        correlationId: command.id,
      })
    }

    expect(await framesUntilEcho(bystander)).toEqual([])
    expect(await framesUntilEcho(operator)).toEqual([])
    expect(await accounts.findById(TARGET.account)).toMatchObject({ status: 'active' })
  })
})

describe('계정 제한', () => {
  it('게임 안과 캐릭터 고르는 중인 접속을 끊고, 풀 때까지 다시 붙지 못하게 한다', async () => {
    const operator = await enter(OPERATOR)
    const bystander = await enter(BYSTANDER)
    const playing = await enter(TARGET)
    const choosing = await openSelect(TARGET)
    await framesUntilEcho(bystander)
    // 저장 표시를 하지 않은 진행이다. 세션의 끝이 저장하지 않으면 DB에 남지 않는다.
    const live = h.liveRegistry.get(TARGET.id)
    if (live === undefined) throw new Error('대상이 게임 안에 없다')
    h.liveRegistry.register({ ...live, character: { ...live.character, gold: GOLD + 777 } })
    const closed = [playing, choosing].map(({ client }) => waitForClose(client, CLOSE_MS))

    send(operator, restrict(TARGET.name))

    expect(await nextOfType(operator.reader, 'admin:result')).toEqual(restricted(false))
    // 1005는 서버가 코드 없이 정상으로 닫았다는 뜻이다.
    expect(await Promise.all(closed)).toEqual([1005, 1005])
    expect(isInWorld(TARGET)).toBe(false)
    expect(serverSides(TARGET)).toEqual([])
    // 남들에게는 평소의 퇴장만 보인다.
    expect(await framesUntilEcho(bystander)).toMatchObject([
      {
        type: 'world:presence',
        subject: { characterId: TARGET.id },
        change: { change: 'exited' },
      },
      { type: 'chat:notice', notice: { kind: 'departed', name: TARGET.name } },
    ])
    h.clock.tick()
    await vi.waitFor(
      async () =>
        expect(await repos.characters.findById(TARGET.id)).toMatchObject({ gold: GOLD + 777 }),
      { timeout: 5_000 },
    )

    expect(await waitForUnexpectedResponse(connect(url, TARGET.account))).toBe(401)

    send(operator, restrict(TARGET.name, '해제'))
    expect(await nextOfType(operator.reader, 'admin:result')).toEqual(restricted(true))
    expect((await enter(TARGET)).entered.type).toBe('session:entered')
    expect(h.liveRegistry.get(TARGET.id)?.character.gold).toBe(GOLD + 777)
  })

  it('지운 캐릭터의 이름으로도 그 계정을 막고 풀며, 다른 캐릭터로 들어온 접속을 끊는다', async () => {
    const other = { id: 'admin-other', name: '새이름', account: TARGET.account }
    await repos.characters.insert(
      makeCharacter({
        _id: other.id,
        name: other.name,
        accountId: other.account,
        currentRoom: ROOM.roomId,
      }),
    )
    await repos.characters.softDelete(TARGET.id)
    const operator = await enter(OPERATOR)
    const playing = await enter(other)
    const closed = waitForClose(playing.client, CLOSE_MS)

    send(operator, restrict(TARGET.name))

    expect(await nextOfType(operator.reader, 'admin:result')).toEqual(restricted(false))
    expect(await closed).toBe(1005)
    expect(isInWorld(other)).toBe(false)
    expect(await waitForUnexpectedResponse(connect(url, TARGET.account))).toBe(401)

    send(operator, restrict(TARGET.name, '해제'))
    expect(await nextOfType(operator.reader, 'admin:result')).toEqual(restricted(true))
    expect((await enter(other)).entered.type).toBe('session:entered')
  })

  it('게임에 들어가는 중인 접속은 읽기가 끝나도 들어오지 못한다', async () => {
    const operator = await enter(OPERATOR)
    const entering = await openSelect(TARGET)
    const [side] = serverSides(TARGET)
    if (side === undefined) throw new Error('대상의 접속이 없다')
    const [socket, ctx] = side
    const closed = waitForClose(entering.client, CLOSE_MS)
    const gate = createGate()
    // 소지품은 소유를 확인하고 캐릭터를 읽은 뒤, 월드에 들어가기 직전에 읽는다.
    const read = repos.characters.hydrateInventory.bind(repos.characters)
    const held = vi
      .spyOn(repos.characters, 'hydrateInventory')
      .mockImplementationOnce(async (id) => {
        const inventory = await read(id)
        await gate.opened
        return inventory
      })

    try {
      send(entering, { type: 'session:selectCharacter', characterId: TARGET.id })
      await waitFor(() => held.mock.calls.length === 1)
      expect(held).toHaveBeenCalledWith(TARGET.id)
      expect(ctx.state).toBe(ConnectionState.characterSelect)
      expect(isInWorld(TARGET)).toBe(false)

      // 닫기에 답하지 않는 클라이언트다. 서버 소켓의 close 이벤트가 진입보다 먼저 오지 않는다.
      entering.client.pause()
      send(operator, restrict(TARGET.name))
      expect(await operator.reader.next()).toEqual(restricted(false))
      expect(socket.readyState).toBe(socket.CLOSING)
      gate.open()
      await ctx.frameTail

      expect(socket.readyState).toBe(socket.CLOSING)
      expect(held).toHaveBeenCalledOnce()
      expect(isInWorld(TARGET)).toBe(false)
      expect(await framesUntilEcho(operator)).toEqual([])
    } finally {
      // 단언이 실패해도 앱이 닫히게 한다.
      gate.open()
      entering.client.resume()
    }
    expect(await closed).toBe(1005)
  })

  it('서버가 꺼질 때 저장하던 제한을 마친 뒤 연결을 닫는다', async () => {
    const operator = await enter(OPERATOR)
    const log: string[] = []
    const gate = createGate()
    const write = accounts.setStatus.bind(accounts)
    const held = vi.spyOn(accounts, 'setStatus').mockImplementation(async (id, status) => {
      await gate.opened
      await write(id, status)
      log.push('상태 저장')
    })
    send(operator, restrict(TARGET.name))
    await waitFor(() => held.mock.calls.length === 1)

    const done = runShutdownSequence({
      stopIntake: () => h.app.wsShutdown.markShuttingDown(),
      convergeSessions: () => h.app.wsShutdown.converge(),
      closeApp: async () => {
        await h.app.close()
      },
      waitForCommands: () => {
        log.push('명령 대기')
        return h.app.commandLanes.waitUntilIdle()
      },
      flushSaves: async () => {
        log.push('진행 저장')
        await h.saveEngine.shutdown()
      },
      closeDb: async () => {
        log.push(`연결 닫기: ${(await accounts.findById(TARGET.account))?.status}`)
      },
    })
    try {
      // 기다릴 명령이 없으면 대기는 타이머 없이 바로 끝나, 이 조건이 풀리기 전에 다음 단계가 적힌다.
      await waitFor(() => log.includes('명령 대기'), 2000)
      expect(log).toEqual(['명령 대기'])
    } finally {
      gate.open()
      await done
    }

    expect(log).toEqual(['명령 대기', '상태 저장', '진행 저장', '연결 닫기: banned'])
  })
})
