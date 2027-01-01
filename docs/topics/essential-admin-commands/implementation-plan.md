# Implementation Plan: essential-admin-commands

## Overview

계정의 역할이 `dm` 이상인 사람만 쓰는 `*방송`, `*누구`, `*제한`과, 역할을 주는 운영 도구 `ops:account`를 만든다. 서버가 세 명령을 모두 처리할 수 있게 된 다음에 입력줄을 연결하므로, 그 전까지 사용자가 보는 동작은 바뀌지 않는다. 운영 도구, 공지의 새 종류, `*방송`, `*누구`, `*제한`, 접속 끊기의 통합 시험, 입력줄, e2e, 문서의 차례로 커밋 아홉 개를 만든다.

`PROTOCOL_VERSION`은 Story 2에서 104로 한 번만 올린다. `admin:run`의 `action`과 `admin:result`의 종류는 그것을 처리하는 Story에서 하나씩 더한다. 그래서 처리기가 없는 명령이나 쓰이지 않는 export가 중간 커밋에 남지 않는다.

### 코드에서 확인한 것

코드를 읽어 확인했고 시험은 돌리지 않았다.

| 볼 곳 | 지금 | 이 계획에서 |
|---|---|---|
| 지금 `*방송`의 화면 | 세 동사는 명령표에 있는데 처리기가 없어 `debug:echo`로 나가고 `해석하지 못한 명령: <친 줄>`로 보인다(`describeSystemEvent.ts`). 스펙에 적힌 `이런 명령어는 없네요.`는 명령표에 없는 동사의 문구다 | 스펙의 목표는 "지금과 같다"이므로 지금의 문구를 기준으로 삼는다. 서버는 같은 `debug:echo:result`로 답한다 |
| 모르는 명령의 추천(`commandCorrections.ts`) | `passthrough`가 아닌 글만 권한다 | 세 동사가 명령으로 풀리면 `*누그`나 `*방송 안녕`을 친 보통 사람에게 관리 명령을 권하게 된다. `admin:run`으로 풀리는 글은 뺀다 |
| 너무 긴 줄 | `passthrough`이고 512자를 넘으면 `명령이 너무 깁니다.`로 거부한다 | 관리 명령도 같은 검사를 받게 한다. 그러지 않으면 송신 검증이 말없이 버린다 |
| 역할 비교 | `assertRole`만 있고 등급 표는 밖에서 볼 수 없다 | 같은 파일에 `outranks(actor, target)`을 더한다 |
| 캐릭터에서 계정으로 | `findActiveByName`은 `_id`와 `name`만 준다 | `findFingerProfileByName`처럼 같은 후보 규칙을 쓰는 `findAccountRefByName`을 더해 `accountId`도 얻는다 |
| 저장소를 넘기는 길 | `fingerStore`가 `index.ts` → `liveWorldWiringBundle.ts` → `liveWorldWiring.ts` → `commandRegistryDeps.ts`를 지난다 | `adminStore`도 같은 길로 넘긴다 |
| 조립 차례(`ws/plugin.ts`) | 명령 묶음(200행)을 `resolveDisconnect`(225-235행)보다 먼저 만든다 | `resolveDisconnect`를 앞으로 옮긴다. 그것이 쓰는 registry, lifecycle port, connections는 이미 그보다 앞에 있다 |
| 게임에 들어가는 중인 접속 | 들어가는 처리가 DB를 기다린 뒤 `ctx.closed`를 보고 등록을 그만둔다(`fsm/worldEntry.ts:75-79`, `characterRequests.ts:47,53,101`). 그런데 `ctx.closed`는 소켓의 `close` 이벤트에서만 선다 | 끊을 때 그 계정의 모든 접속에 `ctx.closed = true`를 먼저 세운 다음 닫는다. 그러면 기다리던 진입이 등록까지 가지 못한다 |
| 쉰 시간 | 처리된 명령만 idle 타이머를 다시 건다(`ws/gameFrame.ts:206`, `ws/sessionLifecycle.ts:97`) | 타이머를 거는 두 곳에서 `ConnectionContext`에 시각을 적는다. 화면이 스스로 보내는 명령도 지금의 idle 판정처럼 명령으로 센다 |
| 끊긴 사람의 화면 | 자동 재접속이 없다. `재연결`을 누르거나 새로 고치면 업그레이드가 거절되고, `SessionGate`가 세션을 다시 물어 로그인 화면으로 간다 | 클라이언트는 바꾸지 않는다. 문서에 지금 동작대로 적는다 |

### 정한 것

| 항목 | 결정 |
|---|---|
| 제한을 판정하는 차례 | 문법, 없는 캐릭터, 자기 계정, 역할, 지금 상태. 풀 때도 역할을 본다 |
| 권한 없는 답 | `echo.ts`의 답 만드는 함수를 함께 쓴다. 모양이 갈라질 수 없다. `id`가 있으면 `correlationId`를 싣는 것도 같다 |
| 인자가 틀린 권한 없는 시도 | 역할을 먼저 본다. 인자의 거부 문구는 역할을 통과한 사람에게만 나간다 |
| 레인이 가득 찼을 때 | 그 자리에서는 역할을 알 수 없다. 권한 없는 답과 같은 답을 주고 `failed`로 기록한다 |
| 차례가 왔을 때 친 사람이 이미 나갔으면 | 실행하지 않고 `failed`로 기록한다. 막힌 운영자가 쌓아 둔 명령도 여기서 멈춘다 |
| 계정 문서가 없을 때 | 읽지 못한 것으로 보고 `error{internal}`, `failed` |
| 새 종결 사유 | `DisconnectReason`에 `'restricted'`를 더한다. 저장과 퇴장 공지는 `quit`과 같다 |

### 모든 Story에 걸리는 검사

