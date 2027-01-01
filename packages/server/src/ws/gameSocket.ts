import type { FastifyBaseLogger, FastifyRequest } from 'fastify'
import type { WebSocket } from '@fastify/websocket'
import type { ServerEvent } from 'shared'
import { cleanupConnection, createConnectionContext, type ConnectionContext } from './connection.js'
import { createHeartbeat } from './heartbeat.js'
import { createDeadline } from './deadline.js'
import { getConfig } from '../config/env.js'
import type { createFrameProcessor } from './gameFrame.js'
import type { RawData } from './rawData.js'
import type { SessionLifecycle } from './sessionLifecycle.js'
import type { ShutdownConverger } from './shutdownConvergence.js'
import type { MessageRateLimiterFactory } from './messageRateLimiter.js'

/** 앱에 하나인 것들. `registerWebsocket`이 만들어 넘긴다. */
export interface GameSocketHandlerDeps {
  connections: Map<WebSocket, ConnectionContext>
  rateLimiterFactory: Pick<MessageRateLimiterFactory, 'createConnection' | 'releaseAccount'>
  lifecycle: Pick<SessionLifecycle, 'handleClose'>
  converger: Pick<ShutdownConverger, 'isShuttingDown'>
  safeSend: (socket: WebSocket, event: ServerEvent) => void
  processFrame: ReturnType<typeof createFrameProcessor>
  log: Pick<FastifyBaseLogger, 'error'>
}

