import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MongoOperationTimeoutError } from 'mongodb'
import { PROTOCOL_VERSION, type Character, type ClientCommand } from 'shared'
import { buildApp } from '../app.js'
import { START_ROOM, STARTING_GOLD } from '../auth/characterStartDefaults.js'
import { FirebaseSessionAuthAdapter } from '../auth/firebaseSessionAuthAdapter.js'
import { BankTransactionService } from '../bank/bankTransactionService.js'
import { resetConfigForTests } from '../config/env.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { AccountRepository } from '../repo/accountRepository.js'
import { BankRepository } from '../repo/bankRepository.js'
import { createBlockedReplies } from '../repo/blockedReplies.testutil.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { RBANK } from '../world/roomFlags.js'
import {
  CREATE_CONFIRM_VALUE,
  CREATE_PROMPT_IDS,
  CREATE_SENTINEL,
  DELETE_CONFIRM_PROMPT_ID,
  DELETE_CONFIRM_VALUE,
  DELETE_SELECT_PROMPT_ID,
  DELETE_SENTINEL,
  SELECT_CHARACTER_PROMPT_ID,
} from './fsm/sessionFsm.js'
import { BANK_INTERNAL_MESSAGE } from './handlers/bankGold.js'
import {
  buildMongoSocketApp,
  closeAndWaitForRelease,
  closeApps,
  connect,
  createMongoRepos,
  listen,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'
import {
  createMessageReader,
  DEFAULT_TEST_ORIGIN,
  waitForClose,
  waitForOpen,
} from './wsTestClient.testutil.js'

/**
 * 끊긴 조회 뒤의 접속·생성·삭제·은행. 제한이 짧은 저장소와 실제 인증 어댑터로 앱을 조립하고, mongod의 응답을
 * 막아 조회를 끊는다. 저장소 하나하나의 제한은 `repo/*.timeout.test.ts`에서 본다.
 */

/** 조회는 LIMIT_MS에 끊긴다. 제한이 없으면 BLOCK_MS 뒤에 오류 대신 정상 프레임이 온다. */
const LIMIT_MS = 400
const READER_MS = 5_000
const BLOCK_MS = 1_800
/** 조회가 끊긴 뒤에 지나도록 LIMIT_MS보다 넉넉히 길다. */
const SESSION_DEADLINE_MS = 3_000

const DB_NAME = 'muhan_entry_read_limit_test'
const COOKIE = 'entry-limit-cookie'
const ACCOUNT = 'entry-limit-account'
const CHAR = 'entry-limit-char'
const SWORD = 'entry-limit-sword'
const GOLD = 1_000
const BANK_GOLD = 500
const OWNER = { type: 'character', id: CHAR } as const

const INTERNAL = { type: 'error', code: 'internal' }
const SELECT_PROMPT = { type: 'session:prompt', promptId: SELECT_CHARACTER_PROMPT_ID }

type BlockMode = 'alwaysOn' | { readonly skip: number } | { readonly times: number }
type Spied = { readonly mock: { readonly results: readonly { readonly value: unknown }[] } }

let mongo: MongoTestDb
/** 준비와 확인에 쓴다. */
let seeds: MongoRepos
let replies: ReturnType<typeof createBlockedReplies>
let limited: MongoRepos
let app: MongoSocketApp
let url: string

beforeAll(async () => {
  mongo = await createMongoTestDb(DB_NAME, { enableTestCommands: true })
  replies = createBlockedReplies(mongo)
  seeds = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(() => mongo.cleanup())

/** 하네스의 인메모리 인증은 DB를 읽지 않으므로, 실제 어댑터로 앱만 다시 조립한다. */
function buildLimitedApp(): MongoSocketApp {
  const { db, client } = mongo
  const logger = { warn: vi.fn(), error: vi.fn() }
  const objects = new ObjectRepository(db, makeTemplateIndex([]), logger, LIMIT_MS)
  const characters = new CharacterRepository(db, objects, LIMIT_MS)
  limited = { ...seeds, objects, characters, bank: new BankRepository(db, objects, LIMIT_MS) }

  const room = makeRoom({ roomId: START_ROOM, name: '은행', flags: roomFlags(RBANK) })
  const transactions = new BankTransactionService(client, db)
  const base = buildMongoSocketApp(limited, [room], [], logger, { bank: { transactions } })
  const verifier = (cookie: string) => Promise.resolve(cookie === COOKIE ? { uid: ACCOUNT } : null)
  const accounts = new AccountRepository(db, LIMIT_MS)
  const sessionAuth = new FirebaseSessionAuthAdapter(verifier, accounts, characters)
  const { bundle: liveWorldDeps, bankWiringInputs } = base
  return { ...base, app: buildApp({ sessionAuth, liveWorldDeps, bankWiringInputs }) }
}

beforeEach(async () => {
  for (const name of ['accounts', 'characters', 'objects', 'bankAccounts']) {
    await mongo.db.collection(name).deleteMany({})
  }
  await seeds.characters.insert(
    makeCharacter({ _id: CHAR, accountId: ACCOUNT, currentRoom: START_ROOM, gold: GOLD }),
  )
  await seeds.objects.insert(makeObjectInstance({ _id: SWORD, owner: OWNER }))
  await seeds.bank.insert({
    _id: 'entry-limit-bank',
    owner: CHAR,
    gold: BANK_GOLD,
    schemaVersion: 1,
  })

  vi.stubEnv('MONGODB_URI', 'mongodb://localhost:27017')
  vi.stubEnv('WS_ALLOWED_ORIGINS', DEFAULT_TEST_ORIGIN)
  vi.stubEnv('WS_RECONNECT_GRACE_MS', '1')
  resetConfigForTests()
  app = buildLimitedApp()
  url = await listen(app)
})

afterEach(async () => {
  vi.restoreAllMocks()
  await replies.unblockReplies()
  await closeApps([app])
  vi.unstubAllEnvs()
  resetConfigForTests()
})

/** 그 컬렉션의 조회만 막는다. 풀을 데우는 일이 막기 설정을 덮어쓰므로 먼저 한다. */
async function blockFinds(collection = 'characters', mode: BlockMode = 'alwaysOn'): Promise<void> {
  await replies.warmPool(3)
  await mongo.client.db('admin').command({
    configureFailPoint: 'failCommand',
    mode,
    data: {
      failCommands: ['find'],
      namespace: `${DB_NAME}.${collection}`,
      blockConnection: true,
      blockTimeMS: BLOCK_MS,
    },
  })
}

/** 오류가 다른 까닭이 아니라 그 조회의 제한에서 왔는지 본다. */
async function expectCut(read: Spied, call = -1): Promise<void> {
  await expect(read.mock.results.at(call)?.value).rejects.toBeInstanceOf(MongoOperationTimeoutError)
}

/** 접속해 핸드셰이크까지 보낸다. */
async function open() {
  const client = connect(url, COOKIE)
  const reader = createMessageReader(client)
  await waitForOpen(client)
  const send = (command: ClientCommand): void => client.send(JSON.stringify(command))
  const session = {
    client,
    send,
    /** 다음 프레임들이 차례로 이 모양인지 본다. */
    expectFrames: async (...frames: readonly object[]) => {
      for (const frame of frames) expect(await reader.next(READER_MS)).toMatchObject(frame)
    },
  }
  await session.expectFrames({ type: 'system:hello' })
  send({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION })
  return session
}

type Session = Awaited<ReturnType<typeof open>>

/** 선택 화면까지 간다. */
async function openSelect(): Promise<Session> {
  const session = await open()
  await session.expectFrames(listOf(CHAR), SELECT_PROMPT)
  return session
}

type Act = (session: Session) => void

const select: Act = ({ send }) => send({ type: 'session:selectCharacter', characterId: CHAR })

function replyWith(promptId: string, value: string): Act {
  return ({ send }) => send({ type: 'session:reply', promptId, value })
}

/** 조회를 막은 채 `act`를 보내 오류를 받고, 막기를 푼다. */
async function cutRead(
  session: Session,
  read: Spied,
  act: Act,
  ...block: Parameters<typeof blockFinds>
): Promise<void> {
  await blockFinds(...block)
  act(session)
  await session.expectFrames(INTERNAL)
  await expectCut(read)
  await replies.unblockReplies()
}

const listOf = (...characterIds: readonly string[]) => ({
  type: 'session:characterList',
  characters: characterIds.map((characterId) => ({ characterId })),
})

/** 진입 프레임 다섯. */
const entryOf = (itemIds: readonly string[], gold: number) => [
  { type: 'session:entered' },
  { type: 'world:room' },
  { type: 'inventory:snapshot', items: itemIds.map((id) => ({ id })) },
  { type: 'character:spells', spells: [] },
  { type: 'character:stats', gold },
]

/** 나가면서 저장까지 마쳐도 DB의 금화가 그대로다. */
async function leave({ client }: Session): Promise<void> {
  await closeAndWaitForRelease(app, client, CHAR, START_ROOM)
  await app.saveEngine.shutdown()
  expect(await seeds.characters.findById(CHAR)).toMatchObject({ gold: GOLD, status: 'active' })
}

const occupants = () => [...(app.worldGraph.get(START_ROOM)?.occupants ?? [])]

describe('캐릭터 목록', () => {
  it('조회가 끊기면 오류를 받고, 접속 진행 제한이 지나면 닫히며, 다시 연결하면 목록이 온다', async () => {
    vi.stubEnv('WS_SESSION_DEADLINE_MS', String(SESSION_DEADLINE_MS))
    resetConfigForTests()
    const list = vi.spyOn(limited.characters, 'findByAccount')
    await blockFinds()
    const session = await open()
    const closed = waitForClose(session.client, 10_000)

    await session.expectFrames(INTERNAL)
    await expectCut(list)
    expect(session.client.readyState).toBe(session.client.OPEN)
    // 1005는 서버가 코드 없이 정상 종료했다는 뜻이다. 비정상으로 끊기면 1006이다.
    expect(await closed).toBe(1005)

    await replies.unblockReplies()
    await openSelect()
  })
})

describe('캐릭터 선택', () => {
  it.each([
    { read: '소유 확인', characterReads: 1 },
    { read: '캐릭터', characterReads: 2, mode: { skip: 1 } },
    { read: '소지품', characterReads: 2, collection: 'objects' },
  ])('$read 조회가 끊기면 월드에 없고, 다시 고르면 그대로 들어간다', async (row) => {
    const session = await openSelect()
    const findById = vi.spyOn(limited.characters, 'findById')
    const findInventory = vi.spyOn(limited.objects, 'findByOwner')
    const cut = row.collection === 'objects' ? findInventory : findById

    await cutRead(session, cut, select, row.collection, row.mode)

    expect(findById).toHaveBeenCalledTimes(row.characterReads)
    expect(findInventory).toHaveBeenCalledTimes(cut === findInventory ? 1 : 0)
    expect(app.liveRegistry.get(CHAR)).toBeUndefined()
    expect(app.app.wsSessionRegistry.get(CHAR)).toBeUndefined()
    expect(occupants()).toEqual([])

    select(session)
    await session.expectFrames(...entryOf([SWORD], GOLD))
    expect(app.liveRegistry.get(CHAR)?.inventory).toMatchObject([{ _id: SWORD }])
    expect(occupants()).toEqual([CHAR])
    await leave(session)
    expect(await seeds.objects.findByOwner(OWNER)).toMatchObject([{ _id: SWORD }])
  })
})

describe('캐릭터 생성', () => {
  const PROMPTS = Object.values(CREATE_PROMPT_IDS)
  const NAME = '새내기'
  /** 프롬프트 순서대로 보내는 답. */
  const ANSWERS = [NAME, '1', '2', '10 10 10 10 10', '2', '1', '3', CREATE_CONFIRM_VALUE]
  const answerName = replyWith(CREATE_PROMPT_IDS.name, NAME)
  const confirm = replyWith(CREATE_PROMPT_IDS.confirm, CREATE_CONFIRM_VALUE)

  async function openCreate(): Promise<Session> {
    const session = await openSelect()
    replyWith(SELECT_CHARACTER_PROMPT_ID, CREATE_SENTINEL)(session)
    await session.expectFrames({ promptId: CREATE_PROMPT_IDS.name })
    return session
  }

  it('이름 확인이 끊기면 이름 단계에 남아, 같은 이름을 다시 보내면 넘어간다', async () => {
    const session = await openCreate()
    const isNameTaken = vi.spyOn(limited.characters, 'isNameTaken')

    await cutRead(session, isNameTaken, answerName)

    answerName(session)
    await session.expectFrames({ promptId: CREATE_PROMPT_IDS.gender })
  })

  it('삽입 앞의 조회가 끊기면 만들지 않고 확정 단계에 남아, 다시 확정하면 만들고 들어간다', async () => {
    const session = await openCreate()
    for (const [index, promptId] of PROMPTS.slice(0, -1).entries()) {
      replyWith(promptId, ANSWERS[index] ?? '')(session)
      await session.expectFrames({ promptId: PROMPTS[index + 1] })
    }
    const insert = vi.spyOn(limited.characters, 'insert')

    await cutRead(session, insert, confirm)
    expect(await seeds.characters.isNameTaken(NAME)).toBe(false)
    expect(occupants()).toEqual([])

    confirm(session)
    await session.expectFrames(...entryOf([], STARTING_GOLD))
    expect(await seeds.characters.isNameTaken(NAME)).toBe(true)
  })
})

describe('캐릭터 삭제', () => {
  const askDelete = replyWith(SELECT_CHARACTER_PROMPT_ID, DELETE_SENTINEL)
  const confirm = replyWith(DELETE_CONFIRM_PROMPT_ID, DELETE_CONFIRM_VALUE)

  const expectStatus = async (status: Character['status']): Promise<void> =>
    expect(await seeds.characters.findById(CHAR)).toMatchObject({ status })

  async function openDelete(): Promise<Session> {
    const session = await openSelect()
    askDelete(session)
    await session.expectFrames(listOf(CHAR), { promptId: DELETE_SELECT_PROMPT_ID })
    return session
  }

  /** 월드에 들어가지 않고 확인을 물으면 대상 선택 단계다. */
  async function selectTarget(session: Session): Promise<void> {
    select(session)
    await session.expectFrames({ promptId: DELETE_CONFIRM_PROMPT_ID })
  }

  it.each([
    { read: '목록 조회', open: openSelect, method: 'findByAccount', act: askDelete },
    { read: '대상의 소유 확인', open: openDelete, method: 'findById', act: select },
  ] as const)('$read 도중 끊기면 삭제하지 않고 대상 선택 단계에 남는다', async (row) => {
    const session = await row.open()

    await cutRead(session, vi.spyOn(limited.characters, row.method), row.act)
    await expectStatus('active')
    await selectTarget(session)
  })

  it('확정의 소유 확인이 끊기면 삭제하지 않고 확정 단계에 남아, 다시 확정하면 삭제한다', async () => {
    const session = await openDelete()
    await selectTarget(session)
    await cutRead(session, vi.spyOn(limited.characters, 'findById'), confirm)
    await expectStatus('active')

    confirm(session)
    await session.expectFrames(listOf(), SELECT_PROMPT)
    await expectStatus('deleted')
  })

  it('삭제를 마친 뒤의 목록 조회가 끊기면 삭제는 남고 선택 화면으로 돌아와 있다', async () => {
    const session = await openDelete()
    await selectTarget(session)
    const list = vi.spyOn(limited.characters, 'findByAccount')

    await cutRead(session, list, confirm, 'characters', { skip: 1 })
    await expectStatus('deleted')

    // 선택 화면의 답이 통하고, 새로 온 목록에 삭제한 캐릭터가 없다.
    askDelete(session)
    await session.expectFrames(listOf())
  })
})

describe('은행', () => {
  it('잔액 조회가 끊겨도 기다리던 다음 명령이 돌고, 소지금과 잔액이 그대로다', async () => {
    const session = await openSelect()
    select(session)
    await session.expectFrames(...entryOf([SWORD], GOLD))
    const findAccount = vi.spyOn(limited.bank, 'findByOwner')
    await blockFinds('bankAccounts', { times: 1 })

    session.send({ type: 'item:bank', action: 'balance', id: 'b1' })
    session.send({ type: 'item:bank', action: 'balance', id: 'b2' })

    await session.expectFrames(
      { ...INTERNAL, message: BANK_INTERNAL_MESSAGE, correlationId: 'b1' },
      { type: 'bank:result', action: 'balance', bankGold: BANK_GOLD },
    )
    await expectCut(findAccount, 0)
    expect(app.liveRegistry.get(CHAR)?.character.gold).toBe(GOLD)

    await leave(session)
    expect(await seeds.bank.findByOwner(CHAR)).toMatchObject({ gold: BANK_GOLD })
  })
})
