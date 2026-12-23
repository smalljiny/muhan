# Implementation Plan: shutdown-cuts-stuck-connections

## Overview

종료할 때 2초 안에 닫히지 않는 연결을 강제로 끊어 명령 대기와 마지막 저장이 늦지 않게 시작되게 한다. Story는 둘이다. 제한 시간이 있는 닫기와 연결(1) → 기준 문서(2). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/shutdown-cuts-stuck-connections/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #411의 한 항목. 닫지 않는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `1d2dc91e`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/shutdown-cuts-stuck-connections/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않고 develop의 값을 따른다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만이다. `$S/index.ts`는 350줄을 넘지 않는다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. 소켓의 평소 닫기와 종료 순서는 바꾸지 않는다.

```bash
git diff --exit-code "$MB" -- packages/shared packages/client data "$S/shutdownSequence.ts" "$S/shutdownSequence.test.ts" "$S/ws/plugin.ts" "$S/ws/heartbeat.ts" "$S/ws/deadline.ts" "$S/ws/resolveDisconnect.ts" "$S/bank" "$S/save" "$S/repo" "$S/world"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. `$S/ws/commandLanes.test.ts`에는 사례를 더하기만 한다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 닫히지 않는 연결을 2초 뒤에 끊는다

- **Type**: tdd
- **Goal**: 어떤 연결이 남아 있어도 닫기 단계가 2초 남짓에 끝난다(G1~G5, 스펙 §3.1·§3.2·§3.4).
- **Tasks**:
  - [x] T1.1 — Write failing tests for closing with a deadline
    - 새 파일 `$S/closeWithDeadline.test.ts`. 실제 포트를 여는 작은 Fastify 앱에 `@fastify/websocket`을 등록하고 원시 TCP로 접속한다. 제한 시간은 인자로 짧게(예: 200ms) 준다.
    - 끊는 사례: 닫기에 답하지 않는 웹소켓, 아무것도 보내지 않은 연결, 요청 머리를 보내다 만 연결, 본문을 보내다 만 연결. 각각 닫기가 끝나고 상대 소켓이 닫힌다. 넷이 함께 있어도 끝난다.
    - 끊지 않는 사례: 남은 연결이 없으면 제한 시간을 기다리지 않는다. 닫기에 답하는 클라이언트는 1006이 아닌 닫기 코드를 받는다. 이때 경고는 0회다.
    - 경고는 끊었을 때 한 번이고 끊은 웹소켓 수를 담는다. 웹소켓 없이 HTTP 연결만 끊은 때도 한 번이고 수는 0이다.
    - 격리: 한 소켓의 `terminate`가 던져도 나머지를 끊는다. 경고가 던져도 닫기가 끝난다. `app.close()`가 거부하면 같은 오류를 전달하고 타이머가 남지 않는다.
    - 상한을 재는 단언은 넉넉하게 둔다(제한 200ms면 5초 안). 정확한 시각은 단언하지 않는다.
  - [x] T1.2 — Add the bounded close and use it on shutdown
    - 새 파일 `$S/closeWithDeadline.ts`. `closeWithDeadline(app, { timeoutMs, logger })`와 상수 `APP_CLOSE_TIMEOUT_MS = 2_000`을 둔다. 웹소켓은 `app.websocketServer.clients`를 복사해 `terminate()`하고, 이어 `app.server.closeAllConnections()`를 부른다.
    - `$S/index.ts`의 `closeApp` 단계가 이 함수를 부른다.
    - `$S/ws/commandLanes.ts`의 `clearTimeout`을 `finally`로 옮긴다. `$S/ws/commandLanes.test.ts`에 레인이 던지면 타이머가 남지 않는 사례를 더한다.
  - [x] T1.3 — Add a socket integration test for the shutdown order
    - 새 파일 `$S/ws/shutdownStuckSocket.integration.test.ts`. 로그인해 월드에 들어간 소켓이 닫기에 답하지 않아도, 실제 종료 순서가 저장까지 가고 그 캐릭터의 변경이 DB에 있다. 접속 유예로 들어가지 않고 세션 종결은 한 번이다. `shutdownLanes.integration.test.ts`의 구성을 따른다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/closeWithDeadline.test.ts src/shutdownSequence.test.ts src/ws/commandLanes.test.ts src/ws/shutdownStuckSocket.integration.test.ts src/ws/shutdownLanes.integration.test.ts` exit 0
  - [x] 새 연결 테스트 둘을 다섯 번 되풀이해 모두 통과한 기록이 로컬 폴더에 있다
  - [x] 끊는 사례가 `app.close()`만 부를 때 제한 시간 안에 끝나지 않는 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: 1b8dd97e0b58cb70d34078cd4da1ac4eeed027d2
- **Commit**: `fix(server): 서버를 끌 때 닫히지 않는 연결을 2초 뒤에 끊는다`
  ```
  닫기에 답하지 않는 소켓은 30초, 아무것도 보내지 않은 연결은 그보다 오래 종료를
  붙잡아, 그 사이 강제 종료되면 저장하지 않은 변경을 잃을 수 있었다.

  Refs #411
  ```

### [ ] Story 2: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 종료의 제한 시간을 적는다(스펙 §3.3).
- **Tasks**:
  - [ ] T2.1 — Update the shutdown section
    - `docs/specs/runtime-foundation.md`: §shutdown 정리 순서의 4단계에 제한 시간과 끊는 방법을 적고, 저장이 늦어도 7초 남짓에 시작한다고 적는다. §제약사항의 "닫기에 답하지 않는 소켓이 있으면 30초까지 걸린다"를 새 동작으로 바꾼다. 저장 엔진에 시간 제한이 없다는 말은 남긴다.
    - 같은 30초를 적은 다른 기준 문서가 있으면 함께 고친다(`grep -rn '30초' docs/specs`로 찾고 종료 이야기만 고른다).
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 `docs/specs/runtime-foundation.md`가 있다(커밋 직전 기준)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
  - [ ] `grep -n 'saveEngine.shutdown()' docs/specs/runtime-foundation.md`의 출력에 시간 제한이 없다고 적은 줄이 남아 있다
- **Commit**: `docs(specs): 종료할 때 연결을 끊는 제한 시간을 문서에 더한다`
  ```
  닫기 2초와 명령 대기 5초를 더해 저장이 시작되는 가장 늦은 때를 적는다.

  Refs #411
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 정상 상대까지 끊는다 | 제한 전에 닫힌 연결은 건드리지 않는다. T1.1이 닫기 코드와 경고 0회를 본다 |
| 시간에 기대는 테스트가 가끔 실패한다 | 제한을 짧게, 단언의 상한을 넉넉하게 두고 다섯 번 되풀이한다 |
| 끊긴 소켓이 접속 유예로 들어간다 | 종료 표시가 막는다. T1.3이 세션 종결 한 번을 본다 |

## Overall Acceptance Criteria

- [ ] G1: 네 가지 멈춘 연결이 있어도 닫기가 제한 시간 뒤에 끝난다
- [ ] G2: 정상 상대는 전과 같이 닫히고, 남은 연결이 없으면 기다리지 않는다
- [ ] G3: 끊었을 때만 경고를 한 번 남긴다
- [ ] G4: 끊기가 실패해도 저장까지 실행된다
- [ ] G5: P-F가 모든 Story에서 통과한다
