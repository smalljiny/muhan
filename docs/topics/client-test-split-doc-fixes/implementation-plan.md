# Implementation Plan: client-test-split-doc-fixes

## Overview

큰 클라이언트 테스트를 나누고 낡은 설명을 고친다. Story는 넷이다. 테스트 분할(1) → 핵심 동사 property의 판정(2) → 주석과 사례 이름(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/client-test-split-doc-fixes/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #354, #317

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/client-test-split-doc-fixes/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 파일과 Story 1이 나눈 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘는 파일은 줄 수를 늘리지 않는다.

### P-F 동결

제품 코드는 주석만 바뀐다. 아래 목록의 파일마다 `git diff "$MB" -- <path>`의 바뀐 줄이 모두 주석이다.

```bash
git diff --name-only "$MB" -- data packages | grep -vE '\.(test|testutil)\.tsx?$'
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 옮기기, import, Story 2의 문장 생성기와 숨기 판정, 이슈 번호를 고치는 사례 이름만 바꾼다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, 다른 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 큰 클라이언트 테스트를 나눈다

- **Type**: refactor
- **Goal**: 두 파일과 나눈 파일이 모두 400줄 미만이고 사례는 그대로다(G1, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Record the test names before splitting
    - 나누기 전에 `pnpm --filter client exec vitest list src/components/describeEvent.test.ts src/transport/wsClient.test.ts`의 출력을 로컬 폴더에 남긴다.
  - [x] T1.2 — Split both files by top-level describe block
    - 스펙 §3.1 표대로 옮긴다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] 나눈 일곱 파일의 `vitest list` 출력에서 파일 경로를 지우고 정렬한 것이 T1.1의 것과 같다(`diff` exit 0)
  - [x] `wc -l packages/client/src/components/describeEvent.test.ts packages/client/src/components/describeEvent.combat.test.ts packages/client/src/components/describeEvent.magic.test.ts packages/client/src/transport/wsClient.test.ts packages/client/src/transport/wsClient.lastError.test.ts packages/client/src/transport/wsClient.room.test.ts packages/client/src/transport/wsClient.validation.test.ts`에서 파일마다 400 미만이다
  - [x] P-F·P-L 통과
- **Done**: dd0fa8ea7fde85098819a35b3cc246cfe4c39398
- **Commit**: `test(client): 이벤트 문구와 소켓 클라이언트 테스트를 주제별로 나눈다`
  ```
  800줄 상한을 넘은 두 파일을 나눈다. 사례는 그대로다.

  Refs #317
  ```

### [x] Story 2: 핵심 동사 property의 판정을 생성기에서 뗀다

- **Type**: refactor
- **Goal**: 숨기 동사인지를 고른 동사로 판정한다(G2, 스펙 §3.2). 고치기 전에도 통과하는 회귀 확인용이다.
- **Tasks**:
  - [x] T2.1 — Return the chosen verb with the generated sentence
    - `packages/client/src/commandLine/interpretCommandLine.coreVerbs.property.test.ts`를 스펙 §3.2대로 고친다.
  - [x] T2.2 — Describe the argument-free verbs in the test header
    - `packages/client/src/commandLine/interpretCoreVerbCommand.test.ts`의 머리 주석을 스펙 §3.3대로 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `grep -n "split(' ')" packages/client/src/commandLine/interpretCommandLine.coreVerbs.property.test.ts` 출력 0줄(exit 1)
  - [x] `packages/client/src/commandLine/interpretCoreVerbCommand.ts`가 인자 없는 `수련`을 passthrough로 돌려주도록 잠시 바꾼 코드에서 이 property 테스트가 실패한 기록이 로컬 폴더에 있다. 바꾼 코드는 되돌렸다
  - [x] `interpretCoreVerbCommand.test.ts`의 머리 주석이 수련·도망·숨어·잠력격발·소지품을 말하고, 그 파일의 diff는 주석뿐이다
  - [x] P-F·P-L 통과
- **Done**: 1c16f84403eb2a67c7ffaf3e9db7a659acc487df
- **Commit**: `test(client): 핵심 동사 property가 고른 동사로 숨기를 판정한다`
  ```
  문장을 다시 쪼개 동사를 얻으면 생성기가 잇는 방식에 기댄다.
  핵심 동사 해석 테스트의 머리 주석에 인자 없는 동사도 적는다.

  Refs #354
  ```

### [x] Story 3: 주석의 담당 표기를 바로잡는다

- **Type**: refactor
- **Goal**: 위임 목록과 DM 투명의 담당 이슈가 실제와 맞는다(G3, 스펙 §3.3).
- **Tasks**:
  - [x] T3.1 — Add the studied event to the delegation comment
    - `packages/client/src/components/describeEvent.ts`의 머리 주석을 고친다.
  - [x] T3.2 — Point the remaining DM invisibility work to issue 206
    - 스펙 §3.3 표의 서버 파일 주석과 사례 이름을 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `grep -n 'progress:studied' packages/client/src/components/describeEvent.ts` 출력이 1줄 이상이다(exit 0)
  - [x] `grep -rln '#129' packages/server/src packages/client/src packages/shared/src --include='*.ts'` 출력이 `packages/server/src/ws/pvpSpellLiveWorld.integration.test.ts` 한 줄이다(exit 0, 광원·실명을 가리킨다)
  - [x] P-F·P-L 통과
- **Done**: c03a29cbacbf8b7fd0ff44729c698ba55be6ff15
- **Commit**: `refactor(server): DM 투명의 남은 일을 맡는 이슈를 바로 적는다`
  ```
  광원과 실명만 다룬 이슈가 아직 담당으로 적혀 있었다. 이벤트 문구의
  위임 주석에 빠진 연마 이벤트도 더한다.

  Refs #317
  Refs #354
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 기준 문서의 연결 상태, 담당 이슈, 번호 표기가 실제와 맞는다(G3, 스펙 §3.3).
- **Tasks**:
  - [ ] T4.1 — Update the item reference for the connected input
    - `docs/specs/items-equipment.md`의 핸들러 행과 보류 목록을 스펙 §3.3대로 고친다.
  - [ ] T4.2 — Correct the DM invisibility owner in three documents
    - `docs/specs/follow-group.md`, `docs/specs/character-flags.md`, `docs/specs/transport-protocol.md`를 고친다.
  - [ ] T4.3 — Remove the stale protocol number
    - `docs/specs/social-chat.md`의 머리글을 고친다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -n '#129' docs/specs/follow-group.md docs/specs/character-flags.md` 출력 0줄(exit 1)
  - [ ] `grep -nE '#129( DM 투명에서|\)\.$)' docs/specs/transport-protocol.md` 출력 0줄(exit 1)
  - [ ] `grep -n '현재 `PROTOCOL_VERSION`은 49' docs/specs/social-chat.md` 출력 0줄(exit 1)
  - [ ] `items-equipment.md`의 보류 목록에 `inventory:list` 입력이 없고, 핸들러 행이 `command-line-verbs.md`를 가리킨다
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
  - [ ] P-L 통과(`transport-protocol.md`의 줄 수가 늘지 않았다)
- **Commit**: `docs(specs): 연결된 입력과 DM 투명 담당의 설명을 맞춘다`
  ```
  Refs #354
  Refs #317
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 나누다 사례가 빠지거나 겹친다 | 나누기 전후의 사례 목록을 `diff`로 견준다 |
| 맞는 #129까지 바꾼다 | 스펙 §3.3의 표에 있는 곳만 고친다 |

## Overall Acceptance Criteria

- [ ] G1: 일곱 파일이 모두 400줄 미만이고 사례 목록이 같다
- [ ] G2: 숨기 판정이 고른 동사를 쓴다
- [ ] G3: 주석과 기준 문서가 실제와 맞는다
