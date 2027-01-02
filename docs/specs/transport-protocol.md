# 전송·프로토콜 기반 (E3-1)

> 다음을 정한 기준 문서다: `@fastify/websocket` 게임 소켓 연결, `shared` Zod 프로토콜 계약(단일 출처), 1회 버전 협상 핸드셰이크, 서버 주도 하트비트, `Map<type,handler>` 라우터. 무인증 `debug:echo` 왕복으로 end-to-end 검증한다.

## 개요

무한 포팅의 실시간 전송·프로토콜 계층의 기반이다. [`persistence.md`](persistence.md)(E2)가 만든 `buildApp()` Fastify 호스트와 `shared` 도메인 패키지를 그대로 쓰고, ADR([`architecture.md`](architecture.md) D0 전송·D4 프로토콜)이 규정한 **구조화 WebSocket+JSON** 연결을 구체화한다. 원작 무한의 telnet 방식, 곧 `parse()`+`cmdlist[]` 선형 탐색, `str_compare` deepness, IAC 에코 협상, identd는 전부 **구현 방식**으로 분류해 폐기한다(게임 분석 A2·A12 §7). 대신 클라이언트가 명령과 인자를 이미 분리해 보내는 구조화 프로토콜로 재설계한다.

이 토픽은 **transport-only**다. 연결 수락·종료 수명주기, 프로토콜 봉투 계약, 버전 협상, 하트비트, 라우팅만 확립한다. 핵심은 세 경계다.

1. **client→server 명령 ↔ server→client 이벤트 경계** — `shared/protocol/`은 두 방향을 명시적으로 분리된 두 판별 유니온(`clientCommandSchema`·`serverEventSchema`)으로 둔다. 서버는 입력을 command 유니온으로만 검증하고, 클라는 입력을 event 유니온으로만 검증한다.
2. **핸드셰이크 ↔ 라우팅 경계** — 첫 프레임은 버전 협상(`handleHandshakeFrame`)이 소비한다. 핸드셰이크가 완료된(`ctx.ready=true`) 뒤의 프레임만 라우터(`dispatch`)로 넘어간다. 두 단계 모두 부수효과 없는 순수 함수가 상태 전이와 응답을 계산하고, I/O는 message 핸들러가 실행한다.
3. **transport ↔ 인증 경계(seam)** — E3-1은 `verifyClient`나 `preValidation`을 쓰지 않고, 라우트 옵션 자리에 인증 seam만 주석으로 남겼다. 이후 **T2([`auth-session.md`](auth-session.md))가 이 자리에 `preValidation` 인증 게이트(세션 쿠키 검증·Origin allowlist)와 `SessionAuthPort`를 더했다**. `verifyClient`는 여전히 쓰지 않으며, 인증은 Fastify 수명주기 훅으로 upgrade 전에 게이트한다.

**범위 밖**(후속 토픽):

- 세션 쿠키 검증, 세션 FSM(`characterSelect→command`): **T2로 구현됨**([`auth-session.md`](auth-session.md))
- 재연결, 세션 레지스트리, 상태 복원: T3
- 실제 124 게임 명령 핸들러: 후속 명령 구현 토픽
- 브로드캐스트 채널: 월드 상태 엔진 에픽
- 프로덕션 TLS 종단, 프록시 설정: 배포/인프라 토픽

## 구조 / 스키마

### 프로토콜 계약 (`packages/shared/src/protocol/`)

`shared`의 기존 `schema/`(영속·도메인)와는 **별개 모듈**이다. 프로토콜은 와이어 메시지 계약이고, `schema/`는 저장 도메인 모델이다. 모든 TS 타입은 `z.infer`로만 파생하며 병렬로 손으로 쓴 타입을 두지 않는다. `index.ts` 배럴이 스키마, 타입, `PROTOCOL_VERSION`을 함께 재노출하고, `shared/src/index.ts`가 이를 `export *`로 상위에 노출한다. 파생 타입 이름은 DOM 전역(`Event`·`Command`)과 충돌하지 않도록 `ClientCommand`·`ServerEvent`로 한정한다. **웹 로그**: 클라이언트는 받은 이벤트를 `GameLog` 하나에 받은 순서로 쌓고, 줄마다 이벤트 타입 대신 분류 이름을 적는다. [`protocol-events.md`](protocol-events.md)에서 "전투 탭 대상"은 `combatLogFilter.ts`가 참이라 `전체`와 `전투` 탭에 함께 보인다는 뜻이다. `world:room`은 줄이 아니라 방 띠로 그린다([`world-view.md`](world-view.md) §로그의 방 띠). 탭과 채널 표시의 관계는 [`social-chat-ui.md`](social-chat-ui.md), 분류의 색은 [`DESIGN.md`](../../DESIGN.md)가 기준이다.

**`ServerEventPayload<T>`** — 서버 이벤트에서 판별자 `type`만 뺀 페이로드 타입이다(`events.ts`, 배럴 노출). 판별자 제외 페이로드는 손으로 `Omit<Extract<ServerEvent, …>, 'type'>`를 쓰지 않고 이 별칭으로 쓴다. 분배 조건부 타입이라 `T`가 복수 리터럴 유니온이면 각 이벤트 페이로드의 유니온이 되고, 공통 필드만 남는 타입으로 뭉개지지 않는다. 도메인 이름(server `RoomView`, client `RoomState`)은 유지하며 정의 우변에서만 별칭을 쓴다. 판별자를 유지하는 `Extract<ServerEvent, { type: … }>` 형태(타입가드 등)는 이 별칭의 대상이 아니다. 별칭 도입 전후의 타입 동등성을 고정하는 테스트(`events.payload.test.ts`·`roomView.test.ts`·`liveWorldEntry.test.ts`·`wsClient.types.test.ts`)만 비교 기준으로 수기 표현을 쓴다.

**`version.ts`** — `PROTOCOL_VERSION = 104`. 계약이 하위 비호환으로 바뀔 때마다 1씩 단조 증가시키는 정수다. semver는 쓰지 않는다. 와이어 호환성만 판단하면 되므로 정수 동등 비교가 더 단순하기 때문이다. 핸드셰이크가 이 값을 실어 보내, client와 server가 같은 계약 세대를 쓰는지 대조한다. 다른 기준 문서는 와이어 설명에 번호를 붙이지 않는다. 병합 이력을 적을 때만 예외다. 올린 기록은 [`protocol-history.md`](protocol-history.md)에 적는다. Decisions의 `프로토콜: N → M` 행은 예전 결정의 기록이고 새로 더하지 않는다. 번호를 올릴 때는 `version.ts`의 값과 주석, `version.test.ts`·`index.test.ts`의 기대값, 이 문단의 번호를 고치고 이력 문서의 맨 위에 항목을 더한다.

명령과 이벤트의 목록, 버전 이력은 따로 둔다.

| 문서 | 담는 것 |
|---|---|
| [`protocol-commands.md`](protocol-commands.md) | 명령 인자의 조각(`payloads.ts`), 세션 이벤트의 조각(`session.ts`), 클라이언트 명령 목록(`commands.ts`) |
| [`protocol-events.md`](protocol-events.md) | 서버 이벤트 목록(`events.ts`)과 응답 순서, 오류 코드 |
| [`protocol-history.md`](protocol-history.md) | `PROTOCOL_VERSION`을 올린 기록 |

### 전송 연결 (`packages/server/src/ws/`)

게임 소켓의 코드는 역할마다 파일이 다르다. `plugin.ts`가 나머지 넷을 가져오고, 그 넷은 `plugin.ts`를 가져오지 않는다.

| 파일 | 맡는 일 |
|---|---|
| `plugin.ts` | 부품을 만들어 앱에 붙이는 조립(`registerWebsocket`), `GAME_SOCKET_PATH = '/game'`, `MAX_FRAME_BYTES = 64 * 1024`, Fastify 타입 확장 |
| `gameAuthPreValidation.ts` | 업그레이드 전 검사(Origin → 쿠키 → 정원, [`auth-session.md`](auth-session.md)) |
| `gameSocket.ts` | 연결 하나의 수명(`createGameSocketHandler`). 컨텍스트, 정원과 유량 반납, 하트비트, 데드라인, `system:hello`, 유량 검사와 프레임 줄 세우기, `close` 정리 |
| `gameFrame.ts` | 프레임 하나의 처리(`createFrameProcessor`). JSON 파싱, 핸드셰이크 결과의 실행, 명령과 세션 단계의 갈림, 바인딩 신원 가드, 오류 격리 |
| `safeSend.ts` | 안전한 송신(`createSafeSend`) |

다음 순서는 동작의 일부라 바꾸지 않는다.

1. 정원 점유(`reserve`)부터 반납 연결과 `destroyed` 확인까지 `await`가 없다.
2. 소켓이 열리면 컨텍스트 등록 → 정원 반납 연결 → 유량 제한기 → 하트비트 → 데드라인 → `pong` → `system:hello` 예약 → `message` → `close` 순서로 붙는다. `close` 리스너 셋도 이 순서로 돈다.
3. 유량 검사는 파싱과 줄 세우기보다 먼저, 동기로 한다. 닫기로 한 연결(`ctx.closed`)의 프레임은 유량 검사보다도 먼저 버린다.
4. `close`는 `ctx.closed`를 가장 먼저 세운다.
5. `getConfig()`는 쓰는 시점에 읽는다. 앱을 만들 때 미리 읽지 않는다.

