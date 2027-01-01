import type { FastifyBaseLogger } from 'fastify'
import type { WebSocket } from '@fastify/websocket'
import type { ServerEvent } from 'shared'
import type { ConnectionContext } from './connection.js'
import { getConfig } from '../config/env.js'
import { readEchoableId } from './frame.js'
import { handleHandshakeFrame } from './handshake.js'
import type { Deadline } from './deadline.js'
import type { RawData } from './rawData.js'
import { dispatch, type createCommandRegistry } from './router.js'
import { buildActorContext } from './actorContext.js'
import { makeErrorEvent } from './serverEvent.js'
import {
  ConnectionState,
  enterInitialState,
  handleSessionFrame,
  type SessionContext,
} from './fsm/sessionFsm.js'
import type { SessionAuthPort } from '../auth/sessionAuthPort.js'
import type { PermissionPort } from './permissionPort.js'
import { buildSessionLiveWorld, type LiveWorldBinding } from './liveWorldBinding.js'
import type { SessionRegistry, TerminateCallback } from './sessionRegistry.js'
import { endSessionOnFarewell } from './sessionQuit.js'
import type { SessionLifecycle } from './sessionLifecycle.js'

/** switch 완전성 컴파일 강제 — 도달하면 union에 미처리 variant가 생긴 것이다. */
function assertNever(value: never): never {
  throw new Error(`처리되지 않은 HandshakeResult: ${JSON.stringify(value)}`)
}

/** ws 프레임(RawData)을 UTF-8 문자열로 정규화한다. 기본 binaryType(nodebuffer)에선 Buffer 경로를 탄다. */
function frameToText(data: RawData): string {
  if (Buffer.isBuffer(data)) return data.toString('utf8')
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8')
  return Buffer.from(data).toString('utf8')
}

/**
 * 세션 컨텍스트를 조립한다 — FSM 핸들러가 포트 호출·이벤트 발생에 쓸 컨텍스트(Lock E).
 *
 * `ctx.account`를 여기서 1회 narrow한다: preValidation 게이트가 non-null을 보장하므로 null이면 연결
 * 불변식 위반이라 throw한다(아래 프레임 처리의 방어 try가 error{internal}로 격리). 이후 FSM 호출에
 * `account?.`를 스레드하지 않는다. `emit`은 주입 콜백으로 `safeSend`를 감싸 — 핸들러는 소켓을 직접
 * 만지지 않고 이 콜백으로만 이벤트를 내보낸다(3층 경계: 소켓은 셸에만 있다). `rearmDeadline`/`clearDeadline`도
 * 같은 방식으로 진행 데드라인 핸들(deadline)의 rearm/clear를 감싼 주입 콜백이다(Story 6, emit 미러).
 * `enterWorld`도 같은 방식으로 `lifecycle.enterWorld`를 이 ctx·account에 바인딩한 주입 콜백이다 — FSM은
 * characterId만 넘겨 등록/재연결하고, 셸이 registry 조작을 감춘다(3층 경계). account는 위에서 1회 narrow한
 * 값을 캡처해 재확인 없이 쓴다.
 *
 * `liveWorld`(Story 4)는 라이브 월드 진입 seam이다 — 주입된 `LiveWorldBinding`(진입 코어+월드 그래프)이
 * 있을 때만 조립하고, 미주입이면 undefined로 둬 FSM이 hydrate/place/world:room을 통째로 건너뛰게 한다(T4.5).
 * `registerWebsocket`은 `effectiveLiveWorld`를 `createFrameProcessor`의 `liveWorld`로 넘긴다. 프로덕션
 * 부팅(index.ts)은 항상 `liveWorldDeps` 묶음을 주입하므로 파생 바인딩이 있고, 미주입 경로는 묶음 없이 `buildApp`을
 * 쓰는 테스트에만 남는다.
 */
function buildSession(
  ctx: ConnectionContext,
  sessionAuth: SessionAuthPort,
  socket: WebSocket,
  deadline: Deadline,
  lifecycle: Pick<SessionLifecycle, 'enterWorld'>,
  send: (socket: WebSocket, event: ServerEvent) => void,
  liveWorld?: LiveWorldBinding,
): SessionContext {
  if (ctx.account === null) {
    throw new Error('세션 불변식 위반: 인증 게이트를 통과했으나 account가 없다')
  }
  const account = ctx.account
  return {
    account,
    sessionAuth,
    emit: (event) => send(socket, event),
    // 캐릭터를 고르고 만드는 동안은 협상 전보다 오래 기다린다.
    // 닫힌 뒤에도 줄에 남은 프레임을 처리한다. 그때 걸면 지울 'close'가 이미 지나가 타이머가 남는다.
    rearmDeadline: () => {
      if (!ctx.closed) deadline.rearm(getConfig().WS_ENTRY_DEADLINE_MS)
    },
    clearDeadline: () => deadline.clear(),
    enterWorld: (characterId) => lifecycle.enterWorld(ctx, account.accountId, characterId),
    // close-race 가드 seam — FSM이 포트 await 재개 후 이 콜백으로 죽은 연결을 감지해 등록·상태 대입을 건너뛴다.
    // 'close' 핸들러와 계정 제한이 ctx.closed를 세운다(frameTail 큐와 별개라 프레임 직렬화로는 못 막는 경로).
    isClosed: () => ctx.closed,
    // 주입된 라이브 월드 의존이 있을 때만 진입 seam을 조립한다. 미주입이면 undefined(T4.5).
    liveWorld: liveWorld === undefined ? undefined : buildSessionLiveWorld(liveWorld),
  }
}

