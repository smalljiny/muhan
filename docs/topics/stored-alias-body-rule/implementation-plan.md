# Implementation Plan: stored-alias-body-rule

## Overview

줄임말 본문의 금지 문자 검사를 정의 명령에만 두고, 삭제 거부 문구와 기준 문서를 맞춘다. Story는 셋이다. 본문 규칙(1) → 삭제 문구(2) → 기준 문서(3). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/stored-alias-body-rule/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #338 (일부). 이슈를 닫지 않는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/stored-alias-body-rule/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
C=packages/client/src
H=packages/shared/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- data "$S/bank" "$S/family" "$S/repo" "$S/combat" "$S/world" "$S/ws/handlers/aliases.ts" "$H/protocol/chatText.ts" "$H/protocol/payloads.ts" "$H/protocol/aliasEvents.ts" "$H/schema/character.ts" "$C/commandLine/expandAlias.ts" "$C/components/describeAliasEvent.ts"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 예외는 Story 1의 `$H/schema/character.aliases.test.ts`에서 본문 제어문자를 거부한다는 사례 하나다. 같은 입력을 받는다는 단언으로 바꾼다.

### P-X 계획 밖 변경

허용하지 않은 기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 본문의 저장 규칙을 나눈다

- **Type**: tdd
- **Goal**: 본문 금지 문자가 든 줄임말이 저장된 캐릭터를 읽을 수 있고 정의 명령은 지금처럼 거부한다(G1, G2, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for stored alias bodies
    - `$H/protocol/aliasCommands.stored.test.ts`: 본문에 제어문자, 양방향 서식 문자, 폭 0 문자가 든 캐릭터 문서와 `alias:table`이 값 그대로 통과한다. 같은 본문의 정의 명령은 거부한다. 빈 본문과 257자 본문은 셋 모두 거부한다.
    - `$H/schema/character.aliases.test.ts`: P-T의 예외 사례를 바꾼다.
    - `$S/ws/aliasLiveWorld.integration.test.ts`: 본문에 금지 문자가 든 줄임말이 저장된 캐릭터로 접속해 표를 받고, 그 항목을 지울 수 있다.
  - [x] T1.2 — Split the stored body schema from the define rule
    - `$H/protocol/aliasCommands.ts`를 스펙 §3.1대로 고치고 머리 주석을 맞춘다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter shared exec vitest run src/protocol/alias src/schema/character.aliases.test.ts` exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/aliasLiveWorld.integration.test.ts src/ws/handlers/aliases` exit 0
  - [x] `git diff "$MB" -- "$H/protocol" | grep 'PROTOCOL_VERSION'` 출력 0줄(exit 1)
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례는 구분해 적었다
  - [x] P-F·P-L 통과
- **Done**: 7edb8fc11c642aecd4bf60bf2daafa7f686e700f
- **Commit**: `fix(shared): 저장된 줄임말 본문은 길이만 검사한다`
  ```
  캐릭터 문서가 와이어의 금지 문자 규칙을 그대로 써서, 금지 문자를 늘리면 그
  문자가 든 줄임말을 저장한 캐릭터가 접속하지 못했다.

  Refs #338
  ```

### [x] Story 2: 삭제에 맞는 거부 문구를 낸다

- **Type**: tdd
- **Goal**: 삭제 해석에서 스키마가 거부한 이름은 없는 줄임말로 답한다(G3, 스펙 §3.2).
- **Tasks**:
  - [x] T2.1 — Write a failing test for the delete message
    - `$C/commandLine/interpretAliasCommand.test.ts`: 삭제 이름이 바이트 폭 검사는 통과하지만 명령 스키마가 거부하는 입력에서 원문 문구를 확인한다. 입력란으로 그런 이름을 만들 수 없으면 `aliasDeleteCommandSchema`의 `safeParse`를 감시로 실패시켜 본다. 스키마를 고치지는 않는다.
  - [x] T2.2 — Use the not-found message for rejected delete names
    - `$C/commandLine/interpretAliasCommand.ts`의 `interpretDelete`를 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretAliasCommand` exit 0
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례는 구분해 적었다
  - [x] P-F·P-L 통과
- **Done**: 07d8cdeab4370026c80277c739310fa96d92b641
- **Commit**: `fix(client): 줄임말 삭제의 거부 문구를 바로잡는다`
  ```
  삭제 이름을 스키마가 거부하면 정의할 수 없다는 문구가 나왔다.

  Refs #338
  ```

### [ ] Story 3: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 새 규칙과 지금의 함수 이름을 적는다(G4, 스펙 §3.3).
- **Tasks**:
  - [ ] T3.1 — Update the reference documents
    - `docs/specs/command-aliases.md`: 저장 절, 모듈 표, 문자 위생 결정(D18)에 본문의 저장 규칙, 정의 명령만 금지 문자를 거부하는 것, 저장된 값을 고치지 않는 까닭, 금지 문자를 늘리는 변경이 프로토콜 번호를 올려야 하는 것을 적는다.
    - `docs/specs/transport-protocol.md`: 상관 키 문단의 함수 이름을 `readEchoableId`와 `makeErrorEvent`로 고친다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -nE '^상관 키 .*(readStringField|[^A-Za-z]errorEvent\()' docs/specs/transport-protocol.md` 출력 0줄(exit 1). 같은 파일의 다른 `readStringField` 두 곳은 지금 코드와 맞는 설명이라 그대로 둔다
  - [ ] `docs/specs/command-aliases.md`의 diff에 T3.1의 네 내용이 모두 있다
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
- **Commit**: `docs(specs): 줄임말 본문의 저장 규칙과 상관 키 함수 이름을 맞춘다`
  ```
  Refs #338
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 저장 규칙을 풀다가 정의 명령까지 풀린다 | T1.1이 같은 본문으로 정의 거부를 함께 본다 |
| 금지 문자가 든 본문이 다른 사람에게 전달된다 | 펼친 줄은 기존 해석과 서버 검증을 거친다. 그 코드는 P-F로 동결한다 |

## Overall Acceptance Criteria

- [ ] G1: 금지 문자가 든 본문이 저장된 캐릭터가 접속하고 표를 받는다
- [ ] G2: 정의 명령은 그 본문을 거부한다
- [ ] G3: 삭제 거부가 없는 줄임말 문구를 낸다
- [ ] G4: 상관 키 문단이 지금의 함수 이름을 쓴다