`gameSocketOrder.regression.test.ts`와 `gameSocketConfigTiming.regression.test.ts`, 유량 검사와 파싱의 앞뒤를 보는 `plugin.rateLimit.test.ts`가 이 순서를 확인한다.

- **`connection.ts`** — 연결마다 하나씩 두는 컨텍스트. `ConnectionContext { protocolVersion: number(불변, 서버가 기준), ready: boolean(핸드셰이크 완료 여부), heartbeat: Heartbeat | null }`. `heartbeat` 슬롯은 하트비트 매니저에 대한 참조이고 타이머 핸들이 아니다(타이머는 매니저만 소유한다). `createConnectionContext()`가 `PROTOCOL_VERSION`·`ready=false`·`heartbeat=null`로 초기화한다. `cleanupConnection()`은 슬롯이 차 있으면 매니저의 `stop()`(멱등)을 부르고 슬롯을 `null`로 비운 뒤 레지스트리에서 컨텍스트를 제거한다. `connection.ts`는 `Heartbeat`를 `import type`으로만 가져오고 `clearInterval`을 직접 부르지 않는다.
- **`frame.ts`** — 파싱된 프레임(`unknown`)에서 payload 스키마 검증 전에 필드를 안전하게 읽는 primitive.
  - `readField(parsed, key)`: 객체이고 null이 아니며 키가 있는지 확인한 뒤 값을 반환한다. 아니면 undefined를 반환한다.
  - `readStringField(parsed, key)`: 문자열일 때만 반환한다. 빈 문자열도 유효하다.
  - null 가드는 반드시 필요하다. 없으면 `key in null`이 message 핸들러 안에서 throw한다. `key`는 호출부의 리터럴이라 동적 키를 주입할 수 있는 지점이 아니다.
