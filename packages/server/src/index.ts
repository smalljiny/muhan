import { buildApp } from './app.js'
import {
  APP_CLOSE_TIMEOUT_MS,
  closeWithDeadline,
  trackUpgradeSockets,
} from './closeWithDeadline.js'
import { closeDbWithDeadline, DB_CLOSE_TIMEOUT_MS } from './closeDbWithDeadline.js'
import { runShutdownSequence } from './shutdownSequence.js'
import { getConfig } from './config/env.js'
import { DEV_SEED_CHARACTER } from './auth/devSeedSessionAuth.js'
import { assembleSessionAuth } from './auth/sessionAuthAssembly.js'
import { registerSessionRoutes } from './auth/sessionRoutes.js'
import {
  checkFirebaseAccessToken,
  createFirebaseIssuer,
  createFirebaseVerifier,
} from './auth/firebaseVerifier.js'
import { connectMongo } from './db/connection.js'
import { pingDb } from './db/health.js'
import { ObjectRepository } from './repo/objectRepository.js'
import { CharacterRepository } from './repo/characterRepository.js'
import { AccountRepository } from './repo/accountRepository.js'
import { BankRepository } from './repo/bankRepository.js'
import { WorldRepository } from './repo/worldRepository.js'
import { MailRepository } from './repo/mailRepository.js'
import { BoardRepository } from './repo/boardRepository.js'
import { MemoRepository } from './repo/memoRepository.js'
import { createMailStore } from './mail/mailStore.js'
import { createMemoStore } from './memo/memoStore.js'
import { createFingerStore } from './finger/fingerStore.js'
import { createAdminStore } from './admin/adminStore.js'
import { VoteRepository } from './repo/voteRepository.js'
import { FamilyRepository } from './repo/familyRepository.js'
import { createFamilyStore } from './family/familyStore.js'
import { HouseRepository } from './repo/houseRepository.js'
import { createHouseDirectory } from './house/houseDirectory.js'
import { startFamilyUpkeep } from './ws/familyUpkeep.js'
import { systemWallClockMs } from './ws/infoDeps.js'
import { createMarkCharacterDirty } from './world/markCharacterDirty.js'
import { SaveEngine } from './save/saveEngine.js'
import type { SaveLogger } from './save/logger.js'
import { loadObjectTemplates } from './items/objectTemplate.js'
import { createCarryRoller } from './items/carryRoll.js'
import { loadWorldGraph } from './world/worldGraph.js'
import { loadWorldMap } from './world/worldMap.js'
import { assertReviveRoom } from './progression/death.js'
import { WorldClock, bootTickFromEpochMs, type WorldTickLogger } from './world/worldClock.js'
import { createServerHealthLog } from './health/serverHealthLog.js'
import { createGameTime } from './world/gameTime.js'
import { createWorldRuntime } from './world/worldRuntime.js'
import { registerWorldSlots } from './world/registerWorldSlots.js'
import { createWorldRngs } from './world/worldRng.js'
import { defaultCombatRng } from './combat/dice.js'
import { createCombatTickBinding } from './world/combatTickBinding.js'
import { createHealthPulseBinding } from './world/healthPulseBinding.js'
import { createUpDmgExpiryBinding } from './world/upDmgExpiryBinding.js'
import { createCombatStateBinding } from './world/combatStateBinding.js'
import { createPlayTimeBinding } from './world/playTimeBinding.js'
import { createCreatureRemovedBinding } from './world/creatureRemovedBinding.js'
import { createRoomChangedBinding } from './world/roomChangedBinding.js'
import { createCreatureWanderedBinding } from './world/wanderNoticeBinding.js'
import { createLiveCharacterRegistry } from './world/liveCharacterRegistry.js'
import type { LiveWorldWiringBundle } from './ws/liveWorldWiring.js'
import { ObjectId } from 'mongodb'
import { BankTransactionService } from './bank/bankTransactionService.js'
import type { BankWiringInputs } from './ws/bankDeps.js'

