# 세션 진입 플로우 (E10-1)

> 로그인한 사람이 캐릭터를 고르고, 한 화면에서 만들고, 지우고, 게임에 들어가기까지의 클라이언트 화면이다. 서버의 규칙과 전이는 재현하지 않고 `shared/protocol` 계약만 쓴다.

## Overview

협상(`system:ready`)을 마치면 서버가 `session:characterList`를 보내고 클라이언트는 선택 화면을 연다. 사용자는 한 줄을 눌러 들어가거나(`session:selectCharacter`), 확인하는 글을 치고 지우거나(`session:deleteCharacter`), 만들기 화면에서 모두 고른 뒤 한 번에 만든다(`session:createCharacter`). 서버가 `session:entered`(새로 들어감)나 `session:resumed`(재개)를 보내면 게임 화면(`GameScreen`)으로 바뀐다.

만들기 화면을 열고 닫는 것은 클라이언트의 상태일 뿐이다. 서버는 화면이 열렸는지 모른다.

다른 문서가 맡는 것은 다음과 같다.

- 접속, 버전 협상, 로그인 화면, 모듈 목록과 로그: [`transport-shell.md`](transport-shell.md)
- 서버의 세션 상태와 진행 제한: [`auth-session.md`](auth-session.md)
- 이름, 상한, 능력치, 삭제의 규칙: [`account-character.md`](account-character.md)
- 재연결과 재개: [`session-lifecycle.md`](session-lifecycle.md)
- 들어간 뒤의 화면: [`world-view.md`](world-view.md), [`social-chat-ui.md`](social-chat-ui.md)
- 색, 크기, 배치: [`DESIGN.md`](../../DESIGN.md)

## Structure / Schema

### 전송 상태 (`packages/client/src/transport/wsClient.ts`)

`WsClientSnapshot.session`이 진입 상태를 담는다. 전송 상태 `status`(`disconnected`…`ready`)와 따로 바뀐다.

| 필드 | 내용 |
|---|---|
| `phase` | `connecting`, `negotiating`, `selecting`, `entered`, `resumed`. `isInGame(phase)`는 뒤의 둘이면 참이다 |
| `characterList` | 마지막으로 받은 목록 |
| `lastError` | 마지막 오류나 거절. 어디에 어떻게 보일지는 코드와 화면이 정한다(§에러 표면화) |
| `awaitingReply` | 들어가기, 만들기, 삭제의 답을 기다리는 중인지. 한 번에 하나만 보내므로 상관 키를 싣지 않고, 어떤 오류든 답으로 본다. 끊기면 거짓이 된다 |
| `nameRejection` | 서버가 이름을 거부한 까닭. 거부마다 새 객체다. 다시 보내거나 게임에 들어가면 `null`이고 재연결해도 남는다 |
| `characterId` | 내 캐릭터의 id. `session:entered`나 `session:resumed`가 정하고 방 패널이 본인을 뺄 때 쓴다 |

명령 메서드는 `selectCharacter`, `createCharacter`, `deleteCharacter`다. 모두 `send()`의 스키마 검증을 거치고, 보냈을 때만 답을 기다린다.

**층 경계 규칙**: 스냅샷의 최상위는 전송 상태와 서버가 기준인 월드 스냅샷(`room` 등)이고, `session`은 진입 상태다. 진입에 속하지 않는 서버의 상태는 최상위에 둔다.

### 화면 (`packages/client/src/components`, `App.tsx`)