- **`heartbeat.ts`** — 연결별 하트비트 매니저. 아래 §동작을 참조한다.
- **`router.ts`** — `Map<type, handler>` 레지스트리와 `dispatch` 순수 함수. 아래 §동작을 참조한다. E3-4가 actor·permission threading과 chat 엔트리를 더했다([`freechat-permission-seam.md`](freechat-permission-seam.md)).
- **`commandHandler.ts`** — `CommandHandler`·`HandlerRegistry` 타입. 핸들러와 `router.ts`가 함께 import해, 핸들러가 라우터를 거꾸로 참조하지 않는다.
- **`rawData.ts`** — 게임 소켓이 받는 프레임 타입 `RawData`. 제품 코드가 개발 의존성 `ws`를 import하지 않게 여기에 둔다. `WebSocket` 타입은 `@fastify/websocket`에서 가져온다.
- **`handlers/echo.ts`** — 무인증 `echoHandler`. **`handlers/chat.ts`** — 자유채팅 `createChatHandler(channelPort, resolveSpeakerName)`(E3-4). 전달 전에 `resolveSpeakerName(actor.characterId)`로 화자 이름을 해석해 컨텍스트의 `speakerName`에 싣고, 미해석(`undefined`·빈 문자열)이면 발화를 전달하지 않는다. 이어서 본문을 `normalizeChatText`로 한 줄로 정규화하고([`protocol-events.md`](protocol-events.md)의 `chat:said` 본문 정규화 규칙), 결과가 비면 역시 전달하지 않는다(#237). 방 채널 `target`도 같은 함수로 정규화하고, 비면 `target` 키만 뺀다(#296, `chat:emote`는 v49에서 삭제했다). 방 채널 포트 조립(`ws/roomChannelPortAssembly.ts`)이 `speakerName`을 `chat:said`로 복사한다. 명령 디스패치 seam(`actorContext.ts`·`channelPort.ts`·`permissionPort.ts`와 no-op/permissive 어댑터)은 [`freechat-permission-seam.md`](freechat-permission-seam.md)를 기준으로 한다.

`FastifyInstance`에 `wsConnections: Map<WebSocket, ConnectionContext>`를 module augmentation으로 선언하고 `app.decorate`로 노출한다. 진단, 하트비트 스윕, 테스트 관찰이 모두 이것을 단일 출처로 쓴다.

## 동작

### 앱 연결 (`packages/server/src/app.ts`)

`buildApp(deps?)`는 `/health` REST 다음에 `registerWebsocket(app)`을 무조건 호출한다. `deps.https`(`node:https` `ServerOptions`)를 넘기면 Fastify가 https 서버를 만들어 `wss` 종단을 지원한다(TLS-ready pass-through). Fastify 타입 오버로드가 http 경로에서 https 키를 거부하므로 두 경우를 분기한다. dev는 평문 loopback을 쓰므로 기본은 미주입이다. `deps.trustProxy`가 참이면 바로 앞의 프록시가 적은 접속 주소를 믿고, `deps.httpRateLimit`을 주면 `/game`의 업그레이드를 포함한 HTTP 요청을 IP마다 세어 막는다. 둘의 기준은 [`auth-session.md`](auth-session.md)의 「IP별 요청 제한」이다.

`registerWebsocket(app)`은 먼저 `@fastify/websocket`을 `{ options: { maxPayload: MAX_FRAME_BYTES } }`로 등록한다. 그다음 별도의 encapsulated 플러그인에서 `/game` 라우트를 `{ websocket: true }`로 마운트한다. 이렇게 하면 "라우트보다 먼저 플러그인 등록" 관례를 top-level await 없이 지킬 수 있다. `verifyClient`는 쓰지 않는다(transport-only). `MAX_FRAME_BYTES`는 프로토콜 레이어(`maxPayload`)에서 강제하므로, 버퍼가 다 차기 전에 초과 프레임을 1009 close로 거부한다. 핸들러 안에서 크기를 재면 이미 버퍼링된 뒤라 방어가 되지 않는다. 등록 옵션에 `errorHandler`를 주지 않으므로, 연결된 소켓의 `'error'`(maxPayload 초과, 잘못된 프레임, 피어 ECONNRESET 등)는 `@fastify/websocket` 기본 핸들러가 받는다. 기본 핸들러는 요청 로거로 기록한 뒤 `socket.terminate()`를 호출한다. 이 경우 `ws`가 close 프레임(1009 등)을 먼저 쓰고 `'error'`를 내므로 close 코드는 terminate 전에 전송된다. 다만 실제 TCP에서 쓰기가 끝나기 전에 소켓이 끊기면 클라이언트는 1006을 받을 수 있다.

명령 레지스트리는 상태 없는 핸들러 연결표라 연결끼리 공유해도 안전하다. E3-4가 `ChannelPort`를 클로저로 주입하면서, 모듈 싱글턴이던 레지스트리를 `registerWebsocket` 스코프에서 `createCommandRegistry(channelPort)`로 1회 조립하도록 옮겼다. 레지스트리는 stateless Map이라 옮기는 비용은 없다(zero).

### 연결 수명주기

소켓을 accept하면 message 핸들러가 다음을 연결한다.

1. `createConnectionContext()`로 컨텍스트를 만들어 `wsConnections`에 등록한다.
2. `getConfig()`의 튜닝값으로 `createHeartbeat(socket, ...)`을 만들어 매니저를 `ctx.heartbeat`에 연결한 뒤 `start()`를 부른다. `socket.on('pong')`은 `notePong()`으로 미스 카운터를 리셋한다.
3. `setImmediate`로 `system:hello{protocolVersion}`를 push한다. 동기적으로 push하면 injectWS 클라이언트가 message 리스너를 붙이기 전에 프레임이 나가 드롭되는 레이스가 생긴다. 그래서 리스너 부착(promise 기반이라 `process.nextTick`보다 늦음) 뒤로 미룬다. 버전은 연결별 기준 값인 `ctx.protocolVersion`을 단일 출처로 쓴다.
4. `socket.on('close')`가 `heartbeat.stop()`과 `cleanupConnection()`으로 타이머를 멈추고 정리한다. 서버 주도 종결(`resolveDisconnect`의 `teardown`)은 `cleanupConnection()`이 먼저 `ctx.heartbeat.stop()`을 부른 뒤 `sock.close()`하므로, 상대가 종료 핸드셰이크에 응답하지 않아 `close` 이벤트가 늦어져도 하트비트는 곧바로 멈춘다. 두 경로가 각각 `stop()`을 불러도 멱등이라 안전하다.

서버에서 클라로 가는 전송은 모두 `safeSend(socket, event)`를 거친다. `readyState === OPEN`일 때만 전송하고, 프레임을 받은 뒤 응답하기 전에 피어가 닫아서 `send`가 throw하는 경우는 삼킨다(곧 `close`가 발생해 cleanup이 실행된다). 여기에 아웃바운드 backpressure 가드가 더해져 있다. payload를 미리 직렬화해 `bufferedAmount + payloadBytes > WS_MAX_BUFFERED_BYTES`이면 느린 소비자로 보고 `close(1013)`한다. 돌려주는 값은 소켓에 넘겼는지다. `send`를 예외 없이 불렀으면 `true`, 위 세 경우처럼 버렸으면 `false`이고, 도착했다는 뜻은 아니다. 이 값은 메모 전달만 본다([`growth-personal-commands.md`](growth-personal-commands.md) §메모). send 콜백 오류는 로깅한 뒤 코드 없는 `close()`로 끊는다(기준 [`ws-resource-guard.md`](ws-resource-guard.md)). 서버가 종료될 때 소켓 닫기는 `@fastify/websocket` 기본 `preClose`가 맡는다.

### 메시지 처리 파이프라인

`socket.on('message')`는 프레임마다 다음 순서로 실행한다.

0. **인바운드 유량 게이트**(#64) — `JSON.parse`보다 **앞**에 둔다. `ctx.rateLimiter.check(performance.now())`가 연결 토큰 버킷과 계정 토큰 버킷을 AND로 판정한다. 결과가 `accept`가 아니면 파싱, dispatch, idle 재-arm을 모두 건너뛰고 바로 반환한다(기준 [`ws-rate-limit.md`](ws-rate-limit.md)). flood 방어의 핵심은 파싱 CPU 소진을 막는 것이다. 그래서 파싱 비용이 들기 전에 초과분을 버려야 방어가 된다.
1. **JSON 파싱** — `frameToText(RawData)`로 nodebuffer/Array/기타를 UTF-8로 정규화한 뒤 `JSON.parse`한다. 실패하면 `error{bad_payload}`로 응답하고 끝낸다(type 판별보다 먼저).
2. **핸드셰이크 게이트** — `handleHandshakeFrame(ctx, parsed)`가 반환한 `HandshakeResult`를 message 핸들러가 해석한다. 전체를 try/catch로 감싸, 어떤 throw든 `error{internal}`로 격리하고 소켓을 살려 둔다. fastify errorHandler가 message 핸들러의 예외를 잡지 못하므로 방어 범위를 넓힌 것이다.

`handleHandshakeFrame`은 부수효과 없는 순수 함수이며, 상태 전이표는 다음과 같다. malformed JSON은 이 함수에 오기 전에 걸러진다.

| 상태 | 입력 | 결과 action | 부수효과 |
|------|------|-------------|----------|
| pre-ready | `system:ready` + 버전 정확 일치 | `accept` | `ctx.ready = true` |
| pre-ready | `system:ready` + 버전 불일치(누락·문자열·소수 포함) | `reload` | `system:reload` push 후 다음 tick에 `socket.close()` |
| pre-ready | `system:ready` 아님 | `error` | `error{handshake_required}` push |
| ready | `system:ready`(중복) | `error` | `error{handshake_required}` push |
| ready | 그 외 | `pass` | 라우터로 디스패치 |

버전 대조는 **서버 값이 기준인 정확 비교**다(`readField(parsed, 'protocolVersion') === ctx.protocolVersion`, 강제 변환 없음). 핸드셰이크는 type과 버전만 게이트하고 `clientCommandSchema` strict 파싱은 하지 않는다. 그래서 여분 필드가 있어도 `ready`로 전이한다. 하지만 ready 이후의 모든 command는 라우터가 strict 검증하므로 우회 경로는 없다. `reload`는 프레임을 먼저 보내고 `setImmediate`로 close한다. 같은 tick에 close하면 프레임 플러시보다 close가 먼저 일어나 클라이언트가 reload를 받지 못하는 injectWS 특이 동작이 있어서다.

3. **`pass` 위임 분기** — 핸드셰이크를 통과한 프레임을 어디로 넘길지는 세션 상태에 따라 갈린다. `ctx.state === command`이면 라우터(`dispatch`)로, 그 이전 단계(`characterSelect`·`create`)이면 FSM `handleInput`으로 보낸다. 이미 파싱된 객체를 다시 파싱하지 않고 넘긴다.

**바인딩 신원 가드 (dispatch 직전)** — `ctx.state === command`만 확인해서는 부족하다.

- 서버가 주도하는 종료(같은 캐릭터 재로그인 evict, grace 만료, shutdown 정리)의 teardown은 transport만 정리한다(`cleanupConnection` + `socket.close`). 옛 `ctx`의 `state`·`boundCharacterId`는 되돌리지 않는다. `ctx.closed`도 소켓 `'close'` 이벤트(별개 리스너, 다음 tick)가 와야 `true`가 된다. 계정 제한(`restricted`)만 닫기 전에 먼저 세운다.
- 그 사이에 이미 버퍼된 프레임의 `'message'`가 발생할 수 있다. 그러면 밀려난 옛 소켓이 `command` 상태와 바인딩 키를 그대로 가진 채 dispatch에 도달한다.
- 라이브 레지스트리는 `characterId`를 키로 쓰므로, 그 명령은 **새 세션의** 엔트리를 변경한다(이동, gold 소비). 세션 신뢰 경계를 침범하는 것이다.

따라서 이 `ctx`가 여전히 해당 캐릭터의 **현재 live 바인딩**일 때만 명령을 실행한다.

```ts
const binding = registry.get(actor.characterId)
const isCurrentBinding =
  binding !== undefined && binding.connection === ctx && binding.link === 'live'
if (!isCurrentBinding || ctx.closed) break   // 조용히 무시, idle 재-arm 없음
```

응답은 보내지 않는다. 이 소켓은 이미 종결 중이라 `safeSend`가 OPEN 가드 때문에 no-op이 될 가능성이 크고, 밀려난 연결에 응답할 계약도 없다. **idle 재-arm도 하지 않는다.** 무효 명령이 새 세션의 무입력 창을 늘리지 못하게 하기 위해서다(rejected-nonrearm, rate-limit drop과 같은 원리). `binding.link === 'live'` 조건은 defense-in-depth다. `markLinkDead`는 `'close'` 핸들러에서만 실행되고, 그 핸들러가 `ctx.closed = true`를 먼저 세운다. 그래서 link-dead인 경우는 이미 `|| ctx.closed`가 막는다. 세션 바인딩 계약은 [`session-lifecycle.md`](session-lifecycle.md)를 기준으로 한다.

4. **idle 재-arm 정책** — `dispatch` 결과가 `handled`인 경우, 곧 **유효한 명령을 성공적으로 처리한 경우에만** 무입력 타이머를 재-arm한다. 거부(`unknown_type`·`bad_payload`·`forbidden`·`internal`)로는 재-arm하지 않으므로, flood로 타이머를 끝없이 늘릴 수 없다.

### 라우터·핸들러 레지스트리 (`router.ts`)

`dispatch(registry, parsed, actor, permission)`는 핸드셰이크를 통과(`pass`)한 프레임을 O(1)로 디스패치하는 순수 함수다. E3-4가 `actor: ActorContext`(3번째)와 `permission: PermissionPort`(4번째) 파라미터를 추가했다([`freechat-permission-seam.md`](freechat-permission-seam.md)). 서로 다른 error code를 보장하려면 아래 레이어 순서를 반드시 지켜야 한다.

1. `readStringField(parsed, 'type')`이 없으면 `error{unknown_type}`(상관 키 없음).
2. `registry.get(type)`이 실패하면 `error{unknown_type}`. 등록되지 않았거나 알 수 없는 type을 막는 **allowlist 가드**다. 받은 `type`이 64자(`CORRELATION_ID_MAX`) 이하면 오류 문구에 그 이름을 싣고, 넘으면 이름을 뺀 `등록되지 않은 명령 type이다`만 보낸다. 레지스트리가 plain object가 아니라 실제 `Map`이라 `get('__proto__')`가 prototype 속성에 닿지 않고 undefined를 반환한다. 그래서 prototype-pollution 우회가 원천적으로 막힌다.
3. `clientCommandSchema.safeParse`가 실패하면 `error{bad_payload}`. 등록된 type이지만 payload가 잘못된 경우다. discriminator가 등록된 type인지 확인한 뒤 파싱하므로 정확히 그 variant를 검증한다(shared 계약이 단일 출처).
4. `permission.check(command, actor)`가 false이면 `error{forbidden}`(E3-4). 검증을 통과한 명령(`parseResult.data`)만 권한 판정에 넘긴다. 순서는 payload 검증 다음, 핸들러 이전이다. E3 permissive 어댑터는 항상 allow하므로 지금 이 레이어는 inert다(회귀 없음). 관리 명령의 권한은 처리기가 본다([`admin-commands.md`](admin-commands.md)).
5. `permission.check`나 `handler(command, actor)`가 throw하면 `error{internal}`. 권한 판정과 핸들러의 예외를 같은 try/catch 격리 경계에서 잡아 소켓을 살려 둔다. `check`가 false를 반환하면 `forbidden`, throw하면 `internal`로 구분한다. throw하는 실제 어댑터(E5)의 예외가 dispatch 밖으로 빠져나가 correlationId를 잃지 않게 하려는 격리다.

상관 키 `id`는 type 판별 직후, payload 검증 전에 `readEchoableId`로 꺼낸다(빈 문자열도 유효하므로 `typeof`로 판별). 그래서 `bad_payload`·`forbidden`·`internal` 응답에도 상관 키를 실어, 클라이언트가 어느 요청이 실패했는지 짝지을 수 있다. `unknown_type`은 type 판별 이전 단계라 상관 키를 싣지 않는다. `makeErrorEvent()`는 `correlationId`가 있을 때만 키를 넣는다(undefined 키 금지).

**상관 키의 상한** (#338) — `id`는 64자까지 받는다. 넘으면 스키마가 거부하고, 라우터도 검증 전에 꺼낸 값을 없는 것으로 보므로 응답은 `correlationId` 없는 `error{bad_payload}` 하나다. 핸들러는 부르지 않는다. 캐릭터를 고르는 상태의 명령은 라우터 대신 세션 FSM이 검증한다. `session:selectCharacter`는 `correlationId` 없는 `error{session_state}`로, `session:createCharacter`와 `session:deleteCharacter`는 `correlationId` 없는 `error{bad_payload}`로 거부된다. 64자를 넘는 `id`를 보낸 쪽은 실패를 요청과 짝지을 수 없다.

`createCommandRegistry(channelPort, deps?)`는 무인증 `debug:echo`와 자유채팅 `chat:message`(→ `createChatHandler(channelPort, resolveSpeakerName)` 클로저)를 무조건 연결한다. 화자 이름 출처는 `deps.chat.resolveSpeakerName`이고, `chat` 미주입이면 항상 미해석 리졸버를 써서 chat 명령은 handled로 끝나되 발화는 전달되지 않는다. `plugin.ts`는 묶음 파생 바인딩 하나(`wiring.liveWorldBinding`)인 라이브 월드의 `resolveCharacterName`을 주입한다(`ws/commandRegistryDeps.ts` `buildGameCommandDeps`). 라이브 월드가 없으면 `chat`을 싣지 않는다. E3-4부터 `channelPort`는 필수 파라미터다. 레지스트리 팩토리가 어댑터를 소유하지 않고, `registerWebsocket`이 default를 주입한다. 또 모듈 싱글턴이던 레지스트리를 `registerWebsocket` 스코프로 옮겼다. 레지스트리는 의도적으로 `clientCommandSchema`보다 좁은 런타임 디스패치 집합이다. `system:ready`는 스키마에 있지만 핸드셰이크가 `pass` 전에 소비하므로 등록하지 않는다. 새 핸들러를 넣으면 반드시 `clientCommandSchema`에도 variant를 추가해야 한다. 스키마에 없는 type의 핸들러는 `safeParse`가 매칭하지 못해 언제나 `bad_payload`로 떨어진다.

**조건부 등록 deps 번들 (`GameCommandDeps`)** — 라이브 상태 seam이 필요한 게임 명령은 deps가 주입될 때만 등록된다. 명령 하나당 필드 하나를 갖는 번들 객체로 받는다.

```ts
export interface GameCommandDeps {
  readonly chat?: ChatCommandDeps // 등록 여부가 아니라 chat 화자 이름 출처(+ 선택 resolveActorFlags, 방 채팅 침묵 판정)만 공급
  readonly social?: SocialChatDeps // chat:global·chat:tell·chat:reply·chat:ignore
  readonly move?: MoveHandlerDeps
  readonly train?: TrainHandlerDeps
  readonly titleDescription?: TitleDescriptionHandlerDeps // character:showTitle·setTitle·clearTitle·setDescription
  readonly study?: StudyHandlerDeps
  readonly teach?: TeachHandlerDeps
  readonly attack?: AttackHandlerDeps
  readonly cast?: CastHandlerDeps
  readonly get?: GetHandlerDeps
  readonly item?: ItemCommandDeps
  readonly itemUse?: ItemUseDeps // item:use는 item과 함께 있을 때 등록
  readonly inventory?: InventoryHandlerDeps
  readonly flee?: FleeHandlerDeps
  readonly hide?: HideHandlerDeps
  readonly door?: DoorHandlerDeps
  readonly shop?: ShopHandlerDeps
  readonly bank?: BankHandlerDeps // 은행 입력이 있을 때만 실림
  readonly merchant?: MerchantHandlerDeps
  readonly info?: InfoHandlerDeps
  readonly upDmg?: UpDmgHandlerDeps
  readonly options?: OptionsHandlerDeps
  readonly recall?: RecallHandlerDeps
  readonly prepare?: PrepareHandlerDeps
  readonly push?: PushHandlerDeps
  readonly quit?: QuitHandlerDeps // session:quit
  readonly save?: SaveHandlerDeps // character:save
}
createCommandRegistry(channelPort: ChannelPort, deps?: GameCommandDeps): HandlerRegistry
```

필드와 명령의 대응은 `router.ts` `createCommandRegistry`의 `if` 블록이 유일한 출처다.

**핸들러 반환 계약 (#121에서 다중 이벤트로 확장)** — 한 명령이 여러 이벤트를 보내야 하는 경우가 생겨 계약을 넓혔다. `combat:attack`은 `combat:attacked`와 `character:stats`를 보내고, 사망 시에는 `world:room`까지 3종을 보낸다(처치 임무를 받았으면 `world:room` 앞에 `quest:*`가 더해진다).

```ts
type CommandHandler = (command, actor) => ServerEvent | readonly ServerEvent[] | undefined
type DispatchResult = { outcome: 'handled'; events: readonly ServerEvent[] }
                    | { outcome: 'rejected'; events: readonly [ServerEvent] }
```

성공과 거부 두 경로 모두 `events` 배열로 통일한다. 모양이 다르면 소비하는 곳에서 분기해야 하기 때문이다. `rejected`는 **길이-1 튜플**로 좁혀, "거부에는 error가 정확히 하나"라는 규칙을 타입으로 강제한다. 세 반환 형태(`undefined`·단일·배열)를 배열로 바꾸는 `normalizeHandlerEvents`를 export해, 테스트 하네스가 같은 정규화를 다시 구현하지 않게 한다. 소비하는 곳은 `ws/gameFrame.ts` 한 곳뿐이라 변경 범위가 거기서 끝난다(`result.events`를 순회해 `safeSend`).

명령이 늘 때마다 팩토리에 optional **위치 파라미터**를 덧붙이면, 호출부가 인자 순서에 묶인다. 중간 명령만 빼려면 `undefined`로 자리를 채워야 한다. 필드 번들은 이 결합을 끊는다.

- 호출부는 연결할 명령의 필드만 채운다. 필드가 없으면 그 명령은 등록되지 않고, dispatch가 `unknown_type`을 반환한다. 방 배치나 영속 seam이 아직 없는 컨텍스트에서는 이것이 기본 동작이다.
- 모든 필드가 optional이라 번들 자체도 optional이다. deps 없이 부르는 호출부(라우터 순수 단위 테스트 등)는 1-인자 형태 그대로 쓴다.
- 필드와 명령의 대응은 위 단일 출처를 따른다. `deps.chat`은 등록 여부가 아니라 화자 이름 출처다(`chat:message` 핸들러는 항상 등록된다). `ChatCommandDeps.resolveActorFlags`는 optional이고 방 채팅의 침묵(PSILNC) 판정에 쓰며, 미주입이면 `noActorFlags`(플래그 없음)라 침묵 판정을 건너뛴다. `deps.social`(`SocialChatDeps`: 시전 deps의 부분집합 + `resolveConnection` + 접속 단위 `chatSessions`)이 있을 때만 `chat:global`·`chat:tell`·`chat:reply`·`chat:ignore`가 등록된다. `buildGameCommandDeps`가 4번째 optional 인자 `resolveConnection`(기본 `noConnection`)으로 조립하고, 실 서버는 세션 레지스트리의 live 바인딩 연결을 찾는 `createResolveLiveConnection`을 넘긴다(link-dead는 연결 없음). 후속 규칙 명령도 같은 형태로 필드를 더한다.

`echoHandler(command, _actor)`는 `debug:echo{text, id?}`를 `debug:echo:result{text, correlationId?}`로 되돌려 준다. `actor`를 받지만 쓰지 않는, 권한 검사 없는 진단 핸들러다. 라우터가 이미 검증한 `ClientCommand`만 받으므로 payload를 다시 검증하지 않는다. `id`가 있을 때만(`!== undefined`, 빈 문자열도 유효) `correlationId` 키를 싣는다.

### 하트비트 (`heartbeat.ts`)

서버 주도 canonical 패턴(`ws` `isAlive`/`ping`/`terminate`)의 **단일 인터벌(isAlive) 모델**이다. `createHeartbeat(socket, opts)`는 상태(미스 카운트, `awaitingPong`, 타이머 핸들)를 클로저 안에 감추고 `{ start, stop, notePong }`을 반환한다.

- `start()` — 먼저 `stop()`으로 이전 타이머를 해제하고, `missedPongs=0`·`awaitingPong=false`로 초기화한 뒤 `pingIntervalMs`마다 `tick`을 실행하는 인터벌을 건다. 반환 타입은 `void`라 타이머 핸들이 매니저 밖으로 나가지 않는다. 다시 불러도 타이머는 하나만 돈다(`Deadline.rearm()`과 같은 규칙).
- `tick()` — `awaitingPong`이면(직전 ping의 pong을 받지 못함) `missedPongs += 1`하고, `maxMissed`에 도달하면 `socket.terminate()`와 `stop()`을 실행한다. 그다음 `awaitingPong=true`로 세우고 `socket.ping()`한다.
- `notePong()` — `missedPongs=0`·`awaitingPong=false`로 리셋한다(연결이 살아 있다는 신호).
- `stop()` — 타이머를 clear한다(멱등).

타이머는 `clock?: SchedulerClock` 단일 seam으로 주입할 수 있다(`util/clock.ts` 공유 계약, saveScheduler·WorldClock과 같은 관용구). 그래서 fake clock으로 결정적인 단위 테스트를 할 수 있고, 주입하지 않으면 `defaultClock`(전역 타이머)을 쓴다. 첫 인터벌은 미스를 세지 않고 ping만 보내므로, 종료까지 걸리는 시간은 ≈ `pingIntervalMs × (maxMissed + 1)`이다(기본값 25s·3 → ≈ 100s).

### Env config (`packages/server/src/config/env.ts`)

`EnvSchema`에 하트비트 튜닝 필드 3개를 추가한다(모두 `z.coerce.number().int().min(1)`).

- `WS_HEARTBEAT_PING_INTERVAL_MS`(기본 25000) — ping 간격이자 실질적인 pong별 마감 시간.
- `WS_HEARTBEAT_MAX_MISSED`(기본 3) — 연속으로 몇 번 놓치면 종료할지 정하는 임계값.
- `WS_HEARTBEAT_PONG_TIMEOUT_MS`(기본 10000) — **예약 seam**. 현재 단일 인터벌 모델은 이 값을 쓰지 않는다. 실질 마감은 이 값이 아니라 `PING_INTERVAL`이다. 나중에 이중 타이머 모델을 도입하면 쓴다. 운영자가 오해하지 않도록 지금은 효과가 없다는 점을 스키마 주석에 밝혀 둔다.

`gameSocket.ts`는 연결마다 `getConfig()`를 읽어 `createHeartbeat`에 `pingIntervalMs`·`maxMissed`를 넘긴다.

E3 하드닝(#54)은 자원 한도 필드 3개(`WS_MAX_CONNECTIONS`·`WS_MAX_CONNECTIONS_PER_ACCOUNT`·`WS_MAX_BUFFERED_BYTES`)를 같은 `EnvSchema`에 더했다. 연결 정원과 아웃바운드 backpressure 튜닝값이며, 기준은 [`ws-resource-guard.md`](ws-resource-guard.md)다. E3 하드닝 후속(#64)은 인바운드 유량 상한 필드 5개를 더했다.

- `WS_MSG_RATE_CAPACITY`
- `WS_MSG_RATE_REFILL_PER_SEC`
- `WS_MSG_RATE_ACCOUNT_CAPACITY`
- `WS_MSG_RATE_ACCOUNT_REFILL_PER_SEC`
- `WS_MSG_RATE_MAX_VIOLATIONS`

연결·계정 토큰 버킷 튜닝값이며, 기준은 [`ws-rate-limit.md`](ws-rate-limit.md)다.

### 테스트 전략 (`packages/server/src/ws/`)

이 스택에는 **실서버(포트 0)+실 `ws` 클라이언트+Vitest** 조합이 가장 알맞다(리서치 `ws-e2e-cli-tools-20260706.md`에서 확정). `wsTestClient.testutil.ts`는 injectWS 클라이언트(단위)와 실 `ws` 클라이언트(E2E)를 함께 관찰하는 헬퍼를 제공한다.

- `waitForMessage(ws)`/`waitForClose(ws)`/`waitForOpen(ws)` — 최소 emitter 계약(`{ once(event, cb) }`)에만 의존하므로 injectWS와 실 `ws` 클라이언트가 똑같이 충족한다. `waitForMessage`는 `serverEventSchema.parse`로 검증·파싱하고, 계약 밖 이벤트는 깔끔하게 reject한다. `send` 전에 리스너를 먼저 걸어 `system:hello` 드롭 레이스를 없앤다.
- `waitFor(predicate)` — 서버측 상태 전이(연결 레지스트리 크기 등)를 경합 없이 폴링한다.
- `startTestServer(app)` — 포트 0과 `127.0.0.1`로 리슨시키고 `ws://` URL을 반환한다. IPv4 loopback을 명시하는 이유는 `localhost`가 ::1로 resolve되어 생기는 간헐적인 ECONNREFUSED를 피하기 위해서다.
- `newClient(url, opts)` — open을 기다리지 않고 동기적으로 반환해, 리스너를 먼저 걸 수 있게 한다. `autoPong: false`로 프로토콜 레벨의 자동 pong을 끄면, 하트비트 miss로 인한 terminate를 실제 소켓으로 일으킬 수 있다.

각 패키지에 vitest 커버리지 80%+ 게이트를 둔다(연결 엔트리 제외, 앱 팩토리는 injectWS 스모크).

## 제약사항

- **인증·세션은 T2에서 구현됨** — E3-1 handshake 자체는 transport-only다. 세션 쿠키 검증, Origin 체크, `SessionAuthPort`, `preValidation` 훅, 세션 FSM(`characterSelect→command`)은 T2([`auth-session.md`](auth-session.md))가 이 계층에 더했다. 평문→해시 비밀번호 교체는 Firebase Auth에 위임해(발급은 E5) 해소했다. checkdouble 동시접속 방어는 T3 세션 레지스트리 경계다.
- **재연결은 T3** — 세션 레지스트리와 상태 복원(onReconnect)은 이 토픽에 없다.
- **실 게임 명령 핸들러는 후속 토픽** — 이 계층은 5 인자 패턴 스키마와 무인증 `debug:echo` 하나만 연결한다. 실제 124 게임 명령(이동, 전투, 마법, 아이템, 소셜, DM) 핸들러와 명령→구조화 이벤트 매핑은 후속 명령 구현 토픽에서 한다. 어떤 실 게임 command가 "직접 응답 있음(질의형)"이라 correlationId를 돌려줘야 하는지도 그때 정한다.
- **다단 대화 payload 없음** — `payloads.ts`는 4패턴(무인자/대상+서수/대상+보조대상/자유텍스트)만 정의한다. 여러 값을 묻는 일은 화면이 모아 한 명령으로 보낸다(캐릭터 만들기).
- **`debug:echo`는 무권한 노출** — 진단과 파이프라인 검증 전용이다. 프로덕션 빌드에서 제거할지, 플래그로 게이트할지는 후속 하드닝에서 다시 검토한다.
- **`WS_HEARTBEAT_PONG_TIMEOUT_MS`는 미소비 예약 seam** — 현재 단일 인터벌 모델에서 pong별 실질 마감은 `PING_INTERVAL`이다. 이 필드를 낮춰도 종료 타이밍은 바뀌지 않는다.
- **TLS는 TLS-ready pass-through만** — `buildApp`이 `https` 서버 옵션을 Fastify로 그대로 넘겨 `wss`를 지원한다. dev는 평문 loopback `ws`를 쓴다. 프로덕션 TLS 종단 지점(Fastify https vs 리버스 프록시)과 하트비트 인터벌 확정값(프록시 idle timeout 75% 규칙)은 배포/인프라 토픽에서 다시 조정한다.
- **`protocolVersion` bump 정책 미확정** — 형식은 단조 증가 정수로 확정했다. 변경 이력은 [`protocol-history.md`](protocol-history.md)에 있다.

  *언제* 올리는가(호환 불가 변경의 기준과 문서화)는 프로토콜이 커질 때 따로 정한다. 지금까지의 실제 관행은 "클라이언트와 서버 가운데 한쪽만 새 버전일 때 어느 쪽이든 상대의 프레임을 거부하게 되면 올린다"이다. [이력](protocol-history.md)에서 확인한 갈래는 다음과 같고, 괄호 안은 그 예가 되는 이력 항목이다.
  - 필드 추가: 스키마가 `strictObject`라 선택 필드도 구버전이 모르는 키로 거부한다(9 → 10, 28 → 29). 필수 필드는 신버전도 그 필드가 없는 프레임을 거부한다(17 → 18).
  - 변형(variant) 신설: 새 `type`(6 → 7)이나, 기존 메시지 안의 새 `action`·`outcome`(38 → 39, 22 → 23)
  - 열거 값 추가(29 → 30)와 삭제(48 → 49의 `chat:said.channel`)
  - 값의 범위를 `null`까지 넓힘(24 → 25)
  - 필수 필드를 선택으로 바꿈(15 → 16의 `target`)
  - 필드를 다른 필드로 바꿈(25 → 26의 `item:observed`)
  - 문자열 검사의 변경: 금지 문자 집합(36 → 37, 81 → 82)이나 길이 상한(35 → 36). 검사를 풀어 넓힌 쪽도 구버전이 거부한다(67 → 68의 `alias:table`).
  - 명령 삭제(48 → 49의 `chat:emote`)
- **한글 자유 텍스트 파서 없음** — E3-4가 자유채팅 입력을 `ChannelPort`로 넘기는 seam을 더했다([`freechat-permission-seam.md`](freechat-permission-seam.md)). 라이브 월드 foundation이 실제 방 채널 어댑터를 연결해, 같은 방 안 전파는 동작한다([`live-world-foundation.md`](live-world-foundation.md)). 나머지는 다른 토픽이 맡는다.
  - 전서버 방송(잡담·환호)과 외침 1홉 인접 전파는 #37이 붙였다([`protocol-commands.md`](protocol-commands.md)의 `chat:global`, [`protocol-events.md`](protocol-events.md)의 `chat:yellEchoed`). 구독 필터는 수신 거부 필드로 대신한다.
  - 동사-후치 자유 텍스트 파서: 자유 모드 UI 토픽(구조화 명령은 클라가 이미 분리해 보냄)
  - 클라이언트 UI: 프론트엔드 토픽

## Decisions

| Decision | Rationale |
|---|---|
| 채팅 본문 정규화 vs 거부: 서버 인바운드에서 정규화한다(제어문자 구간 공백 치환·서식 문자 제거) (#237) | 원본은 한 줄 입력이라 줄바꿈이 발화를 가르지 않았다. 거부는 붙여넣기 같은 정상 입력을 통째로 버린다 |
| 정규화 위치: 서버 핸들러(신뢰 경계)에서 하고 아웃바운드 `chat:said.text` refine으로 고정한다 (#237) | 클라이언트만 막으면 다른 클라이언트·수정된 클라이언트가 그대로 보낸다. 아웃바운드 refine은 서버 보장을 계약으로 고정한다 |
| 표시 분리: 웹 로그가 화자 이름을 별도 요소로 렌더한다 (#237) | 정규화만으로는 본문 앞 `[말] 나래:` 흉내를 막지 못한다. 시각 구분이 남은 사칭 수단을 줄인다 |
| 이름 상한 값: 40자(생성 경로 현행값) (#237) | 원본 12바이트로 줄이면 기존 캐릭터를 깨뜨릴 수 있다. 와이어 상한은 이미 강제되는 값과 같아야 strict 파싱이 정상 프레임을 버리지 않는다 |
| 상한 적용 범위: 캐릭터 이름(생성·영속·`chat:said.speakerName`)만 (#237) | 몬스터·아이템 이름 필드는 데이터 출처가 달라(80바이트 원본 필드) 이번 위협과 무관하다 |
| 프로토콜: 35 → 36 (#237, #202가 먼저 35를 씀) | `chat:said`의 아웃바운드 계약이 좁아진다 |
| 양방향 서식 문자 지정: 낱개 나열 대신 `\p{Bidi_Control}`을 쓴다 (#296) | ALM(`U+061C`)처럼 빠지기 쉬운 문자까지 유니코드 속성 하나로 덮는다 |
| 보이지 않는 문자 범위: `\p{Cf}` 전체가 아니라 목록으로 지정한다 (#296) | `\p{Cf}`에는 아랍 숫자 기호(`U+0600`) 같은 표시용 서식 문자와 ZWNJ·ZWJ가 들어 있어 통째로 막으면 정상 입력이 깨진다 |
| ZWNJ·ZWJ: 본문에서는 남기고 빈 판정에서만 보이지 않는 문자로 센다. 이름에서는 금지한다 (#296) | 지우면 결합 이모지·문자 결합이 깨진다. 빈 줄 문제는 빈 판정이 막고, 사칭 위험은 이름 쪽 금지가 막는다 |
| 한글 채움 문자: `U+3164`·`U+FFA0`·`U+115F`·`U+1160`을 본문·이름 모두에서 금지한다 (#296) | 단독으로 보이지 않는다. 포트는 완성형 한글을 쓰므로 옛 한글 조합에 쓰이는 `U+115F`·`U+1160`을 막아도 정상 입력이 깨지지 않는다 |
| 이름 규칙 위치: `chatText.ts`에 `containsForbiddenNameChars` 하나를 두고 생성 검증·`speakerName` refine이 공유한다 (#296) | 금지 문자 단일 출처를 유지하고 교차 테스트로 두 경로의 일치를 강제한다. 안쪽 공백(#459)과 넷 이상 이어진 결합 문자(#304)만 생성 검증이 더 좁다 |
| 영속 스키마: 이름 금지 문자 refine을 걸지 않는다 (#296) | 저장 데이터를 점검하기 전에 읽기 거부를 늘리지 않는다. 새 이름은 생성 경로가 막고, 기존 이름은 운영 배포 전 점검이 확인한다 |
| 저장 데이터 점검: 시드 가드 테스트로 대신하고 운영 DB 조회는 하지 않는다 (#296) | 운영 배포(#208·#209) 전이라 지킬 실데이터가 없다. CI에 MongoDB 접근을 들이지 않는다 |
| 이름은 거부, 본문·`target`은 정규화 (#296) | 사용자가 고른 이름을 몰래 바꾸지 않는다. 본문·대상은 붙여넣기 같은 정상 입력을 통째로 버리지 않으려고 정규화한다 |
| 프로토콜: 36 → 37 (#296) | 필드 형태는 그대로지만 `chat:said`의 `text` 금지 집합이 넓어지고 `speakerName`·`target`에 refine이 생겨 아웃바운드 계약이 좁아진다 |
| 프로토콜: 37 → 38 (#202 봐, #296이 먼저 37을 씀) | `info:query`·`info:result` action `look`과 `info:observed` variant가 늘어난다 |
| 프로토콜: 38 → 39 (#202 누구·사용자검색, #296·봐가 먼저 37·38을 씀) | `info:query`·`info:result` 판별 유니온에 action `who`·`whois`가 늘어난다 |
| 프로토콜: 39 → 40 (#199 이동 등반 낙상, #296·봐·누구가 먼저 37~39를 씀) | `world:fell`·`world:fellObserved` variant가 늘어난다 |
| 프로토콜: 45 → 46 (#206 계정·환경 명령) | `session:quit`·`character:save` 명령, `session:farewell`·`character:saved`·`character:optionSet` 이벤트, 설정 키 확장과 `character:options.familyRecall` 필수 필드를 모르는 클라이언트를 핸드셰이크에서 막는다. 병행 토픽과 겹치면 나중에 병합하는 쪽이 develop + 1로 다시 번호를 매긴다 |
| 프로토콜: 46 → 47 (#37 채팅 채널과 이야기) | 채팅 명령·이벤트 variant와 `chat:said` 채널 열거, 설정 키, `character:options` 필수 필드를 모르는 클라이언트를 핸드셰이크에서 막는다. 병행 토픽과 겹치면 나중에 병합하는 쪽이 develop + 1로 다시 번호를 매긴다 |
| 프로토콜: 47 → 48 (#206 직업 자기 강화 기술) | `skill:selfBuff` 명령과 `skill:selfBuff*` 이벤트 variant를 모르는 클라이언트를 핸드셰이크에서 막는다. 병행 토픽 chat-channels-and-tell이 먼저 47을 써서 develop + 1로 다시 매겼다 |
| 프로토콜: 48 → 49 (#37 감정표현과 전 서버 공지) | `chat:emote` 삭제, `chat:action` 명령, `chat:acted`·`chat:notice` 이벤트 variant와 `chat:said` 채널 축소를 모르는 클라이언트를 핸드셰이크에서 막는다. 병행 토픽 class-self-buff-skills가 먼저 48을 써서 develop + 1로 다시 매겼다 |
| 끝의 게이트: 방 안 몬스터와 전투 중이고 `now < nextAttackAt + 20`이면 남은 초(올림)로 대기 문구를 낸다 (#206) | 원본 c5:1085-1091 그대로다. `nextAttackAt`이 원본 `LT(LT_ATTCK)`에 해당한다 |
| 끝의 종결: 핸들러는 `[session:farewell]`만 돌려주고 plugin이 송신 뒤 `resolveDisconnect(binding, 'quit')`로 grace 없이 끝낸다 (#206) | 종결의 단일 수렴점과 저장·점유 해제 어댑터를 그대로 쓰고 plugin 변경을 두 줄로 줄인다. 송신 뒤 종결이라 farewell이 close보다 먼저 간다 |
| 저장: 전투상태 hp·mp를 반영한 라이브 문서를 register·마킹하고 `saveNow`(동기 쓰기)를 쓰지 않는다 (#206) | 동기 쓰기는 수락 대기 엔트리를 막지 못하는 틈이 있다. 원본도 실패 때 같은 문구를 내므로 관찰 결과가 같다 |
| 설정 무인자·미지정 키는 서버가 목록만 돌려주고, 해제 무인자·미지정 키는 클라이언트가 원문으로 로컬 거부한다 (#206) | 원본 분기 그대로다. 해제의 두 문구는 상태를 보지 않는 고정 문구다 |
| 패거리귀환: optional `familyRecall`, 패거리원일 때만 켜고 해체 때 끄지 않는다. 귀환 목적지는 `3300 + (family?.id ?? 0)`, "이미 광장" 판정이 먼저다 (#206) | 원본 PFRTUN(58)·c1:782-815 순서다. 원본은 해체 때 PFAMIL만 끈다 |
| 수동공격: 설정·해제 모두 원문만 내고 상태를 남기지 않는다 (#206) | 원본에서 PNOAAT를 읽는 곳이 주석 처리돼 효과가 없다 |
| 나머지 설정 키와 설정 도움말 줄은 이식하지 않는다 (#206) | 소비자가 없거나 웹 UI가 대체했다. 효과 없는 원문은 사용자를 속인다 |
| 암호·목매달기: 와이어 없이 클라이언트가 계정·캐릭터 선택 화면 안내 문구로 로컬 거부한다 (#206) | 게임 비밀번호가 없고, 삭제는 캐릭터를 고르는 상태에서만 받는다 |
| 계정 와이어·표시는 `accountCommands.ts`·`accountEvents.ts`·`describeAccountEvent.ts`에 두고 원래 파일에는 union 등록만 남긴다 (#206) | `events.ts`·`commands.ts`·`describeEvent.ts`가 800줄 상한에 가깝다 |
| 이벤트 정의는 이벤트 이름의 영역별 파일에 두고 `events.ts`에는 합집합 등록과 재수출만 둔다. 예외로 `character:stats`는 `progressEvents.ts`에 둔다 (#396) | `events.ts`가 800줄 상한에 닿으면 이벤트를 더할 수 없다. 기존 영역별 파일과 같은 기준이라 찾기 쉽고, `character:stats`는 `progress:trained`와 능력치 튜플 `wireStatsSchema`를 함께 쓴다 |
| 초기 이벤트는 합집합에 스키마 이름을 한 줄씩 등록하고 묶음 튜플을 만들지 않는다 (#396) | 합집합 순서를 그대로 둘 수 있고 여유 줄이 충분하다 |
| 새 영역별 파일의 스키마는 배럴에 노출하지 않고, 소비처는 배럴이나 `events.ts`를 쓴다 (#396) | 공개 이름을 유지해 변경을 `protocol/` 폴더 안으로 묶는다 |
| `commands.ts`는 나누지 않는다. 명령을 더하는 토픽이 같은 방법으로 나눈다 (#396) | 먼저 막히는 곳은 이벤트 파일이다 |
| 줄임말·줄은 하위 토픽으로 나눈다 (#206) | 영속 필드·확장 엔진·연쇄 실행을 함께 정해야 하고 다른 동사와 공유하는 코드가 거의 없다. 하위 토픽 command-aliases가 v50에서 이식했다([`command-aliases.md`](command-aliases.md)) |
| 전역 채널 명령: 새 명령 `chat:global{channel}`로 받고 `chat:message.channel`에서 `broadcast`를 뺀다 (#37) | 전역 채널은 게이트·비용·응답(거부·stats)이 있어 fire-and-forget인 `ChannelPort`와 성격이 다르다. 옛 경로를 남기면 게이트 없는 우회로가 된다. `chat:said`는 그대로 써서 표시·가림 계약을 하나로 둔다 |
| 전역 fan-out 위치: `ChannelPort`를 거치지 않고 `ws/globalChatBroadcast.ts`가 `liveRegistry.list()` + `sendToCharacter`로 보낸다 (#37) | 방 어댑터는 방 점유자 집합이 단위다. 전역은 접속자 전원이 단위이고 수신 필터가 다르다. `sendToCharacter`가 미등록·정리된 소켓을 건너뛰므로 link-dead 처리가 따로 필요 없다 |
| 비용 곡선과 hp: `dc_table`·초인 가중·SUB_DM 면제를 그대로 이식하고, hp는 전투상태 기준값에서 빼고 `commitRefreshedCharacter`로 확정한다 (#37) | 콘텐츠다. 세션 중 hp 기준 상태가 전투상태라 문서만 고치면 다음 되쓰기가 덮는다. 차감 뒤 hp ≥ 1이라 사망 경로가 없다 |
| 일일한도: 판정하지 않고 `CHANNEL_METADATA`의 `dailyLimit: 10` 선언도 지운다 (#37) | 원본은 PBRSND 보유자에게만 걸고 PBRSND를 켜는 게임 경로가 없다. 기준 시각 `all_broad_time`은 전역 공지를 들일 때 다시 봤고 계속 판정하지 않는다([`social-chat.md`](social-chat.md), v49) |
| 비용 기준 시각: 세션 연결 단위 `lastGlobalAt`(잡담·환호 공유, 처음은 null → 비용 2) (#37) | 원본 `broad_time[fd]`는 fd 배열이고 두 함수가 공유한다. 재접속하면 새 fd라 초기화된다 |
| 외침 인접 전파: 출구의 목적 방을 중복 없이 모으고 현재 방을 뺀다. 닫힌 문도 포함하고 본문은 동사를 뗀 텍스트다 (#37) | 1홉 익명 전파는 콘텐츠다. 중복 송신·되돌이 출구·동사 섞임은 원본 구현 결함이다. 문 상태를 보지 않는 것은 원본 규칙이다 |
| 표현: `chat:message{channel: 'pose'}`로 방 채널을 타고 가림·은신 해제는 말과 같다 (#37) | 원본 `emote`는 방 방송 하나다. 기존 방 채널 seam을 쓰면 투명 가림이 그대로 적용된다. 감정표현은 `chat:action`(v49)이라 섞지 않는다 |
| 표시와 가림: `chat:said`는 `화자: 본문` 행으로 그리고 채널은 분류 이름(말·외침·표현·잡담·환호)으로 보인다. 전역 채널은 가리지 않고, `chat:told`는 발신자가 대상에게 투명이면 이름을 null로 보내 "누군가"로 그린다 (#37) | 화자를 본문과 다른 요소로 그리는 규칙(#237)을 지킨다. 원본 잡담은 `%s`라 가림이 없고(c4:550), 이야기 수신 문구는 `%M`이라 가림이 있다(c4:466) |
| 접속 단위 상태: 거부 목록·대답 상대·마지막 전역 발화 시각을 `WeakMap<ConnectionContext, …>`에 두고 `resolveConnection(characterId)`로 찾는다 (#37) | 원본 세 값은 접속 구조체·fd 배열에 있어 접속이 끝나면 사라진다. 연결 객체에 묶으면 종료 훅 없이 수명이 맞고, 저장 대상이 되지 않는다 |
| 운영자 도청: 이식하지 않는다 (#37) | 수신자 조건(PEAVES)을 켜는 설정이 운영자용으로 빠졌다. 포트의 관리 명령([`admin-commands.md`](admin-commands.md))에도 도청은 없다 |
| 수신 거부 저장: 캐릭터 문서 optional `noTells`·`noBroadcast`·`noCheer`, 키 없음 = 꺼짐 (#37) | 원본 비트는 플레이어 파일에 저장된다. 비트 의미(켜면 안 들음)를 이름에 그대로 둔다 |
| 설정·해제 의미: 설정은 토글, 해제는 끄기. 해제 키는 이야기·잡담 듣기거부 둘뿐이고 환호 해제는 미지정 키다 (#37) | 원본 c5:926-935·993-996·1045-1048·1062 그대로다 |
| 채팅 와이어·표시는 `chatCommands.ts`·`chatEvents.ts`·`describeChatEvent.ts`에 두고 원래 파일에는 union 등록·재노출·위임만 남긴다 (#37) | 상한 근접 파일에 새 스키마를 넣지 않는다(#206 선례) |
| 이야기 대상 찾기: 완전 일치(ASCII 대소문자 무시) 우선, 없으면 라이브 등록 순서의 마지막 접두 일치. class < DM 발신자에게서 `dmInvisible` 대상을 뺀다 (#37) | 원본 c4:409-420의 fd 순서를 등록 순서로 옮긴다. 대상·주문명 규칙과 다른 세 번째 규칙이라 따로 둔다 |
| 이야기·대답의 송신 실패: 예외를 격리하고 발신자에게 알리지 않는다 (#332) | 전역 채널·그룹말과 같다. 연결이 막 끊긴 상대는 전부터 송신만 사라졌다 |
| 송신이 예외로 끝나면 대상의 `replyTo`를 바꾸지 않는다: 보낸 다음에 바꾼다 (#332) | 예외로 받지 못한 이야기에 대답하게 되지 않는다. 닫히는 소켓처럼 예외 없이 버려지는 송신은 구분하지 않는다 |
| 거부 목록 문구: 이야기·대답 모두 "%s님은 이야기 거부중입니다."를 쓴다 (#37) | 원본 이야기만 영문 "%s is ignoring you."이고 같은 규칙의 대답은 한글이다. 같은 판정은 같은 문구로 낸다 |
| 에코 문구: 발신자 확인은 `당신은 X에게 "…"라고 이야기합니다.`로 고정한다 (#37) | 새 캐릭터는 PLECHO를 켠 채 만들어지고 포트는 반향 설정을 이식하지 않는다 |
| 빈 본문·침묵: 방 채팅도 `error{rule_rejected}` 원문으로 돌려준다 (#37) | 원본은 모든 갈래에 문구가 있고, 침묵은 상태 효과라 사용자가 이유를 알아야 한다 |
| 자유 텍스트 원문 전달: 채팅 동사는 토크나이저를 거치지 않고 동사 앞 원문을 넘긴다. 얘기·이야기는 첫 공백으로 대상과 본문을 나누고, 상한 초과는 자르지 않고 로컬 거부한다 (#37) | 원본은 본문을 `fullstr`에서 읽어 소문자화·절단을 받지 않는다. 절단은 의도와 다른 말을 남에게 전하므로 거부가 안전하고, 서버 스키마 상한과 같아 기준이 일치한다 |
| 이름 금지 집합 확장: Default_Ignorable 전체와 점자 빈칸(`U+2800`), 짝 없는 서로게이트를 더한다 (#304·#384) | 보이지 않는 문자는 겉보기가 같은 이름을 만들어 사칭에 쓰인다. `U+2800`은 Default_Ignorable도 공백도 아니지만 빈칸으로 그려진다. 짝 없는 서로게이트는 사이의 금지 문자를 지울 때 붙어 새 금지 문자가 된다 |
| Default_Ignorable 지정: 유니코드 속성 대신 17개 범위를 열거하고 드리프트 테스트로 속성과 대조한다 (#304) | 브라우저와 Node의 유니코드 버전이 다르면 속성 판정이 갈려 입력란을 통과한 이름을 서버가 거부할 수 있다. `\p{Bidi_Control}`은 고정 집합이라 그대로 둔다 |
| 비 ASCII 공백(`U+3000` 등): 이름 금지 집합에 넣지 않고 빈 판정에서 공백으로 센다 (#304) | `trim`·`\s`가 이미 공백으로 처리한다. `U+3000`은 원본 문자 집합(KS X 1001)에도 있고, 이미 있는 이름의 안쪽 공백은 와이어가 받는다. 새 캐릭터 이름의 안쪽 공백은 생성 검증이 막는다(#459) |
| 본문: 제거 대상·금지 집합은 그대로 두고 빈 판정만 Default_Ignorable 전체와 `U+2800`으로 넓힌다 (#304) | 변이 선택자·ZWJ·태그 문자는 정상 이모지에 쓰여 지우면 깨진다. 남은 위험은 보이는 글자가 없는 빈 줄이고 빈 판정이 막는다 |
| 저장된 캐릭터 이름: 마이그레이션이나 송출 때 재검증을 두지 않는다 (#304). 우편·메모의 보낸이, 게시판의 올린이, 패거리 목록의 두목 이름은 송출 때 정리한다 | 운영 배포 전이라 실데이터가 없다. 저장 이름을 거부할지 정규화할지는 운영 배포 절차와 함께 정한다. 그 전까지는 새 집합에 걸리는 이름이 저장돼 있으면 그 이름을 실은 프레임을 클라이언트가 버린다 |
| 월드 데이터 이름: `worldNames.forbidden.test.ts`가 제어문자를 포함한 이름 금지 문자 0건을 고정한다 (#304·#388) | 원본 이름의 백스페이스와 색 코드는 변환기가 푼다([`creature-spawn.md`](creature-spawn.md) §원본 글 정리). 제어문자가 든 이름이 데이터에 다시 들어오면 그 생물이 대상·살해자인 `chat:acted`·`chat:notice`가 본문 금지 문자 규칙에 걸려 받는 쪽에서 버려진다 |
| 제련 이름: 이름 금지 집합이 아니라 본문 금지 집합을 쓴다 (#304) | 아이템 이름은 사람을 가리는 판정에 쓰이지 않아 사칭 경로가 없다 |
| 프로토콜: 67 → 68 (#304·#378·#384) | 이름 refine과 `item:rename` 이름은 좁아지고 `alias:table` 이름은 넓어져, 구버전과 섞이면 프레임 거부가 생긴다 |
| 거의 보이지 않는 문자: 글자 모양이 없거나 거의 없는 문자만 이름 금지 집합에 더하고, 점자 빈칸처럼 본문에서는 빈 판정에만 쓴다 (#392) | 이 문자로도 겉보기가 같은 이름이나 빈 말을 만들 수 있다. 아랍 숫자 기호(`U+0600` 등)는 서식 문자로 분류되지만 화면에 보이므로 막지 않는다 |
| 프로토콜: 80 → 81 (#392) | 이름 refine과 `memo:delivered.sender`는 좁아지고 `alias:delete` 이름은 넓어져, 구버전과 섞이면 프레임 거부가 생긴다 |
| 프로토콜: 81 → 82 (#304) | 이름 refine이 `U+16FE4`만큼 좁아져 구버전과 섞이면 프레임 거부가 생긴다 |
| 이어진 결합 문자의 상한: 셋 (#304) | 베트남어와 태국어는 둘, 히브리어와 데바나가리는 셋이면 대부분의 글을 쓴다. 셋까지는 이웃 줄을 거의 넘지 않는다. 규칙과 한계는 [`protocol-events.md`](protocol-events.md) 이어진 결합 문자에 있다 |
| 넘친 결합 문자: 글은 지우고 새 캐릭터 이름은 거부한다 (#304) | 글은 금지 문자도 지우고 보낸다. 이름은 사람이 고른 것이라 몰래 바꾸지 않는다 |
| 결합 문자를 줄이는 자리: 정규화 함수(`normalizeChatText`·`stripForbiddenChatChars`·`cleanGivenNameText`) (#304) | 스키마에 두면 와이어가 바뀐다. 부르는 곳마다 두면 새 채널에서 빠진다 |
| 사람과 패거리를 가리키는 이름: `stripForbiddenNameChars`는 결합 문자를 줄이지 않는다 (#304) | 줄어든 옛 이름이 다른 사람의 이름과 같아지면 편지 답장과 사용자정보가 그 사람에게 간다. 옛 이름이 길게 보이는 것은 받아들인다 |
| 칭호의 결합 문자: 색 표지와 `}`를 건너뛰며 센다 (#304) | 화면이 이들을 지우고 그린다. 원문대로 세면 표지를 끼워 상한을 넘길 수 있다 |
| 화면에서 넘친 그림을 자르지 않는다 (#304) | 줄마다 자르면 보통의 글자도 위아래가 잘릴 수 있다 |
| 상관 키 상한: 64자 (#338) | 개체 id 상한과 같다. UUID(36자)와 ObjectId hex(24자)가 넉넉히 든다 |
| 상한을 넘는 상관 키: 잘라 싣지 않고 뺀다 (#338) | 잘린 키는 보낸 쪽의 어떤 요청과도 맞지 않는다 |
| 상관 키의 빈 문자열: 모든 명령이 받는다 (#338) | 라우터와 `makeErrorEvent`가 빈 문자열을 유효한 키로 다룬다. 칭호·묘사 명령 네 개만 `commandIdSchema`를 써서 거부하던 것을 공통 스키마로 맞췄다. 당시 계획에는 없던 변경이다 |
| 프로토콜: 상관 키 상한으로는 올리지 않는다 (#338) | 클라이언트가 `id`를 보내지 않아 옛 클라이언트와 새 서버가 섞여도 거부되는 프레임이 없고, 이벤트의 모양도 그대로다 |
| 문서 나누기: 영역(전투, 아이템, 채팅)이 아니라 방향(명령, 이벤트)으로 나눈다 (#325) | 코드의 두 유니온과 같은 모양이다. 영역별 규칙은 이미 `combat.md`, `social-chat.md` 같은 문서가 갖고 있어, 영역으로 나누면 같은 주제의 문서가 둘씩 생긴다 |
| 이 문서의 이름을 바꾸지 않고 목차 역할을 겸한다 (#325) | 다른 문서와 코드 주석 47개 파일의 링크를 지킨다 |
| 버전 이력은 까닭까지 적은 설명 하나로 둔다 (#325) | 까닭이 있어야 다음에 번호를 올릴지 판단할 수 있다 |
| Decisions 표는 나누지 않고 이 문서에 둔다 (#325) | 결정이 명령과 이벤트에 함께 걸려 있어 나누면 근거가 갈린다 |
| 줄 수 상한을 지키는 자동 검사는 두지 않는다 (#325) | `combat.md`가 이미 상한을 넘어 있어 넣으면 바로 실패한다. 사람이 본다 |
| 프레임 처리와 연결 수명을 두 파일로 나눈다: `gameFrame.ts`, `gameSocket.ts` (#329) | 합치면 주석까지 400줄에 닿아 같은 문제가 다시 생긴다. 프레임 처리는 소켓 이벤트를 몰라도 읽힌다 |
| 옮긴 함수를 `plugin.ts`에서 다시 내보내지 않는다 (#329) | 옛 경로를 남기면 코드가 어디에 있는지 헷갈린다 |
| 접속 처리의 순서는 그대로 두고 `withEntryWirings` 한 함수에 드러낸다 (#329, #356) | 원본의 접속 순서(메모 → 편지)와 이벤트 순서 계약이 걸려 있다 |
| 조립 함수 `registerWebsocket`은 더 나누지 않는다 (#329) | 남은 것은 한 번 도는 연결이다. 나누면 인자만 늘어난다 |
