import type { FastifyInstance } from 'fastify'
import fastifyWebsocket from '@fastify/websocket'
import type { WebSocket } from '@fastify/websocket'
import { cleanupConnection, type ConnectionContext } from './connection.js'
import { createSafeSend } from './safeSend.js'
import { gameAuthPreValidation } from './gameAuthPreValidation.js'
import { createCommandRegistry } from './router.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { COMMAND_LANE_WAIT_MS, collectCommandLanes, waitForCommandLanes } from './commandLanes.js'
import { createAdminSessions } from './adminSessions.js'
import { createResolveLiveConnection } from './chatSessionState.js'
import type { BankWiringInputs } from './bankDeps.js'
import { getConfig } from '../config/env.js'
import type { AccountIdentity, SessionAuthPort } from '../auth/sessionAuthPort.js'
import type { SessionLifecyclePort } from './sessionLifecyclePort.js'
import { createNoopSessionLifecycleAdapter } from './noopSessionLifecycleAdapter.js'
import type { ChannelPort } from './channelPort.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import type { PermissionPort } from './permissionPort.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import {
  createLiveWorldWiring,
  assembleRoomChannelPort,
  createSendToCharacter,
  type LiveWorldWiringBundle,
} from './liveWorldWiring.js'
import { withEntryWirings } from './liveWorldEntryWiring.js'
import { createSessionRegistry, type SessionRegistry } from './sessionRegistry.js'
import { createResolveDisconnect } from './resolveDisconnect.js'
import { createSessionLifecycle } from './sessionLifecycle.js'
import { createConnectionQuota } from './connectionQuota.js'
import { createShutdownConverger, type ShutdownConverger } from './shutdownConvergence.js'
import {
  createMessageRateLimiterFactory,
  type MessageRateLimiterFactory,
  type MessageRateLimits,
} from './messageRateLimiter.js'
import { createFrameProcessor } from './gameFrame.js'
import { createGameSocketHandler } from './gameSocket.js'

/**
 * 게임 소켓 경로. transport 위에 upgrade 전 인증 게이트(preValidation: Origin 403·세션 쿠키 401),
 * 버전 협상 핸드셰이크(Story 4), 명령 라우팅(Story 6)이 연결돼 있다.
 */
export const GAME_SOCKET_PATH = '/game'

/**
 * 단일 프레임 최대 바이트. 프로토콜 레이어(`options.maxPayload`)로 강제해 버퍼 완성 전에 초과
 * 프레임을 거부한다(1009 close) — 메모리 소진 방어의 핵심. 핸들러 안에서 크기를 재는 방식은
 * 이미 버퍼링된 뒤라 방어가 되지 않는다.
 */
export const MAX_FRAME_BYTES = 64 * 1024

// app에 per-connection 레지스트리를 노출한다. 진단·하트비트 스윕(Story 5-6)·테스트 관찰의 단일 출처.
// `account`는 preValidation 게이트가 확정한 계정 신원을 담는 per-request 데코레이션이다 —
// decorateRequest로 null 기본값을 심고 훅에서 요청별로 대입한다(객체 리터럴 데코레이트 금지: 요청 간
// 공유 참조가 되어 신원이 교차 오염된다).
declare module 'fastify' {
  interface FastifyInstance {
    wsConnections: Map<WebSocket, ConnectionContext>
    // 지금 남아 있는 몬스터 원장의 수. 부를 때마다 읽으며, 라이브 월드 묶음이 없으면 0이다.
    creatureLedgerCount(): number
    wsLifecyclePort: SessionLifecyclePort
    // characterId → SessionBinding 색인. 진단·재연결·테스트 관찰의 단일 출처(wsConnections 관례 미러).
    wsSessionRegistry: SessionRegistry
    // 서버 주도 일괄 종료 핸들. index.ts 신호 핸들러가 markShuttingDown→converge로 등록 바인딩을 일괄 종결하고,
    // 소켓 close 핸들러가 isShuttingDown()으로 link-dead 진입을 우회한다(wsSessionRegistry 관례 미러).
    wsShutdown: ShutdownConverger
    // 직렬 레인에 남은 명령의 대기 핸들. 종료 절차가 소켓을 닫은 뒤 저장하기 전에 기다린다. 제한 시간은 안에서
    // 정해지고, 명령 묶음이 없으면 바로 끝난다.
    commandLanes: { waitUntilIdle(): Promise<void> }
    // 인바운드 유량 제한기 factory. 연결 간 공유되는 계정 버킷 레지스트리를 소유하며, 소켓 open 시 연결 핸들을
    // 발급하고 close 시 계정 참조를 반납한다. 진단·테스트 관찰의 단일 출처로 노출한다(wsSessionRegistry 관례 미러).
    wsMessageRateLimiter: MessageRateLimiterFactory
  }
  interface FastifyRequest {
    account: AccountIdentity | null
    // 이 요청의 정원 슬롯을 반납하는 idempotent 클로저. reserve 성공 직후 preValidation이 요청별로 대입해
    // 소켓 핸들러가 'close'에 연결한다. account 데코레이션 관례 미러(null 기본값, 요청별 대입).
    releaseQuota: (() => void) | null
  }
}

