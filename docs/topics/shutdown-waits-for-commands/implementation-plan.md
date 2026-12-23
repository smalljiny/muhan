# Implementation Plan: shutdown-waits-for-commands

## Overview

서버를 끌 때 직렬 레인에서 도는 명령을 최대 5초 기다린 뒤 저장하고 연결을 닫게 한다. Story는 셋이다. 레인을 기다리는 부품(1) → 종료 절차에 연결(2) → 기준 문서(3). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/shutdown-waits-for-commands/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #411 (partial, 이 토픽은 닫지 않는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `90ec69b8`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/shutdown-waits-for-commands/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만이다. `$S/ws/plugin.ts`(754줄)는 775줄을, `$S/index.ts`(342줄)는 350줄을 넘지 않는다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. 레인을 만드는 조립 함수와 명령 핸들러는 바꾸지 않는다.

```bash
git diff --exit-code "$MB" -- packages/client packages/shared data "$S/save" "$S/repo" "$S/family" "$S/ws/handlers" "$S/ws/bankDeps.ts" "$S/ws/mailDeps.ts" "$S/ws/memoDeps.ts" "$S/ws/boardDeps.ts" "$S/ws/voteDeps.ts" "$S/ws/fingerDeps.ts" "$S/ws/familyDeps.ts" "$S/ws/marriageDeps.ts" "$S/ws/commandRegistryDeps.ts" "$S/ws/shutdownConvergence.ts" "$S/ws/familySweep.ts"
```

### P-T 기존 테스트

기존 단언은 고치거나 지우지 않는다. `BankLane`을 손으로 흉내 낸 테스트가 새 메서드 때문에 타입 오류를 내면 두 메서드(`whenIdle`·`activeCount`)만 더한다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나(P-T의 흉내 객체에 메서드를 더하는 것은 예외), P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 레인이 비기를 기다린다

