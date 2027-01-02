# 인증·세션 계층 (E3-2)

> E3-1 전송 위에 "누가 접속했나"를 얹는다 — WS upgrade 전 `preValidation` 인증 게이트(Firebase 세션 쿠키 + Origin allowlist), 원작 `io->fn` 함수 포인터 상태머신을 대체하는 세션 FSM(`characterSelect → command`), 캐릭터를 한 번에 만들고 지우는 명령, `SessionAuthPort` DIP 확장 지점(seam, 인메모리 어댑터), 연결 진행 데드라인. 실 firebase-admin 어댑터·Mongo 영구화는 E5, 라이브 월드 인스턴스화는 E4, 세션 레지스트리·재연결은 E3-3 경계다.

## 개요

무한 포팅의 세션 계층이다. [`transport-protocol.md`](transport-protocol.md)(E3-1)가 확립한 transport-only WS(핸드셰이크·라우터·하트비트) 위에, ADR([`architecture.md`](architecture.md) D6 세션/인증)이 규정한 **Firebase Auth 위임 + 세션 쿠키 검증**을 구체화한다. 원작 무한의 이름+평문 비밀번호·identd는 **구현 방식**으로 분류해 폐기하고(게임 분석 A12), `io->fn` **함수 포인터 상태머신**은 상태 enum + 핸들러 맵으로 재설계하되, **접속 라이프사이클 의미**(캐릭터 선택·생성 뒤 입장하는 순서)는 **콘텐츠**로 재현한다. 원작이 만들 때 하나씩 묻던 대화는 재현하지 않고 한 명령으로 받는다.

계층 경계는 세 가지다.

1. **transport ↔ 인증** — WS upgrade **전** Fastify `preValidation` 훅이 Origin allowlist·세션 쿠키를 게이트한다. 미인증 소켓은 열리지 않는다(`verifyClient` 미사용, 인증은 수명주기 훅).
2. **인증 ↔ 세션 상태** — 핸드셰이크가 account를 확정하고, FSM이 그 account 위에서 상태를 진행하며, `SessionAuthPort`가 신원·캐릭터 요약을 공급한다.
3. **순수 결정 ↔ 부수효과** — FSM은 3층(순수 decider → 주입 emit StateHandler → 연결)으로 functional-core/imperative-shell을 확장한다. 소켓은 셸에만 있다.

인증 결정 자체(ADR D6 → Firebase Auth)는 이슈 #14·#32에서 확정됐으며 여기서 재논쟁하지 않는다.

## 구조 / 스키마

### 인증 게이트 (`packages/server/src/ws/gameAuthPreValidation.ts`, `cookies.ts`)

`gameAuthPreValidation(sessionAuth, quota)`가 `/game` 라우트 옵션의 `preValidation` 훅을 만든다. 이 훅보다 먼저 IP별 제한이 `429 too_many_requests`로 끝낼 수 있다(「IP별 요청 제한」). 아래 3의 계정별 `429 too_many_connections`와 다르다. 다층 guard 순서:

1. **Origin 게이트** — `req.headers.origin`을 `config.WS_ALLOWED_ORIGINS`와 대조한다. 없음·불일치 모두 `403 forbidden_origin`(fail-closed). 중복 Origin 헤더는 배열로 정규화돼 `includes(array)`가 항상 false를 반환하므로 fail-closed로 떨어진다.
2. **세션 쿠키 게이트** — `extractSessionCookie(req.headers.cookie, sessionAuth.cookieName)`로 세션 쿠키의 값을 추출해 `sessionAuth.validateSessionCookie`로 검증한다. 없음·무효·취소된 세션·정지된 계정 모두 `401 unauthenticated`. 이름은 실 로그인이 `__Host-session`, 개발용이 `__session`이다(「로그인과 로그아웃」).
3. **정원 게이트**(E3 하드닝 #54) — 확정된 accountId로 `quota.reserve`를 호출해 동시 연결 슬롯 1개를 점유한다. 전역 초과 `503 server_busy`, 계정별 초과 `429 too_many_connections`. 계정별 판정에 확정 accountId가 필요하므로 쿠키 게이트 뒤에 둔다. 기준은 [`ws-resource-guard.md`](ws-resource-guard.md)다.

세 거부 모두 `reply.code().send()` 후 return이라 라이프사이클이 단락돼 upgrade가 완료되지 않는다. 통과하면 확정된 `AccountIdentity`를 `req.account`에 대입한다 — `app.decorateRequest('account', null)`로 요청별 null 슬롯을 심고 훅에서 대입한다(객체 리터럴 데코레이트 금지: 요청 간 공유 참조 교차 오염). 소켓 핸들러가 `ctx.account = req.account`로 재사용한다.

`extractSessionCookie`는 `Cookie` 헤더를 파싱해 포트가 정한 이름의 쿠키만 읽되, `__proto__`/`constructor`/`prototype` 예약 키를 차단하고(`RESERVED_KEYS` + `Object.hasOwn`) 중복 키는 first-wins를 취한다(prototype-pollution 방어, `.harness/rules/security.md`와 일치).

거부 응답은 HTTP `{ error: 'forbidden_origin' | 'unauthenticated' }`이며 프로토콜 `error` 이벤트가 아니다(upgrade 전이라 소켓·프로토콜 계약 밖).

검사 중 오류가 나면(예: 계정 문서 쓰기 실패, Firebase에 닿지 못함) `500 internal_error`로 답한다. `buildApp`이 앱에 한 번 거는 오류 처리기(`packages/server/src/httpErrorHandler.ts`)가 맡으며, `/game`뿐 아니라 모든 HTTP 라우트에 적용된다.

- 상태 400~499를 단 `Error`는 Fastify 기본 응답을 그대로 보낸다.
- 그 밖의 오류와 `Error`가 아닌 값은 모두 상태 500과 고정 본문 `{ "error": "internal_error" }`로 답한다. 원래 오류의 문구·코드·스택은 응답에 없고 요청 로그에 error 수준으로만 남는다.
- 그 로그 한 줄에는 요청의 메서드와 주소도 `req`로 남는다. Fastify의 기본 직렬화를 쓰므로 들어온 요청의 기본 로그와 내용이 같다. 호스트와 접속한 쪽의 주소도 함께 적히고(`TRUST_PROXY`가 참이면 프록시에 붙은 쪽의 주소다), 쿠키와 `authorization` 헤더의 값은 적히지 않는다.
- 이 오류는 정원을 차지하기 전에 나므로 반납할 자리가 없고, 원인이 사라지면 다음 접속이 성공한다.

### IP별 요청 제한 (`packages/server/src/http/`)

이 절이 IP별 요청 제한의 기준이다. `buildApp`이 `httpRateLimit`을 받으면 앱 루트에 `onRequest` 훅(`rateLimitHook.ts`)을 걸어, 쿠키, Origin, 본문을 보기 전에 요청을 센다. 부팅은 늘 준다. 없는 경로와 게임 소켓의 업그레이드도 센다. `/health`는 상태 확인이 막히면 안 되므로 세지 않는다.

주소마다 토큰 버킷(`requestRateLimiter.ts`)을 하나 둔다. 한꺼번에 `HTTP_RATE_CAPACITY`개를 받고 1초에 `HTTP_RATE_REFILL_PER_SEC`개씩 다시 찬다. 막힌 요청은 토큰을 쓰지 않는다. 막으면 상태 429, 본문 `{ "error": "too_many_requests" }`, `Retry-After`(토큰 하나가 찰 때까지의 초, 1 이상), `Cache-Control: no-store`로 답한다. 막은 것이 업그레이드면 `Connection: close`로 알리고 소켓을 끊는다. `@fastify/websocket`은 자기 훅을 지난 업그레이드만 정리하므로, 끊지 않으면 상대가 닫을 때까지 소켓이 남는다.

세는 단위는 `request.ip`를 바꾼 열쇠다(`clientKey.ts`). `request.ip`는 `TRUST_PROXY`를 따른다(「Env config」).

| 주소 | 열쇠 |
|---|---|
| IPv4, IPv4를 담은 IPv6(`::ffff:a.b.c.d`) | 그 IPv4 |
| 그 밖의 IPv6 | 앞 64비트 |
| IP가 아닌 값이거나 없음 | 모두 같은 열쇠 하나 |

가득 찰 만큼 쉰 버킷은 지운다. 그래도 10,000개를 넘으면 가장 오래 쓰지 않은 것부터 지운다.

### 로그인과 로그아웃 (`packages/server/src/auth/sessionRoutes.ts`)

`registerSessionRoutes(app, deps)`가 HTTP 라우트 셋을 붙인다. 부르는 곳은 부팅(`index.ts`)이고 `buildApp`은 모른다. 응답과 요청의 스키마는 `shared`의 `protocol/authSession.ts`에 있다. 게임 소켓의 와이어가 아니므로 `PROTOCOL_VERSION`과 관계없다.

| 라우트 | 하는 일 | 응답 |
|---|---|---|
| `GET /auth/session` | 쿠키를 검증해 로그인 여부와 이 서버의 로그인 방법을 알린다 | 200 `{ authenticated, login }` |
| `POST /auth/session` `{ idToken }` | Firebase ID 토큰을 세션 쿠키로 바꾼다. 개발용 로그인으로 뜬 서버에는 없다(404) | 204와 `Set-Cookie` |
| `DELETE /auth/session` | 쿠키를 지운다. 쿠키가 없거나 무효여도 같다 | 204와 `Set-Cookie` |

- `login`은 `{ kind: 'google', apiKey, authDomain, projectId }`나 `{ kind: 'dev' }`다. 앞의 세 값은 브라우저에 공개되는 웹 설정이다.
- 세 라우트 모두 IP별 제한을 받는다(「IP별 요청 제한」).
- 모든 응답에 `Cache-Control: no-store`를 단다.
- `POST`와 `DELETE`는 본문을 읽기 전에 Origin을 본다. 판정 함수(`allowedOrigin.ts`)는 `/game`과 같다. 없거나 `WS_ALLOWED_ORIGINS`에 없으면 403 `forbidden_origin`이다.

`POST`는 위에서부터 처음 맞는 것으로 끝난다.

| 조건 | 응답 |
|---|---|
| IP별 한도를 넘었다 | 429 `too_many_requests` |
| Origin 불허 | 403 `forbidden_origin` |
| 본문이 스키마에 맞지 않거나 16KiB를 넘는다 | 400 또는 413(Fastify 기본 응답) |
| ID 토큰이 무효다. 사용자가 취소, 중지, 삭제된 때도 같다 | 401 `invalid_token` |
| 로그인한 지(`auth_time`) 5분이 넘었다 | 401 `recent_sign_in_required` |
| 로그인 제공자가 `google.com`이 아니다 | 401 `invalid_token` |
| 그 계정의 발급이 1분에 10번을 넘는다(`issueLimit.ts`) | 429 `too_many_requests` |
| 계정이 `banned`다 | 403 `account_banned` |
| 그 밖 | 204 |

쿠키의 이름과 속성은 `sessionCookie.ts`가 정한다.

| 로그인 | 쿠키 |
|---|---|
| 구글 | `__Host-session=<값>; Path=/; Max-Age=1209600; HttpOnly; Secure; SameSite=Strict` |
| 개발용(`/dev/login`) | `__session=<값>; Path=/; HttpOnly` |

- 브라우저는 `__Host-`로 시작하는 쿠키를 같은 호스트의 `Secure` 응답에서만 받는다. 하위 도메인이나 평문 HTTP에서 남의 세션을 심어 그 계정으로 들어가게 하는 공격을 막는다. 서버는 자기 로그인 방법의 이름만 읽는다.
- 지울 때는 같은 이름과 속성에 `Max-Age=0`을 준다. 이 브라우저의 쿠키만 지우고 다른 기기의 세션은 취소하지 않는다.
- 토큰, 쿠키, 이메일은 로그에 적지 않는다. SDK 오류에 딸린 요청 내용도 떼고 던진다(`firebaseAuthError.ts`).

실 로그인 경로(`DEV_LOGIN_ENABLED=false`)의 부팅은 `assembleSessionAuth`가 다음을 확인하고, 하나라도 맞지 않으면 까닭을 적고 멈춘다.

- `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `FIREBASE_AUTH_DOMAIN`이 모두 있다.
- `FIREBASE_AUTH_EMULATOR_HOST`가 없다. 있으면 firebase-admin이 서명 없는 토큰을 받아들인다.
- 애플리케이션 기본 자격증명(`GOOGLE_APPLICATION_CREDENTIALS`)으로 접근 토큰을 받을 수 있다.

콘솔에서 할 일과 사람이 확인하는 순서는 [README](../../README.md)에 있다. 클라이언트의 로그인 화면은 [`transport-shell.md`](transport-shell.md)의 「로그인 화면」이 담당한다.

### SessionAuthPort DIP (`packages/server/src/auth/`)

`sessionAuthPort.ts`가 **소비자(server 게임 패키지) 담당** 인터페이스를 정의한다 — 메서드는 firebase-admin API가 아니라 게임 세션/계정 어휘로 표현한다(DIP: 추상화는 고수준 모듈 담당).

| 메서드 | 계약 |
|------|------|
| `cookieName`(선택 속성) | 검증할 세션 쿠키의 이름. 없으면 개발용 이름 `__session`이다 |
| `validateSessionCookie(cookie)` | `AccountIdentity \| null` — 유효 쿠키면 신원, 무효이거나 정지된 계정이면 null. 검증 백엔드나 저장소의 장애는 null이 아니라 reject다 |
| `listCharacters(accountId)` | `CharacterSummary[]` — 계정 캐릭터 요약(얕은 복사본) |
| `createCharacter(accountId, dto)` | `CharacterSummary` — 생성 후 요약 반환. 계정의 살아 있는 캐릭터가 다섯 이상이면 `CharacterLimitError`, 이미 있는 이름이면 `CharacterNameTakenError` throw. 상한을 먼저 본다([`account-character.md`](account-character.md) 「캐릭터 수 상한」·「쓸 수 없는 이름」) |
| `assertOwnership(accountId, characterId)` | `void` — 미소유 시 `OwnershipError` throw |

`OwnershipError`는 not-found와 not-owned를 **하나의 결과로 collapse**한다(존재 비공개 — 열거 오라클 차단). 상세 메시지(accountId/characterId 포함)는 내부 전용이며 클라이언트로 나가지 않는다.

`InMemorySessionAuthAdapter`는 **mock이 아니라 포트 전체 계약의 실 구현**이다 — 쿠키→accountId, accountId→캐릭터 요약을 자체 `Map`으로 소유한다(생성자 주입, 전역 싱글턴 미조회). `listCharacters`·`createCharacter`는 내부 참조를 노출하지 않고 얕은 복사본을 반환한다(불변성). `app.ts`의 `buildApp`이 `sessionAuth` 미주입 시 **빈** 어댑터로 폴백하므로, E3-2 시점의 부트 경로는 유효 쿠키가 0개다(fail-closed by omission).

**E5 실현**([`account-character.md`](account-character.md)): 이 포트 표(sync)는 E5에서 Promise 반환으로 마이그레이션됐고 `deleteCharacter`(soft-delete)가 추가됐으며, firebase 세션 쿠키 실 어댑터(`FirebaseSessionAuthAdapter`, 주입 verifier seam + Mongo repository)가 반영됐다. `assertOwnership`은 status='deleted'까지 거부해 삭제 캐릭터 재진입을 차단한다. 부트는 `DEV_LOGIN_ENABLED` off면 실 firebase 어댑터를, on이면 dev 시드 인메모리 어댑터를 주입한다.

### 시드 테스트 유틸 (`packages/server/src/auth/seedSessionAuth.testutil.ts`)

`SEED_VALID_COOKIE`·`SEED_ACCOUNT_ID`·`SEED_CHARACTER_ID` 상수와 `createSeededAuthAdapter()` 팩토리는 프로덕션 어댑터 모듈이 아니라 `.testutil.ts`에 격리한다 — `tsconfig.build.json`이 `*.testutil.ts`를 프로덕션 빌드(`dist/`)에서 제외하므로 알려진 유효 쿠키가 배포 산출물에 실리지 않는다(잠재 인증 우회 표면 제거). 실 소켓·FSM 테스트가 결정적 유효 쿠키를 이 팩토리로 확보한다.

### 세션 FSM (`packages/server/src/ws/fsm/`)

`ConnectionState` enum(`characterSelect`/`command`) + `Record<ConnectionState, StateHandler>` 핸들러 맵이 `io->fn`을 대체한다.

| 파일 | 담는 것 |
|---|---|
| `sessionModel.ts` | `ConnectionState`, `SessionContext`, `FsmContext`, `StateHandler`. 다른 FSM 모듈을 import하지 않는다 |
| `sessionDeciders.ts` | 순수 decider `decideCharacterSelectInput(frame)`. 포트, emit, 소켓 없이 프레임을 결정으로 바꾼다. `clientCommandSchema.safeParse`로만 판별하고 필드를 손으로 읽지 않는다 |
| `characterRequests.ts` | 만들기와 삭제 명령의 처리 `handleCharacterRequest`. 그 명령이 아니면 손대지 않고 `undefined`를 돌려준다 |
| `worldEntry.ts` | 캐릭터를 읽고 월드에 들어가는 `hydrateAndEnter`. 선택과 만들기가 함께 쓴다 |
| `sessionFsm.ts` | 상태 핸들러(`onEnter`, `handleInput`)와 연결(`enterState`, `applyTransition`, `enterInitialState`, `handleSessionFrame`). `ctx.state`는 `enterState`에서만 바뀐다 |

이벤트는 주입한 `emit`으로만 내보낸다. 셸(`gameFrame.ts`)이 `emit = (e) => safeSend(socket, e)`를 넣는다. `SessionContext`는 `account`(게이트가 확정한 신원), `sessionAuth`, `emit`, `rearmDeadline`, `clearDeadline`, `enterWorld`, `isClosed`와 선택 항목 `liveWorld`를 담는다. 데드라인 콜백은 필수라 빠뜨리면 컴파일에서 걸린다.

**이름의 규칙**: `shared`의 `checkCharacterName`(`protocol/characterName.ts`)이 까닭과 함께 판정한다. 서버와 화면이 같은 함수를 쓴다. 위에서부터 처음 맞는 것으로 거부한다.

| 까닭 | 조건 |
|---|---|
| `forbidden_char` | 이름 금지 문자가 있다(제어·양방향 서식·보이지 않는 문자 등. [`protocol-events.md`](protocol-events.md) 이름 금지 문자 규칙). 앞뒤 공백을 지우기 전에 본다 |
| `stacked_marks` | 결합 문자가 넷 이상 이어졌다. 상한과 세는 방법은 글과 같다([`protocol-events.md`](protocol-events.md) 이어진 결합 문자) |
| `space` | 앞뒤 공백을 지운 뒤에도 공백(정규식 `\s`)이 있다 (#459) |
| `empty` | 앞뒤 공백을 지우니 비었다 |
| `too_long` | 40자를 넘는다. 코드 포인트로 센다 |

거부할 뿐 이름을 고쳐 받지 않는다. 앞뒤 공백만 지운다. 공백과 결합 문자의 규칙은 새 이름에만 걸리므로 이미 있는 이름에는 남아 있을 수 있다. 그 캐릭터는 그대로 접속하고 말한다.

### 연결 진행 데드라인 (`packages/server/src/ws/deadline.ts`)

`createDeadline(socket, opts)`가 per-connection 논리 진행 데드라인을 만든다 — 단발 `setTimeout` 모델로, `deadlineMs` 안에 진행(상태 전이, 만들기와 삭제의 응답)이 없으면 소켓을 graceful `close`한다(하트비트의 `terminate`와 달리 정상 종료 프레임). `{ rearm, clear }` 핸들을 반환한다: `rearm`은 기존 타이머를 clear한 뒤 새 타이머를 설정(첫 설정·재설정 동일 동작)하며 기다릴 시간을 인자로 받을 수 있고, `clear`는 idempotent 해제다. 타이머는 주입 가능(`setTimeoutFn`/`clearTimeoutFn`)이라 fake clock으로 결정적 단위 테스트가 된다. 하트비트(물리 생존, `setInterval`·`terminate`)와 **별도 슬롯**이다.

### ConnectionContext 확장 (`packages/server/src/ws/connection.ts`)

E3-1 컨텍스트에 `account: AccountIdentity | null`(게이트 확정 신원)과 `deadline: Deadline | null`(진행 데드라인 핸들) 슬롯을 더한다. `cleanupConnection`이 `ctx.heartbeat`와 `ctx.deadline`을 모두 정리한다(idempotent 방어선).

### Env config (`packages/server/src/config/env.ts`)

`EnvSchema`에 세션 계층 3필드와 IP별 요청 제한 3필드를 둔다.

- `WS_ALLOWED_ORIGINS` — **default 없이 fail-fast**(미설정 부팅 거부, CSWSH 방어 정책을 명시 설정으로 강제). 콤마 구분 문자열을 trim·빈 항목 제거로 origin 배열로 transform하고 `.refine`으로 최소 1개를 보장한다.
- `WS_SESSION_DEADLINE_MS`(기본 60000, `.int().min(1)`) — 버전 협상을 마칠 때까지의 진행 제한. 0이면 열자마자 닫혀 무의미하므로 최소 1을 강제한다.
- `WS_ENTRY_DEADLINE_MS`(기본 1800000, `.int().min(1)`) — 협상을 마치고 게임에 들어가기 전(선택, 만들기, 삭제)의 진행 제한.
- `TRUST_PROXY`(`'true'`나 `'false'`, 기본 `'false'`) — 참이면 바로 앞의 연결 하나만 프록시로 믿어, 그 프록시가 `X-Forwarded-For`에 적은 주소를 `request.ip`로 쓴다. 프록시 없이 켜면 지어낸 주소로 제한을 피할 수 있다.
- `HTTP_RATE_CAPACITY`(기본 120, `.int().min(1)`) — 한 주소에서 한꺼번에 받는 요청 수.
- `HTTP_RATE_REFILL_PER_SEC`(기본 2, `.int().min(1)`) — 그 뒤로 한 주소에서 1초에 더 받는 수.

## 동작

### upgrade 인증 흐름

브라우저가 `wss + 세션 쿠키 + Origin`으로 upgrade를 요청하면, 먼저 IP별 한도를 넘었는지 본다(429 `too_many_requests`). 그다음 `preValidation` 훅이 (1) Origin allowlist 대조(없음·불일치 403), (2) 세션 쿠키 검증(없음·무효·취소·정지 401, 검증의 장애 500), (3) 정원 reserve(전역 초과 503·계정별 초과 429, E3 하드닝 #54)를 순서대로 돈다. 통과 시 `req.account`에 신원을 실어 소켓 핸들러가 `ctx.account`로 확정한다. `auth.gate.test.ts`가 거부 시 `wsConnections.size === 0`(HTTP status뿐 아니라 소켓 미개방)을 단언한다. 검사 중 난 오류의 응답은 `upgradeError.gate.test.ts`가 실제 서버로 확인한다.

### 세션 FSM 흐름

버전 협상(`system:ready`)이 끝나면 셸이 `enterInitialState`를 불러 `characterSelect`로 들어가고 `session:characterList`를 보낸다. 그 뒤의 프레임은 `command` 상태면 라우터(`dispatch`)로, 아니면 `handleSessionFrame`으로 간다.

`characterSelect`가 받는 명령은 셋이다. 결과의 자세한 규칙은 [`account-character.md`](account-character.md)가 담당한다.

| 명령 | 처리 |
|---|---|
| `session:selectCharacter` | `assertOwnership`으로 소유를 확인한다. 맞으면 `session:entered`(재연결이면 `session:resumed`)를 보내고 `command`로 간다. 아니면 `error{unauthorized}`다 |
| `session:createCharacter` | 이름을 판정하고 `createCharacter`를 부른다. 만들면 `hydrateAndEnter`로 들어간다. 이름이 안 되면 `session:nameRejected`, 자리가 없으면 `error{rule_rejected}`와 목록이다 |
| `session:deleteCharacter` | 확인하는 글과 소유를 보고 지운 뒤 목록을 보낸다 |

- 거부하면 상태를 유지한다. 만들기와 삭제의 답에는 요청의 `id`를 `correlationId`로 돌려준다. 선택의 답에는 싣지 않는다.
- 만들기와 삭제의 형식이 스키마에 어긋나면 `error{bad_payload}`다. 그 밖에 이 상태에서 받지 않는 프레임은 `error{session_state}`다.
- 기다리는 사이 소켓이 닫혔으면 아무것도 보내지 않고 들어가지 않으며 타이머도 다시 걸지 않는다.
- 만들기 화면이 열렸는지는 서버가 모른다. 덜 고른 내용은 서버에 없다.
- `command`는 라우터가 처리하는 종단 상태다. 이 상태에서 온 만들기와 삭제 명령은 라우터가 거부한다.

### 데드라인 수명주기

타이머는 하나이고 단계마다 시간이 다르다.

| 때 | 동작 |
|---|---|
| 소켓이 열림 | `WS_SESSION_DEADLINE_MS`로 건다. 인증은 됐지만 협상하지 않는 연결이 남지 않게 한다(auto-pong이 하트비트의 종료를 막는다) |
| 선택 상태에 들어가 첫 목록을 보낸 뒤 | `WS_ENTRY_DEADLINE_MS`로 다시 건다. 첫 목록을 읽지 못하면 다시 걸지 않아 앞의 짧은 제한에 닫힌다 |
| 만들기나 삭제에 답함(거부도 같다) | `WS_ENTRY_DEADLINE_MS`로 다시 건다. 형식이 어긋난 프레임에 답할 때는 다시 걸지 않는다 |
| 월드에 들어감 | 해제한다. 그 뒤의 유휴는 하트비트와 무입력 제한이 맡는다 |
| 소켓이 닫힘 | `cleanupConnection`이 한 번 더 해제한다 |

### 메시지 핸들러 방어선

message 핸들러는 JSON 파싱 실패를 `bad_payload`로 우선 응답하고, handshake/dispatch/FSM 경로의 예상치 못한 throw를 방어 `catch`로 격리한다 — 원인은 클라이언트에 노출하지 않되(정적 `internal` 메시지) `app.log.error({ err })`로 서버에 로깅한다(`buildSession`의 연결 불변식 위반 등이 무증상 실패가 되지 않게).

### 보안 자세

- **인가**: `assertOwnership` collapse로 캐릭터 존재/소유 비공개, FSM은 generic `unauthorized` 메시지만 발생시킨다.
- **입력 검증**: 프로토콜 스키마는 `strictObject` 판별 유니온(passthrough 없음), decider가 모든 값을 Zod 재검증. 자유 입력 문자열에 다층 길이 상한(만들기의 `name`과 삭제의 `confirm`은 256자, 이름의 규칙은 40자).
- **prototype pollution**: 쿠키 파서 예약 키 차단 + `Object.hasOwn` 가드.
- **정보 미노출**: 에러 경로가 내부 상세를 노출하지 않음. 처리하지 못한 HTTP 오류는 앱의 오류 처리기가 고정 문구로 바꾼다. 시드 자격증명은 프로덕션 빌드 제외.
- **프레임 상한**: E3-1 `maxPayload`(64KB)가 인바운드 프레임 크기를 서버 측 강제.
- **자원 고갈 방어**: 신원을 확인하기 전의 요청은 IP별 제한이 막는다(「IP별 요청 제한」). E3 하드닝(#54)이 연결 정원(전역·계정별)과 아웃바운드 backpressure로 유효 쿠키 1개의 무제한 연결·무제한 송신 버퍼 누적을 차단([`ws-resource-guard.md`](ws-resource-guard.md)).

### 테스트 전략

E3-1 `wsTestClient.testutil.ts`(실서버 포트 0 + 실 `ws` + `injectWS`)를 재사용하고 쿠키/Origin 헤더 주입 + 시드 어댑터 연결 헬퍼를 더한다. 검증: 게이트(유효 쿠키 통과·무효 401·Origin 403), FSM 전이(선택과 만들기 → `command`), 만들기와 삭제의 거부, 기다리는 사이 닫힌 연결, 단계마다 다른 진행 제한. decider·핸들러는 순수 함수 단위 테스트, 인메모리 시드 어댑터로 Firebase 없이 결정적 실행. 커버리지 80%+ 게이트(연결 엔트리 제외).

## 제약사항

- **실 firebase-admin 어댑터·`accountId` Mongo 영구화는 E5(#35, [`account-character.md`](account-character.md) 구현 완료)** — E3-2는 세션 쿠키 **검증**만 하고 `validateSessionCookie`는 인메모리 `Map` 조회였다. E5가 firebase-admin `verifySessionCookie` 기반 실 어댑터(주입 verifier seam)·account 승급·Mongo character 영구화로 교체했다. 취소 검사와 발급은 「로그인과 로그아웃」에 있다.
- **이미 들어와 있는 연결은 끊지 않는다** — 구글 쪽 취소와 정지된 상태는 새 접속과 `GET /auth/session`에서만 본다. 로그아웃해도 다른 탭의 연결은 남는다. 관리 명령 `*제한`만 정지를 저장한 뒤 그 계정의 연결을 모두 끊는다([`admin-commands.md`](admin-commands.md)).
- **요청 제한의 상태는 서버의 메모리에만 있다** — IP별 제한과 `POST`의 계정별 발급 제한 모두 서버를 다시 띄우면 처음부터 센다. 여러 주소를 쓰는 공격은 막지 않는다.
- **실제 구글 로그인은 자동으로 검증하지 않는다** — 실제 웹 SDK가 가짜 구글 응답으로 인증 도메인의 창틀과 팝업을 여는 데까지는 e2e(`packages/client/e2e/contentSecurityPolicy.spec.ts`)가 본다. 다른 테스트는 Firebase를 가짜로 바꾸거나 부르지 않는다. 계정을 고른 뒤 토큰을 받는 것은 보지 않는다.
- **라이브 캐릭터 월드 인스턴스화(`WorldEntryPort`)는 E4(#34)** — 포트는 신원·소유권·요약까지만.
- **세션 레지스트리·중복 로그인 방어·재연결·상태 복원은 E3-3(#47)**.
- **만들 때 고를 수 있는 직업과 종족은 1~8뿐이다** — 직업 9 이상은 무적·초인·운영자·관리자다(원작 `create_ply`와 같다). 범위는 명령 스키마가 막는다.
- **선택 화면에 오래 머무는 연결은 막지 않는다** — 만들기나 삭제에 답할 때마다 30분을 다시 재므로, 가끔 명령을 보내면 연결을 계속 유지할 수 있다. 연결 수는 정원 게이트가 제한한다.
- **정원 게이트(동시 접속 상한)·per-connection rate limiting·아웃바운드 send backpressure는 하드닝 토픽(#54)** — 미진행 유휴 연결은 진행 데드라인이 방어하나, 인증 쿠키 1개로 무제한 연결·응답 큐 무제한 증가 같은 자원 고갈 방어는 이 토픽 밖 seam이다. 정원 게이트는 그 뒤 `gameAuthPreValidation.ts`의 세 번째 층으로 붙었다([`ws-resource-guard.md`](ws-resource-guard.md)).
- **진행 제한은 단발 타이머 모델** — #50(SchedulerClock 공유 모듈)·#51(heartbeat 소유권) 타이머 계층 정리와 일치하도록 타이머 주입 seam을 둔다.
- **HTTP 오류 처리기가 가리지 못하는 오류** — 응답을 보내는 훅(`onSend`·`preSerialization`)이 처음 던진 오류는 앱의 처리기가 고정 본문으로 가린다. 그 500 응답을 보내는 중에 훅이 다시 던지면 Fastify 기본 처리기로 넘어가 훅 오류의 문구가 응답에 실린다. 지금 서버에는 그런 훅이 없다. 상태 400~499를 단 외부 라이브러리 오류를 라우트가 그대로 던져도 문구가 나가므로, 그런 라우트는 오류를 직접 처리해야 한다.

## Decisions

| Decision | Rationale |
|---|---|
| 처리하지 못한 HTTP 오류는 앱의 오류 처리기 하나로 막는다 | 업그레이드 검사에서만 잡으면 나중에 더하는 HTTP 라우트가 같은 문제를 다시 만든다 |
| 서버 오류의 상태는 500 하나로 모은다 | DB가 잠깐 끊긴 것인지 코드의 결함인지 처리기에서 가를 수 없다. 503은 정원 초과의 뜻으로 쓴다 |
| 상태 400~499는 Fastify의 기본 응답을 둔다 | 요청이 왜 거부됐는지 알리는 문구이고 내부 정보가 아니다 |
| 검사 중 난 DB 오류를 401로 답하지 않는다 | 유효한 세션을 가진 사람에게 다시 로그인하라고 알리는 셈이 되고 장애가 로그인 문제로 보인다 |
| 오류 로그의 요청은 Fastify의 기본 직렬화로 적는다 | 들어온 요청의 로그와 같은 모양이라 함께 찾기 쉽고, 쿠키와 인증 헤더를 적지 않는다 |
| 오류 로그의 주소에서 물음표 뒤를 거르지 않는다 | 들어온 요청의 로그가 이미 같은 주소를 남긴다. 지금 서버에는 비밀 값을 주소로 받는 길이 없다 |
| 응답 훅이 다시 던지는 경우는 막지 않고 제약사항에 적어 둔다 | 지금 서버에는 응답 훅이 없다 |
| 새 이름의 안쪽 공백은 이름을 만들 때 막는다 (#459) | 공백은 화면에서 이름 뒤의 표기를 밀어내고, 명령 줄은 인자를 공백으로 나눈다. 화면마다 공백을 접으면 빠뜨리는 자리가 생긴다. 원작도 만들 때 막는다 |
| 일반 공백도 함께 막는다 (#459) | 원작이 받지 않고, 명령 줄에서 인자가 나뉜다 |
| 안쪽 공백을 지우고 받지 않는다 (#459) | 고른 이름을 몰래 바꾸지 않는다 |
| 와이어의 이름 금지 집합에는 공백을 넣지 않는다 (#459) | 공백이 든 이미 있는 이름을 실은 이벤트가 버려진다 |
| 로그인 창: 리디렉션이 아니라 팝업 (#208) | 앱의 주소가 `authDomain`과 다르면 리디렉션은 제3자 저장소를 막는 브라우저에서 동작하지 않는다(Firebase 문서) |
| 웹 설정: 빌드에 넣지 않고 서버가 준다 (#208) | 한 빌드를 개발용과 실 로그인에 함께 쓰고, 설정이 한곳에 모인다 |
| CSRF: Origin 판정과 `SameSite=Strict`로 막는다 (#208) | `/game`이 이미 같은 판정을 쓴다. 별도 토큰은 같은 공격을 한 번 더 막을 뿐이다 |
| 쿠키의 기간: Firebase의 상한인 14일 (#208) | 접속마다 취소를 보므로 길어도 끊을 수 있다 |
| `Secure`: 실 로그인 쿠키에는 늘 붙인다 (#208) | Chromium은 `http://localhost`에서도 받는다. 로컬의 Safari는 받지 않는다 |
| 로그아웃의 범위: 이 브라우저만 (#208) | 모든 기기를 끊으면 다른 기기의 게임이 다음 접속 때 끊긴다 |
| Firebase 에뮬레이터: 쓰지 않는다 (#208) | CI에 도구를 더 들여야 하고, 가짜 seam으로 같은 분기를 볼 수 있다 |
| IP별 요청 제한: 웹 서버가 아니라 게임 서버에 둔다 (#209) | 기본 Caddy 이미지에는 모듈이 없어 직접 빌드하고 갱신해야 한다. 서버에 두면 단위 시험으로도 확인할 수 있다 |
| 프록시: 바로 앞 하나만 믿는 함수를 쓴다 (#209) | Fastify 5.12.8은 숫자를 주면 머리글을 믿지 않아 모두가 프록시의 주소로 묶이고, `true`를 주면 지어낸 주소까지 믿는다. 컨테이너의 주소는 바뀔 수 있어 적어 둘 수 없다 |
| 프록시를 믿지 않는 것이 기본이다 (#209) | 프록시 없이 띄운 서버가 지어낸 주소를 믿으면 제한을 피할 수 있다 |
| IP별 한도의 크기: 120개, 1초에 2개 (#209) | 학교, PC방, 통신사처럼 여럿이 주소 하나를 쓰는 곳을 막지 않는다. 부족하면 환경 변수로 늘린다 |
| 경로마다 나누지 않고 한 주소에 버킷 하나를 둔다 (#209) | 바깥에서 닿는 경로가 둘뿐이고 둘 다 세션 검증을 일으킨다 |
| IP별 제한에 패키지를 더하지 않고 작은 모듈을 쓴다 (#209) | 프로세스가 하나라 공유 저장소가 필요 없고, IPv6를 묶는 규칙과 메모리 상한을 직접 정한다 |
| 막힌 요청은 세지 않는다 (#209) | 계속 시도해도 시간이 지나면 풀린다. 계정별 발급 제한과 같다 |