/**
 * ctx로 소켓을 역참조한다 — connections는 WebSocket→ctx 방향이라 종결 대상 바인딩의 ctx로부터 소켓을
 * 찾으려면 역방향 스캔이 필요하다. 소켓이 이미 정리됐으면(drop 후 grace 경로) undefined를 돌려준다.
 * 종결(teardown)은 세션당 드물어 O(n) 스캔이 허용된다(별도 역색인 유지의 동기화 부담을 피한다).
 */
function socketForContext(
  connections: Map<WebSocket, ConnectionContext>,
  ctx: ConnectionContext,
): WebSocket | undefined {
  for (const [socket, c] of connections) {
    if (c === ctx) return socket
  }
  return undefined
}

/**
 * `@fastify/websocket`을 transport-only로 등록하고 게임 소켓 라우트를 마운트한다.
 *
 * `verifyClient`은 쓰지 않는다(transport-only). 인증은 라우트 옵션 레벨 preValidation 훅으로 upgrade 전에
 * 게이트한다(Origin 403·세션 쿠키 401). 플러그인을 먼저 등록해 `onRoute` 훅이 자리잡은 뒤 별도 encapsulated
 * 플러그인에서 라우트를 마운트한다(등록 순서 의존을 top-level await 없이 만족). per-connection 정리는 소켓
 * `'close'` 이벤트가(`gameSocket.ts`), 서버 종료 시 소켓 닫기는 플러그인 기본 preClose가 맡는다.
 *
 * `lifecyclePort`는 세션 종결 후처리(영속화 seam)를 담는 포트다. 명시 인자가 없으면 `liveWorldDeps` 묶음이
 * 파생한 라이브 세션 수명 어댑터(전투상태 되쓰기·markDirty·release)를 쓰고, 묶음도 없으면 app.log에 로깅만
 * 하는 no-op 어댑터를 세운다(아래 우선순위). 프로덕션 부팅은 묶음을 주입하므로 라이브 어댑터가 쓰인다.
 * 종결 경로는 아래에서 조립하는 `resolveDisconnect`가 이 포트를 호출하며, 포트를 wsLifecyclePort로도 노출해
 * 테스트 관찰의 단일 출처로 둔다(wsConnections 데코레이션 관례 미러).
 *
 * `channelPort`는 자유채팅 발화를 채널 전파 계층으로 핸드오프하는 포트다. 명시 인자가 없으면 묶음에서
 * 조립한 방 채널 어댑터(`assembleRoomChannelPort`)를 쓰고, 묶음도 없으면 전달 사실만 로깅하는 no-op 어댑터를
 * 세운다. 방 밖 채널(전역 잡담·패거리 등)은 E7(#37) 담당이다. 명령 레지스트리는 이 포트를 클로저 주입해
 * registerWebsocket 스코프에서 1회 조립한다(무상태 Map이라 스코프 이동 비용 zero).
 *
 * `permissionPort`는 검증된 명령을 어느 actor가 실행할 자격이 있는지 판정하는 포트다. 미주입 시 항상
 * allow하는 permissive 어댑터를 기본으로 세우며, 프로덕션도 이 기본값을 쓴다(`buildApp`이 넘기지 않음).
 * 관리 명령의 권한은 이 포트가 아니라 처리기(`handlers/admin.ts`)가 `assertRole`로 본다 — 이 포트의 거부는
 * `forbidden`으로 나가 명령이 있다는 것을 드러낸다. dispatch가 payload 검증 성공 후·핸들러 전에 이 포트를 부른다.
 *
 * `liveWorldDeps`(Story 7)는 라이브 월드 의존 묶음이다 — 주입 시 `createLiveWorldWiring`이 진입 seam·이동
 * seam·세션 수명 어댑터·방 리졸버를 파생한다. 파생 결과로 (a) `channelPort`를 실 방 채널 어댑터로,
 * (b) `lifecyclePort`를 라이브 세션 수명 어댑터로, (c) 진입 바인딩(묶음 파생 하나)을, (d) `world:move` 연결을
 * 세운다. 포트 우선순위 **explicit-param > bundle-derived > default-noop**은 채널·세션 수명 포트에만 적용된다 —
 * 명시 인자(테스트 스파이 등)가 주어지면 묶음 파생이 덮지 않는다. 진입 바인딩에는 명시 인자가 없다.
 * transport 결합 로직은 `createSendToCharacter` 하나이고, presence 전송
 * (`createLiveWorldWiring`의 전송 인자)과 방 채널 포트(`assembleRoomChannelPort` 내부)가 같은 registry·
 * resolveSocket·safeSend로 이 함수를 각각 호출한다. registry·connections·safeSend는 registerWebsocket이 만들어
 * 연결·프레임 처리에 넘긴다(순수 팩토리는 transport 미접촉).
 *
 * `bankWiringInputs`는 은행 명령 입력(트랜잭션 서비스·계좌 저장소·fence·보류 조회·원시 마킹)이다. 라이브 월드
 * 묶음과 따로 받아 `buildGameCommandDeps`에 그대로 넘긴다(스펙 D13). 묶음과 함께 주어질 때만 `item:bank`가 등록된다.
 */