| 파일 | 하는 일 |
|---|---|
| `App.tsx` | 로그인한 뒤에만 붙는다. `phase`로 게임 화면과 진입 화면을 가르고, 마지막 오류와 로그아웃 실패를 두 화면에 넘긴다. 만들던 내용을 갖는다 |
| `EntryScreen.tsx` | 만들기 화면, 선택 화면, `연결 중…` 가운데 하나를 보이고, 오류와 거절을 본문의 위쪽 끝에 겹친다. 만들기를 닫을 때의 초점도 맡는다 |
| `CharacterSelect.tsx`, `DeleteConfirm.tsx` | 선택 화면과 삭제를 확인하는 칸 |
| `CharacterCreate.tsx` | 만들기 화면. 라디오 묶음은 `ChoiceGroup.tsx`, 능력치는 `StatPicker.tsx`, 고른 내용은 `DraftSummary.tsx`가 그린다 |
| `characterDraft.ts` | 만들던 내용의 모양, 처음 값, 덜 고른 칸, 보낼 내용을 정하는 순수 함수 |
| `useCharacterDraft.ts` | 화면을 열었는지와 만들던 내용을 들고, 버릴 때를 정한다 |
| `AwaitingButton.tsx` | 답을 기다리는 동안 `aria-disabled`로 막는 버튼. `disabled`로 막으면 초점을 잃어 거부된 뒤 키보드로 이어 갈 수 없다. 더블클릭과 누르고 있는 Enter는 한 번으로 본다 |

