# 세션 진입 플로우 (E10-1)

> 웹 클라이언트가 서버 세션 FSM(캐릭터 목록·선택·생성·진입·재개)을 사용자 조작 기반 구조화 UI로 소비하는 진입 계층. `autoSelect` 스텁을 실제 선택·생성·진입/재개·에러 표면화 흐름으로 대체하고, 진입이 끝나면 게임 화면(`GameScreen`)으로 넘긴다.

## 개요

[`transport-shell.md`](transport-shell.md)(E9-1)가 WS 접속·세션 쿠키 인증·hello→ready 버전 협상·`debug:echo` 왕복을 확립했고, [`auth-session.md`](auth-session.md)(E3-2)가 3층 세션 FSM(`characterSelect → create → command`)을, [`session-lifecycle.md`](session-lifecycle.md)(E3-3)이 재연결 재바인드(`session:resumed`)를 확립했다. 이 계층은 그 서버 FSM을 **재구현하지 않고** `shared/protocol` 계약 위에서 사용자 조작 기반 UI로 소비한다.

진입 흐름은 서버 세션 FSM이 push하는 이벤트에 클라가 응답하는 왕복이다: 접속 시 `session:characterList` + select `session:prompt`가 도착하면 클라가 캐릭터 카드와 생성 진입 버튼을 렌더하고, 사용자가 카드를 선택(`session:selectCharacter`)하거나 생성 진입 옵션에 응답(`session:reply`)한다. 생성은 `createField` 다단 대화(name→gender→class→stats→weapon→alignment→race→confirm)를 제네릭 입력으로 왕복하며, 서버가 `session:entered`(신규 진입)/`session:resumed`(재개)를 발생시키면 클라가 게임 화면(`GameScreen`)으로 전이한다. `error` 이벤트는 code별로 배너에 표면화한다.

진입한 뒤의 화면은 이 문서의 범위 밖이다. 모듈 목록과 로그(`GameLog`)는 [`transport-shell.md`](transport-shell.md), 방과 로그의 방 띠는 [`world-view.md`](world-view.md), 로그의 탭·분류와 채널 표시의 관계는 [`social-chat-ui.md`](social-chat-ui.md), 배치와 모양은 [`DESIGN.md`](../../DESIGN.md)가 담당한다.

## 구조 / 스키마

### 서버 확장 지점(seam) (`packages/server/src/ws/fsm/sessionFsm.ts`)

seam 계약과 상수(`SessionContext`·`SELECT_CHARACTER_PROMPT_ID`·`CREATE_SENTINEL` 등)는 `ws/fsm/sessionModel.ts`에 정의되고(`SessionContext`가 쓰는 `SessionLiveWorld`는 `ws/fsm/liveWorldEntry.ts` 소유), `sessionFsm.ts`가 다시 내보내 기존 import 경로를 유지한다. prompt를 내보내는 상태 핸들러는 `sessionFsm.ts`에 있다.

`characterSelect` 상태의 `onEnter`가 select prompt를 emit할 때 생성 진입 옵션을 함께 싣는다:

```
session.emit({
  type: 'session:prompt',
  promptId: SELECT_CHARACTER_PROMPT_ID,
  kind: 'selectCharacter',
  options: [{ value: CREATE_SENTINEL, label: '새 캐릭터 생성' }],
})
```

이로써 클라는 `CREATE_SENTINEL`('create') 매직값을 하드코딩하지 않고 `option.value`를 그대로 `session:reply`로 되돌려 생성에 진입한다(프롬프트 자기기술 → `shared/protocol` 경계 유지). `session:prompt{promptId, kind, options?}` 와이어 계약 자체는 E3-2([`auth-session.md`](auth-session.md))가 이미 정의했으며, 이 변경은 select prompt가 그 `options`를 실제로 채우는 한 곳뿐이다 — FSM의 선택/생성/검증 전이 로직은 불변이다. `createField` prompt는 고르는 단계(성별·직업·무기·성향·종족·확인)에 옵션을 싣고, 이름과 능력치에는 싣지 않는다(`createOptions.ts`). 옵션의 값은 원작 메뉴의 번호가 아니라 저장하는 코드다.

### 클라이언트 전송 상태 (`packages/client/src/transport/wsClient.ts`)

`WsClientSnapshot`에 세션 서브상태 `session`을 추가한다:

- `SessionPhase` — `connecting | negotiating | selecting | creating | entered | resumed`. 전송 라이프사이클 `status`(`disconnected`…`ready`)와 독립적으로 갱신되는 파생 필드다.
- `SessionState { phase, characterList, activePrompt, lastError, characterId }` — 진입 서브상태 단일 출처. `characterId`는 E11이 더했다 — `session:entered`·`session:resumed` 양쪽에서 보관하며 방 패널의 본인 제외에 쓴다.
- `ActivePrompt { promptId, kind, options? }` — 진행 중 prompt 요약.

**층 경계 규칙** — 스냅샷 최상위는 전송 라이프사이클 + **서버가 기준인 월드 스냅샷**이고, `session`은 진입 대화 서브상태다. E11이 최상위에 `room: RoomState | null`을 더하며 첫 월드-도메인 멤버가 생겼다([`world-view.md`](world-view.md)). 후속 에픽이 `progress:trained`·`chat:said`를 별도 상태로 올릴 때 이 경계가 배치 근거다 — 진입 대화에 속하지 않는 서버가 기준인 상태는 최상위에 둔다.

`dispatch`가 `session:characterList`/`session:prompt`/`session:entered`/`session:resumed`/`error`를 이 세션 상태로 반영한다(변경 키만 새 `session` 객체로 교체하는 불변 재할당, 기존 `useSyncExternalStore` 구독 유지). 사용자 조작 기반 명령 메서드 `selectCharacter(characterId)`·`replyPrompt(promptId, value)`를 노출하며, 둘 다 기존 `send()` 경로(`clientCommandSchema.safeParse` 검증)를 재사용한다. `replyPrompt`의 `value`는 호출자가 넘긴 그대로 전달한다(sentinel·confirm 값 하드코딩 없음). 이전 `autoSelect`/`selectSent` 스텁은 제거됐다.

### UI 컴포넌트 (`packages/client/src/components`, `App.tsx`)

- `CharacterList.tsx` — `CharacterList`/`CharacterCard`. 캐릭터 카드를 name·`Lv.{level}` 주표시, class·race 원시 정수 코드로 렌더하고 카드마다 '선택' 버튼(`onSelect(characterId)`)을 둔다. 목록이 비면 "캐릭터가 없습니다"를 표시한다. 순수 컴포넌트로 `WsClient`를 참조하지 않고 prop 주입만으로 동작한다.
- `SessionPrompt.tsx` — 제네릭 prompt 렌더. `options`가 있으면 각 `option.value`를 가공 없이 콜백에 넘기는 라벨 버튼을, 없으면 텍스트 입력 폼을 렌더한다. `STEP_GUIDANCE`(`create:name`/`create:class`/`create:race`/`create:alignment`/`create:confirm` → 안내 문구, 미매핑 promptId는 `FALLBACK_GUIDANCE`)로 각 단계 화면 안내를 표시하며, confirm 단계는 요구 확인값 `yes`를 안내 텍스트에 명시한다. 빈 입력은 제출하지 않는다.
- `SessionErrorBanner.tsx` — `error`가 `null`이면 아무것도 렌더하지 않고, 아니면 `CODE_GUIDANCE`(`unauthorized`/`forbidden`/`session_state` → 사용자 안내, 미매핑 code는 `FALLBACK_GUIDANCE`)와 서버 원본 `message`를 `role="alert"`로 함께 표시한다. 필수 prop `onDismiss`를 받아 `role="alert"` 안의 `닫기` 버튼(`type="button"`)에 연결한다.
- `App.tsx` — 로그인한 뒤에만 붙는다([`transport-shell.md`](transport-shell.md) 「로그인 화면」). `snapshot.session.phase`로 화면을 분기한다. `entered`/`resumed`는 `GameScreen`을 렌더하며 `resumed`일 때 "재접속됨" 문구를 함께 표시한다(폭 1080px 이하이고 높이 600px 이하인 화면에서는 숨긴다). 그 전 단계는 `EntryScreen.tsx`가 맡아, `selecting`은 `CharacterList` + select `SessionPrompt`, `creating`은 `createField` `SessionPrompt`, 그 밖은 `연결 중…`을 렌더한다. `SessionErrorBanner`는 phase와 무관하게 머리글(`Header`) 아래에 항상 둔다. prompt 응답 클로저는 렌더 시점 `activePrompt.promptId`를 캡처해 `replyPrompt`로 전달한다. 배너의 `onDismiss`에는 `client.dismissError()`를 연결한다. `snapshot.status !== 'ready'`이면 `GameScreen`이 방 패널·나 패널·입력 영역의 조작에 `disabled`를 넘긴다(입력란은 비활성화하지 않는다). 선택·생성 단계의 `CharacterList`·`SessionPrompt`에는 적용하지 않는다.