/** 앱에 하나인 것들. `registerWebsocket`이 만들어 넘긴다. */
export interface FrameProcessorDeps {
  sessionAuth: SessionAuthPort
  registry: Pick<SessionRegistry, 'get'>
  lifecycle: Pick<SessionLifecycle, 'enterWorld'>
  resolveDisconnect: TerminateCallback
  commandRegistry: ReturnType<typeof createCommandRegistry>
  permissionPort: PermissionPort
  liveWorld: LiveWorldBinding | undefined
  safeSend: (socket: WebSocket, event: ServerEvent) => void
  /** 마지막 명령의 시각을 적는 단조 시계(ms). `SessionLifecycleDeps.now`와 같은 시계다. */
  now: () => number
  log: Pick<FastifyBaseLogger, 'error'>
}

/** 연결 하나의 것. */
export interface FrameConnection {
  ctx: ConnectionContext
  socket: WebSocket
  deadline: Deadline
}

/**
 * 프레임 하나를 처리하는 async 본체를 만든다 — JSON.parse부터 핸드셰이크·라우팅·FSM까지. 유량 gate 뒤에서
 * per-connection 큐(ctx.frameTail)로 직렬화 호출된다. 내부 방어 try/catch가 어떤 throw/reject든
 * error{internal}로 격리하므로 돌려주는 함수는 항상 resolve한다(큐 정지 방지 — trap #1).
 */