아래를 이 차례로 돌린다. `shared`를 먼저 빌드해야 하므로 `pnpm build`가 맨 앞이다. 아래에서 "전체 검사"라고 적은 것이 이것이다.

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
pnpm knip
```

- Vitest는 없는 파일을 적어도 통과하므로, 파일을 골라 돌린 때는 출력의 `Test Files` 수가 적어 둔 수와 같은지 본다.
- "RED 확인"은 시험을 먼저 쓰고 고치기 전에 실패하는 것을 본 뒤, 실패한 시험의 이름과 까닭을 Story 보고에 적는 것이다.
- "바꾼 파일의 서식"은 그 Story에서 만들거나 고친 `packages/` 아래의 파일을 모두 적어 `pnpm exec prettier --check`를 돌린 것이다.
- dev DB를 초기화하는 e2e(`layout`, `attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`, `channelFilter`, `characterSelect`, `clientBundle`, `commandLog`, `leakCheck`, `transport`)는 로컬에서 돌리지 않는다. CI가 돌린다.
- 파일은 800줄을 넘기지 않는다. 지금 큰 파일은 `describeEvent.ts`(714줄), `liveWorldWiring.ts`(680줄), `router.ts`(627줄)이므로 여기에는 연결하는 줄만 더한다.
- 함께 진행하는 `favorite-command-buttons`가 `SuggestionBar.tsx`, `InputArea.tsx`, `GameScreen.tsx`, `App.tsx`, `SettingsPanel.tsx`, `DESIGN.md`, `docs/specs/transport-shell.md`를 고친다. 이 계획은 그 파일을 고치지 않는다.

## Spec Reference
> Based on: `docs/topics/essential-admin-commands/spec.md`

| 목표 | Story |
|---|---|
| G1 `dm` 이상만, 나머지는 지금과 같은 화면 | 3, 7 |
| G2 `*방송` | 2, 3, 7, 8 |
| G3 `*누구` | 4, 7, 8 |
| G4 `*제한` | 5, 6, 7 |
| G5 모든 시도를 기록 | 3, 4, 5 |
| G6 역할은 운영 도구로만 | 1 |
| 기준 문서(§3.8) | 9 |

## Story List

### [x] Story 1: 역할을 보고 바꾸는 운영 도구
- **Type**: tdd
- **Goal**: `ops:account show`와 `ops:account role`로 캐릭터가 속한 계정의 역할과 상태를 보고, 역할을 바꾼다.
- **Tasks**:
  - [x] T1.1 — 저장소 조회와 운영 도구의 시험을 먼저 쓰고 실패를 확인한다
    - 새 파일 `packages/server/src/repo/characterRepository.accountRef.test.ts`. 견본은 `characterRepository.finger.test.ts`다. 대소문자 후보의 차례, 삭제된 캐릭터, 없는 이름, 돌려주는 필드가 `_id`, `name`, `accountId`뿐인지를 본다
    - 새 파일 `packages/server/src/ops/accountCli.test.ts`, `accountCli.order.test.ts`. 견본은 `houseCli.test.ts`, `houseCli.order.test.ts`, `houseCli.testutil.ts`다
    - `show`: 역할과 상태를 보인다. 막힌 계정도 본다
    - `role`: `--yes`가 없으면 앞뒤 역할을 미리 보이고 종료 코드 1이며 쓰지 않는다. 있으면 쓰고 0이다. 이미 그 역할이면 거부한다
    - 거부: 없는 캐릭터, 대소문자만 다른 이름, `builder`, 모르는 역할, 모자라거나 남는 인자, 이름 자리의 접속 문자열
    - 모든 출력에 계정 id와 이메일이 없다
    - 차례: 인자가 틀리면 env를 읽거나 연결하지 않는다
  - [x] T1.2 — CharacterRepository에 findAccountRefByName을 더한다
    - `findByNameCandidates`를 함께 쓴다. 이름 규칙을 두 번 적지 않는다
  - [x] T1.3 — ops:account의 인자 해석, 본체, 진입점을 만든다
    - 새 파일 `packages/server/src/ops/accountArgs.ts`, `accountCli.ts`, `accountMain.ts`. 견본은 `houseArgs.ts`, `houseCli.ts`, `houseMain.ts`다
    - `selectCommand`, `parseCharacterName`, `preview`, `reportRejection`, `runConnected`를 쓴다. 온전한 이름인지는 `requireCharacterId`와 같은 규칙으로 본다. 그 함수는 id만 주므로 `accountId`를 얻는 조회를 그대로 넘길 수 있게 좁게 고치거나, 찾은 이름을 다시 견준다
    - 쓰기는 `AccountRepository.updateRole`이다. 서버가 떠 있으면 다음 관리 명령부터 적용된다고 알린다
  - [x] T1.4 — package.json 스크립트와 커버리지 제외를 더한다
    - `packages/server/package.json` 13-16행 옆: `"ops:account": "tsx --env-file-if-exists=../../.secrets/dev/.env src/ops/accountMain.ts"`
    - `packages/server/vitest.config.ts` 28-29행 옆: `src/ops/accountMain.ts`
- **Completion Criteria**:
  - [x] RED 확인: T1.1의 시험이 T1.2와 T1.3 전에 실패한다
  - [x] `pnpm --filter server exec vitest run src/repo/characterRepository.accountRef.test.ts src/repo/characterRepository.findActiveByName.test.ts src/ops/accountCli.test.ts src/ops/accountCli.order.test.ts src/ops/houseCli.test.ts`가 통과하고 `Test Files`가 5다
  - [x] 계정 id와 이메일이 stdout과 stderr 어디에도 나오지 않는 것을 시험이 본다
  - [x] `pnpm --filter server ops:account`를 인자 없이 돌리면 사용법이 나오고 DB에 연결하지 않는다
  - [x] 바꾼 파일의 서식과 전체 검사가 통과한다
- **Done**: 36e9d70782901d933057cb45627745e6ead3f087
- **Commit**: `feat(server): 계정의 역할을 보고 바꾸는 운영 도구를 더한다`
  ```
  관리 명령을 쓸 사람을 서버 밖에서만 정하게 한다. 계정 id와 이메일은
  찍지 않는다. (#533)
  ```

### [x] Story 2: 운영자 공지의 와이어와 화면
- **Type**: tdd
- **Goal**: `chat:notice`에 종류 `announcement{text}`를 더하고 `### 내용`으로 그린다. 프로토콜은 104가 된다.
- **Tasks**:
  - [x] T2.1 — 스키마와 문구의 시험을 먼저 쓰고 실패를 확인한다
    - `packages/shared/src/protocol/chatNotice.test.ts`: 1자와 512자는 통과하고 빈 글, 513자, 금지 문자, 남는 필드는 거부한다
    - `packages/client/src/components/describeSocialEvent.test.ts`: `### <내용>`이고 이름이 붙지 않는다
    - 버전 기대값: `packages/shared/src/protocol/version.test.ts:6`, `packages/shared/src/protocol/index.test.ts:93`
  - [x] T2.2 — announcement 종류를 더하고 PROTOCOL_VERSION을 104로 올린다
    - `packages/shared/src/protocol/chatEvents.ts`의 공지 유니온(157-229행)에 `chatTextSchema`를 써서 더한다
    - `packages/shared/src/protocol/version.ts` 212-215행 옆에 104의 설명을 적는다
  - [x] T2.3 — describeNotice에 문구를 더한다
    - `packages/client/src/components/describeSocialEvent.ts`. 종류를 빠뜨리면 컴파일이 막는다. 로그의 분류는 지금의 `chat:notice`와 같다
- **Completion Criteria**:
  - [x] RED 확인: T2.1의 시험이 T2.2와 T2.3 전에 실패한다
  - [x] `pnpm --filter shared exec vitest run src/protocol/chatNotice.test.ts src/protocol/chatNotice.family.test.ts src/protocol/version.test.ts src/protocol/index.test.ts`가 통과하고 `Test Files`가 4다
  - [x] `pnpm --filter client exec vitest run src/components/describeSocialEvent.test.ts src/components/GameLog.notices.test.tsx src/components/logCategory.test.ts`가 통과하고 `Test Files`가 3이다
  - [x] `grep -rnE 'PROTOCOL_VERSION = 103|PROTOCOL_VERSION\)\.toBe\(103\)' packages --include='*.ts' --exclude-dir=node_modules --exclude-dir=dist`가 출력 없이 1로 끝난다
  - [x] 바꾼 파일의 서식과 전체 검사가 통과한다
- **Done**: 0243bf0914ba662f9e40e3d646685db6e07169c2
- **Commit**: `feat(shared): 운영자 공지를 전 서버 공지의 종류로 더한다`
  ```
  보낸 사람의 이름은 싣지 않고 화면에는 내용만 보인다.
  프로토콜은 104다. (#533)
  ```

### [x] Story 3: 관리 명령의 권한, 기록과 `*방송`
- **Type**: tdd
- **Goal**: 서버가 `admin:run`을 받아 명령마다 역할을 확인하고, 모든 시도를 기록하고, `broadcast`를 접속자 모두에게 보낸다.
- **Tasks**:
  - [x] T3.1 — 스키마, 처리기, 라우터, 레인의 시험을 먼저 쓰고 실패를 확인한다
    - 새 파일 `packages/shared/src/protocol/adminCommands.test.ts`: `line`의 1자와 512자, 빈 `text`, 모르는 `action`, 남는 필드
    - 새 파일 `packages/server/src/ws/handlers/admin.test.ts`와 `admin.testutil.ts`. 견본은 `finger.test.ts`, `finger.lane.test.ts`, `finger.testutil.ts`다
    - 역할 넷: `player`와 `builder`는 막히고 `dm`과 `admin`은 지난다. 계정은 명령마다 다시 읽는다. 역할을 거둔 다음 명령은 막힌다
    - 권한 없는 답: 같은 줄을 `echoHandler`에 넣은 결과와 `toEqual`로 견준다. `id`가 있을 때와 없을 때를 모두 본다. 내용이 빈 방송도 권한이 없으면 같은 답이다
    - 방송: 보낸 사람과 잡담듣기를 끈 사람을 포함해 모두 한 번씩 받는다. 앞뒤 공백과 제어 문자를 정리한다. 정리한 뒤 비면 `무얼 방송합니까?`로 거부하고 아무에게도 보내지 않는다
    - 기록: 시도마다 정확히 한 줄이고 `event`, 계정 id, 캐릭터 id와 이름, 친 줄, 결과를 담는다. `forbidden`만 `warn`이고 나머지는 `info`다. 로거가 던져도 명령의 답은 나간다
    - 실패: 계정 읽기가 던지거나 문서가 없으면 `error{internal}`과 `failed`다. 가득 찬 레인과 이미 나간 사람은 "정한 것"의 표대로다
    - 새 파일 `packages/server/src/ws/router.admin.test.ts`(견본 `router.finger.test.ts`): 저장소가 없으면 등록되지 않는다
    - `packages/server/src/ws/commandLanes.test.ts`: 레인 수 10 → 11(106행), 이름 시험(125-140행)에 `admin`, `allStores()`(33-47행)
  - [x] T3.2 — admin:run의 스키마를 broadcast 하나로 만든다
    - 새 파일 `packages/shared/src/protocol/adminCommands.ts`. `line`은 1자부터 `CHAT_TEXT_MAX`까지, `action`은 `kind`로 갈리는 유니온, `id`는 `correlationIdFieldSchema`다. `text`는 빈 글도 받고 `CHAT_TEXT_MAX`까지다
    - `commands.ts`의 유니온(588행 옆)과 배럴 `index.ts`(333-338행 옆)에 더한다
  - [x] T3.3 — echo의 답 만드는 함수를 뽑아 함께 쓴다
    - `packages/server/src/ws/handlers/echo.ts`. 지금 `debug:echo`의 답은 바뀌지 않는다
  - [x] T3.4 — 관리 명령의 처리기와 저장소 묶음을 만든다
    - 새 파일 `packages/server/src/admin/adminStore.ts`(계정의 역할과 상태 읽기), `packages/server/src/admin/messages.ts`(서버 문구), `packages/server/src/ws/handlers/admin.ts`, `packages/server/src/ws/adminDeps.ts`
    - 레인은 `createLoggedLane`이고 열쇠는 친 사람의 캐릭터 id다. 차례가 오면 라이브 확인, 계정 읽기, `assertRole(account, 'dm')`, 명령의 판정, 기록, 답의 차례로 한다
    - `RoleError`만 권한 없음으로 바꾼다. 다른 오류를 권한 없음으로 삼키지 않는다
    - 기록에는 `event: 'admin.command'`를 넣는다. 필드 이름은 상수로 두지 않고 처리기 한 곳에서만 만든다
    - 방송은 `worldNotice.ts`에 더한 `announcementNotice(text)`를 `broadcastWorldNotice`에 `refuseNoBroadcast: false`로, `exclude` 없이 넘긴다
  - [x] T3.5 — adminStore와 처리기를 조립에 잇는다
    - `index.ts`(265행 옆, 계정 저장소는 87행) → `liveWorldWiringBundle.ts`(112행) → `liveWorldWiring.ts`(173, 649행) → `commandRegistryDeps.ts`(64, 139행) → `router.ts`(`GameCommandDeps`는 206행 근처, 등록은 411행 근처)
    - `commandLanes.ts`의 후보에 `admin`을 더한다
    - `mongoSocketHarness.testutil.ts` 114행의 옵션에 `adminStore`를 더한다. Story 3의 시험이 쓰지 않으면 Story 6에서 더한다
  - [x] T3.6 — 낡는 주석을 고친다
    - `auth/assertRole.ts` 3-13행과 27-31행(부르는 곳이 없다는 설명), `ws/plugin.ts` 109-118행(실제 권한 어댑터는 나중이라는 설명). 권한은 처리기가 보고 `PermissionPort`는 그대로 모두 허용한다고 적는다
  - [x] T3.7 — 없는 명령의 답이 바뀌지 않았는지 확인한다
- **Completion Criteria**:
  - [x] RED 확인: T3.1의 시험이 T3.2~T3.5 전에 실패한다
  - [x] `pnpm --filter shared exec vitest run src/protocol/adminCommands.test.ts src/protocol/commands.test.ts`가 통과하고 `Test Files`가 2다
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/admin.test.ts src/ws/router.admin.test.ts src/ws/router.test.ts src/ws/router.correlationId.test.ts src/ws/commandLanes.test.ts src/ws/commandRegistryDeps.test.ts src/ws/worldNotice.test.ts src/auth/assertRole.test.ts`가 통과하고 `Test Files`가 8이다
  - [x] 없는 명령의 답이 그대로다: `router.test.ts`와 `router.correlationId.test.ts`의 `debug:echo` 기대값을 고치지 않고 통과한다
  - [x] 권한 없는 답을 `echoHandler`의 결과와 견주는 시험이 `id`가 있을 때와 없을 때 모두 있다
  - [x] `ok`, `rejected`, `forbidden`, `failed`마다 로그의 수준과 필드를 보는 시험이 있다
  - [x] 바꾼 파일의 서식과 전체 검사가 통과한다
- **Done**: d930fcd9f1088605ef39c1c9fa9c0633e7a8fd9e
- **Commit**: `feat(server): 관리 명령의 권한과 기록을 두고 전원 공지를 보낸다`
  ```
  명령마다 계정의 역할을 읽어 dm 이상만 처리한다. 권한이 없으면 없는
  명령과 같은 답을 주고, 모든 시도를 로그 한 줄로 남긴다. (#533)
  ```

### [x] Story 4: `*누구`의 결과와 표
- **Type**: tdd
- **Goal**: `users`에 접속자마다 레벨, 직업, 이름, 투명 여부, 방, 쉰 시간, 끊김을 답하고, 지금의 `누구` 표와 같은 방식으로 그린다.
- **Tasks**:
  - [x] T4.1 — 시각, 목록, 결과, 표의 시험을 먼저 쓰고 실패를 확인한다
    - 새 파일 `packages/shared/src/protocol/adminEvents.test.ts`: 음수나 소수인 초, 모르는 종류, 남는 필드를 거부한다. 접속 주소나 마지막 명령을 실을 자리가 없다
    - `packages/server/src/ws/sessionLifecycle.test.ts`와 새 파일 `packages/server/src/ws/gameFrame.lastCommand.test.ts`: 진입과 재개, 처리된 명령에서 시각이 바뀐다. 잘못된 프레임, 유량 제한에 걸린 프레임, ping에서는 바뀌지 않는다. idle 타이머를 다시 거는 때와 같은지 함께 본다
    - 새 파일 `packages/server/src/ws/adminSessions.test.ts`: 들어온 차례, 끊겨 기다리는 사람, 가짜 시계로 잰 초(내림)
    - `packages/server/src/ws/handlers/admin.test.ts`: 숨은 사람, 투명한 사람, `dmInvisible`인 사람이 모두 나온다. 운영자가 눈이 멀어도 나온다. 권한이 없으면 목록을 만들지 않는다. 방을 찾지 못한 사람이 있어도 나머지가 나온다
    - 새 파일 `packages/client/src/components/describeAdminEvent.test.ts`: 머리, 구분선, 투명 표시, `끊김`, 쉰 시간, 긴 이름, 한 명일 때. 견본은 `describeWhoEvent.test.ts`다
    - 타입이 강제하는 표의 기대값: `combatLogFilter.test.ts:148`, `streamChannel.test.ts:68`, `errorLifetime.test.ts:67`, `test/serverEventSamples.social.testutil.ts:42`
  - [x] T4.2 — users 동작과 admin:result의 users 종류를 더한다
    - `adminCommands.ts`, 새 파일 `packages/shared/src/protocol/adminEvents.ts`, `events.ts`(298행 옆), 배럴
    - 사람마다 레벨, 직업, 이름, 투명 여부, 방(번호와 이름), 쉰 초, 끊김. 방을 찾지 못하면 방은 `null`이다
  - [x] T4.3 — 접속에 마지막 명령의 시각을 둔다
    - `packages/server/src/ws/connection.ts`의 `createConnectionContext()`에 자리를 더한다. `sessionLifecycle.ts`의 `armIdle`과 `gameFrame.ts:206`에서 적는다. 단조 시계(`performance.now()`)를 쓰고 시험에서 바꿀 수 있게 한다
    - 연결을 정리해도 지우지 않는다. 끊겨 기다리는 사람의 쉰 시간도 이 값으로 잰다
  - [x] T4.4 — 접속 목록을 만들어 처리기에 잇는다
    - 새 파일 `packages/server/src/ws/adminSessions.ts`. `registry.listBindings()`에서 캐릭터 id, 끊김, 쉰 초를 만든다. 이름, 레벨, 직업, 방은 라이브 레지스트리에서 읽는다
    - `plugin.ts`에서 만들어 `buildGameCommandDeps`의 새 인자로 넘긴다. `commandLanes.test.ts`의 `buildDeps`(63-68행)도 넘기게 고친다
    - 투명은 `PINVIS` 또는 `PDMINV`다. 판정은 `infoWhoCommand.ts`의 `isMarkedInWho`를 함께 쓴다
  - [x] T4.5 — 접속자 표를 그린다
    - 새 파일 `packages/client/src/components/describeAdminEvent.ts`. `describeWhoEvent.ts`처럼 고정폭 글로 만들고 `padLegacy`와 `classLabel`을 쓴다. 쉰 시간은 원본처럼 `분:초`다
    - `describeEvent.ts`의 연결, `GameLogRow.tsx`의 `MULTILINE_EVENT_TYPES`, `combatLogFilter.ts`(183행 근처), `logCategory.ts`(151행 근처), `transport/errorLifetime.ts`(109행 근처). 분류와 오류 수명은 `info:result`의 `누구`와 같게 한다
- **Completion Criteria**:
  - [x] RED 확인: T4.1의 시험이 T4.2~T4.5 전에 실패한다
  - [x] `pnpm --filter shared exec vitest run src/protocol/adminCommands.test.ts src/protocol/adminEvents.test.ts src/protocol/events.test.ts`가 통과하고 `Test Files`가 3이다
  - [x] `pnpm --filter server exec vitest run src/ws/adminSessions.test.ts src/ws/gameFrame.lastCommand.test.ts src/ws/handlers/admin.test.ts src/ws/sessionLifecycle.test.ts src/ws/connection.test.ts src/ws/idleTimer.test.ts src/ws/commandLanes.test.ts src/ws/plugin.test.ts`가 통과하고 `Test Files`가 8이다
  - [x] `pnpm --filter client exec vitest run src/components/describeAdminEvent.test.ts src/components/describeWhoEvent.test.ts src/components/combatLogFilter.test.ts src/components/logCategory.test.ts src/components/streamChannel.test.ts src/components/GameLog.multiline.test.tsx src/transport/errorLifetime.test.ts`가 통과하고 `Test Files`가 7이다
  - [x] 결과의 스키마에 접속 주소와 마지막 명령이 없다
  - [x] 바꾼 파일의 서식과 전체 검사가 통과한다
- **Done**: 8f62101abfae027aded207a8ad3bc90591d765e3
- **Commit**: `feat(server): 운영자에게 접속자의 방과 쉰 시간을 보인다`
  ```
  숨거나 투명한 사람과 끊겨 기다리는 사람도 모두 싣는다. 접속 주소와
  마지막 명령은 개인정보라 싣지 않는다. (#533)
  ```

### [x] Story 5: `*제한`으로 계정을 막고 푼다
- **Type**: tdd
- **Goal**: `restrict`가 계정의 상태를 저장한 뒤 그 계정의 접속을 모두 끊고, `해제`로 푼다.
- **Tasks**:
  - [x] T5.1 — 판정, 끊기, 문구의 시험을 먼저 쓰고 실패를 확인한다
    - `packages/server/src/auth/assertRole.test.ts`: `outranks`의 역할 16쌍. 모르는 역할이 섞이면 거짓이다
    - 새 파일 `packages/server/src/ws/handlers/admin.restrict.test.ts`. 스펙 §3.5의 거부 표 여섯 줄을 모두 본다. 문법은 단어 0개, 3개, 둘째가 `해제`가 아닌 것을 따로 본다
    - 차례: 상태 저장이 끝나기 전에는 끊지 않는다. 저장이 던지면 아무도 끊지 않고 `error{internal}`, `failed`다
    - 이미 막힌 계정에 접속이 남았으면 저장하지 않고 끊고 성공으로 답한다. 접속하지 않은 사람도 막는다
    - 풀기: 막힌 계정만 푼다. 역할이 같거나 높은 계정은 풀지 못한다. 접속을 끊지 않는다
    - 성공 답은 친 사람에게만 간다. 이름은 친 글자가 아니라 저장된 이름이다
    - `packages/server/src/ws/adminSessions.test.ts`: 게임 안, 끊겨 기다리는 중, 캐릭터 고르는 중, 들어가는 중인 접속이 모두 끊긴다. 다른 계정은 그대로다. 접속 하나를 끊다가 던져도 나머지를 끊는다. 모든 접속에 `closed`가 먼저 선다
    - 사유 목록: `liveSessionLifecycleAdapter.test.ts:98`, `liveSessionLifecycleAdapter.playTime.test.ts:52`, `worldNoticeWiring.test.ts:126`, `followGroupWiring.test.ts:157`에 `restricted`
    - `packages/client/src/components/describeAdminEvent.test.ts`: 막은 문구와 푼 문구
  - [x] T5.2 — restrict 동작과 restricted 결과를 더한다
    - `adminCommands.ts`의 `args`는 빈 글이 아닌 단어의 목록이고 비어도 된다. `adminEvents.ts`에 `restricted{name, released}`, `describeAdminEvent.ts`에 두 문구를 더한다
    - `GameLogRow.tsx`의 여러 줄 표시에 한 줄 문구가 들어가도 보기 흉하지 않은지 확인한다
  - [x] T5.3 — outranks를 더하고 adminStore에 대상 찾기와 상태 쓰기를 더한다
    - `outranks(actor, target)`은 등급이 더 높을 때만 참이다
    - 대상은 `findAccountRefByName`으로 찾고 계정을 읽어 역할과 상태를 얻는다
  - [x] T5.4 — 제한의 판정을 만든다
    - 새 파일 `packages/server/src/admin/restrictAccount.ts`. 저장소와 접속 묶음을 주입받고 소켓을 모른다
  - [x] T5.5 — 한 계정의 접속을 모두 끊는 함수를 만든다
    - `adminSessions.ts`. ① 그 계정의 모든 접속에 `closed`를 세운다 ② 등록된 세션은 `resolveDisconnect(binding, 'restricted')` ③ 남은 접속은 `cleanupConnection`과 `close`
    - 기다리는 접속이 있는지는 등록된 세션과 `connections`를 함께 본다. 이미 `closed`인 접속은 세지 않는다
    - `plugin.ts`에서 `resolveDisconnect`를 명령 묶음보다 앞으로 옮긴다. 옮기는 것 말고는 바꾸지 않는다
  - [x] T5.6 — 종결 사유를 더하고 낡는 주석을 고친다
    - `ws/sessionRegistry.ts` 28-29행. 사유로 갈리는 곳이 `shutdown`뿐인지 grep으로 다시 확인한다
    - `repo/accountRepository.ts`의 `setStatus` 위 주석(막는 명령이 없고 열린 연결은 끊지 않는다는 설명)
  - [x] T5.7 — 평소의 종결과 서버 종료가 그대로인지 확인한다
- **Completion Criteria**:
  - [x] RED 확인: T5.1의 시험이 T5.2~T5.6 전에 실패한다
  - [x] `pnpm --filter server exec vitest run src/auth/assertRole.test.ts src/ws/handlers/admin.test.ts src/ws/handlers/admin.restrict.test.ts src/ws/adminSessions.test.ts src/ws/liveSessionLifecycleAdapter.test.ts src/ws/liveSessionLifecycleAdapter.playTime.test.ts src/ws/worldNoticeWiring.test.ts src/ws/followGroupWiring.test.ts`가 통과하고 `Test Files`가 8이다
  - [x] `pnpm --filter shared exec vitest run src/protocol/adminCommands.test.ts src/protocol/adminEvents.test.ts`가 통과하고 `Test Files`가 2다
  - [x] `pnpm --filter client exec vitest run src/components/describeAdminEvent.test.ts`가 통과하고 `Test Files`가 1이다
  - [x] 평소의 종결과 서버 종료가 그대로다: `pnpm --filter server exec vitest run src/ws/resolveDisconnect.test.ts src/ws/sessionQuit.test.ts src/ws/quitLiveWorld.integration.test.ts src/ws/pluginTakeover.integration.test.ts src/ws/shutdown.integration.test.ts src/ws/shutdownLanes.integration.test.ts`가 기대값을 고치지 않고 통과하고 `Test Files`가 6이다
  - [x] 거부 문구 여섯 가지가 스펙 §3.5의 표와 글자까지 같다
  - [x] 바꾼 파일의 서식과 전체 검사가 통과한다
- **Done**: 847b888fc089792062c26cd89a23c20a9a89ae16
- **Commit**: `feat(server): 계정을 막고 그 계정의 접속을 바로 끊는다`
  ```
  상태를 먼저 저장하고 끊는다. 게임에 들어가는 중인 접속도 닫힌 것으로
  먼저 표시해, 막은 뒤에 등록되지 않게 한다. (#533)
  ```

### [x] Story 6: 실제 소켓과 DB로 본 계정 제한
- **Type**: tdd
- **Goal**: 실제 소켓, 저장소, 로그인 판정을 이어 막힌 계정이 끊기고 다시 붙지 못하며 진행이 남는 것을 확인한다.
- **Tasks**:
  - [x] T6.1 — 한 계정의 두 접속이 끊기는 통합 시험을 쓴다
    - 새 파일 `packages/server/src/ws/adminLiveWorld.integration.test.ts`. 견본은 `sessionAuthFlow.integration.test.ts`(실제 계정 저장소와 `FirebaseSessionAuthAdapter`, 가짜 검증기)와 `quitLiveWorld.integration.test.ts`(라이브 월드)다
    - 한 계정으로 하나는 게임 안, 하나는 캐릭터 고르는 중에 둔다. 운영자가 막으면 둘 다 닫히고, 같은 쿠키로 다시 붙으면 업그레이드가 거절된다. 풀면 다시 붙는다
    - 게임 안에서 바뀐 진행이 DB에 있다. 재접속을 기다리는 시간 없이 끝난다
    - 남들은 퇴장 공지만 받고 `admin:result`를 받지 않는다
    - 방송이 두 접속자에게 가고, `users`에 둘이 나온다. 권한 없는 사람은 `debug:echo:result`만 받는다
  - [x] T6.2 — 게임에 들어가는 중에 막는 시험을 쓴다
    - 캐릭터를 읽는 저장소를 붙잡아 진입을 멈춘 뒤 막고 풀어 준다. 세션이 등록되지 않고 라이브 월드에도 남지 않으며 입장 공지가 나가지 않는다
  - [x] T6.3 — 서버가 꺼질 때 막는 일이 끝나는 시험을 쓴다
    - `setStatus`를 붙잡은 채 종료를 시작하고 풀어 준다. 상태가 DB에 남는다. 견본은 `shutdownLanes.integration.test.ts`다
  - [x] T6.4 — 시험이 정말 잡는지 확인한다
    - 앞 Story에서 이미 만든 동작이라 처음부터 통과한다. `closed`를 먼저 세우는 줄과 `commandLanes.ts`의 `admin`을 하나씩 잠시 빼 T6.2와 T6.3이 실패하는 것을 보고 되돌린다
  - [x] T6.5 — 시험에서 드러난 결함이 있으면 고친다
- **Completion Criteria**:
  - [x] T6.4에서 실패한 시험의 이름과 까닭이 Story 보고에 있고, 뺐던 줄은 모두 되돌아와 있다
  - [x] `pnpm --filter server exec vitest run src/ws/adminLiveWorld.integration.test.ts src/ws/sessionAuthFlow.integration.test.ts src/auth/firebaseSessionAuthAdapter.banned.test.ts`가 통과하고 `Test Files`가 3이다
  - [x] 같은 명령을 다섯 번 이어 돌려 모두 통과한다
  - [x] 바꾼 파일의 서식과 전체 검사가 통과한다
- **Done**: e51bb0857faab915e81b7b9ce2c620ae46326ae7
- **Commit**: `test(server): 막힌 계정이 끊기고 다시 붙지 못하는 것을 확인한다`
  ```
  실제 소켓과 DB로 게임 안, 캐릭터 고르기, 들어가는 중인 접속과 서버
  종료를 본다. (#533)
  ```

### [x] Story 7: 입력줄에서 세 명령을 보낸다
- **Type**: tdd
- **Goal**: `*방송`, `*누구`, `*제한`과 줄여 친 꼴을 `admin:run`으로 보내고, 권한이 없는 사람의 화면은 지금과 같게 둔다.
- **Tasks**:
  - [x] T7.1 — 해석과 곁가지 동작의 시험을 먼저 쓰고 실패를 확인한다
    - 새 파일 `packages/client/src/commandLine/interpretAdminCommand.test.ts`
    - 명령이 되는 것: `*방송`, `*broad`, `*누구`, `*users`, `*제한`, `*lock`과 줄인 꼴 `*누`, `*제`, `*b`, `*u`, `*loc`
    - 그대로인 것: `*방`(`dm_rmstat`), `*l`(`dm_log`), `*누구든`(`dm_list`), `*활성`, `*정보`
    - `line`은 앞뒤 공백까지 친 그대로다. `안녕  여러분 2 *방송`의 `text`에 공백 둘과 숫자가 남는다. `Kim 해제 *제한`의 `args`는 `['Kim', '해제']`로 대소문자가 남는다. `쥐 2 *제한`의 숫자를 서수로 떼지 않는다
    - 인자가 없거나 많아도 로컬에서 거부하지 않는다
    - 말하기: `*방송.`, `*방송!`, `*방송 `처럼 말하기 줄이 되는 글은 지금처럼 방 말하기다
    - `interpretCommandLine.tooLong.test.ts`: 512자는 나가고 513자는 지금과 같은 문구로 거부한다
    - `commandCorrections.test.ts`: `*누그`, `*방송 안녕`, `*제힌`에 세 명령이 추천되지 않는다. 다른 추천은 그대로다
    - `App.unknownCommand.test.tsx`: 세 명령을 친 뒤 `debug:echo:result`가 오면 로그 문구, 입력줄, 이전 명령, 추천이 `*활성`을 쳤을 때와 같다
  - [x] T7.2 — interpretAdminCommand를 만들어 해석에 잇는다
    - 새 파일 `packages/client/src/commandLine/interpretAdminCommand.ts`. 처리기 이름 `dm_broadecho`, `dm_users`, `dm_loadlockout`만 맡는다
    - `interpretCommandLine.ts`의 `chatHeadOf(line)`을 쓰는 가지 옆에 둔다. 친 줄과 동사 앞의 글을 받고 토크나이저의 결과는 쓰지 않는다
    - 길이 검사는 `interpretCommandLine`에서 `admin:run`도 보게 한다. 문구와 상한은 그대로 쓴다
  - [x] T7.3 — 추천에서 관리 명령을 뺀다
    - `commandCorrections.ts`의 `isUsable`이 `admin:run`으로 풀리는 글을 거른다. 까닭을 주석으로 적는다
    - `packages/client/src/commandLine/favoriteCommands.ts`가 이미 병합돼 있으면 거기의 후보에서도 뺀다. 지금은 `passthrough`라 후보에 나오지 않는 글이다. 그 시험 파일에 세 명령을 더한다
  - [x] T7.4 — 다른 입력의 해석이 그대로인지 확인한다
- **Completion Criteria**:
  - [x] RED 확인: T7.1의 시험 가운데 해석과 긴 줄의 시험이 T7.2 전에 실패한다. 추천의 시험은 T7.2 뒤, T7.3 전에 실패한다
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretAdminCommand.test.ts src/commandLine/interpretCommandLine.test.ts src/commandLine/interpretCommandLine.tooLong.test.ts src/commandLine/interpretCommandLine.say.test.ts src/commandLine/interpretCommandLine.property.test.ts src/commandLine/commandCorrections.test.ts src/commandLine/suggestions.test.ts src/App.unknownCommand.test.tsx`가 통과하고 `Test Files`가 8이다
  - [x] 다른 입력의 해석이 그대로다: 기존 시험의 기대값을 고치지 않고 통과한다. 세 동사를 `passthrough`로 적어 둔 기대값이 나오면 그것만 고치고 보고에 적는다
  - [x] 권한 없는 화면이 지금과 같다: 로그 문구, 입력줄, 이전 명령, 추천을 `*활성`과 견주는 시험이 있다
  - [x] `App.tsx`, `InputArea.tsx`, `SuggestionBar.tsx`를 고치지 않았다
  - [x] 바꾼 파일의 서식과 전체 검사가 통과한다
- **Done**: dc44442348ebb55349b534b0d8c014b605c3ce1c
- **Commit**: `feat(client): 입력줄에서 방송, 접속자, 제한 명령을 보낸다`
  ```
  클라이언트는 역할을 모르므로 인자가 틀려도 그대로 보낸다. 명령이
  있다는 것이 드러나지 않게 고쳐 쓴 글의 추천과 자주 쓰는 명령의 후보에서는
  뺀다. (#533)
  ```

### [x] Story 8: 휴대폰 폭에서 본 공지와 접속자 표
- **Type**: tdd
- **Goal**: 가짜 서버 e2e로 방송과 접속자 표가 휴대폰 폭에서 읽히는지 확인한다.
- **Tasks**:
  - [x] T8.1 — 방송과 접속자 표의 e2e를 쓴다
    - 새 파일 `packages/client/e2e/adminCommands.spec.ts`. 견본은 `peopleTables.spec.ts`와 `logTables.spec.ts`이고 `serveGame`과 `screenFit.ts`를 쓴다
    - 320px, 1081px, 1440px에서 본다. 512자 공지, 긴 이름과 긴 방 이름, 투명과 `끊김`이 섞인 여러 사람
    - 화면이 가로로 넘치지 않고 글자가 잘리지 않는다. 사람마다 이름, 방, 쉰 시간을 읽을 수 있다
    - 입력줄에 `안녕 *방송`을 치면 `admin:run`이 나가는 것을 한 번 본다
  - [x] T8.2 — 읽히지 않는 폭이 있으면 표의 모양을 고친다
    - `describeAdminEvent.ts` 안에서 고친다. 지금의 `누구` 표는 바꾸지 않는다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec playwright test e2e/adminCommands.spec.ts e2e/logTables.spec.ts e2e/peopleTables.spec.ts --workers=3`이 통과한다
  - [x] 새 시험이 정말 잡는지 본다: 공지의 줄바꿈 스타일을 잠시 끄거나 표를 일부러 넓혀 실패하는 것을 보고 되돌린다. 결과를 보고에 적는다
  - [x] 320px 화면의 그림을 눈으로 확인하고 결과를 보고에 적는다
  - [x] 바꾼 파일의 서식과 전체 검사가 통과한다
- **Done**: e57a04efb589253ed465a748df24332840849319
- **Commit**: `test(client): 공지와 접속자 표가 좁은 화면에서 읽히는지 본다`
  ```
  긴 공지와 긴 이름이 320px에서도 잘리거나 넘치지 않는 것을
  확인한다. 한 줄에 들지 않던 접속자 표는 한 사람을 세 줄로 나눈다. (#533)
  ```

### [ ] Story 9: 기준 문서
- **Type**: config
- **Goal**: 관리 명령의 기준 문서를 새로 쓰고, 이 변경으로 틀리게 되는 문장을 고친다.
- **Tasks**:
  - [ ] T9.1 — admin-commands.md를 새로 쓴다
    - `docs/specs/admin-commands.md`. 세 명령의 쓰는 법과 거부 문구, 권한, 기록의 필드와 수준, 접속을 끊는 차례, 운영 도구, 처음 운영자를 정하는 차례, 결정과 까닭, 알려진 한계
    - `LOG_LEVEL`을 `info`보다 높이면 성공과 거부의 기록이 남지 않는다. 친 줄이 기록에 그대로 남는다
    - 한계: 막는 순간 인증을 막 지난 접속은 남을 수 있고 같은 명령을 다시 치면 끊긴다. 다른 구글 계정은 막지 못한다. 공지 채널을 끈 사람의 로그에는 공지가 보이지 않는다. 레인이 가득 차면 운영자도 없는 명령의 답을 받는다
    - 끊긴 사람은 `재연결`을 누르거나 새로 고치면 로그인 화면으로 간다
  - [ ] T9.2 — 스펙이 꼽은 문서에서 틀리게 되는 문장을 고친다
    - 아래 표의 줄을 고친다. 줄 번호는 계획을 쓸 때의 것이므로 문장으로 찾는다
  - [ ] T9.3 — 표 밖에서 함께 틀리게 되는 문장을 고친다
    - `docs/specs/transport-protocol.md` 31행(`PROTOCOL_VERSION = 103`)과 325행(포트에 운영자 도구가 없다는 까닭). 145행의 "항상 허용"은 그대로 맞으므로 두고, 관리 명령의 권한은 처리기가 본다는 링크만 더한다
  - [ ] T9.4 — README.md에 운영 도구를 적는다
    - 지금은 운영 도구 목록이 없다. `production-docker-stack`이 먼저 병합돼 목록이 있으면 거기에 `ops:account`를 더하고, 없으면 `서버 실행` 뒤에 `ops:account`의 쓰는 법만 짧게 적는다
    - 42행의 "관리 명령은 남음"을 세 명령은 되고 나머지가 남았다고 고친다
    - 배포한 컨테이너에서 운영 명령을 돌리는 짝 표가 있으면 `account`도 더한다
  - [ ] T9.5 — 용어와 링크를 확인한다
    - `docs/glossary.md`를 따른다. 새 문서와 고친 문서의 상대 링크가 모두 있는 파일을 가리킨다

  | 문서 | 고칠 곳 |
  |---|---|
  | `freechat-permission-seam.md` | 3, 66, 101, 122행: `*` 관리 명령의 권한을 나중의 권한 어댑터에 맡긴다는 설명. 처리기가 보는 까닭을 적는다 |
  | `account-character.md` | 3, 68, 185-187, 196행: `assertRole`을 쓰는 명령이 없다는 설명. 193행: 정지가 새 접속만 막고 명령이 없다는 설명. 저장소 메서드 목록에 `findAccountRefByName` |
  | `auth-session.md` | 206행: 정지는 이미 들어온 연결을 끊지 않는다는 설명. 구글 쪽 취소와 로그아웃은 지금처럼 끊지 않는다 |
  | `command-line-verbs.md` | 47-50행의 표에 세 명령. 169행: 남는 동사에서 셋을 뺀다 |
  | `protocol-commands.md` | 45행: 공지의 종류. 173행부터의 표에 `admin:run` |
  | `protocol-events.md` | 426행 근처의 표에 `admin:result`. `chat:notice`의 종류를 적은 곳 |
  | `protocol-history.md` | 7행 위에 `103 → 104` |
  | `session-lifecycle.md` | 41행: 종결 사유. 127-134행 옆: 계정 제한으로 끊는 차례. 188-191행: 마지막 명령의 시각. 198행: 퇴장 공지의 사유 |
  | `social-chat.md` | 79행과 100행의 표에 `announcement`. 113행: 잡담듣기 거부를 따르지 않는 공지. 118행: 종결 사유. 14, 128, 138행: 종류와 송신 지점의 수 |
- **Completion Criteria**:
  - [ ] T9.2의 표와 T9.3에 적은 곳을 모두 고쳤거나, 고치지 않은 까닭이 보고에 있다
  - [ ] `grep -rn 'PROTOCOL_VERSION = 103' docs/specs`가 출력 없이 1로 끝난다
  - [ ] `grep -rnE '계정을 정지하는 (게임 안 )?명령은' docs/specs`가 출력 없이 1로 끝난다
  - [ ] `grep -rnlE 'evictedByNewLogin' docs/specs`에 나온 문서의 사유 목록마다 `restricted`가 있다
  - [ ] `docs/specs/admin-commands.md`의 문구, 필드, 명령 예시가 코드와 글자까지 같다
  - [ ] 새 문서와 고친 문서의 상대 링크가 모두 있는 파일을 가리킨다
  - [ ] DM 투명(#325, #332, #336)과 나머지 `*` 명령을 만들었다고 적은 곳이 없다
  - [ ] 전체 검사가 통과한다
- **Commit**: `docs(specs): 관리 명령의 기준 문서를 더하고 관련 문서를 맞춘다`
  ```
  권한과 기록, 계정 제한이 접속을 끊는 차례, 역할을 주는 도구의 쓰는
  법과 알려진 한계를 적는다. (#533)
  ```
