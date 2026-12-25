import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { BankAccount, Character, ClientCommand, ObjectInstance } from 'shared'
import { resetConfigForTests } from '../config/env.js'
import { BankCapExceededError, BankTransactionService } from '../bank/bankTransactionService.js'
import { makeBankGoldCoordinator } from '../bank/bankGoldCoordinator.testutil.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { RBANK } from '../world/roomFlags.js'
import { BANK_MESSAGES } from './bankGates.js'
import { DEFAULT_TEST_ORIGIN } from './wsTestClient.testutil.js'
import {
  buildMongoSocketApp,
  closeAndWaitForRelease,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  snapshotIds,
  type EnteredSession,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 은행 명령 라이브 월드 통합 테스트(bank-command-wiring 스펙 §3.11 B1·B5·B6, 보관·인출 쪽 B2·B3, 보관 B4, D10·D13) — 실 소켓·실 Mongo
 * 하네스(`mongoSocketHarness.testutil`)에 은행 입력(실제 `BankTransactionService` + 계좌 저장소 + 이 앱의
 * SaveEngine fence·보류 조회·원시 마킹)을 선택 인자로 얹는다. 명령은 프로덕션과 같은 조립 경로
 * (`buildApp` → `registerWebsocket` → `buildGameCommandDeps` → `item:bank`)를 탄다.
 *
 * SaveEngine은 FakeClock이라 주기 flush가 돌지 않는다 — 캐릭터 문서의 write-behind 영속은 오직
 * `shutdown()`이다. 은행 트랜잭션은 커밋 시점에 캐릭터·계좌 문서를 함께 쓰므로, `shutdown()`의 flush가
 * 그 결과를 옛 스냅샷으로 되돌리지 않는지도 같이 본다. 보관·인출은 물건 owner를 write-behind 마킹으로 옮기므로
 * flush 전 재접속·크래시 모사·옛 스냅샷 경합을 DB와 진입 스냅샷으로 확인한다.
 */

const BANK_ROOM = 1027
const PLAIN_ROOM = 100
const A = 'bank-live-a'
const B = 'bank-live-b'
const A_COOKIE = 'bank-live-a-cookie'
const A_ACCOUNT = 'bank-live-a-account'
const B_ACCOUNT = 'bank-live-b-account'
const A_BANK_ID = '650000000000000000000ba1'
const B_BANK_ID = '650000000000000000000ba2'
const START_GOLD = 1000
const SWORD_ID = 'bank-live-sword'

const ACCOUNTS: readonly HarnessAccount[] = [
  {
    cookie: A_COOKIE,
    accountId: A_ACCOUNT,
    character: { characterId: A, name: '저금왕', class: 4, race: 1, level: 7 },
  },
]

const ROOMS = [
  makeRoom({ roomId: BANK_ROOM, name: '은행', flags: roomFlags(RBANK) }),
  makeRoom({ roomId: PLAIN_ROOM, name: '광장' }),
]

let mongo: MongoTestDb
let repos: MongoRepos
let service: BankTransactionService

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_bank_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  service = new BankTransactionService(mongo.client, mongo.db)
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('은행 금화 명령 → 트랜잭션·write-behind (실 소켓 · 실 Mongo replica set)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all([
      mongo.db.collection('characters').deleteMany({}),
      mongo.db.collection('bankAccounts').deleteMany({}),
      mongo.db.collection('objects').deleteMany({}),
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

  async function seedCharacter(id: string, accountId: string, room: number): Promise<void> {
    await repos.characters.insert(
      makeCharacter({ _id: id, name: id, accountId, currentRoom: room, gold: START_GOLD }),
    )
  }

  async function seedBank(id: string, owner: string, gold: number): Promise<void> {
    await repos.bank.insert({ _id: id, owner, gold, schemaVersion: 1 })
  }

  async function dbCharGold(id: string): Promise<number | undefined> {
    const doc = await mongo.db.collection<Character>('characters').findOne({ _id: id })
    return doc?.gold
  }

  async function dbBank(owner: string): Promise<BankAccount | null> {
    return mongo.db.collection<BankAccount>('bankAccounts').findOne({ owner })
  }

  /** A 소유 장검 1건을 저장소에 심는다. */
  async function seedSword(): Promise<ObjectInstance> {
    const sword = makeObjectInstance({
      _id: SWORD_ID,
      name: '장검',
      keys: ['장검'],
      owner: { type: 'character', id: A },
    })
    await repos.objects.insert(sword)
    return sword
  }

  /** A 계좌(`A_BANK_ID`)와 그 계좌 소유 장검 1건을 저장소에 심는다. */
  async function seedVaultSword(): Promise<void> {
    await seedBank(A_BANK_ID, A, 0)
    await repos.objects.insert(
      makeObjectInstance({
        _id: SWORD_ID,
        name: '장검',
        keys: ['장검'],
        owner: { type: 'bank', id: A_BANK_ID },
      }),
    )
  }

  /** 장검을 받고 본인 결과 두 프레임을 확인한다. */
  async function retrieveSword(
    client: ReturnType<typeof connect>,
    s: EnteredSession,
  ): Promise<void> {
    send(client, { type: 'item:bank', action: 'retrieve', target: '장검', id: 'r1' })
    expect(await s.reader.next()).toMatchObject({
      type: 'inventory:added',
      item: { id: SWORD_ID },
      index: 0,
    })
    expect(await s.reader.next()).toEqual({
      type: 'bank:result',
      action: 'retrieve',
      items: ['장검'],
    })
  }

  async function dbObjects(id: string): Promise<ObjectInstance[]> {
    return mongo.db.collection<ObjectInstance>('objects').find({ _id: id }).toArray()
  }

  /** 장검을 보관하고 본인 결과 두 프레임을 확인한다. */
  async function storeSword(client: ReturnType<typeof connect>, s: EnteredSession): Promise<void> {
    send(client, { type: 'item:bank', action: 'store', target: '장검', id: 's1' })
    expect(await s.reader.next()).toEqual({ type: 'inventory:removed', ids: [SWORD_ID] })
    expect(await s.reader.next()).toEqual({ type: 'bank:result', action: 'store', items: ['장검'] })
  }

  /** 은행 입력을 실은 앱을 띄우고 A로 진입한다. */
  async function enterA(): Promise<{
    h: MongoSocketApp
    client: ReturnType<typeof connect>
    s: EnteredSession
    url: string
  }> {
    const h = buildMongoSocketApp(
      repos,
      ROOMS,
      ACCOUNTS,
      { warn: vi.fn(), error: vi.fn() },
      { bank: { transactions: service } },
    )
    apps.push(h)
    const url = await listen(h)
    const client = connect(url, A_COOKIE)
    const s = await enterWorld(client, A)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: A })
    return { h, client, s, url }
  }

  function send(client: ReturnType<typeof connect>, command: ClientCommand): void {
    client.send(JSON.stringify(command))
  }

  it('B1 — 은행 방 입금은 결과대로 영속하고 shutdown() 뒤 DB 금화·잔고가 결과와 같다', async () => {
    await seedCharacter(A, A_ACCOUNT, BANK_ROOM)
    const { h, client, s } = await enterA()

    send(client, { type: 'item:bank', action: 'deposit', amount: 300, id: 'd1' })
    expect(await s.reader.next()).toMatchObject({ type: 'character:stats', gold: START_GOLD - 300 })
    expect(await s.reader.next()).toEqual({
      type: 'bank:result',
      action: 'deposit',
      amount: 300,
      bankGold: 300,
    })
    expect(h.liveRegistry.get(A)?.character.gold).toBe(START_GOLD - 300)

    await closeAndWaitForRelease(h, client, A, BANK_ROOM)
    await h.saveEngine.shutdown()

    expect(await dbCharGold(A)).toBe(START_GOLD - 300)
    expect(await dbBank(A)).toMatchObject({ owner: A, gold: 300 })
  })

  it('B1 — 은행이 아닌 방의 입금은 rule_rejected이고 DB가 바뀌지 않는다(계좌도 만들지 않는다)', async () => {
    await seedCharacter(A, A_ACCOUNT, PLAIN_ROOM)
    const { h, client, s } = await enterA()

    send(client, { type: 'item:bank', action: 'deposit', amount: 300, id: 'd1' })
    expect(await s.reader.next()).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: BANK_MESSAGES.notBank,
      correlationId: 'd1',
    })

    await closeAndWaitForRelease(h, client, A, PLAIN_ROOM)
    await h.saveEngine.shutdown()

    expect(await dbCharGold(A)).toBe(START_GOLD)
    expect(await dbBank(A)).toBeNull()
  })

  it('B5 — 남의 계좌 id를 조정기에 직접 넣은 입금은 abort되고 두 계좌·두 캐릭터 금화가 그대로다', async () => {
    await seedCharacter(A, A_ACCOUNT, BANK_ROOM)
    await seedCharacter(B, B_ACCOUNT, BANK_ROOM)
    await seedBank(A_BANK_ID, A, 0)
    await seedBank(B_BANK_ID, B, 500)
    const { h, client } = await enterA()
    const coordinator = makeBankGoldCoordinator({
      engine: h.saveEngine,
      registry: h.liveRegistry,
      transactions: service,
    })

    // owner 불일치는 은행 쪽 CAS 매칭0 → 입금은 BankCapExceededError로 표면화된다(D8)
    await expect(coordinator.deposit(A, B_BANK_ID, 100)).rejects.toBeInstanceOf(BankCapExceededError)
    expect(h.liveRegistry.get(A)?.character.gold).toBe(START_GOLD)

    await closeAndWaitForRelease(h, client, A, BANK_ROOM)
    await h.saveEngine.shutdown()

    expect(await dbCharGold(A)).toBe(START_GOLD)
    expect(await dbCharGold(B)).toBe(START_GOLD)
    expect(await dbBank(A)).toMatchObject({ _id: A_BANK_ID, gold: 0 })
    expect(await dbBank(B)).toMatchObject({ _id: B_BANK_ID, gold: 500 })
  })

  it('B6 — 입금 직후 보낸 잔액은 레인에서 차례를 기다려 입금이 반영된 잔고를 돌려준다', async () => {
    await seedCharacter(A, A_ACCOUNT, BANK_ROOM)
    await seedBank(A_BANK_ID, A, 50)
    const { client, s } = await enterA()

    send(client, { type: 'item:bank', action: 'deposit', amount: 200, id: 'd1' })
    send(client, { type: 'item:bank', action: 'balance', id: 'b1' })

    expect(await s.reader.next()).toMatchObject({ type: 'character:stats', gold: START_GOLD - 200 })
    expect(await s.reader.next()).toEqual({
      type: 'bank:result',
      action: 'deposit',
      amount: 200,
      bankGold: 250,
    })
    expect(await s.reader.next()).toEqual({ type: 'bank:result', action: 'balance', bankGold: 250 })
  })

  it('출금 성공 뒤 shutdown()의 flush가 결과를 되돌리지 않고 소지금 + 잔고 합이 보존된다', async () => {
    await seedCharacter(A, A_ACCOUNT, BANK_ROOM)
    await seedBank(A_BANK_ID, A, 500)
    const { h, client, s } = await enterA()

    send(client, { type: 'item:bank', action: 'withdraw', amount: 200, id: 'w1' })
    expect(await s.reader.next()).toMatchObject({ type: 'character:stats', gold: START_GOLD + 200 })
    expect(await s.reader.next()).toEqual({
      type: 'bank:result',
      action: 'withdraw',
      amount: 200,
      bankGold: 300,
    })

    await closeAndWaitForRelease(h, client, A, BANK_ROOM)
    await h.saveEngine.shutdown()

    const charGold = await dbCharGold(A)
    const bank = await dbBank(A)
    expect(charGold).toBe(START_GOLD + 200)
    expect(bank?.gold).toBe(300)
    expect((charGold ?? 0) + (bank?.gold ?? 0)).toBe(START_GOLD + 500)
  })

  it('B2 — 보관 뒤 flush 전에 재접속하면 인벤에 없고 보관물 목록에 있다', async () => {
    await seedCharacter(A, A_ACCOUNT, BANK_ROOM)
    await seedSword()
    const { h, client, s, url } = await enterA()
    expect(snapshotIds(s.inventory)).toEqual([SWORD_ID])

    await storeSword(client, s)
    await closeAndWaitForRelease(h, client, A, BANK_ROOM)
    // flush 미실행 — owner=은행 스냅샷은 보류 중이고 저장소는 아직 캐릭터 소유다.
    expect(h.saveEngine.peekPending('objects', SWORD_ID)).toMatchObject({
      owner: { type: 'bank' },
    })

    const again = connect(url, A_COOKIE)
    const re = await enterWorld(again, A)
    expect(snapshotIds(re.inventory)).toEqual([])
    send(again, { type: 'item:bank', action: 'list', id: 'l1' })
    expect(await re.reader.next()).toEqual({ type: 'bank:list', hasAccount: true, items: ['장검'] })
  })

  it('B3 — 보관 직후 엔진을 버리면(크래시 모사) DB의 물건은 캐릭터 소유 한 건이다', async () => {
    await seedCharacter(A, A_ACCOUNT, BANK_ROOM)
    await seedSword()
    const { client, s } = await enterA()

    await storeSword(client, s)

    // shutdown 없이 DB를 읽는다 — write-behind 손실 모델대로 보관 전 상태 한 건이 남는다.
    const docs = await dbObjects(SWORD_ID)
    expect(docs).toHaveLength(1)
    expect(docs[0]?.owner).toEqual({ type: 'character', id: A })
  })

  it('B4 — 옛 스냅샷(owner=캐릭터) write가 큐에 있을 때 보관하면 shutdown() 뒤 DB owner는 은행이다', async () => {
    await seedCharacter(A, A_ACCOUNT, BANK_ROOM)
    const sword = await seedSword()
    const { h, client, s } = await enterA()
    // 옛 스냅샷을 마킹하고 flush tick으로 큐에 올린 뒤 저장소 write 안에서 붙잡는다(in-flight).
    const original = repos.objects.upsert.bind(repos.objects)
    let entered: () => void = () => undefined
    let release: () => void = () => undefined
    const enteredGate = new Promise<void>((r) => (entered = r))
    const releaseGate = new Promise<void>((r) => (release = r))
    const upsert = vi.spyOn(repos.objects, 'upsert').mockImplementationOnce(async (doc) => {
      entered()
      await releaseGate
      return original(doc)
    })
    try {
      h.saveEngine.markDirty('objects', SWORD_ID, { ...sword })
      h.clock.tick()
      await enteredGate

      await storeSword(client, s)
      release()
      await closeAndWaitForRelease(h, client, A, BANK_ROOM)
      await h.saveEngine.shutdown()
      // 옛 스냅샷 write가 먼저 착지하고, 보관 마킹(owner=은행) write가 뒤에 덮었다.
      expect(upsert.mock.calls.map(([doc]) => doc.owner.type)).toEqual(['character', 'bank'])
    } finally {
      release()
      upsert.mockRestore()
    }

    const docs = await dbObjects(SWORD_ID)
    const account = await dbBank(A)
    expect(docs).toHaveLength(1)
    expect(docs[0]?.owner).toEqual({ type: 'bank', id: account?._id })
  })

  it('B2 — 인출 뒤 flush 전에 재접속하면 인벤에 있고 보관물 목록에 없다', async () => {
    await seedCharacter(A, A_ACCOUNT, BANK_ROOM)
    await seedVaultSword()
    const { h, client, s, url } = await enterA()
    expect(snapshotIds(s.inventory)).toEqual([])

    await retrieveSword(client, s)
    await closeAndWaitForRelease(h, client, A, BANK_ROOM)
    // flush 미실행 — owner=캐릭터 스냅샷은 보류 중이고 저장소는 아직 은행 소유다.
    expect(h.saveEngine.peekPending('objects', SWORD_ID)).toMatchObject({
      owner: { type: 'character', id: A },
    })

    const again = connect(url, A_COOKIE)
    const re = await enterWorld(again, A)
    expect(snapshotIds(re.inventory)).toEqual([SWORD_ID])
    send(again, { type: 'item:bank', action: 'list', id: 'l1' })
    expect(await re.reader.next()).toEqual({ type: 'bank:list', hasAccount: true, items: [] })
  })

  it('B3 — 인출 직후 엔진을 버리면(크래시 모사) DB의 물건은 은행 소유 한 건이다', async () => {
    await seedCharacter(A, A_ACCOUNT, BANK_ROOM)
    await seedVaultSword()
    const { client, s } = await enterA()

    await retrieveSword(client, s)

    // shutdown 없이 DB를 읽는다 — write-behind 손실 모델대로 인출 전 상태 한 건이 남는다.
    const docs = await dbObjects(SWORD_ID)
    expect(docs).toHaveLength(1)
    expect(docs[0]?.owner).toEqual({ type: 'bank', id: A_BANK_ID })
  })

  it('인출 뒤 shutdown()하면 DB owner는 캐릭터다', async () => {
    await seedCharacter(A, A_ACCOUNT, BANK_ROOM)
    await seedVaultSword()
    const { h, client, s } = await enterA()

    await retrieveSword(client, s)
    await closeAndWaitForRelease(h, client, A, BANK_ROOM)
    await h.saveEngine.shutdown()

    const docs = await dbObjects(SWORD_ID)
    expect(docs).toHaveLength(1)
    expect(docs[0]?.owner).toEqual({ type: 'character', id: A })
  })
})