## 동작

### 캐릭터 목록·선택

버전 협상(`system:ready`) 완료 후 서버가 `characterSelect`로 진입해 같은 턴에 `session:characterList{characters[]}` + select `session:prompt`를 동기로 발생시킨다. 클라는 `session:characterList` 수신 시 `characterList`를 스냅샷에 반영하고, select prompt(`kind === 'selectCharacter'`) 수신 시 phase를 `selecting`으로 전이한다. `EntryScreen`이 카드 목록과 생성 진입 버튼을 함께 렌더한다. 사용자가 카드의 '선택'을 누르면 `selectCharacter(characterId)` → `session:selectCharacter{characterId}`가 송신되고, 서버가 소유권을 검증해 `session:entered`를 발생시킨다.

### 생성 다단 대화

select prompt의 '새 캐릭터 생성' 버튼을 누르면 `option.value`(=`CREATE_SENTINEL`)가 `session:reply`로 되돌아가 서버가 `create` 서브 FSM으로 전이한다. 캐릭터 자리가 없으면 전이하지 않고 `rule_rejected` error만 보내며, 클라는 선택 화면에 남아 가진 캐릭터를 고를 수 있다([`account-character.md`](account-character.md) 「캐릭터 수 상한」). 서버가 `createField` prompt(name→gender→class→stats→weapon→alignment→race→confirm)를 순차 push하면 클라 phase가 `creating`으로 바뀌고 `SessionPrompt`가 각 단계를 왕복한다. 이름과 능력치는 글로 입력하고 나머지는 버튼으로 고른다. 단계마다 무엇을 답할지 안내한다. 이어서 누른 click은 다음 단계의 답이 되지 않게 버린다. 검증 실패 시 서버는 현재 단계를 유지하고 `session_state` error를 보내므로, 클라는 같은 prompt에 재응답할 수 있다(`SessionErrorBanner`가 "다시 입력해 주세요" 안내). confirm 단계에서 `이 캐릭터로 시작`을 눌러(값 `yes`) 완주하면 서버가 `session:entered`를 발생시킨다. 그 사이 캐릭터 자리가 찼으면 서버가 목록과 선택 prompt를 다시 보내 선택 화면으로 돌아가고, 이어서 오류를 보낸다. create 진행 필드는 서버가 기준인 값(`createProgress`)이며 클라가 상태를 왕복 보관하지 않는다.

### 진입·재개 전이

