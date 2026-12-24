import { WebSocket } from 'ws'
import type { FastifyInstance } from 'fastify'
import { ObjectId, type Db } from 'mongodb'
import { PROTOCOL_VERSION, type CharacterSummary, type RoomNode, type ServerEvent } from 'shared'
import { buildApp } from '../app.js'
import { InMemorySessionAuthAdapter } from '../auth/inMemorySessionAuthAdapter.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { BankRepository } from '../repo/bankRepository.js'
import { MailRepository } from '../repo/mailRepository.js'
import type { MailStore } from '../mail/mailStore.js'
import type { BoardStore } from '../board/boardStore.js'
import type { MemoStore } from '../memo/memoStore.js'
import type { FingerStore } from '../finger/fingerStore.js'
import type { VoteStore } from '../repo/voteRepository.js'
import type { FamilyStore } from '../family/familyStore.js'
import type { PlayTimeHandler } from '../world/playTimeBinding.js'
import { WorldRepository } from '../repo/worldRepository.js'
import { ObjectRepository, type ObjectRepositoryLogger } from '../repo/objectRepository.js'
import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import { SaveEngine } from '../save/saveEngine.js'
import { NOOP_LOGGER } from '../save/logger.js'
import { FakeClock } from '../util/clock.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../world/liveCharacterRegistry.js'
import { createWorldRuntime } from '../world/worldRuntime.js'
import type { LiveWorldWiringBundle, LiveWorldLogger } from './liveWorldWiring.js'
import type { BankWiringInputs } from './bankDeps.js'
import {
  createMessageReader,
  newAuthedClient,
  startTestServer,
  waitFor,
  waitForOpen,
  type MessageReader,
} from './wsTestClient.testutil.js'

/**
 * 실 Mongo 소켓 하네스(#222 Story 13) — 실 웹소켓 플러그인·세션 FSM 위에 **실 Mongo 저장소 4종**
 * (`CharacterRepository`·`ObjectRepository`·`BankRepository`·`WorldRepository`)과 실 `SaveEngine`을 얹는다.
 *
 * 형제 하네스(`liveWorld.e2e`·`studyLiveWorld.e2e`·`reconnectRevert.testutil`)는 저장소가 fake라 저장소
 * 읽기 경계(v1 승격·`_id` 바이트 순 정렬)와 실제 upsert·툼스톤 write를 거치지 않는다. 이 하네스는 그
 * 경계를 그대로 태워 줍기 → 저장 → 재접속 경로를 프로덕션 조립(`index.ts`)과 같은 모양으로 검증한다.
 *
 * - 저장소는 **파일당 1벌**(`createMongoRepos`)이고, 앱은 테스트가 필요할 때마다 새로 만든다
 *   (`buildMongoSocketApp` — 새 레지스트리·새 SaveEngine·새 월드 그래프). 같은 Mongo 위에 새 앱을 띄우면
 *   "재시작 뒤 새 세션"이 된다.
 * - SaveEngine은 FakeClock이라 주기 flush가 돌지 않는다 — 영속은 오직 `saveEngine.shutdown()`이다.
 *   그래서 "flush 미실행" 전제가 결정적이다.
 * - 재접속 grace는 테스트 파일이 env(`WS_RECONNECT_GRACE_MS='1'`)로 낮춘다 — 소켓을 닫으면 곧 엔트리가
 *   release된다(`waitForRelease`가 실제 해제를 확인한다).
 *
 * 테스트 인프라다 — 커버리지·빌드에서 제외된다(`*.testutil.ts`).
 */

/** 파일당 1벌의 실 Mongo 저장소 묶음. */
export interface MongoRepos {
  readonly db: Db
  readonly characters: CharacterRepository
  readonly objects: ObjectRepository
  readonly bank: BankRepository
  readonly world: WorldRepository
  readonly mails: MailRepository
}

/** 실 저장소 4종을 만들고 인덱스를 보장한다(`index.ts` 부팅 순서 미러 — 템플릿 → objects → 나머지). */
export async function createMongoRepos(
  db: Db,
  templates: ObjectTemplateIndex,
  logger: ObjectRepositoryLogger,
): Promise<MongoRepos> {
  const objects = new ObjectRepository(db, templates, logger)
  const characters = new CharacterRepository(db, objects)
  const bank = new BankRepository(db, objects)
  const world = new WorldRepository(db)
  const mails = new MailRepository(db)
  await Promise.all([objects.init(), characters.init(), bank.init(), mails.init()])
  return { db, characters, objects, bank, world, mails }
}

/** 하네스 인증 시드 1건 — 쿠키 하나가 계정 하나·캐릭터 하나에 대응한다. */
export interface HarnessAccount {
  readonly cookie: string
  readonly accountId: string
  readonly character: CharacterSummary
}

