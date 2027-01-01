# 자유채팅·권한 seam (E3-4)

> 명령 디스패치 경로에 actor-context를 threading하고, 자유 텍스트 채팅을 `ChannelPort`로, 권한 판정을 `PermissionPort`로 핸드오프하는 확장 지점(seam)+skeleton의 기준 문서. 방 단위 실 전파는 라이브 월드 foundation이 `ChannelPort`에 실 어댑터를 주입해 붙었고, 전역 채널(잡담·환호)은 `ChannelPort`를 거치지 않는 별도 명령·핸들러(`chat:global`)가 레벨·침묵·체력 비용을 판정한 뒤 전파한다(#37). `PermissionPort`는 여전히 모두 허용한다. `*` 관리 명령의 권한은 이 포트가 아니라 처리기가 본다([`admin-commands.md`](admin-commands.md)).

## 개요

E3-3([`session-lifecycle.md`](session-lifecycle.md))의 남은 절반이다. 명령 디스패치 경로에 세 seam을 둔다: (1) 두 목표의 공통 토대인 **actor-context threading**, (2) 자유 텍스트 채팅 입력의 **`ChannelPort` 핸드오프**, (3) 명령 실행 자격을 게이트하는 **`PermissionPort` 훅**. 세 seam 모두 E3-3의 `SessionLifecyclePort` 선례(도메인 어휘 인터페이스 + no-op 어댑터, 실 동작은 후속 에픽 어댑터 교체)를 미러하며 **live-state 의존이 zero**다.

프로토콜 계약은 [`protocol-commands.md`](protocol-commands.md)(chat 명령)와 [`protocol-events.md`](protocol-events.md)(`forbidden` ErrorCode)가, dispatch 메커니즘 자체는 [`transport-protocol.md`](transport-protocol.md)가 기준으로 담당한다 — 이 문서는 여기에 붙이는 seam 서브시스템(actor/channel/permission 도메인 타입·어댑터·핸들러)을 다룬다.

**seam+skeleton 원칙**: 채널 전파·자원 소비·역할 판정은 포트 뒤로 미루고, E3 스켈레톤 어댑터는 permissive/no-op이다. 게이트 메타(레벨 자격·자원 비용)는 **선언만 하고 강제하지 않는다** — 선언≠강제. 강제 코드가 E3에 유입되면 seam 경계 위반이다.

## 구조 / 스키마

### ActorContext (`packages/server/src/ws/actorContext.ts`)

명령 핸들러·권한 훅이 소비하는 행위자 컨텍스트. **server 도메인 타입**이며 shared 프로토콜에 노출하지 않는다(actor는 소켓 경계 안쪽 개념이지 클라이언트 계약이 아니다 — `sessionAuthPort` 관례 미러).

```ts
interface ActorContext {
  readonly accountId: string
  readonly characterId: string
  readonly class?: number
  readonly level?: number
  readonly flags?: readonly string[]
}
```

`accountId`·`characterId`는 command 상태에서 항상 확정된 신원이라 필수다. `class`·`level`·`flags`는 권한·게임 규칙 판정이 참조할 캐릭터 상태이나, E3엔 실 캐릭터 상태 조회원이 없어 optional로 두고 E4가 채운다. 전 필드 `readonly`로 둬 E4가 mutation이 아니라 construction-time 대입으로 채우게 강제한다(immutability 규칙 일관).

`buildActorContext(ctx: ConnectionContext): ActorContext` — dispatch 호출부가 command 상태 진입 시 쓴다. `ctx.account === null` 또는 `ctx.boundCharacterId === null`이면 throw한다. 이 둘은 command 상태에서 둘 다 non-null이 연결 불변식이다(characterSelect 핸들러가 `enterWorld`→register/rebind로 `boundCharacterId`를 대입한 **뒤** FSM이 state=command로 전이하므로, 단일 스레드 동기 경로에서 command 상태에서 이 둘이 null이면 연결 오류다). 따라서 throw는 **순수 방어선**이며 런타임 정상 경로에선 도달하지 않는다(`buildSession`의 세션 불변식 위반 선례 미러). 이 throw는 `gameFrame.ts`의 프레임 처리 방어 try/catch가 `error{internal}`로 격리한다 — 추가 연결 없이 기존 방어선을 재사용한다(원인은 클라이언트 비노출, 서버 로깅만).

### ChannelPort (`packages/server/src/ws/channelPort.ts`)

자유 텍스트 채팅의 도메인 핸드오프 seam(DIP).

```ts
interface ChannelDeliveryContext {
  readonly speaker: ActorContext
  readonly speakerName: string
  readonly channel: 'say' | 'yell' | 'pose'
  readonly text: string
  readonly target?: string
}
interface ChannelPort {
  deliver(ctx: ChannelDeliveryContext): void   // 동기 시작(no-op stub). E4/E7가 async 확장 + 호출부 조정.
}
```

동기 시그니처는 `sessionLifecyclePort`·`sessionAuthPort` seam 관례 미러다. 실 방 채널 어댑터도 인메모리 occupants 순회 + 소켓 send만 하므로 동기를 유지한다 — DB 같은 비동기 I/O가 들어오는 시점에 `Promise<void>` 반환으로 확장한다. 전역 fan-out(#37)은 이 포트를 거치지 않고 인메모리 라이브 접속자 순회라 동기를 유지한다.

**선언적 채널 메타데이터 테이블** `CHANNEL_METADATA` — channel → `{ audience, cost, gate }`. 키는 방 채널 `say`·`yell`·`pose` 셋이다(`emote`는 삭제했다 — 감정표현은 `chat:action`으로 옮겨 [`social-chat.md`](social-chat.md)가 담당한다). `audience`·`cost`는 ChannelPort 담당, `gate`(레벨/클래스 실행 자격)는 PermissionPort 개념 영역이다. 이 테이블은 선언만 하고 핸들러가 **참조하지 않는다**(방 채팅은 게이트·비용이 없어 무조건 deliver한다). `audience`는 `say`·`pose`가 `room`, `yell`이 `zone`(인접 방 1홉)이다. 전역 채널은 이 테이블에 두지 않는다 — 옛 `broadcast`의 `dailyLimit: 10` 선언과 `gate.minLevel=20` 선언은 지웠다(D4). 일일 횟수 제한은 원본 한도 플래그를 켜는 게임 경로가 없어 판정하지 않으며, 레벨·비용·침묵은 선언이 아니라 `chat:global` 핸들러(`handlers/globalChat.ts`)가 실제로 강제한다.

`createNoopChannelAdapter(logger): ChannelPort` — mock이 아닌 실 어댑터로, 전달 사실(speaker의 characterId·channel·target)만 구조 로깅하고 반환한다(저장·fan-out 없음). 생성자 로거 소유(전역 싱글턴 조회 금지), `noopSessionLifecycleAdapter` 관례 미러. characterId 등은 PII가 아닌 도메인 식별자라 마스킹 없이 로깅한다.

### PermissionPort (`packages/server/src/ws/permissionPort.ts`)

명령 실행 자격 판정 seam.

```ts
interface PermissionPort {
  check(command: ClientCommand, actor: ActorContext): boolean   // true=allow, 동기 시작
}
```

`sessionAuthPort`·`sessionLifecyclePort`·`channelPort` seam 관례(생성자 소유·서비스 로케이터 금지, 동기 시작·async 보류 주석) 미러. `createPermissivePermissionAdapter(): PermissionPort` — `check`가 항상 true를 반환하는 무상태·무의존 실 어댑터. 명령마다의 권한이 더 필요해지면 이 포트를 구현해 교체한다. 관리 명령은 이 포트를 쓰지 않는다 — `check`가 동기라 계정을 읽을 수 없고, 거부가 `forbidden`으로 나가 명령이 있다는 것이 드러난다.

### 채팅 핸들러 (`packages/server/src/ws/handlers/chat.ts`)

`createChatHandler(channelPort, resolveSpeakerName, releaseStealth?, resolveActorFlags?): CommandHandler` — `ChannelPort`와 화자 이름 리졸버를 클로저로 받아 `(command, actor)` 핸들러를 반환한다. command.type을 narrow해 결정된 매핑으로 `channelPort.deliver(...)`를 호출하고 `undefined`를 반환한다(fire-and-forget). 게이트 메타를 참조하지 않는다. 판정을 통과하지 못하면 전달하지 않고 `error{rule_rejected, 원문}`(`id` 반향) 하나를 돌려준다(D19).
- `chat:message`(say·yell·pose): 본문 정규화 → 빈 본문이면 채널별 원문 거부 → 침묵(PSILNC, `chat/silence.ts` `isSilenced`)이면 채널별 침묵 원문 거부 → 은신 해제 → 이름 해석 → 전달. 거부는 은신을 풀지 않는다. 클래스 예외는 없다.
- 감정표현은 이 핸들러가 받지 않는다 — `chat:emote` 갈래를 삭제했고 `chat:action`은 별도 핸들러(`handlers/socialAction.ts`)가 판정한다([`social-chat.md`](social-chat.md)).
- 침묵 판정은 `resolveActorFlags(characterId)`(시전 deps와 같은 합성 플래그 참조)로 읽고, 미주입이면 `noActorFlags`(플래그 없음)라 건너뛴다.

| command | ChannelDeliveryContext 매핑 |
|---|---|
| `chat:message{channel, text}` | `{ speaker: actor, speakerName, channel: command.channel, text: 정규화된 본문 }` |

`chat:emote` 매핑 행과 별칭·`target` 매핑 설명은 삭제했다. 감정표현은 `ChannelPort`를 거치지 않는다.

## 동작

### dispatch threading (`packages/server/src/ws/router.ts`)

`CommandHandler`(`ws/commandHandler.ts`)와 `dispatch`가 actor·permission을 threading한다(전체 시그니처·레이어 순서는 [`transport-protocol.md`](transport-protocol.md) §라우터 참조).

```ts
// ws/commandHandler.ts
type CommandHandler = (
  command: ClientCommand,
  actor: ActorContext,
) => ServerEvent | readonly ServerEvent[] | undefined
// ws/router.ts
function dispatch(registry, parsed, actor: ActorContext, permission: PermissionPort): DispatchResult
```

`dispatch`는 actor를 **해석하지 않고** 핸들러에 그대로 전달한다. 권한 판정만 dispatch 레이어 책임이며, 게임 규칙 판정(자원 소모·상태 전이)은 핸들러 책임이다. `createCommandRegistry(channelPort)`가 chat:message 엔트리를 `createChatHandler(channelPort)` 클로저로 등록하고 debug:echo 엔트리를 유지한다. `echoHandler(command, _actor)`는 actor를 받되 무시한다(무권한 진단 핸들러).

### 권한 레이어 격리 경계

`permission.check`와 handler는 **같은 try/catch 격리 경계**에서 실행한다 — dispatch의 containment 계약(라우팅 레이어 거부는 항상 `DispatchResult`로 반환, 예외 누출 없음)을 permission에도 확장한다. permissive 어댑터는 throw하지 않지만, 권한을 판정하는 어댑터로 바꾸면 저장소 타임아웃·stale actor 등으로 throw할 수 있다 — 그 예외가 dispatch를 탈출하면 correlationId를 잃고 셸의 일반 catch로 떨어지므로, 여기서 `internal`로 격리해 상관 키를 실어 반환한다. `check`가 정상적으로 false를 반환하면 `forbidden`(자격 없음), throw하면 `internal`(판정 실패)로 구분한다.

### plugin.ts 연결 (`packages/server/src/ws/plugin.ts`)

`registerWebsocket`이 default 파라미터로 두 포트를 기본 주입한다(`sessionAuth`·`lifecyclePort` 관례 미러).

```ts
registerWebsocket(
  app, sessionAuth,
  lifecyclePort = createNoopSessionLifecycleAdapter(app.log),
  channelPort   = createNoopChannelAdapter(app.log),
  permissionPort = createPermissivePermissionAdapter(),
)
```

모듈 레벨 싱글턴이던 `commandRegistry`를 `registerWebsocket` 스코프로 이동해 `createCommandRegistry(channelPort)`로 조립한다(레지스트리는 stateless Map이라 이동 비용 zero). command 상태 프레임의 dispatch 호출부(`gameFrame.ts`)는 `dispatch(commandRegistry, parsed, buildActorContext(ctx), permissionPort)`다. `buildActorContext`의 연결 불변식 throw는 이 호출을 감싸는 프레임 처리의 방어 try/catch가 `error{internal}`로 격리한다.

## 제약사항

- **전역 채널은 `chat:global` 핸들러가 게이트를 강제한 뒤 fan-out한다** (#37, D1·D2) — 잡담·환호는 `ChannelPort`를 거치지 않는다. `handlers/globalChat.ts`가 빈 본문 → 침묵(PSILNC, class < SUB_DM) → 레벨(20 미만, class < CARETAKER) → 체력 비용·목숨(class < SUB_DM) 순으로 판정하고, 통과하면 비용을 차감(`globalChatCost`, 직전 전역 발화 뒤 경과 시간 기반)해 `lastGlobalAt`을 연결 단위로 기록한 뒤 `broadcastGlobalChat`이 수신 거부 필드(`noBroadcast`·`noCheer`)가 꺼진 라이브 접속자 전원에게 가림 없는 `chat:said`를 보낸다. 일일 횟수 제한은 원본 한도 플래그를 켜는 게임 경로가 없어 판정하지 않는다(D4). 와이어는 [`protocol-commands.md`](protocol-commands.md) `chat:global`, 거부 필드는 [`character-flags.md`](character-flags.md)가 기준이다.
- **방 채팅 전파** — 방=채널 delivery는 라이브 월드 foundation이 실 어댑터를 주입해 동작한다([`live-world-foundation.md`](live-world-foundation.md)). 외침(`yell`)은 방 fan-out 뒤 인접 방 1홉(현재 방 제외·중복 제거, 문 상태 무시)의 점유자에게 화자 없는 `chat:yellEchoed`를 1회씩 보낸다(D6, `roomChannelPortAssembly.ts`). 방 채팅의 침묵 판정은 위 채팅 핸들러가 한다(D19). 구독 필터는 수신 거부 필드로 대신한다.
- **실 RBAC 역할·정책 없음** — `PermissionPort`는 항상 allow다. `*` 관리 명령의 역할은 처리기가 명령마다 계정을 읽어 본다([`admin-commands.md`](admin-commands.md)).
- **live 캐릭터 상태 조회 없음** — actor의 `class`·`level`·`flags` 실 값. actor는 신원(accountId·characterId)만 싣고 게임 상태는 라이브 캐릭터 레지스트리 조회로 얻는 것이 확정된 형태다 — 이 optional 필드들의 충전 여부는 실제 소비처가 생기는 후속 규칙 토픽이 결정한다.
- **자유 텍스트 필드 값 검증** — 40개 별칭 allowlist 값 검증은 `chat:action`(`social-chat.md`)이 해결했다(`chat:emote` 삭제, 동사는 zod enum). 나머지 채널 전파 필드(`text`·`target`)는 프로토콜 계층에서 non-empty + 길이 상한(DoS floor)만 강제하고, 값은 E4/E7이 채널별로 더 좁힐 수 있다.
- **전역 방송 게이트는 `PermissionPort`가 아니라 핸들러가 강제한다** (load-bearing) — `PermissionPort`는 여전히 permissive이지만 전역 채널의 레벨·침묵·비용 판정은 `chat:global` 핸들러가 직접 하므로 임의 인증 actor가 게이트 없이 전 서버 방송을 할 수 없다. `chat:message`에는 `broadcast`가 없다(삭제했다) — 옛 경로를 남기면 게이트 없는 우회로가 된다.
- **감정표현 허용 목록·`target` 검증은 해결됐다** — `chat:emote`를 삭제하고 `chat:action`(동사 허용 목록, `target`은 서버가 방에서 해석할 질의)으로 바꿨다. 이벤트 대상 이름은 서버가 해석한 표시 이름만 싣는다([`social-chat.md`](social-chat.md)).
- **나머지 소셜 자유 텍스트 명령** — 자유 이모트(`:이름이 <문장>`). 같은 seam으로 후속 토픽. 그룹말과 패거리말은 이 seam이 아니라 `group:say`([`follow-group.md`](follow-group.md))와 `family:say`([`family-guild.md`](family-guild.md))로 이식했다. 표현(`pose`)·잡담·환호·이야기·대답·듣기 거부는 #37이 이식했다. (감정표현(action)은 `chat:action`으로 이식했다 — 이름이 유사한 별개 명령.)
