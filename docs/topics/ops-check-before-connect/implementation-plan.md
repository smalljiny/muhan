# Implementation Plan: ops-check-before-connect

## Overview

운영 명령이 틀린 입력으로 DB에 연결하지 않게 하고, 오류 줄과 연결 정리의 틈을 막는다. Story는 넷이다. 접속 문자열 가리기와 연결 정리(1) → 공용 연결과 `ops:names`(2) → `ops:family`(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/ops-check-before-connect/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #404의 일부. 닫지 않는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/ops-check-before-connect/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만이다. `$S/ops/familyCli.ts`는 지금 387줄이다. 400줄을 넘게 되면 인자 해석을 새 파일로 나눈다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- packages/shared packages/client data "$S/repo" "$S/family" "$S/vote" "$S/ws" "$S/index.ts" "$S/ops/opsEnv.ts" "$S/ops/voteAgendaCli.order.test.ts"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 새 인자 모양에 맞추는 것은 준비 코드에서만 한다: `familyCli.testutil.ts`, `nameCheckCli.test.ts`와 `voteAgendaCli.test.ts`의 deps를 만드는 부분, `familyCli.test.ts`의 `DB 오류` 두 사례가 저장소를 넘기는 부분.

### P-X 계획 밖 변경

기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

### P-S 운영 DB

운영 DB에 접속하지 않는다. 진입점을 직접 돌려 볼 때는 틀린 인자나 닿지 않는 로컬 주소만 쓴다.

## Story List

### [x] Story 1: 오류 줄과 연결 정리의 틈을 막는다

- **Type**: tdd
- **Goal**: 공백이 든 접속 문자열도 가리고, 돌려주지 못한 연결은 닫는다(G3~G5, 스펙 §3.3·§3.4).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the masking rules
    - `$S/ops/opsOutput.test.ts`에 더한다. 스킴 뒤 공백, 비밀번호 안의 공백·탭·줄바꿈·`@`, 닫는 따옴표 뒤에 공백과 자격 증명이 오는 것, 공백이 든 문자열이 둘일 때 자리도 둘인 것. 사용자 이름과 비밀번호가 결과에 없다.
    - 안내 문구 뒤에 `,`·`.`·`;`·`:`·`)`·`]`·`}`가 붙어도 그대로다. `@` 없이 스킴 바로 뒤가 공백이거나 끝이어도 그대로다. 호스트만 있는 `mongodb://host/db`는 전처럼 가린다.
    - 스킴이 많은 긴 입력(20만 자 이상)에서 1초 안에 끝난다.
  - [x] T1.2 — Write a failing test for closing after a bad database name
    - `$S/db/connection.test.ts`에 더한다. 연결은 되지만 `client.db()`가 던지는 이름이면 같은 오류로 거부하고 클라이언트를 닫는다. 닫기가 거부해도 원래 오류다.
  - [x] T1.3 — Fix the pattern and the connection cleanup
    - `$S/ops/opsOutput.ts`, `$S/db/connection.ts`.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ops/opsOutput.test.ts src/db` exit 0
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: 565516c473112ee7a292436ee3f79248cd306825
- **Commit**: `fix(server): 공백이 든 접속 문자열도 오류 줄에서 가린다`
  ```
  비밀번호 안에 공백이 있으면 공백 뒤가 오류 줄에 남았다. 연결한 뒤 DB 이름 오류가
  나면 연결을 닫지 않던 것도 고친다.

  Refs #404
  ```

### [x] Story 2: 연결 절차를 함께 쓰고 이름 점검이 인자를 먼저 본다

- **Type**: tdd
- **Goal**: 세 명령이 쓸 공용 연결 절차를 만들고 `ops:names`가 먼저 쓴다(G1, 스펙 §3.1).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the shared connection steps
    - 새 파일 `$S/ops/opsConnection.test.ts`: env가 틀리면 필드 이름 한 줄과 2, 연결 0회. 연결하면 `대상 DB:` 줄 다음에 실행한다. 성공·실패 모두 한 번 닫는다. 명령과 닫기가 함께 던지면 명령의 오류다. 닫기만 던지면 그 오류와 2다.
    - 새 파일 `$S/ops/nameCheckCli.order.test.ts`: 틀린 인자면 env를 읽지도 연결하지도 않는다. env가 틀리면 연결하지 않는다.
  - [x] T2.2 — Extract the steps and use them
    - 새 파일 `$S/ops/opsConnection.ts`. `voteAgendaCli.ts`의 `runConnected`와 env 오류 줄을 옮긴다. `voteAgendaCli.ts`, `nameCheckCli.ts`, `nameCheckMain.ts`가 쓴다. `voteAgendaCli.order.test.ts`는 고치지 않고 통과한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ops` exit 0
  - [x] `nameCheckMain.js`를 인자 없이, env 없이 돌리면 사용법과 1이다(빌드 결과로 확인한 기록)
  - [x] P-F·P-L 통과
- **Done**: 576fbc00ec29ed5ecb990c3c2bdbd6853048e706
- **Commit**: `fix(server): 이름 점검 명령이 사용법을 먼저 보고 연결한다`
  ```
  인자를 틀려도 운영 DB에 연결했다. 투표 명령의 연결 절차를 공용 함수로 옮겨 함께
  쓴다.

  Refs #404
  ```

### [x] Story 3: 패거리 명령이 입력을 먼저 보고 연결한다

- **Type**: tdd
- **Goal**: 틀린 입력은 연결 없이 거부하고 읽기는 인덱스를 만들지 않는다(G1, G2, G6, 스펙 §3.2).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the order of family commands
    - 새 파일 `$S/ops/familyCli.order.test.ts`: 사용법, 번호, 보조금, 패거리 이름이 틀리면 env를 읽지도 연결하지도 않고 지금의 문구와 1이다. env가 틀리면 연결하지 않는다. `list`·`show`와 `--yes` 없는 쓰기 명령은 인덱스를 만들지 않고, `--yes`가 붙은 넷은 쓰기 전에 한 번 만든다. 인덱스 생성이 실패하면 쓰지 않고 2이며 닫는다.
  - [x] T3.2 — Split parsing from execution
    - `$S/ops/familyCli.ts`의 명령 표가 연결 전 해석과 연결 뒤 실행을 나눠 갖게 한다. `familyMain.ts`는 주입만 한다. 문구와 하위 명령의 판정 순서는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ops` exit 0
  - [x] `familyMain.js create 0 이름 두목 1`을 env 없이 돌리면 번호 문구와 1이다(빌드 결과로 확인한 기록)
  - [x] 새 테스트가 고치기 전 순서에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: 5c791ca2aba707797b4e138c7ca6a3e6ae72b7f9
- **Commit**: `fix(server): 패거리 운영 명령이 입력을 먼저 보고 연결한다`
  ```
  번호나 사용법을 틀려도 운영 DB에 연결했고, 읽기 명령도 인덱스를 만들었다.

  Refs #404
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 새 순서와 가리기 규칙을 적는다.
- **Tasks**:
  - [ ] T4.1 — Update the reference documents
    - `docs/specs/family-guild.md` §운영 명령: 확인 순서, 인덱스를 만드는 명령.
    - `docs/specs/account-character.md` §겹친 이름 점검: 확인 순서.
    - `docs/specs/vote-ballot.md`: 가리기 규칙, `ops:family`가 이 순서를 따르지 않는다는 제약 행을 지운다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 위 세 파일이 있다(커밋 직전 기준)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 운영 명령이 확인하고 연결하는 순서를 문서에 더한다`
  ```
  세 운영 명령의 확인 순서와 접속 문자열을 가리는 범위를 적는다.

  Refs #404
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 해석을 나누다 거부 문구나 순서가 바뀐다 | 기존 `familyCli` 테스트의 단언을 고치지 않는다(P-T) |
| 넓게 가려 오류의 원인을 못 읽는다 | `@`가 있을 때만 넓게 가린다. 안내 문구는 T1.1이 지킨다 |
| 인덱스 없이 쓰기가 실행된다 | `--yes` 명령은 쓰기 전에 만든다. T3.1이 순서를 본다 |

## Overall Acceptance Criteria

- [ ] G1: 두 명령이 틀린 입력으로 연결하지 않는다
- [ ] G2: 읽기와 미리 보기가 인덱스를 만들지 않는다
- [ ] G3: 공백이 든 접속 문자열에서 자격 증명이 남지 않는다
- [ ] G4: 스킴만 적힌 안내 문구가 그대로 보인다
- [ ] G5: 돌려주지 못한 연결을 닫는다
- [ ] G6: 기존 운영 명령 테스트의 단언이 그대로 통과한다