`resumed`면 게임 화면에 「재접속됨」을 함께 보인다. 폭 1080px 이하이고 높이 600px 이하인 화면에서는 숨긴다([`transport-shell.md`](transport-shell.md#글쓰기-칸)).

## Behavior

### 선택 화면

- 줄마다 이름, 레벨, 직업과 칭호, 종족이 있고 줄 전체가 들어가는 버튼이다. 목록이 비면 `아직 캐릭터가 없습니다.`를 보인다.
- 줄의 오른쪽 끝에 `삭제` 버튼이 따로 있다. 누르면 그 줄 아래에 확인 칸이 열리고, 글이 정확히 `찐짜로`일 때만 `삭제`가 눌린다. 한 번에 한 줄만 연다. `그만두기`나 Esc로 닫으면 초점이 그 줄의 `삭제` 버튼으로 돌아간다. 지워져 줄이 사라지면 초점은 제목으로 간다.
- 맨 아래의 `새 캐릭터 만들기`는 캐릭터가 다섯이면 누를 수 없고 `캐릭터는 다섯까지 만들 수 있습니다.`를 보인다.
- 연결되지 않은 동안에는 들어가기와 삭제를 누를 수 없다.

### 만들기 화면

- 이름, 성별, 직업, 종족, 능력치, 무기, 성향을 한 화면에서 고른다. 처음에는 고른 것이 없고 능력치만 12, 10, 12, 10, 10이다.
- 능력치는 `-`와 `+`로 바꾼다. 정한 값과 종족 보정을 더한 값, 남은 점수를 함께 보인다. 점수가 남아도 만들 수 있다.
- `고른 내용`에 이름과 고른 것, 그 직업의 칭호와 칭호마다 시작하는 레벨을 보인다. 덜 고른 칸이 있으면 시작 버튼 대신 `이름, 직업을 정해 주세요.`처럼 남은 칸을 적는다.
- 이름은 서버와 같은 함수(`checkCharacterName`)로 치는 동안 판정해 까닭을 이름 칸 아래에 보인다. 이미 있는 이름인지는 보낸 뒤 서버가 알린다. 그때 초점이 이름 칸으로 가고 다른 칸은 그대로다. 이름을 고치면 까닭이 사라진다.
- 연결되지 않았거나 답을 기다리는 동안에는 시작 버튼만 막힌다. 고르는 칸은 쓸 수 있다.
- 머리글의 `돌아가기`로 나간다. 고른 내용은 남는다.
- 열면 초점이 제목으로, 닫으면 `새 캐릭터 만들기`로 간다. 그 버튼을 누를 수 없으면 선택 화면의 제목으로 간다. 그사이 다른 곳으로 옮긴 초점은 빼앗지 않는다.

### 만들던 내용

`App`이 갖고 있어 재연결해도 만들기 화면과 고른 내용이 그대로다. 새로고침하면 사라진다.

| 일 | 만들던 내용 | 화면 |
|---|---|---|
| 게임에 들어감(다른 캐릭터로 들어가도) | 버린다 | 게임 화면 |
| 로그아웃 | 버린다 | 로그인 화면 |
| 받은 목록에, 보낼 때 없던 그 이름의 캐릭터가 있음 | 버린다 | 선택 화면 |
| 받은 목록이 다섯임 | 남긴다 | 선택 화면. 하나를 지우면 이어서 만든다 |

셋째 줄은 만들어졌는데 들어가지 못한 경우다. 서버가 만든 뒤 진입에 실패해 목록을 보냈거나, 답을 받기 전에 끊겼다가 다시 연결했을 때다. 만들기 화면에 머물면 다시 눌렀을 때 자기 캐릭터의 이름이 이미 있는 이름이라고 거부된다. 이름을 고쳤고 앞서 보낸 이름으로 만들어지지 않은 것을 알면 그 이름은 더 견주지 않는다. 답을 기다리거나 끊긴 동안에는 아직 모르므로, 답을 받거나 다시 연결해 목록을 볼 때까지 견준다.

### 진입과 재개

`session:entered`를 받으면 `phase`가 `entered`, `status`가 `ready`가 된다. `session:resumed`는 `phase`가 `resumed`가 되는 것만 다르다. 끊긴 동안의 이벤트는 다시 보내지 않는다.

`status`가 `ready`가 아니면 게임 화면의 방 패널, 나 패널, 입력 영역의 조작을 막는다. 입력란은 막지 않는다.

머리글의 `재연결`은 더블클릭해도 한 번만 다시 연결한다. 좁은 화면에서는 끊긴 모양의 연결 아이콘이 같은 일을 한다([`transport-shell.md`](transport-shell.md) §연결 아이콘).

### 에러 표면화

`error{code, message}`와 클라이언트가 만든 거절(`WsClient.rejectLocally`)은 마지막 하나가 `lastError`에 남는다. 게임 규칙에 따른 거절(`rule_rejected`)은 고장이 아니라 게임의 답이라, 게임 중에는 오류 배너로 띄우지 않고 로그에 남긴다. 로그를 가리는 지도가 넓은 화면에 열려 있으면 지도 위에도 안내로 보인다. 표에서 처음 맞는 줄을 따른다.

| 코드 | 화면 | 보이는 곳 | 모양 |
|---|---|---|---|
| `rule_rejected` | 진입 전 | 진입 화면의 본문 위에 겹침 | 안내, `role="alert"` |
| `rule_rejected` | 게임, 넓은 화면에서 지도가 열림 | 로그의 모든 탭에 `알림` 줄 + 지도의 내용 위에 겹침 | 안내, `role` 없음 |
| `rule_rejected` | 게임, 그 밖 | 로그의 모든 탭 | `알림` 줄 |
| 그 밖의 코드 | 진입 전 | 진입 화면의 본문 위에 겹침 | 오류 |
| 그 밖의 코드 | 게임, 넓은 화면에서 지도가 열림 | 로그의 `전체` 탭에 `알림` 줄 + 지도의 내용 위에 겹침 | 오류 |
| 그 밖의 코드 | 게임, 그 밖 | 로그의 `전체` 탭에 `알림` 줄 + 로그 스크롤 칸의 맨 위에 겹침 | 오류 |

- **안내**는 받은 문구와 `닫기`만 있다. 넓은 화면에서는 지도가 열려 있어도 로그의 새 줄이 읽히므로 지도 위의 안내에는 `role`을 두지 않는다.
- **오류**는 붉은 배너이고 `role="alert"`다. 코드별 안내와 서버의 문구를 함께 보인다. `unauthorized`는 「해당 캐릭터에 대한 권한이 없습니다.」, `forbidden`은 「권한이 없습니다.」, `session_state`는 다시 입력하라는 안내이고 나머지는 「오류가 발생했습니다.」다.
- 로그아웃 실패는 그 밖의 코드와 같은 자리에 오류 모양으로 보인다. 오류나 안내와 함께 뜨면 로그아웃 실패가 위다.
- 휴대폰의 전체 화면 지도를 연 동안에는 거절과 오류가 지도 뒤에 있다. 닫으면 거절은 로그에, 오류는 로그 위에 보인다.
- 진입 전에 받은 거절은 게임에 들어간 뒤 로그의 `전체` 탭에만 받은 순서대로 `알림` 줄로 있다. `전투`, `대화` 탭에는 없고 그 탭의 새 글로도 세지 않는다. 진입 전인지는 받을 때 정해 이벤트에 적으므로(`LoggedEvent.beforeEntry`) 재연결해 다시 들어가도 바뀌지 않는다.
- 이름 거부(`session:nameRejected`)는 이름 칸 아래에 보인다.

모양과 `role`은 `components/errorLook.ts`가 정한다. 겹치는 자리와 크기는 [`transport-shell.md`](transport-shell.md#오류-배너와-안내), 색은 [`DESIGN.md`](../../DESIGN.md)의 "오류 배너와 안내"에 있다.

**오류 수명** — `packages/client/src/transport/errorLifetime.ts`의 `ERROR_LIFETIME`이 서버 `ErrorCode`마다 수명을 정한다. `unauthorized`·`forbidden`은 `sticky`(사용자가 닫거나 새 sticky 오류가 올 때까지 유지), 나머지 7개 코드는 `transient`(다음 성공 조작이 지움)다.

**해제 이벤트 집합** — 같은 파일의 `CLEARS_TRANSIENT_ERROR`가 서버 이벤트 타입마다 transient 오류를 지우는지 정한다. 지우는 이벤트는 자신의 조작에 답이 왔다는 신호다. `world:room`·`session:nameRejected`·`session:entered`·`progress:trained`·`combat:attacked`·`item:got` 등이고 전체 목록은 코드의 표가 기준이다. 줍기·소지품 이벤트 4종(`item:gotGold`·`item:got`·`inventory:added`·`inventory:snapshot`)은 본인 조작(줍기·소지품 조회·진입)의 결과로만 온다([protocol-events.md](protocol-events.md)). 제외 근거: `world:presence`·`chat:said`·`combat:observed`는 다른 플레이어가 일으킨 통지라 자신의 조작 결과가 아니고, 배회 몬스터의 등장과 퇴장 `world:wandered`는 월드 틱이 일으킨 통지다. `character:stats`는 재생 틱 등 조작과 무관한 경로에서도 오는 동기화다(공격 성공은 함께 오는 `combat:attacked`가 해제를 맡는다). 배운 주문 목록 `character:spells`도 입장, 연마, 전수에 딸려 오는 동기화라 해제하지 않는다(연마 성공은 함께 오는 `progress:studied`가 맡는다). 싸움 상태 `combat:state`도 진입, 명령, 틱에 딸려 오는 동기화라 해제하지 않는다. `world:room`은 본인 조작 응답만이 아니다. 같은 방에서 다른 플레이어가 몬스터를 처치하거나 전투 tick에서 몬스터가 죽어도 그 방 점유자 전원이 몬스터가 빠진 `world:room`을 받는다([combat.md](combat.md) §프로덕션 연결의 "방 전파(#186)"). 클라이언트는 출처를 구분하지 않으므로 이때도 일시 오류가 지워진다. 방 상태가 새 스냅샷으로 확정된 뒤라 직전 거부 사유가 더는 현재 화면을 설명하지 못한다고 보고 의도적으로 허용한다(D9). 회귀 고정은 `wsClient.lastError.test.ts`의 C8b가 맡는다. C8b는 `combat:observed` 뒤에 오는 `world:room`이 일시 오류를 지우는지 확인한다. 예외는 `refresh: true`를 단 `world:room`이다. 월드 틱이 배회 몬스터 등장·퇴장이나 scavenge로 방을 바꿔 점유자에게 다시 보내는 스냅샷인데, 틱은 플레이어 조작과 무관하게 수시로 일어나므로 이동 거부 직후 숨은 몬스터가 스폰되기만 해도 지도 위의 안내가 사라지게 된다. 그래서 이 스냅샷은 방 목록만 교체하고 일시 오류는 남긴다. 판정은 이벤트 단위 함수 `clearsTransientErrorOn(event)`가 맡고(타입 분류표에 `refresh` 예외를 더한다), 회귀 고정은 C9·C9b가 맡는다. `system:hello`·`system:reload`·`debug:echo:result`·`error`도 해제하지 않는다. 다만 게임 중에 받은 거절은 재연결의 `system:hello`에서 `phase`가 `negotiating`으로 돌아갈 때 함께 지운다. 이미 로그에 있어, 남기면 진입 화면의 안내로 다시 뜬다. 다른 오류와 진입 화면에서 받은 거절은 그대로 남는다. `session:characterList`는 협상 뒤 처음 온 것만 앞 연결의 일시 오류를 지운다. 선택 화면에서 온 목록은 상한 거부처럼 오류에 뒤이은 것일 수 있어 지우지 않는다. `WsClient.dispatch`는 이벤트를 먼저 반영한 뒤 `clearsLastErrorOn(error, event)`가 참이면 `lastError`를 지운다. 이 함수는 sticky 오류면 거짓이고, 보통의 transient 오류면 `clearsTransientErrorOn`을 따른다. `lastError`가 없거나 지우지 않을 오류면 세션 객체를 바꾸지 않는다.

**교체 규칙** — 새 `error`가 오면 transient는 sticky를 덮어쓰지 않고, 그 밖에는 새 오류로 교체한다(transient 뒤 transient는 최신 값, sticky 뒤 새 sticky는 교체). 두 표는 각각 `Record<ErrorCode, ErrorLifetime>`·`Record<ServerEvent['type'], boolean>`로 선언되어, 공유 프로토콜에 코드나 이벤트 타입이 추가되면 분류하기 전까지 `tsc`가 실패한다(분류 누락의 컴파일 강제).

서버의 오류는 모두 로그에 있으므로, 새 거절이 오면 일시 오류의 배너는 사라져도 그 문구를 `전체` 탭에서 읽을 수 있다. sticky 오류가 떠 있는 동안 온 거절은 `lastError`가 되지 않아 지도 위에도 뜨지 않고 로그에만 있다.

**닫기 조작** — 배너와 안내의 `닫기` 버튼은 `WsClient.dismissError()`를 호출해 코드(transient·sticky)와 무관하게 `lastError`를 지운다. `lastError`가 이미 없으면 구독자에게 알리지 않는다.

**전송 계층 오류를 배너에 띄우지 않는 근거** — 스냅샷의 `errors`(send/receive-validation·parse·not-connected·socket)는 개발 진단 채널이다. 연결 상태는 머리글의 `ConnectionStatus`(좁은 화면은 `ConnectionPlug`)가 따로 보여 주며, 배너에 합치려면 서버 `ErrorCode`와 클라이언트 오류 타입을 하나의 표시 모델로 합쳐야 한다. 그래서 배너는 서버 `error` 이벤트와 클라이언트가 만든 거절만 다룬다.

### 검증

- `e2e/characterCreate.spec.ts`, `e2e/characterSelect.spec.ts`: 가짜 서버로 만들기, 이름 거부, 재연결 뒤 이어 만들기, 삭제, 키보드만 쓰는 만들기, 폭 360px을 본다.
- `App.characterCreate.test.tsx`, `App.characterCreate.keep.test.tsx`, `App.characterSelect.test.tsx`: 화면의 동작, 만들던 내용이 남고 버려지는 때, 초점을 본다.
- `e2e/transport.spec.ts`: compose 스택의 실제 서버에서 시드 캐릭터의 줄을 눌러 `ready`에 이르는지 본다.

## Constraints

- **재연결해도 앞 연결의 상태가 남는다**: `connect`, `disconnect`, `reconnect`는 `status`를 바꾸고 답 기다리기를 그만둘 뿐, `phase`, `characterList`, `characterId`, `room`을 비우지 않는다. 진입 화면의 버튼과 게임 화면의 조작은 연결 상태를 따로 보므로 그동안 눌리지 않는다. 다만 다시 `ready`가 된 뒤 서버가 해석하지 못하는 방이라 `world:room`을 보내지 않으면 직전 방의 출구 버튼이 활성으로 남는다. 방향의 최종 판정은 서버가 한다. 단절 구간의 상태 복원은 #116이다.
- **개발용 로그인에서 만든 캐릭터로는 들어갈 수 없다**: 메모리에만 만든다.
- **상한의 문구는 글로 박혀 있다**: `MAX_CHARACTERS_PER_ACCOUNT`를 바꾸면 `CharacterSelect.tsx`와 서버 `characterRequests.ts`의 문구도 고친다.

## Decisions

| Decision | Rationale |
|---|---|
| 게임 중의 거절: 배너가 아니라 로그에 둔다 (#556) | 일상적인 답에 붉은 배너가 뜨면 고장처럼 보인다. 명령이 성공한 결과도 로그에 나오므로 답을 볼 곳이 하나다 |
| 올려 읽는 중의 거절: 새 글 버튼에 맡긴다 (#556) | 성공한 결과와 같은 방법이다. 따로 띄우면 휴대폰에서 읽던 글을 가린다 |
| 거절을 보일 입력줄 위의 한 줄: 두지 않는다 (#556) | 거절이 없을 때도 휴대폰의 글이 한 줄 준다 |
| 지도를 연 동안의 거절: 넓은 화면에서는 지도 위에도 보인다 (#556) | 지도를 보며 움직이는데 로그가 가려져, 왜 못 갔는지 알 수 없게 된다 |
| 진입 화면의 거절: 안내 모양의 배너로 보인다 (#556) | 로그가 없다. 삭제 확인 칸 옆에 두려면 화면마다 자리를 만들어야 하는데 거절은 두 가지뿐이다 |
| 진입 전에 받은 거절의 탭: 들어간 뒤 `전체` 탭에만 둔다 (#568) | 게임 중의 일이 아니라 `전투`, `대화` 탭의 내용과 맞지 않는다. 서버의 오류는 모두 로그에 있어야 하고, 진입 화면에서 닫은 안내를 다시 읽을 수 있다 |
| 진입 전인지 판정하는 때: 받을 때 정해 이벤트에 적는다 (#568) | 그릴 때 `session:entered`의 위치로 정하면 그 이벤트가 로그의 상한으로 빠진 뒤 판정이 바뀐다 |
| 진입 전 표시의 범위: 거절에만 붙인다 (#568) | 다른 이벤트의 탭은 이 표시를 쓰지 않는다 |
| 진짜 오류: 배너와 로그에 함께 둔다 (#556) | 두 번 읽히지만 드물고 놓치면 안 된다. 로그의 줄은 배너가 사라진 뒤에도 까닭을 남긴다 |
| 거절을 가르는 기준: 클라이언트가 `ErrorCode`로 가른다 (#556) | 서버는 이미 거절을 `rule_rejected`로 보낸다. 이벤트를 새로 만들면 서버의 거절 수백 곳과 프로토콜을 바꿔야 한다 |
| `lastError`: 거절도 담는다 (#556) | 지도와 진입 화면의 안내가 오류의 수명 규칙을 그대로 쓴다 |
| 재연결할 때의 거절: `system:hello`에서 지운다 (#556) | 진입 화면으로 바뀌면서 이미 로그에 있는 거절이 다시 뜨지 않게 한다 |
| 한 번에 보낸다: 단계별 대화를 없앤다 (#547) | 고친 내용을 서버의 단계와 맞출 필요가 없고, 틀린 칸만 알리면 된다 |
| 삭제도 함께: 확인하는 글까지 한 명령에 싣는다 (#547) | 대화가 삭제에만 남으면 두 방식을 모두 지켜야 한다 |
| 30분: 선택 상태의 진행 제한만 늘린다 (#547) | 인증과 협상을 마친 연결이다. 연결 수의 상한은 따로 있다 |
| 기본값 없음: 고르지 않은 채로 시작한다 (#547) | 성향은 다른 사람과 싸우는 데 대한 동의라 모르고 정해지면 안 된다. 다른 칸도 같게 한다 |
| `찐짜로`를 친다: 버튼 한 번으로 지우지 않는다 (#547) | 되돌릴 수 없고 원작도 같은 글을 묻는다 |
| 중복은 누를 때 본다: 입력하는 동안 묻지 않는다 (#547) | 요청이 늘고, 그때 비어 있어도 만들 때 다시 봐야 한다 |