`session:entered` 수신 시 phase를 `entered`, `status`를 `ready`로 전환하고 `GameScreen`을 표시한다. `session:resumed`(재연결 재바인드) 수신 시 phase를 `resumed`로 전환하고 같은 화면에 "재접속됨" 문구를 함께 표시한다(낮고 좁은 화면에서는 숨긴다. [`transport-shell.md`](transport-shell.md#글쓰기-칸)). `resumed` 처리는 "재개된 캐릭터로 게임 셸에 복귀"까지이며, [`session-lifecycle.md`](session-lifecycle.md)(E3-3)가 command 상태 rebind와 재개 신호만 제공하므로 단절 구간 이벤트 리플레이·월드 스냅샷 복원은 하지 않는다.

### 에러 표면화

`error{code, message}` 수신 시 `lastError`를 스냅샷에 반영하고 `SessionErrorBanner`가 code별 안내와 서버 message를 표시한다. `unauthorized`는 캐릭터 소유권 실패에 대한 권한 안내("해당 캐릭터에 대한 권한이 없습니다."), `forbidden`은 권한 안내("권한이 없습니다."), `session_state`는 재입력 안내로 구분하며, 미매핑 code는 일반 오류 안내로 폴백한다. 에러는 phase 전이가 아니라 오버레이 배너이므로 진행 중 흐름 위에 겹쳐 표시된다.

**오류 수명** — `packages/client/src/transport/errorLifetime.ts`의 `ERROR_LIFETIME`이 서버 `ErrorCode`마다 수명을 정한다. `unauthorized`·`forbidden`은 `sticky`(사용자가 닫거나 새 sticky 오류가 올 때까지 유지), 나머지 7개 코드는 `transient`(다음 성공 조작이 지움)다.

**해제 이벤트 집합** — 같은 파일의 `CLEARS_TRANSIENT_ERROR`가 서버 이벤트 타입마다 transient 오류를 지우는지 정한다. 지우는 이벤트는 자신의 조작이 성공했다는 신호인 11종이다: `world:room`·`session:prompt`·`session:entered`·`session:resumed`·`progress:trained`·`progress:studied`·`combat:attacked`·`item:gotGold`·`item:got`·`inventory:added`·`inventory:snapshot`. 줍기·소지품 이벤트 4종은 본인 조작(줍기·소지품 조회·진입)의 결과로만 온다([protocol-events.md](protocol-events.md)). 제외 근거: `world:presence`·`chat:said`·`combat:observed`는 다른 플레이어가 일으킨 통지라 자신의 조작 결과가 아니고, `character:stats`는 재생 틱 등 조작과 무관한 경로에서도 오는 동기화다(공격 성공은 함께 오는 `combat:attacked`가 해제를 맡는다). 배운 주문 목록 `character:spells`도 입장, 연마, 전수에 딸려 오는 동기화라 해제하지 않는다(연마 성공은 함께 오는 `progress:studied`가 맡는다). `world:room`은 본인 조작 응답만이 아니다. 같은 방에서 다른 플레이어가 몬스터를 처치하거나 전투 tick에서 몬스터가 죽어도 그 방 점유자 전원이 몬스터가 빠진 `world:room`을 받는다([combat.md](combat.md) §프로덕션 연결의 "방 전파(#186)"). 클라이언트는 출처를 구분하지 않으므로 이때도 일시 오류 배너가 지워진다. 방 상태가 새 스냅샷으로 확정된 뒤라 직전 거부 사유가 더는 현재 화면을 설명하지 못한다고 보고 의도적으로 허용한다(D9). 회귀 고정은 `wsClient.lastError.test.ts`의 C8b가 맡는다. C8b는 `combat:observed` 뒤에 오는 `world:room`이 배너를 지우는지 확인한다. 예외는 `refresh: true`를 단 `world:room`이다. 월드 틱이 배회 몬스터 등장·퇴장이나 scavenge로 방을 바꿔 점유자에게 다시 보내는 스냅샷인데, 틱은 플레이어 조작과 무관하게 수시로 일어나므로 이동 거부 직후 숨은 몬스터가 스폰되기만 해도 배너가 사라지게 된다. 그래서 이 스냅샷은 방 목록만 교체하고 일시 오류는 남긴다. 판정은 이벤트 단위 함수 `clearsTransientErrorOn(event)`가 맡고(타입 분류표 위에 `refresh` 예외를 얹는다), 회귀 고정은 C9·C9b가 맡는다. `system:hello`·`system:reload`·`debug:echo:result`·`session:characterList`·`error`도 해제하지 않는다. `WsClient.dispatch`는 이벤트를 먼저 반영한 뒤 `clearsLastErrorOn(error, event)`가 참이면 `lastError`를 지운다. 이 함수는 sticky 오류면 거짓이고, 보통의 transient 오류면 `clearsTransientErrorOn`을 따른다. `lastError`가 없거나 지우지 않을 오류면 세션 객체를 바꾸지 않는다.

**성공해도 남는 알림** — `WsClient.holdNotice(message)`는 `rule_rejected` 오류에 `heldOnSuccess` 표시를 달아 건다. 표시는 클라이언트에만 있고 와이어에는 없다. 지금은 명령 대기열이 찼다는 배너만 쓴다([`command-aliases.md`](command-aliases.md) §실행). 해제 이벤트 가운데 `session:entered`·`session:resumed`로만 지워진다. 그래서 다시 연결한 뒤 캐릭터를 고르는 화면(`session:prompt`)에서는 남고, 그동안에도 닫을 수 있다. 대기열이 새 줄을 받으면 `clearHeldNotice()`가 이 알림만 지우고 다른 오류는 건드리지 않는다. 새 오류로 바뀌고 sticky 오류를 덮지 않는 것은 다른 transient 오류와 같다. 회귀 고정은 `wsClient.heldNotice.test.ts`가 맡는다.

**교체 규칙** — 새 `error`가 오면 transient는 sticky를 덮어쓰지 않고, 그 밖에는 새 오류로 교체한다(transient 뒤 transient는 최신 값, sticky 뒤 새 sticky는 교체). 두 표는 각각 `Record<ErrorCode, ErrorLifetime>`·`Record<ServerEvent['type'], boolean>`로 선언되어, 공유 프로토콜에 코드나 이벤트 타입이 추가되면 분류하기 전까지 `tsc`가 실패한다(분류 누락의 컴파일 강제).

**닫기 조작** — 배너의 `닫기` 버튼은 `WsClient.dismissError()`를 호출해 코드(transient·sticky)와 무관하게 `lastError`를 지운다. `lastError`가 이미 없으면 구독자에게 알리지 않는다.

**전송 계층 오류를 배너에 띄우지 않는 근거** — 스냅샷의 `errors`(send/receive-validation·parse·not-connected·socket)는 개발 진단 채널이다. 연결 상태는 `ConnectionStatus`가 따로 보여 주며, 배너에 합치려면 서버 `ErrorCode`와 클라이언트 오류 타입을 하나의 표시 모델로 합쳐야 한다. 그래서 배너는 서버 `error` 이벤트와 클라이언트가 만든 명령 거부·알림만 다룬다.

### 계약 검증 (`e2e/transport.spec.ts`)

전송 왕복 e2e(E9-1 담당, G4 기준 검증)는 진입이 사용자 조작 기반으로 바뀐 뒤 캐릭터 목록 도착을 기다렸다가 시드 캐릭터의 '선택' 버튼을 클릭해 `ready` 도달을 단언한다. autoSelect 제거로 클릭 없이는 `session:entered`가 발생하지 않으므로, 이 선택 단계가 e2e 진입 경로의 필수 단계다.

## 제약사항

- **재연결 시 세션 phase 미초기화** — `connect`/`disconnect`/`reconnect`는 `status`만 바꾸고 `session.phase`/`activePrompt`/`characterList`/`characterId`와 최상위 `room`을 리셋하지 않는다(`lastError`는 위 수명 규칙에 따라 해제 이벤트나 닫기로만 지워진다). `entered`에서 재연결하면 새 소켓이 연결되는 동안 stale 셸이 유지되지만, 출구 버튼과 명령 제출은 `status`가 `ready`에 도달하기 전까지 비활성이라 이 구간의 `not-connected`·`InvalidStateError` 송신 경로는 닫혔다.

  **E11 이후 남은 영향** — 방 패널 도입으로 잔존 상태가 조작 가능한 접점이 됐다. (a) `ready` 이후 stale 출구: 재연결된 새 세션이 `ready`에 도달했지만 서버가 미해석 방이라 `world:room` 이벤트를 생략하면, 직전 방의 출구 버튼이 활성으로 남아 그 방에서만 유효한 방향으로 `world:move`가 나간다. (b) stale `characterId`는 `RoomPanel`의 본인 제외가 엉뚱한 점유자를 지우게 만든다. (c) 선택·생성 단계(`CharacterList` 선택, `SessionPrompt` 응답)는 미연결 송신을 막지 않으며, 이때 생기는 `not-connected`는 진단 채널(`errors`)에만 쌓이고 화면에 드러나지 않는다. 여전히 `ConnectionStatus`가 실제 연결 상태를 독립 렌더하고 서버가 방향을 최종 판정하므로 치명적이지는 않으나, 단절 구간 상태 복원(#116·E3-3 재연결 에픽)이 닫아야 할 항목이다.
- **class/race 원시 코드** — 카드 표시는 카탈로그 없이 원시 정수 코드다. 생성은 이름이 적힌 버튼으로 고른다. 코드→이름 카탈로그·직업/종족 콘텐츠 이식은 E6 담당이다.
- **진입 뒤 화면은 다루지 않는다** — 개요의 문서들이 담당한다.
- **선택·만들기 화면의 모양은 아직 최소다** — 토큰과 기본 요소만 입혔다. 새 화면은 [`DESIGN.md`](../../DESIGN.md)의 3단계다.
- **서버 세션 FSM 로직 소비만** — 선택/생성/검증 규칙·전이의 기준은 [`auth-session.md`](auth-session.md)이며, 이 토픽은 select prompt `options`를 채우는 seam만 건드린다. 클라는 그 FSM이 push하는 prompt/이벤트를 렌더할 뿐 진입 규칙을 재정의하지 않는다.