/** 앱 1벌 — 테스트가 관측하는 라이브 상태 핸들을 함께 돌려준다. */
export interface MongoSocketApp {
  readonly app: FastifyInstance
  readonly worldGraph: Map<number, RoomNode>
  readonly liveRegistry: LiveCharacterRegistry
  readonly saveEngine: SaveEngine
  /** SaveEngine 주기 flush 시계 — `tick()`이 flush 한 번을 발사한다(기본은 돌지 않는다). */
  readonly clock: FakeClock
  readonly bundle: LiveWorldWiringBundle
  /** 은행 입력 — `bank` 선택 인자를 줬을 때만 있다. */
  readonly bankWiringInputs?: BankWiringInputs
}

/** 은행 명령을 켜는 선택 인자 — 트랜잭션 서비스만 받고 나머지 입력은 이 앱의 저장소·SaveEngine에서 만든다. */
export interface MongoSocketBankOptions {
  readonly transactions: BankWiringInputs['transactions']
}

/**
 * 실 저장소 위에 앱을 1벌 조립한다. 묶음 필드는 `index.ts`의 `liveWorldDeps` 조립을 미러한다 — 저장 seam
 * (`markDirty`·`markDirtyRelocating`·`peekPending`·`peekPendingObjects`)은 모두 이 앱의 SaveEngine으로
 * 위임하고, 사망 seam 원재료(`spawnTemplates`·`alloc`)와 방 훅은 `worldRuntime`의 인스턴스를 그대로 싣는다.
 * 월드 시계 슬롯은 등록하지 않는다(틱이 돌지 않는다).
 *
 * `bank`를 주면 `index.ts`의 `bankWiringInputs` 조립을 미러해 은행 명령(`item:bank`)을 켠다 — 계좌 저장소는
 * `repos.bank`, fence·보류 조회·원시 마킹은 이 앱의 SaveEngine 위임, 계좌 `_id`는 ObjectId 16진 문자열이다.
 */
export function buildMongoSocketApp(
  repos: MongoRepos,
  rooms: readonly RoomNode[],
  accounts: readonly HarnessAccount[],
  logger: LiveWorldLogger,
  bank?: MongoSocketBankOptions,
  mail?: { readonly store: MailStore },
  board?: { readonly store: BoardStore },
  // 템플릿 인덱스(대장간 900~904 등) — 주면 묶음 `objectTemplates`로 싣는다.
  objectTemplates?: ObjectTemplateIndex,
  memo?: { readonly store: MemoStore },
  finger?: { readonly store: FingerStore },
  // 누적 접속 시간 seam — 가짜 벽시계와 처리기 포획.
  playTime?: {
    readonly wallNowMs: () => number
    readonly bindPlayTime: (handler: PlayTimeHandler) => void
  },
  vote?: { readonly store: VoteStore },
  family?: { readonly store: FamilyStore },
  house?: Pick<LiveWorldWiringBundle, 'houseDirectory' | 'houseInviteStore'>,
): MongoSocketApp {
  const worldGraph = new Map<number, RoomNode>(rooms.map((room) => [room.roomId, room]))
  const clock = new FakeClock()
  const saveEngine = new SaveEngine(
    repos.characters,
    repos.bank,
    repos.world,
    repos.objects,
    NOOP_LOGGER,
    { clock, queueOptions: { sleep: () => Promise.resolve() } },
  )
  saveEngine.start()

  const now = (): number => 0
  const worldRuntime = createWorldRuntime(worldGraph, { now, templates: new Map(), events: [] })
  const liveRegistry = createLiveCharacterRegistry()
  const bundle: LiveWorldWiringBundle = {
    worldGraph,
    liveRegistry,
    characterRepo: repos.characters,
    spawnTemplates: worldRuntime.templates,
    alloc: worldRuntime.alloc,
    markDirty: (collection, id, snapshot) => saveEngine.markDirty(collection, id, snapshot),
    markDirtyRelocating: (collection, id, snapshot) =>
      saveEngine.markDirtyRelocating(collection, id, snapshot),
    peekPending: (collection, id) => saveEngine.peekPending(collection, id),
    peekPendingObjects: () => saveEngine.peekPendingObjects(),
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now,
    onRoomEntered: worldRuntime.onRoomEntered,
    onRoomLeft: worldRuntime.onRoomLeft,
    logger,
    ...(mail === undefined ? {} : { mailStore: mail.store }),
    ...(board === undefined ? {} : { boardStore: board.store }),
    ...(objectTemplates === undefined ? {} : { objectTemplates }),
    ...(memo === undefined ? {} : { memoStore: memo.store }),
    ...(finger === undefined ? {} : { fingerStore: finger.store }),
    ...playTime,
    ...(vote === undefined ? {} : { voteStore: vote.store }),
    ...(family === undefined ? {} : { familyStore: family.store }),
    ...house,
  }

  const sessionAuth = new InMemorySessionAuthAdapter({
    cookieToAccount: Object.fromEntries(accounts.map((a) => [a.cookie, a.accountId])),
    characters: Object.fromEntries(accounts.map((a) => [a.accountId, [a.character]])),
  })

  const bankWiringInputs: BankWiringInputs | undefined =
    bank === undefined
      ? undefined
      : {
          transactions: bank.transactions,
          bankAccounts: repos.bank,
          openFence: (keys) => saveEngine.openFence(keys),
          peekPending: (collection, id) => saveEngine.peekPending(collection, id),
          markDirty: (collection, id, snapshot) => saveEngine.markDirty(collection, id, snapshot),
          newBankAccountId: () => new ObjectId().toHexString(),
          findObjectsByOwner: (owner) => repos.objects.findByOwner(owner),
          peekPendingObjects: () => saveEngine.peekPendingObjects(),
        }

  const app = buildApp({
    sessionAuth,
    liveWorldDeps: bundle,
    ...(bankWiringInputs === undefined ? {} : { bankWiringInputs }),
  })
  return {
    app,
    worldGraph,
    liveRegistry,
    saveEngine,
    clock,
    bundle,
    ...(bankWiringInputs === undefined ? {} : { bankWiringInputs }),
  }
}