/** `/game` 연결 하나의 수명. upgrade 전 게이트(`gameAuthPreValidation`)를 통과한 소켓에만 붙는다. */
export function createGameSocketHandler(
  deps: GameSocketHandlerDeps,
): (socket: WebSocket, req: FastifyRequest) => void {
  const { connections, rateLimiterFactory, lifecycle, converger, safeSend, processFrame, log } =
    deps

  return (socket, req) => {
    const ctx = createConnectionContext()
    // 게이트가 확정한 계정 신원을 컨텍스트에 보관한다(핸들러·라우팅이 소유권 검증에 재사용).
    ctx.account = req.account
    connections.set(socket, ctx)

    // (Path 2, 정상 close) 정원 반납을 ws 'close'에 별도 리스너로 연결한다 — 아래 close 핸들러(정리·grace)와
    // 독립이다. releaseOnce는 idempotent라 raw-close와 이중 발생해도 한 번만 반납한다. 소켓 핸들러에 도달한
    // 연결은 항상 reserve에 성공했으므로 releaseQuota는 non-null이지만, 데코레이션 null 기본값과의 일치를 위해
    // 방어적으로 가드한다.
    if (req.releaseQuota) socket.on('close', req.releaseQuota)

    // 인바운드 유량 제한기를 socket-open 시점에 arm한다 — deadline과 같은 이유로 pre-handshake 창(open →
    // system:ready)도 유량 제한 대상이 되게 한다(핸드셰이크 완료를 기다리면 그 사이 flood가 무제한이다).
    // account는 preValidation 게이트가 non-null을 보장하지만(인증 실패면 upgrade 자체가 차단), strictNullChecks
    // 하에서 req.account는 여전히 nullable이라 releaseQuota와 같은 방어적 가드로 accountId를 좁혀 캡처한다.
    // accountId는 여기서 한 번만 읽어 상수로 고정한다 — 아래 close 리스너가 이 캡처값을 쓴다(재조회 금지).
    const accountId = req.account?.accountId
    if (accountId !== undefined) {
      // check와 동일한 단조 clock(performance.now())을 넘겨, 생존 계정 버킷 재사용 시 리필 기준을
      // 일치시킨다 — 즉시 재연결은 고갈 유지, refill-horizon 경과 후면 회복(churn 우회 차단, issue #77).
      ctx.rateLimiter = rateLimiterFactory.createConnection(accountId, performance.now())

      // 계정 버킷 반납을 once-guard 클로저로 ws 'close'에 연결한다(releaseQuota 관례 미러). ws 'close'는 이
      // 코드베이스에서 2회 이상 발생할 수 있어(그래서 releaseQuota도 releaseOnce다), 가드가 없으면
      // releaseAccount가 이중 감소해 refCount를 조기에 0으로 만들어 살아 있는 형제 연결의 계정 엔트리를
      // 지운다(계정 차원 상한 우회). rateReleased 플래그가 load-bearing이라, 캡처한 accountId로 정확히 1회만 반납한다.
      let rateReleased = false
      socket.on('close', () => {
        if (rateReleased) return
        rateReleased = true
        rateLimiterFactory.releaseAccount(accountId)
      })
    }

    // 서버 주도 하트비트를 시작해 죽은 연결을 감지·정리한다. env로 튜닝된 간격·임계를 매니저에 넘기고,
    // 매니저를 ctx.heartbeat에 연결해 cleanup 경로(특히 서버 주도 종결)가 stop()을 부를 수 있게 한다.
    const config = getConfig()
    const heartbeat = createHeartbeat(socket, {
      pingIntervalMs: config.WS_HEARTBEAT_PING_INTERVAL_MS,
      maxMissed: config.WS_HEARTBEAT_MAX_MISSED,
    })
    ctx.heartbeat = heartbeat
    heartbeat.start()

    // 진행 데드라인(논리 진행, 하트비트와 별도 슬롯)을 만든다. 만료 시 graceful close(terminate 아님).
    // socket-open 즉시 설정한다 — pre-handshake 창(open → system:ready)도 진행 데드라인으로 묶어,
    // 인증 게이트를 통과했으나 핸드셰이크를 완료하지 않는(system:ready 미송신) 연결이 영구 잔존하는 것을
    // 막는다. accept 시 enterInitialState → enterState(characterSelect) → rearmDeadline이 같은 타이머를
    // 새로 설정하므로 중복 arm은 무해하다(rearm은 기존 타이머를 clear 후 재설정). ctx.deadline에 연결해
    // cleanup이 clear한다.
    const deadline = createDeadline(socket, { deadlineMs: config.WS_SESSION_DEADLINE_MS })
    ctx.deadline = deadline
    deadline.rearm()

    // pong 수신은 매니저에 알려 미스 카운터를 리셋한다(연결이 살아 있다는 신호).
    socket.on('pong', () => {
      heartbeat.notePong()
    })

    // 연결 직후 서버 버전을 알리는 system:hello를 push한다. 버전은 per-connection 기준인
    // ctx.protocolVersion을 단일 출처로 쓴다(핸드셰이크 대조와 같은 값). 동기 push는 injectWS
    // 클라이언트가 message 리스너를 붙이기 전에 발생해 프레임이 드롭되는 레이스를 만든다 — setImmediate로
    // 지연시켜 클라이언트의 promise 기반 리스너 부착(process.nextTick보다 늦음) 뒤에 나가게 한다.
    setImmediate(() => {
      safeSend(socket, { type: 'system:hello', protocolVersion: ctx.protocolVersion })
    })

    socket.on('message', (data: RawData) => {
      // 서버가 닫기로 한 연결은 상대가 close에 답할 때까지 프레임을 더 낼 수 있다. 유량 제한기는 정리 때 이미
      // 비워졌으므로 여기서 버린다.
      if (ctx.closed) return
      // 인바운드 유량 gate — JSON.parse·enqueue보다 먼저 둔다(동기, 큐 밖). flood 방어의 핵심 목적이 "정상
      // read + 고속 프레임 투입으로 파싱·dispatch CPU를 소진시키는 공격 차단"이므로, 파싱 비용을 치르기 전에
      // 초과분을 버려야 방어가 성립한다. 큐 이전에 두는 것이 특히 중요하다 — accept를 큐에 태우기 전에
      // 걸러야, flood 프레임이 tail 체인에 무한 누적돼(각 프레임이 클로저+Promise 할당) 메모리를 증폭시키는
      // 것을 막는다(trap #2). rateLimiter는 socket-open에 arm돼 항상 non-null이지만 releaseQuota 관례처럼
      // 옵셔널 체이닝으로 방어한다 — null이면 verdict가 undefined라 gate를 건너뛴다. accept가 아니면
      // early-return해 파싱·dispatch·idle 재-arm까지 구조적으로 우회한다. 클록은 performance.now()(단조)를
      // 쓴다 — 코어 refill이 now의 단조 비감소를 가정하므로, NTP 보정으로 역행할 수 있는 Date.now() 대신
      // 단조 클록을 공급해 역방향 점프가 유발하는 정상 사용자 spurious drop을 막는다.
      const verdict = ctx.rateLimiter?.check(performance.now())
      if (verdict !== undefined && verdict !== 'accept') {
        // 유량 판정은 여기서 동기로 확정한다(초과분 파싱·dispatch를 큐에 태우지 않는 flood 방어의 핵심 —
        // 어떤 verdict든 processFrame을 호출하지 않는다). 응답(emit·close)이 필요한 경우에만, 그 응답을 큐에
        // 실어 accept 프레임의 (지연된) 응답과 send 순서를 보존한다: 동기로 바로 보내면 뒤 프레임의 rate_limited가
        // 앞 프레임(accept)의 큐-지연 응답을 추월해, ws가 한 TCP 세그먼트의 여러 프레임을 연속 emit할 때 순서가
        // 어긋난다. 순서 보존이 필요한 건 emit(drop-warn)과 close(shouldTerminate)뿐이다 — 순수 침묵 drop은
        // 아무 부수효과가 없어 큐 태스크를 만들지 않는다(flood 시 no-op 태스크 누적 방지). verdict·shouldTerminate를
        // 지금(이 프레임의 카운터 기준) 캡처해 하나의 태스크에서 처리한다 — close 판정을 이 프레임에 묶어 원 의미를 지킨다.
        const shouldTerminate = ctx.rateLimiter?.shouldTerminate() ?? false
        if (verdict === 'drop-warn' || shouldTerminate) {
          ctx.frameTail = ctx.frameTail
            .then(() => {
              // drop-warn(연속 폐기 구간의 첫 폐기)만 1회 경고한다 — 이후 연속 drop은 침묵해 경고 증폭을 막는다.
              if (verdict === 'drop-warn') {
                safeSend(socket, {
                  type: 'error',
                  code: 'rate_limited',
                  message: '인바운드 속도 상한을 초과했습니다. 잠시 후 다시 시도하세요.',
                })
              }
              // 지속 위반이 임계를 넘으면 graceful close한다(코어가 소유한 위반 카운터로 판정).
              if (shouldTerminate && socket.readyState === socket.OPEN) socket.close()
            })
            .catch((err: unknown) => {
              log.error({ err }, 'ws frame queue task failed')
            })
        }
        return
      }

      // accept된 프레임만 per-connection 큐에 직렬화한다. tail에 .then으로 체이닝해 프레임 N+1이 프레임 N
      // 완결(processFrame resolve) 뒤에만 처리되도록 강제한다(*프레임 대 프레임* 재진입 방지). ws는 message
      // 리스너를 await하지 않으므로 이 큐가 없으면 프레임 2가 프레임 1의 await 도중 시작돼 공유 상태를 동시
      // 변이한다. (프레임과 무관한 'close'·deadline·idle 콜백은 이 큐 밖 별개 리스너라 여기서 못 막는다 —
      // 그 await-gap 재진입은 ctx.closed 가드가 별도로 방어한다.) 마지막
      // .catch는 belt-and-suspenders다 — processFrame이 내부 방어 try/catch로 항상 resolve하지만, 예기치 못한
      // rejection이 체인을 끊어(이후 .then 스킵) 연결을 영구 정지시키지 않도록 삼킨다(trap #1). 리스너는 동기
      // 함수로 유지한다(async 리스너를 .on에 넘기면 no-misused-promises 위반이며 ws가 await하지도 않는다).
      ctx.frameTail = ctx.frameTail
        .then(() => processFrame({ ctx, socket, deadline }, data))
        .catch((err: unknown) => {
          log.error({ err }, 'ws frame queue task failed')
        })
    })

    socket.on('close', () => {
      // close-race 가드: FSM이 포트 await로 멈춘 사이 이 close가 발생할 수 있다. 플래그를 먼저 세워, await
      // 재개 후 FSM(SessionContext.isClosed)이 죽은 연결에 대한 월드 등록·command 상태 대입을 건너뛰게 한다.
      ctx.closed = true
      // 매니저 stop()으로 ping 타이머를 정지하고 진행 데드라인을 clear한다.
      heartbeat.stop()
      deadline.clear()
      // 도메인 판정(§3.4): command + 등록 + binding.connection===ctx면 markLinkDead로 grace 창을 연다.
      // 미등록(characterSelect)·stale(옛 소켓)·비-command는 no-op이라 도메인 종결·포트 호출이 없다.
      // binding.connection===ctx 가드가 load-bearing: 서버 주도 종료(evict/grace) 후 옛 소켓의 뒤늦은
      // close가 새 세션을 markLinkDead하는 재진입을 막는다.
      // 서버 주도 종료 시(isShuttingDown) markLinkDead(grace)를 건너뛴다 — 이미 converge가 등록 바인딩을
      // 일괄 종결했으므로, 뒤늦은 close가 새 link-dead(+새 30s grace 타이머)를 만들어 종료를 지연시키지 못하게 한다.
      if (!converger.isShuttingDown()) lifecycle.handleClose(ctx)
      // transport 정리는 소켓 한정 — markLinkDead 여부와 무관하게 이 소켓의 heartbeat·deadline·idle을
      // 정리하고 connections에서 제거한다(link-dead 바인딩은 registry에 유지, ctx 참조도 살아 있다).
      cleanupConnection(connections, socket)
    })
  }
}