// 부팅 엔트리 — env 검증(fail-fast) → DB 연결(fail-fast) → 세션 인증 조립(dev는 시드 보장) → 앱 구성 →
// SaveEngine 연결 → listen.
// 커버리지에서 제외(연결 코드). PORT는 getConfig().PORT 단일 출처를 쓴다(인라인 파싱 소거).
// SaveEngine.shutdown()의 drain+flush 로직은 테스트 가능한 곳(saveEngine.ts)에 두고, 여기서는
// 시그널 핸들러 등록만 한다.
async function boot(): Promise<void> {
  const config = getConfig()

  // 부팅 시 DB 연결. 실패하면 connectMongo가 throw → 아래 boot().catch에서 fail-fast.
  const conn = await connectMongo(config.MONGODB_URI, config.MONGODB_DB_NAME)

  // 기준 object 템플릿 인덱스를 1회 로드한다. 소비자는 ObjectRepository의 v1 문서 승격과 몬스터 소지품
  // 굴림기(아래 carryRoller)다. 승격 때문에 저장소 생성 **전에** 로드해 주입한다(스펙 §3.6 부팅 순서).
  const objectTemplates = loadObjectTemplates()

  // 저장소 인덱스를 프로덕션에서 보장한다. WorldRepository는 _id=roomId 자연키라 init 없음.
  // 승격 불가 경고 로거는 app.log를 호출 시점에 지연 조회한다(조회는 listen 이후에만 일어난다 —
  // 아래 saveLogger 위임 관례와 같다).
  const objects = new ObjectRepository(conn.db, objectTemplates, {
    warn: (context, message) => app.log.warn(context, message),
  })
  const characters = new CharacterRepository(conn.db, objects)
  const accounts = new AccountRepository(conn.db)
  const bank = new BankRepository(conn.db, objects)
  const world = new WorldRepository(conn.db)
  const mails = new MailRepository(conn.db)
  const boards = new BoardRepository(conn.db)
  const memos = new MemoRepository(conn.db)
  const votes = new VoteRepository(conn.db)
  const families = new FamilyRepository(conn.db)
  // 저마다 자기 컬렉션의 인덱스만 만들어 차례가 없다. 하나라도 실패하면 부팅을 멈춘다.
  await Promise.all([
    objects.init(),
    characters.init(),
    accounts.init(),
    bank.init(),
    mails.init(),
    boards.init(),
    memos.init(),
    votes.init(),
    families.init(),
  ])
  const familyStore = createFamilyStore(families, characters)
  // 사유지 게이트가 동기로 읽는 표. 첫 읽기가 실패하면 throw해 부팅을 멈춘다. 그 뒤의 실패는 앞의 표를 두고
  // 로그만 남긴다(app.log는 호출 시점에 읽는다 — 주기 읽기는 60초 뒤에야 시작한다).
  const houses = new HouseRepository(conn.db)
  const houseDirectory = createHouseDirectory({
    loadResidents: () => houses.listResidents(),
    loadInvites: () => houses.listInvites(),
  })
  await houseDirectory.start((err) =>
    app.log.error({ err }, '집 번호를 다시 읽지 못해 앞의 표를 그대로 쓴다'),
  )

  // 기준 방 번들을 인메모리 그래프로 로드한다(부팅 스코프에 보관). 템플릿·리스폰은 E4 범위.
  // 부활 방(1008)이 없으면 throw해 boot().catch fail-fast로 부팅을 중단한다(D9).
  const worldGraph = loadWorldGraph()
  assertReviveRoom(worldGraph)
  // 지역 배치. 파일이 없거나 형식이 틀리면 throw해 부팅을 멈춘다.
  const worldMap = loadWorldMap()

  // 라이브 캐릭터 레지스트리·게임시각을 만든다 — 라이브 월드 의존 묶음(Story 7)의 원재료다. 레지스트리는
  // 단일 인스턴스로 진입 코어·이동·수명 어댑터·발화자 방 리졸버가 공유한다(#3).
  const liveRegistry = createLiveCharacterRegistry()
  const gameTime = createGameTime()

  // 순환 회피(#순서): 라이브 월드 묶음이 saveEngine·worldRuntime를 참조해야 해서 이 둘을 buildApp 전에 const로
  // 조립한다. 두 인스턴스가 의존하는 app.log는 buildApp이 세우지만, 위임 클로저(saveLogger·worldTickLogger·묶음
  // logger)는 호출 시점(save flush·틱·orphan 폴백, 모두 listen 이후)에만 app.log를 읽으므로 buildApp 전 조립이
  // 안전하다 — 로거를 지연 위임하고 인스턴스는 const로 앞당긴다. 슬롯 register·start·shutdown 순서는 불변이다.
  // console 금지 — SaveLogger를 app.log에 위임하는 어댑터로 구성한다.
  const saveLogger: SaveLogger = {
    error: (context, message) => app.log.error(context, message),
    info: (context, message) => app.log.info(context, message),
  }
  const saveEngine = new SaveEngine(characters, bank, world, objects, saveLogger)

  // 1Hz 중앙 월드 틱. worldClock·worldRuntime를 buildApp 전에 조립한다(묶음 원재료). now 도메인 단일 출처로
  // worldClock.currentTick()을 훅 now에 주입한다 — onRoomEntered activate/respawn now가 creatureTick tickSec와
  // 동일 도메인이어야 재생 소급이 성립한다. onRoomEntered/onRoomLeft 훅은 이제 라이브 월드 묶음이 이동(tryMove)·
  // 세션 진입/퇴장에 연결해 활성화된다(Story 7 — 이전 dormant 경계 해소). 확률 seam은 세 개(random 스폰
  // spawnRng·스폰 금화 creatureRng·wander-out/scavenge autonomicRng)와 소지품 굴림기 carryRoller(perm·random
  // 스폰 소지품)를 주입한다. invasionRng는 주입하지 않아 invasion 슬롯은 register 대상에서 제외된 채 꺼져
  // 있다 — 상한 없는 누적과 전역 방송 seam 부재 때문이며, 켜는 일은 상한·전역 방송과 함께 후속 이슈로 다룬다.
  // console 금지 — 슬롯 실패 격리 logger를 app.log.error에 위임한다. app은 buildApp 뒤에야
  // 있으므로 아래 상태 기록(onTickMeasured)의 로거와 읽기 함수도 마찬가지로 불릴 때 app을 읽는다.
  const worldTickLogger: WorldTickLogger = {
    error: (context, message) => app.log.error(context, message),
  }
  // 틱은 부팅 시 epoch 초에서 시작한다 — 재시작한 프로세스의 틱이 이전 프로세스 틱 이상이 되어 저장된 until과
  // 같은 기준을 쓴다(D1). 실제 시각은 여기서 한 번만 읽고 이후 카운터는 1초마다 1씩 오른다(D2).
  const worldClock = new WorldClock({
    logger: worldTickLogger,
    initialTick: bootTickFromEpochMs(Date.now()),
    onTickMeasured: createServerHealthLog({
      logger: {
        info: (fields, message) => app.log.info(fields, message),
        warn: (fields, message) => app.log.warn(fields, message),
      },
      uptimeSec: () => process.uptime(),
      connections: () => app.wsConnections.size,
      characters: () => liveRegistry.list().length,
      creatureLedgers: () => app.creatureLedgerCount(),
      savesWaiting: () => saveEngine.waitingCount,
      memoryUsage: () => process.memoryUsage(),
    }),
  })
  // 절대 틱 seam — **1회 생성해 공유**한다(liveWorldWiring #3 불변식의 boot 쪽 적용). worldRuntime 훅
  // (활성화·리스폰)과 P-flag 합성이 같은 기준선을 봐야 만료 판정이 갈리지 않는데, 두 번 만들면 나중에
  // 한쪽만 다른 시계로 갈아끼워도 타입·테스트가 잡지 못한다(둘 다 `() => number`다).
  const now = (): number => worldClock.currentTick()
  // 몬스터 전투 tick 지연 바인딩 슬롯 — **1회** 만든다. `onCombatTick`은 creatureTick(worldRuntime)에,
  // `bind`는 라이브 월드 묶음에 싣는다. 실 핸들러는 전송 함수가 생기는 registerWebsocket 조립 단계에서
  // createLiveWorldWiring이 꽂는다(바인딩 전 구간은 세션이 없어 no-op이 안전하다 — combatTickBinding.ts 헤더).
  const combatTickBinding = createCombatTickBinding()
  // 플레이어 health-pulse 지연 바인딩 슬롯 — **1회** 만든다. `slot`은 아래 슬롯 등록부에서 월드 시계에,
  // `bind`는 라이브 월드 묶음에 싣는다(바인딩 전 구간은 세션이 없어 no-op이 안전하다 — 슬롯 모듈 헤더).
  const healthPulseBinding = createHealthPulseBinding()
  // 잠력격발 만료 지연 바인딩 슬롯(#249) — **1회** 만든다. `slot`은 아래 슬롯 등록부에서 creatureTick **앞**에,
  // `bind`는 라이브 월드 묶음에 싣는다(바인딩 전 구간은 세션이 없어 no-op이 안전하다 — 슬롯 모듈 헤더).
  const upDmgExpiryBinding = createUpDmgExpiryBinding()
  // 비사망 소멸(wander-out) 지연 바인딩 슬롯 — **1회** 만든다. `onCreatureRemoved`는 creatureTick(worldRuntime)에,
  // `bind`는 라이브 월드 묶음에 싣는다. 원장 폐기 핸들러는 createLiveWorldWiring이 공유 원장 라우터로 꽂는다
  // (바인딩 전 구간은 세션이 없어 폐기할 원장이 없다 — creatureRemovedBinding.ts 헤더).
  const creatureRemovedBinding = createCreatureRemovedBinding()
  // 방 표시 변화 지연 바인딩 슬롯 — **1회** 만든다. `onRoomChanged`는 creatureTick·randomSpawn(worldRuntime)에,
  // `bind`는 라이브 월드 묶음에 싣는다. `world:room` 재전송 핸들러는 createLiveWorldWiring이 공유 방 송신기로 꽂는다
  // (바인딩 전 구간은 세션이 없어 받을 점유자가 없다 — roomChangedBinding.ts 헤더).
  const roomChangedBinding = createRoomChangedBinding()
  // 배회 통지 지연 바인딩 슬롯 — **1회** 만든다. `onCreatureWandered`는 creatureTick·randomSpawn(worldRuntime)에,
  // `bind`는 라이브 월드 묶음에 싣는다. `world:wandered` 전송 핸들러는 createLiveWorldWiring이 공유 방 송신기로 꽂는다
  // (바인딩 전 구간은 세션이 없어 받을 점유자가 없다 — wanderNoticeBinding.ts 헤더).
  const creatureWanderedBinding = createCreatureWanderedBinding()
  // 누적 접속 시간 지연 바인딩 슬롯 — **1회** 만든다. `slot`은 아래 슬롯 등록부에서 health-pulse 뒤에, `bind`는
  // 라이브 월드 묶음에 싣는다(바인딩 전 구간은 세션이 없어 no-op이 안전하다 — playTimeBinding.ts 헤더).
  const playTimeBinding = createPlayTimeBinding()
  // 싸움 상태 지연 바인딩 슬롯 — **1회** 만든다. `slot`은 아래 슬롯 등록부에서 맨 뒤에, `bind`는 라이브 월드
  // 묶음에 싣는다(바인딩 전 구간은 세션이 없어 no-op이 안전하다 — combatStateBinding.ts 헤더).
  const combatStateBinding = createCombatStateBinding()
  // 월드 확률 seam — mrand 하나(`defaultCombatRng`, Math.random 균등 정수)로 **1회** 만든다. 같은 creatureRng
  // 인스턴스를 worldRuntime(perm·random 스폰 금화)과 라이브 월드 묶음(MSUMMO 소환 금화)에 함께 싣는다.
  // 소지품 굴림기도 같은 mrand와 기준 object 템플릿으로 **1회** 만들어, 같은 인스턴스를 worldRuntime(perm·
  // random 스폰 소지품)과 라이브 월드 묶음(MSUMMO 소환 소지품)에 싣는다. 침공에는 넘기지 않는다.
  const worldRngs = createWorldRngs(defaultCombatRng)
  const carryRoller = createCarryRoller(objectTemplates, defaultCombatRng)
  const worldRuntime = createWorldRuntime(worldGraph, {
    now,
    spawnRng: worldRngs.spawnRng,
    creatureRng: worldRngs.creatureRng,
    autonomicRng: worldRngs.autonomicRng,
    carryRoller,
    onCombatTick: combatTickBinding.onCombatTick,
    onCreatureRemoved: creatureRemovedBinding.onCreatureRemoved,
    onCreatureWandered: creatureWanderedBinding.onCreatureWandered,
    onRoomChanged: roomChangedBinding.onRoomChanged,
  })

  // 라이브 월드 의존 묶음 — buildApp/registerWebsocket이 진입·이동(world:move)·세션 수명·방 채널 어댑터를
  // 파생한다. markDirty는 SaveEngine 메서드라 this 바인딩을 유지하도록 화살표로 감싼다. currentHour·
  // onRoomEntered·onRoomLeft는 this-free 클로저(gameTime·worldRuntime 팩토리 산출물)라 직접 전달한다.
  // logger는 app.log를 호출 시점에 지연 조회한다(위 로거 위임 관례 미러). onRoomEntered/onRoomLeft를
  // worldRuntime 훅에 위임해 이동·세션 진입/퇴장이 동일 활성 집합을 갱신하게 한다.
  const liveWorldDeps: LiveWorldWiringBundle = {
    worldGraph,
    liveRegistry,
    characterRepo: characters,
    // 사망 seam(소환·perm 리스폰)이 쓰는 두 원재료는 **worldRuntime의 인스턴스를 그대로** 싣는다.
    // 별도 발급기·인덱스를 만들면 소환 몬스터 instanceId가 스폰 몬스터와 충돌한다(D7 4경로 공유 계약 —
    // worldRuntime.alloc JSDoc이 이 조립 지점을 지목한다).
    spawnTemplates: worldRuntime.templates,
    alloc: worldRuntime.alloc,
    // MSUMMO 소환 금화 seam — worldRuntime에 넘긴 것과 **같은 인스턴스**다. 오라클 summon_crt는 perm·random
    // 스폰과 같은 게이트로 금화를 랜덤화하므로 경로마다 다른 굴림을 쓸 이유가 없다(bundle.creatureRng JSDoc).
    creatureRng: worldRngs.creatureRng,
    // MSUMMO 소환 소지품 굴림기 — worldRuntime에 넘긴 것과 **같은 인스턴스**다(bundle.carryRoller JSDoc).
    carryRoller,
    // 몬스터 상점 템플릿 인덱스 — 저장소·소지품 굴림기와 **같은 인스턴스**다(bundle.objectTemplates JSDoc).
    objectTemplates,
    markDirty: (collection, id, snapshot) => saveEngine.markDirty(collection, id, snapshot),
    // 꼬리 이동 마킹 seam — objects 툼스톤이 tracker 대기 중인 같은 키 upsert 뒤로 옮겨지게 한다.
    // markDirty로 위임하면 타입은 통과하지만 꼬리 이동이 사라지므로 반드시 이 메서드로 위임한다.
    markDirtyRelocating: (collection, id, snapshot) =>
      saveEngine.markDirtyRelocating(collection, id, snapshot),
    // markDirty와 짝이 되는 조회 seam — 같은 이유로 this 바인딩 유지를 위해 화살표로 감싼다.
    peekPending: (collection, id) => saveEngine.peekPending(collection, id),
    // objects 라우트 미영속 스냅샷 — 재접속 인벤 적재가 겹친다(D15). this 바인딩 유지를 위해 화살표로 감싼다.
    peekPendingObjects: () => saveEngine.peekPendingObjects(),
    whenUnfenced: (collection, id) => saveEngine.whenUnfenced(collection, id),
    currentHour: gameTime.currentHour,
    // P-flag 합성 시점 — worldRuntime 훅과 **같은 클로저**를 넘긴다(위 `now` 선언 참조).
    now,
    onRoomEntered: worldRuntime.onRoomEntered,
    onRoomLeft: worldRuntime.onRoomLeft,
    // 위 슬롯의 bind — wiring이 공격 핸들러와 같은 인스턴스로 조립한 전투 tick을 1회 꽂는다.
    bindCombatTick: (handler) => combatTickBinding.bind(handler),
    // 위 슬롯의 bind — wiring이 전투 tick과 같은 인스턴스로 조립한 health-pulse 처리기를 1회 꽂는다.
    bindHealthPulse: (handler) => healthPulseBinding.bind(handler),
    // 위 슬롯의 bind — wiring이 명령 핸들러와 공유하는 만료 정리 루틴으로 조립한 만료 처리기를 1회 꽂는다.
    bindUpDmgExpiry: (handler) => upDmgExpiryBinding.bind(handler),
    // 위 슬롯의 bind — wiring이 공격 핸들러·사망 seam과 같은 원장 라우터로 조립한 원장 폐기 핸들러를 1회 꽂는다.
    bindCreatureRemoved: (handler) => creatureRemovedBinding.bind(handler),
    // 위 슬롯의 bind — wiring이 presence 방송기·라운드 통지기와 같은 방 송신기로 조립한 방 뷰 재전송 핸들러를 1회 꽂는다.
    bindRoomChanged: (handler) => roomChangedBinding.bind(handler),
    // 위 슬롯의 bind — wiring이 방 변화 통지기와 같은 방 송신기로 조립한 배회 알림 핸들러를 1회 꽂는다.
    bindCreatureWandered: (handler) => creatureWanderedBinding.bind(handler),
    // 위 슬롯의 bind — wiring이 세션 종료 정산과 같은 원장으로 조립한 접속 시간 누적 처리기를 1회 꽂는다.
    bindPlayTime: (handler) => playTimeBinding.bind(handler),
    // 위 슬롯의 bind — wiring이 진입·명령 뒤의 검사와 같은 통지기로 조립한 전원 검사를 1회 꽂는다.
    bindCombatState: (handler) => combatStateBinding.bind(handler),
    // 우편 저장소 — 편지 컬렉션과 받는 사람 이름 조회(캐릭터 저장소)를 한 묶음으로 싣는다(post-office-mail D8).
    mailStore: createMailStore(mails, characters),
    // 게시판 저장소 — 게시물 컬렉션과 번호 카운터를 그대로 싣는다(room-bulletin-boards D11).
    boardStore: boards,
    memoStore: createMemoStore(memos, characters),
    fingerStore: createFingerStore(characters, mails),
    adminStore: createAdminStore(accounts, characters, {
      info: (fields, message) => app.log.info(fields, message),
      warn: (fields, message) => app.log.warn(fields, message),
    }),
    voteStore: votes,
    familyStore,
    houseDirectory,
    houseInviteStore: houses,
    worldMap,
    logger: {
      warn: (context, message) => app.log.warn(context, message),
      error: (context, message) => app.log.error(context, message),
      debug: (context, message) => app.log.debug(context, message),
    },
  }

  // 은행 명령 입력 — 라이브 월드 묶음과 따로 buildApp에 넘긴다(bank-command-wiring D13, liveWorldWiring.ts를
  // 늘리지 않는다). 트랜잭션 서비스는 startSession용 MongoClient와 Db로 만든다. fence·보류 조회·원시 마킹은
  // SaveEngine 메서드라 this 바인딩을 유지하도록 화살표로 위임한다(assembleBankDeps는 this를 묶지 않는다).
  // 새 계좌 `_id`는 objects와 같은 ObjectId 16진 문자열이다. 보관 집합은 objects 저장소 owner 조회와
  // SaveEngine objects 보류 스냅샷을 겹쳐 읽는다(D11).
  const bankWiringInputs: BankWiringInputs = {
    transactions: new BankTransactionService(conn.client, conn.db),
    bankAccounts: bank,
    openFence: (keys) => saveEngine.openFence(keys),
    peekPending: (collection, id) => saveEngine.peekPending(collection, id),
    markDirty: (collection, id, snapshot) => saveEngine.markDirty(collection, id, snapshot),
    newBankAccountId: () => new ObjectId().toHexString(),
    findObjectsByOwner: (owner) => objects.findByOwner(owner),
    peekPendingObjects: () => saveEngine.peekPendingObjects(),
  }

  // ping을 /health의 진실 원천으로 주입한다. 세션 인증 분기와 dev 시드 보장은 assembleSessionAuth가 맡는다.
  // 시드는 buildApp·listen 전에 끝나므로 /health가 ok이면 시드도 끝났다. 실패는 boot().catch로 fail-fast한다.
  const { devSeedResult, sessionRoutes, ...sessionAuthDeps } = await assembleSessionAuth(config, {
    accounts,
    characters,
    createVerifier: createFirebaseVerifier,
    createIssuer: createFirebaseIssuer,
    checkAccessToken: checkFirebaseAccessToken,
  })
  const app = buildApp({
    pingDb: () => pingDb(conn.db),
    ...sessionAuthDeps,
    liveWorldDeps,
    bankWiringInputs,
    logLevel: config.LOG_LEVEL,
    trustProxy: config.TRUST_PROXY,
    httpRateLimit: {
      capacity: config.HTTP_RATE_CAPACITY,
      refillPerSec: config.HTTP_RATE_REFILL_PER_SEC,
    },
  })
  registerSessionRoutes(app, { ...sessionRoutes, sessionAuth: sessionAuthDeps.sessionAuth })
  const upgradeSockets = trackUpgradeSockets(app)
  if (devSeedResult !== undefined) {
    app.log.info(`dev seed character ${DEV_SEED_CHARACTER.characterId}: ${devSeedResult}`)
  }
  app.log.info(`world graph loaded: ${worldGraph.size} rooms`)
  app.log.info(`world map loaded: ${worldMap.regions.size} regions`)
  app.log.info(`object templates loaded: ${objectTemplates.size} objects`)

  // 저장 스케줄러·월드 틱을 시작한다(구성은 buildApp 전에 끝났고, 여기서는 슬롯 등록·start만 수행한다). 게임시각
  // 진행(150초마다 Time++)·잠력격발 만료·크리처 tick·스폰·health-pulse·접속 시간·싸움 상태 슬롯을 등록한 뒤
  // start한다.
  saveEngine.start()
  // 등록 순서(잠력격발 만료 < creatureTick < health-pulse < 싸움 상태, #249 D19)의 근거·고정은 registerWorldSlots가 소유한다.
  registerWorldSlots(worldClock, {
    gameTime: gameTime.slot,
    upDmgExpiry: upDmgExpiryBinding.slot,
    runtime: worldRuntime.slots,
    healthPulse: healthPulseBinding.slot,
    playTime: playTimeBinding.slot,
    combatState: combatStateBinding.slot,
  })
  worldClock.start()
  const stopFamilyUpkeep = startFamilyUpkeep(
    {
      store: familyStore,
      liveRegistry,
      markCharacterDirty: createMarkCharacterDirty(liveWorldDeps.markDirty, now, systemWallClockMs),
    },
    app.log,
  )

  // graceful shutdown — 받은 명령을 마치고 SaveEngine.shutdown()으로 잔여 dirty를 flush·drain한 뒤 DB 연결을 닫는다.
  // 캐시된 Promise로 idempotent 보장: SIGTERM 중복 도착이나 shutdown 진행 중 재수신 시 같은
  // Promise를 반환해 두 번 실행하지 않는다.
  let shuttingDown: Promise<void> | null = null
  const gracefulShutdown = (signal: string): Promise<void> => {
    if (shuttingDown !== null) return shuttingDown
    shuttingDown = (async () => {
      app.log.info(`${signal} 수신 — graceful shutdown 시작`)
      // 순서와 각 단계의 까닭은 runShutdownSequence가 소유한다. 어느 단계가 throw해도 저장은 실행된다(#56).
      await runShutdownSequence({
        stopIntake: () => {
          app.wsShutdown.markShuttingDown()
          worldClock.stop()
          stopFamilyUpkeep()
          houseDirectory.stop()
        },
        convergeSessions: () => app.wsShutdown.converge(),
        closeApp: () =>
          closeWithDeadline(app, {
            timeoutMs: APP_CLOSE_TIMEOUT_MS,
            logger: app.log,
            upgradeSockets,
          }),
        waitForCommands: () => app.commandLanes.waitUntilIdle(),
        flushSaves: () => saveEngine.shutdown(),
        closeDb: () => closeDbWithDeadline(() => conn.close(), DB_CLOSE_TIMEOUT_MS, app.log),
      })
      process.exit(0)
    })()
    return shuttingDown
  }
  // async 핸들러의 unhandled rejection을 차단한다(void + catch). 실패 시 로그 후 비정상 종료.
  const onSignal = (signal: string): void => {
    void gracefulShutdown(signal).catch((err: unknown) => {
      app.log.error(err)
      process.exit(1)
    })
  }
  process.on('SIGTERM', () => onSignal('SIGTERM'))
  process.on('SIGINT', () => onSignal('SIGINT'))

  try {
    const address = await app.listen({ port: config.PORT, host: '0.0.0.0' })
    app.log.info(`server listening at ${address}`)
  } catch (err) {
    app.log.error(err)
    await conn.close()
    process.exit(1)
  }
}

boot().catch((err: unknown) => {
  // env·DB 연결·월드 데이터 검증(부활 방) fail-fast 경로. 자격증명(URI)이 로그로 새지 않도록 메시지만 출력한다.
  console.error('부팅 실패:', err instanceof Error ? err.message : err)
  process.exit(1)
})