/** 앱을 실 TCP로 띄운다(포트 0). */
export function listen(h: MongoSocketApp): Promise<string> {
  return startTestServer(h.app)
}

/** 쿠키로 인증한 실 `ws` 클라이언트를 만든다. */
export function connect(url: string, cookie: string): WebSocket {
  return newAuthedClient(url, { cookie })
}

/** `character:spells`를 뺀 진입 프레임 4종과 이후 프레임 리더. */
export interface EnteredSession {
  readonly reader: MessageReader
  readonly entered: ServerEvent
  readonly room: ServerEvent
  readonly inventory: ServerEvent
  readonly stats: ServerEvent
}

/**
 * 진입 헬퍼 — connect→hello→ready→characterList→prompt→selectCharacter 뒤 진입 프레임
 * `session:entered|resumed → world:room → inventory:snapshot{reason:'entry'} → character:spells → character:stats`를
 * 읽고, `character:spells`를 뺀 넷을 돌려준다.
 * 리더는 소켓 생성 직후(첫 프레임 전) 만들어야 하므로 이 헬퍼를 소켓 생성 직후 부른다.
 */
export async function enterWorld(client: WebSocket, characterId: string): Promise<EnteredSession> {
  const reader = createMessageReader(client)
  await waitForOpen(client)
  await reader.next() // system:hello
  client.send(JSON.stringify({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION }))
  await reader.next() // session:characterList
  await reader.next() // session:prompt(selectCharacter)
  client.send(JSON.stringify({ type: 'session:selectCharacter', characterId }))
  const entered = await reader.next()
  const room = await reader.next()
  const inventory = await reader.next()
  await reader.next() // character:spells
  const stats = await reader.next()
  return { reader, entered, room, inventory, stats }
}

/** `inventory:snapshot` 프레임의 `items[].id`. 다른 프레임이면 throw해 진입 순서 위반을 드러낸다. */
export function snapshotIds(event: ServerEvent): string[] {
  if (event.type !== 'inventory:snapshot') {
    throw new Error(`inventory:snapshot 이 아니다: ${event.type}`)
  }
  return event.items.map((item) => item.id)
}

/** 리더에서 `type` 프레임이 나올 때까지 소비한다(다른 프레임은 건너뛴다). */
export async function nextOfType<T extends ServerEvent['type']>(
  reader: MessageReader,
  type: T,
): Promise<Extract<ServerEvent, { type: T }>> {
  for (;;) {
    const frame = await reader.next()
    if (frame.type === type) return frame as Extract<ServerEvent, { type: T }>
  }
}

/**
 * 소켓을 닫고 엔트리가 **실제로** 해제될 때까지 기다린다 — 라이브 레지스트리·세션 레지스트리·방 occupants
 * 세 곳에서 모두 빠져야 한다. 해제 전에 재진입하면 기존 엔트리를 재사용(resumed)해 재적재·pending 겹치기
 * 경로를 타지 않으므로, 재진입 전에 반드시 이 헬퍼를 거친다.
 */
export async function closeAndWaitForRelease(
  h: MongoSocketApp,
  client: WebSocket,
  characterId: string,
  roomId: number,
): Promise<void> {
  client.close()
  await waitFor(
    () =>
      h.liveRegistry.get(characterId) === undefined &&
      h.app.wsSessionRegistry.get(characterId) === undefined &&
      h.worldGraph.get(roomId)?.occupants.has(characterId) === false,
    2000,
  )
}

/**
 * 앱들을 정리한다 — 등록 바인딩을 일괄 종결(grace·idle 타이머 해제)하고 app을 닫은 뒤, 각 SaveEngine을
 * 드레인한다. 드레인을 기다려야 다음 테스트의 컬렉션 정리 뒤에 이전 테스트의 write가 끼어들지 않는다.
 */
export async function closeApps(apps: readonly MongoSocketApp[]): Promise<void> {
  for (const h of apps) {
    h.app.wsShutdown.markShuttingDown()
    h.app.wsShutdown.converge()
  }
  await Promise.all(apps.map((h) => h.app.close()))
  for (const h of apps) await h.saveEngine.shutdown()
}