export function registerWebsocket(
  app: FastifyInstance,
  sessionAuth: SessionAuthPort,
  lifecyclePort?: SessionLifecyclePort,
  channelPort?: ChannelPort,
  permissionPort: PermissionPort = createPermissivePermissionAdapter(),
  liveWorldDeps?: LiveWorldWiringBundle,
  bankWiringInputs?: BankWiringInputs,
): void {
  const connections = new Map<WebSocket, ConnectionContext>()

  // 안전 전송 함수를 앱 로거로 1회 조립한다(팩토리 클로저). 모든 응답 경로가 이 단일 병목을 통과해
  // OPEN 가드·backpressure(1013)·전송오류(codeless close) 처리를 공유한다.
  const safeSend = createSafeSend(app.log)

  // 세션 레지스트리를 명령 레지스트리 조립 위로 hoist한다(Story 7) — 방 채널 어댑터의 sendTo가 이 색인을
  // 캡처해 멤버 소켓을 역참조하므로, createCommandRegistry가 채널 포트를 받기 전에 존재해야 한다. per-connection이
  // 아니라 registerWebsocket 1회 인스턴스다(재연결이 이전 소켓의 바인딩을 찾으려면 하나의 색인이어야 한다).
  const registry = createSessionRegistry()
  // 마지막 명령의 시각을 적는 두 곳과 쉰 시간을 재는 곳이 함께 쓰는 단조 시계.
  const now = (): number => performance.now()
  // presence 전송과 방 채팅 포트가 같은 소켓 역참조를 공유한다(하나의 결합 지점).
  const resolveSocket = (connection: ConnectionContext): WebSocket | undefined =>
    socketForContext(connections, connection)

  // 라이브 월드 의존 묶음이 주입되면 순수 팩토리로 진입·이동·수명 seam과 방 리졸버를 파생한다(미주입이면 undefined).
  // presence 전송은 방 채팅 포트와 같은 registry·safeSend로 만든 sendToCharacter를 팩토리에 넘겨 결합한다.
  const wiring =
    liveWorldDeps === undefined
      ? undefined
      : withEntryWirings(
          createLiveWorldWiring(liveWorldDeps, {
            sendToCharacter: createSendToCharacter<WebSocket>({
              registry,
              resolveSocket,
              safeSend,
            }),
          }),
        )

  // 채널 포트 우선순위(explicit > bundle-derived > noop). 묶음 파생 채널은 transport 결합 sendTo가 필요하므로
  // assembleRoomChannelPort에 registry·resolveSocket·safeSend를 넘긴다(위 presence 전송과 같은 결합 함수 사용).
  // 투명 화자 가림(#259)용 flags 리졸버는 wiring이 다른 명령 deps에 준 것과 같은 참조(getDeps.resolveActorFlags)다.
  const effectiveChannelPort =
    channelPort ??
    (wiring === undefined
      ? createNoopChannelAdapter(app.log)
      : assembleRoomChannelPort<WebSocket>({
          resolveRoom: wiring.resolveRoom,
          resolveRoomById: wiring.resolveRoomById,
          registry,
          resolveSocket,
          safeSend,
          resolveActorFlags: wiring.getDeps.resolveActorFlags,
          logger: app.log,
        }))

  // 수명 포트 우선순위(explicit > bundle-derived > noop). 명시 포트(테스트 스파이)가 묶음 파생 라이브 어댑터를 덮지 않는다.
  const effectiveLifecyclePort =
    lifecyclePort ?? wiring?.lifecyclePort ?? createNoopSessionLifecycleAdapter(app.log)

  // 진입 바인딩은 묶음 파생 하나다(채널·수명 포트의 3단계 우선순위와 다르다). 묶음이 없으면 undefined(T4.5).
  const effectiveLiveWorld = wiring?.liveWorldBinding

  // 등록된 바인딩의 단일 종결 함수. teardown은 종결 대상 바인딩의 ctx로 소켓을 역참조해 transport를 정리하고
  // 소켓을 닫는다 — 소켓은 registry가 아니라 셸의 connections(WebSocket→ctx)에만 있으므로 역방향으로 찾는다.
  // 소켓을 못 찾으면(이미 drop된 grace 경로) no-op으로 스킵한다(포트 호출은 resolveDisconnect가 이미 완료).
  const resolveDisconnect = createResolveDisconnect({
    registry,
    port: effectiveLifecyclePort,
    teardown: (binding) => {
      const sock = socketForContext(connections, binding.connection)
      if (sock === undefined) return
      cleanupConnection(connections, sock)
      sock.close()
    },
    logPortFailure: (err) => app.log.error({ err }, 'session lifecycle port onSessionEnd failed'),
  })

  // 명령 레지스트리는 무상태 핸들러의 연결표라 연결 간 공유 안전하다 — 채널 포트·명령 deps 번들을
  // 클로저 주입해 1회 조립한다. 진입·이동·명령 seam은 모두 같은 `wiring`에서 파생된다(단일 출처) —
  // buildGameCommandDeps에는 `wiring?.liveWorldBinding`(effectiveLiveWorld)만 넘긴다. 묶음이 있으면 규칙 명령이
  // 등록되고, 없으면 미등록(unknown_type)이다. 채팅 화자 이름 출처는 진입 seam과 같은 리졸버다(불변식 #3) —
  // 라이브 월드가 없으면 발화를 전달하지 않는다.
  const commandDeps = buildGameCommandDeps(
    wiring,
    effectiveLiveWorld,
    bankWiringInputs,
    createResolveLiveConnection(registry),
    createAdminSessions({
      registry,
      connections,
      resolveDisconnect,
      now,
      logFailure: (err) => app.log.error({ err }, '제한한 계정의 접속을 끊지 못했다'),
    }),
  )
  const commandRegistry = createCommandRegistry(effectiveChannelPort, commandDeps)
  // 레지스트리와 같은 묶음의 레인을 기다린다.
  const lanes = collectCommandLanes(commandDeps)
  app.decorate('commandLanes', {
    waitUntilIdle: () =>
      waitForCommandLanes(lanes, {
        timeoutMs: COMMAND_LANE_WAIT_MS,
        logger: { warn: (context, message) => app.log.warn(context, message) },
      }),
  })
  app.decorate('wsConnections', connections)
  app.decorate('creatureLedgerCount', () => wiring?.attackDeps.ledgers.count() ?? 0)
  app.decorate('wsLifecyclePort', effectiveLifecyclePort)

  // 종결 seam·수명주기 조율기는 위에서 hoist한 registry를 공유한다.
  app.decorate('wsSessionRegistry', registry)

  // 서버 주도 일괄 종료 조율기. registry.listBindings 스냅샷을 resolveDisconnect(reason:'shutdown')로 일괄
  // 종결한다. registerWebsocket 1회에 조립해 app.wsShutdown으로 노출한다 — index.ts 신호 핸들러가 종료 시퀀스
  // (markShuttingDown → converge)에 쓰고, `gameSocket.ts`의 소켓 close 핸들러가 isShuttingDown()으로
  // link-dead 진입을 우회한다.
  const converger = createShutdownConverger({
    registry,
    resolveDisconnect,
    logConvergeFailure: (binding, err) =>
      app.log.error(
        { err, characterId: binding.characterId },
        'shutdown converge failed for binding',
      ),
  })
  app.decorate('wsShutdown', converger)

  // 월드 진입 등록·close 판정·grace 재연결 조율기. grace는 env WS_RECONNECT_GRACE_MS로 스케줄한다(하드코딩 금지).
  // graceMs는 thunk로 넘겨 스케줄 시점(연결 close)에 지연 조회한다 — 미설정 env로 buildApp을 막지 않는다.
  // idleMs도 thunk로 넘겨 월드 진입 시점에 지연 조회한다(graceMs 관례 미러, 하드코딩 금지).
  const lifecycle = createSessionLifecycle({
    registry,
    resolveDisconnect,
    graceMs: () => getConfig().WS_RECONNECT_GRACE_MS,
    idleMs: () => getConfig().WS_IDLE_TIMEOUT_MS,
    now,
  })

  // 동시 접속 정원. lifecycle/registry 관례처럼 registerWebsocket 1회에 인스턴스화해 연결 간 공유한다
  // (전역·계정별 카운터가 하나의 회계여야 상한을 정확히 관할한다). 상한은 thunk로 넘겨 reserve 시점에 지연
  // 조회한다(graceMs/idleMs 관례 미러) — 팩토리 생성 시점에 getConfig를 읽지 않아 미설정 env가 빌드를 막지 않고,
  // 각 reserve가 최신 상한값을 반영한다.
  const quota = createConnectionQuota(() => ({
    maxGlobal: getConfig().WS_MAX_CONNECTIONS,
    maxPerAccount: getConfig().WS_MAX_CONNECTIONS_PER_ACCOUNT,
  }))

  // 인바운드 유량 제한기 factory를 registerWebsocket 1회에 인스턴스화한다(quota/registry 관례 미러 — per-connection이
  // 아니다: 계정 버킷이 연결 간 공유되는 하나의 레지스트리여야 계정 차원 flood를 정확히 관할한다). 상한은 thunk로 넘겨
  // check 시점에 지연 조회한다(quota 관례) — 팩토리 생성 시 getConfig를 읽지 않아 미설정 env가 빌드를 막지 않는다.
  // app.wsMessageRateLimiter로 노출해 진단·테스트가 activeAccountCount()를 관찰하게 한다.
  // config는 첫 파싱 후 불변이므로 projection을 첫 check에서 한 번만 만들어 캐시한다 — check는 매 프레임 도는
  // hot path라 프레임마다 새 6-필드 객체를 할당하면 flood 시 공격률에 비례한 GC garbage가 된다. 캐시 수명은
  // 팩토리(=registerWebsocket) 수명과 같아, 앱마다 새 팩토리를 만드는 테스트에서도 staleness가 없다.
  let cachedLimits: MessageRateLimits | undefined
  const rateLimiterFactory = createMessageRateLimiterFactory(() => {
    if (cachedLimits !== undefined) return cachedLimits
    const c = getConfig()
    cachedLimits = {
      capacity: c.WS_MSG_RATE_CAPACITY,
      refillPerSec: c.WS_MSG_RATE_REFILL_PER_SEC,
      accountCapacity: c.WS_MSG_RATE_ACCOUNT_CAPACITY,
      accountRefillPerSec: c.WS_MSG_RATE_ACCOUNT_REFILL_PER_SEC,
      maxViolations: c.WS_MSG_RATE_MAX_VIOLATIONS,
      accountMaxEntries: c.WS_MSG_RATE_ACCOUNT_MAX_ENTRIES,
    }
    return cachedLimits
  })
  app.decorate('wsMessageRateLimiter', rateLimiterFactory)

  const processFrame = createFrameProcessor({
    sessionAuth,
    registry,
    lifecycle,
    resolveDisconnect,
    commandRegistry,
    permissionPort,
    liveWorld: effectiveLiveWorld,
    safeSend,
    now,
    log: app.log,
  })
  const handleGameSocket = createGameSocketHandler({
    connections,
    rateLimiterFactory,
    lifecycle,
    converger,
    safeSend,
    processFrame,
    log: app.log,
  })

  // per-request 계정 신원 슬롯. null 기본값으로 데코레이트하고 preValidation 훅에서 요청별로 대입한다
  // (객체 리터럴 데코레이트 금지 — 요청 간 공유 참조가 되어 신원이 교차 오염된다).
  app.decorateRequest('account', null)

  // per-request 정원 반납 클로저 슬롯. account 관례 미러 — null 기본값으로 데코레이트하고 reserve 성공 시
  // preValidation 훅이 요청별 releaseOnce를 대입한다(객체 리터럴 데코레이트 금지).
  app.decorateRequest('releaseQuota', null)

  app.register(fastifyWebsocket, { options: { maxPayload: MAX_FRAME_BYTES } })

  app.register((instance, _opts, done) => {
    // upgrade 전 게이트: Origin allowlist 대조(403)·세션 쿠키 검증(401)을 preValidation 수명주기 훅으로
    // 수행한다. reply.code().send() 후 return하면 라이프사이클이 단락돼 upgrade가 완료되지 않는다.
    // 정원 점유(동시 접속 상한, 503·429)도 이 훅이 한다(`gameAuthPreValidation.ts`).
    instance.get(
      GAME_SOCKET_PATH,
      { websocket: true, preValidation: gameAuthPreValidation(sessionAuth, quota) },
      handleGameSocket,
    )
    done()
  })
}