- **Type**: tdd
- **Goal**: 명령 묶음의 모든 레인이 비기를 시간 제한 안에서 기다릴 수 있다(G2, G4, G5, 스펙 §3.1·§3.2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for whenIdle
    - `$S/bank/bankLane.whenIdle.test.ts`(새 파일). 빈 레인은 바로 끝난다. 진행 1과 대기 4가 모두 끝난 뒤에 끝난다. 기다리는 동안 들어온 작업도 기다린다. 두 캐릭터 가운데 하나만 끝나면 끝나지 않는다. 작업의 동기 throw와 reject 뒤에도 거부하지 않고 끝난다. 여러 번 기다려도 모두 끝난다. 비운 뒤 다시 쓴 레인도 기다린다. `activeCount`는 작업이 있는 캐릭터 수이고 대기 작업은 세지 않는다.
  - [x] T1.2 — Add whenIdle and activeCount to the lane
    - `$S/bank/bankLane.ts`. `lanes`의 마지막 항목이 지워질 때 기다리던 쪽을 깨운다. `submit`·`isIdle`·오류 보고는 그대로다.
  - [x] T1.3 — Write failing tests for the lane collection and the wait
    - `$S/ws/commandLanes.test.ts`(새 파일).
    - 수집: 실제 `buildGameCommandDeps`로 모든 저장소와 은행 입력을 넣은 묶음을 만들고, 묶음을 재귀로 훑어 찾은 레인 모양 객체의 집합이 `collectCommandLanes`의 결과와 같다. 게시판 레인은 `board`와 `info.board` 두 곳에 같은 참조로 실리므로 `Set`으로 중복을 뺀다. 찾은 레인은 아홉 개다. 저장소가 없는 묶음은 빈 목록이다.
    - 대기: 모두 비면 경고 없이 끝난다. 앞 레인의 작업이 뒤 레인에 작업을 넣어도, 뒤 레인의 작업이 앞 레인에 넣어도 모두 끝난 뒤에 끝난다. 5초가 지나면 남은 레인마다 이름과 `activeCount()`를 담은 경고 한 번을 남기고 끝난다. 첫 확인이 끝난 뒤 다시 채워진 레인도 경고에 든다. 시간은 vitest 가짜 타이머로 돌린다. 다 비면 타이머를 남기지 않는다. 로거가 던져도 거부하지 않는다.
  - [x] T1.4 — Implement the collection and the wait
    - `$S/ws/commandLanes.ts`(새 파일)에 `collectCommandLanes`와 `waitForCommandLanes`를 둔다. 시간 제한은 `COMMAND_LANE_WAIT_MS = 5_000`이다. 타이머는 `setTimeout`을 쓰고 다 비면 `clearTimeout`한다. 경고에는 레인 이름과 수만 싣고 캐릭터 id나 명령 내용은 싣지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/bank/bankLane src/ws/commandLanes.test.ts` exit 0
  - [x] 새 테스트가 구현 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: 2cfd2319ea76d424c42aadeca6adc4c0bd29b199
- **Commit**: `feat(server): 직렬 레인의 명령이 모두 끝나기를 기다릴 수 있다`
  ```
  레인에 whenIdle을 더하고, 명령 묶음의 레인을 모아 시간 제한 안에서 기다린다.
  새 명령이 레인을 쓰면서 목록에서 빠지면 테스트가 실패한다.

  Refs #411
  ```

### [x] Story 2: 종료 절차가 명령을 기다린다

- **Type**: tdd
- **Goal**: 종료할 때 받은 명령이 끝난 뒤에 저장하고 연결을 닫는다(G1~G3, 스펙 §3.3).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the shutdown order
    - `$S/shutdownSequence.test.ts`(새 파일). 단계의 호출 순서가 스펙 §3.3과 같다. 앞 단계(세션 종결, `app.close`)가 던져도 레인 대기 → 저장 → 연결 닫기가 순서대로 실행되고 오류는 호출자에게 전달된다. 레인 대기가 던져도 저장과 연결 닫기가 실행된다. 저장이 던지면 지금과 같게 끝난다.
  - [x] T2.2 — Extract the shutdown order and add the wait
    - `$S/shutdownSequence.ts`(새 파일)에 단계 함수를 주입받는 순서 코드를 옮기고 `$S/index.ts`의 `gracefulShutdown`이 부른다. 신호 중복 방지, 로그, `process.exit`는 `index.ts`에 둔다. 저장이 던졌을 때 연결을 닫지 않는 지금의 동작은 바꾸지 않는다.
    - `$S/ws/plugin.ts`의 `registerWebsocket`이 `buildGameCommandDeps`의 결과를 변수로 받아 레지스트리와 대기 함수에 나눠 주고 `app.commandLanes`(`waitUntilIdle(): Promise<void>`)로 노출한다. 묶음이 없으면 바로 끝난다.
  - [x] T2.3 — Write the integration test
    - `$S/ws/shutdownLanes.integration.test.ts`(새 파일). 실제 앱에 저장소 쓰기를 붙잡아 둔 명령 하나를 보내고 종료 순서를 돌린다. 쓰기를 풀기 전에는 저장 단계가 시작되지 않고, 푼 뒤에는 쓰기 → 저장 → 닫기 순서다. 대기 중이던 두 번째 명령도 저장보다 먼저 끝난다. 패거리의 소속 변경 뒤 캐릭터 문서 마킹이 저장 단계보다 먼저 일어난다. 세션이 이미 종결된 상태이므로 결과는 접속을 끊은 사람의 명령과 같다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/shutdownSequence.test.ts src/ws/shutdown` exit 0
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: caf452ab7e9adcefc537f89df9922b76d5029901
- **Commit**: `fix(server): 서버를 끌 때 진행 중인 명령을 마친 뒤 저장한다`
  ```
  종료가 직렬 레인의 명령을 기다리지 않아, 패거리 가입·탈퇴나 우편·투표가 중간에서
  끊긴 채 DB 연결이 닫힐 수 있었다. 소켓을 닫은 뒤 최대 5초 기다리고 저장한다.

  Refs #411
  ```

### [ ] Story 3: 기준 문서

- **Type**: config
- **Goal**: 기준 문서의 종료 순서가 코드와 같다.
- **Tasks**:
  - [ ] T3.1 — Update the reference documents
    - `docs/specs/runtime-foundation.md` §shutdown 정리 순서에 레인 대기 단계와 5초 제한, 넘었을 때의 동작을 적는다. `finally`에 두는 단계와 테스트할 수 있는 모듈의 목록도 고친다.
    - `docs/specs/bank-items.md`의 "shutdown 뒤 마킹"(:150)과 `docs/specs/family-guild.md`에 종료가 명령을 기다린다는 것과 5초를 넘긴 경우의 한계를 적는다.
    - `docs/specs/` 전체에서 종료가 명령을 기다리지 않는다고 적은 다른 문장이 있으면 함께 고친다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 위 세 파일이 있다(커밋 직전 기준)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 종료할 때 명령을 기다리는 단계를 문서에 더한다`
  ```
  소켓을 닫은 뒤 직렬 레인이 비기를 최대 5초 기다리고 저장과 연결 닫기로 넘어간다.

  Refs #411
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 끝나지 않는 명령 때문에 종료가 멈춘다 | 5초 뒤 경고를 남기고 계속한다. T1.3이 확인한다 |
| 레인끼리 작업을 넘겨 한쪽이 비었다고 잘못 본다 | 모두 비었는지 되풀이해 확인한다. T1.3이 양쪽 방향을 본다 |
| 새 명령의 레인이 목록에서 빠진다 | 조립된 묶음을 훑는 테스트가 실패한다 |
| 순서 코드를 옮기다 마지막 flush를 건너뛰는 길이 생긴다 | T2.1이 단계마다 던져 본다 |

## Overall Acceptance Criteria

- [ ] G1: 받은 명령이 모두 끝난 뒤 저장하고 연결을 닫는다
- [ ] G2: 5초를 넘으면 남은 레인을 기록하고 계속한다
- [ ] G3: 대기 단계가 실패해도 저장과 닫기가 실행된다
- [ ] G4: 레인이 목록에서 빠지면 테스트가 실패한다
- [ ] G5: 평소의 명령 순서·포화 거부·오류 처리가 그대로다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