export function createFrameProcessor(deps: FrameProcessorDeps) {
  const {
    sessionAuth,
    registry,
    lifecycle,
    resolveDisconnect,
    commandRegistry,
    permissionPort,
    liveWorld: effectiveLiveWorld,
    safeSend,
    now,
    log,
  } = deps

  return async (connection: FrameConnection, data: RawData): Promise<void> => {
    const { ctx, socket, deadline } = connection
    // 프레임 파싱 실패는 핸드셰이크 게이트보다 우선한다(type 판별 이전). 파싱만 별도 try로 감싸
    // bad_payload로 응답하고 종료한다.
    let parsed: unknown
    try {
      parsed = JSON.parse(frameToText(data))
    } catch {
      safeSend(socket, { type: 'error', code: 'bad_payload', message: 'JSON 파싱 실패' })
      return
    }

    // 핸드셰이크·라우팅은 순수 함수(handshake.ts·router.ts)가 계산하고 여기서 부수효과(전송·close·
    // 상태 변이)를 실행한다. fastify errorHandler가 message 핸들러 예외를 잡지 못하므로, 현재 경로가
    // throw-safe하더라도 방어적으로 전체를 감싸 어떤 throw든 error{internal}로 격리하고 소켓을
    // 생존시킨다(네트워크 진입점 견고성 — 원래 의도된 불변식을 핸들러 전체로 확장). 이제 FSM 경로가
    // async라 await한 reject도 이 try가 잡는다(큐 태스크가 항상 resolve하게 하는 격리선 — trap #1).
    try {
      const result = handleHandshakeFrame(ctx, parsed)
      switch (result.action) {
        case 'accept':
          // 핸드셰이크 완료 → characterSelect로 진입시킨다. enterInitialState가 characterList를
          // 발생시킨다(setImmediate 금지 — 협상 중인 클라이언트는 이미 리스너를 붙였다). enterInitialState는
          // 이제 async라 await한다 — 큐가 이 프레임 완결까지 다음 프레임을 막으므로 emit 순서가 보존된다.
          // ctx.state 변이는 FSM(enterState) 단일 지점에서만 일어난다(Lock D).
          ctx.ready = true
          await enterInitialState(
            ctx,
            buildSession(
              ctx,
              sessionAuth,
              socket,
              deadline,
              lifecycle,
              safeSend,
              effectiveLiveWorld,
            ),
          )
          break
        case 'error':
          safeSend(socket, result.event)
          break
        case 'reload':
          // reload 프레임을 먼저 보내고 다음 tick에 close한다 — 같은 tick 내 close가 프레임 플러시를
          // 앞질러 클라이언트가 reload를 못 받는 injectWS 특이 동작을 피한다(서버 주도 종료).
          safeSend(socket, result.event)
          setImmediate(() => {
            if (socket.readyState === socket.OPEN) socket.close()
          })
          break
        case 'pass': {
          // 핸드셰이크를 통과한 프레임의 위임처는 세션 상태로 갈린다: command 상태면 라우터(dispatch)로,
          // 그 이전(characterSelect)이면 FSM handleInput으로 보낸다(Lock C). 이미 파싱된 객체를
          // 재파싱 없이 넘긴다.
          if (ctx.state === ConnectionState.command) {
            // command/dispatch 분기는 동기로 유지한다 — permissionPort가 동기라 await가 불필요하며 FSM
            // 경계 밖이다(SessionAuthPort async 마이그레이션은 이 분기를 건드리지 않는다). buildActorContext의
            // 연결 불변식 throw(account/boundCharacterId null)는 위 방어 try/catch가 error{internal}로 격리한다.
            const actor = buildActorContext(ctx)

            // 바인딩 신원 가드 — `ctx.state === command` 확인만으로는 부족하다. 서버 주도 종료(같은 캐릭터
            // 재로그인 evict·grace 만료·shutdown 일괄 종료)의 teardown은 transport만 정리하고(cleanupConnection +
            // sock.close) 옛 ctx의 `state`·`boundCharacterId`는 되돌리지 않으며, `ctx.closed`도 소켓 'close'
            // 이벤트(별개 리스너, 다음 tick)에서야 true가 된다. 그 창에서 이미 버퍼된 프레임의 'message'가
            // 발생하면 밀려난 옛 소켓이 command 상태·바인딩 키를 그대로 쥔 채 dispatch에 도달하고,
            // 라이브 레지스트리는 characterId 키라 그 명령이 **새 세션의** 엔트리를 변이한다(이동·gold 소비).
            // 따라서 이 ctx가 여전히 그 캐릭터의 현재 live 바인딩일 때만 명령을 실행한다.
            const binding = registry.get(actor.characterId)
            const isCurrentBinding =
              binding !== undefined && binding.connection === ctx && binding.link === 'live'
            if (!isCurrentBinding || ctx.closed) {
              // 조용히 무시한다 — 이 소켓은 이미 종결 중이라 safeSend가 OPEN 가드로 no-op이 될 공산이 크고,
              // 밀려난 연결에 응답을 돌려줄 계약도 없다. idle 재-arm도 하지 않는다(무효 명령이 새 세션의
              // 무입력 창을 연장하지 못하게 한다 — rejected flood를 재-arm하지 않는 아래 규칙과 같은 이유).
              break
            }

            const result = dispatch(commandRegistry, parsed, actor, permissionPort)
            // 유효 명령 처리 성공(handled)만 무입력 타이머를 재-arm한다 — 거부(rejected:
            // unknown_type·bad_payload·forbidden·internal)가 flood로 타이머를 무한 연장하지 못하게 한다.
            // 쉰 시간을 재는 시각도 같은 때에만 적는다.
            if (result.outcome === 'handled') {
              ctx.idle?.arm()
              ctx.lastCommandAt = now()
            }
            for (const event of result.events) safeSend(socket, event)
            const ended = endSessionOnFarewell(result.events, binding, resolveDisconnect)
            // 명령으로 바뀐 싸움 상태를 결과 바로 뒤에 본인에게 알린다. 거부된 명령도 일부를 적용했을 수 있어 가리지
            // 않는다. sync는 스스로 격리해 던지지 않는다.
            if (!ended) effectiveLiveWorld?.combatState.sync(actor.characterId)
          } else {
            // 계정을 막으면 `ctx.closed`부터 세운다. 그 전에 줄 선 프레임이 막힌 계정의 캐릭터를 만들거나 지우지
            // 못하게 한다.
            if (ctx.closed) break
            // handleSessionFrame은 이제 async라 await한다 — 큐가 프레임 완결 뒤에만 다음 프레임을 태워
            // 공유 상태(state) 동시 변이가 없다.
            await handleSessionFrame(
              ctx,
              buildSession(
                ctx,
                sessionAuth,
                socket,
                deadline,
                lifecycle,
                safeSend,
                effectiveLiveWorld,
              ),
              parsed,
            )
          }
          break
        }
        default:
          // HandshakeResult에 새 action이 추가되면 컴파일 타임에 여기서 걸린다 — 조용한 no-op 방지.
          assertNever(result)
      }
    } catch (error) {
      // 방어선: handshake/dispatch/FSM 경로의 예상치 못한 throw·reject를 격리한다. 원인은 클라이언트에
      // 노출하지 않되(정적 internal 메시지), 서버에는 로깅해 운영 신호를 남긴다 — buildSession의 연결
      // 불변식 위반(account null 등)이 여기로 올라오므로 로그 없이는 무증상 실패가 된다.
      log.error({ err: error }, 'ws message handler failed')
      safeSend(
        socket,
        makeErrorEvent('internal', '메시지 처리 중 서버 오류가 발생했다', readEchoableId(parsed)),
      )
    }
  }
}
