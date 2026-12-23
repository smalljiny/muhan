# Implementation Plan: mailbox-shared-code

## Overview

우편, 메모, 게시판과 같은 모양을 베낀 곳의 글자 폭 스키마, 레인 조립, 동시성 테스트 준비를 한 벌로 모은다. Story는 셋이고 서로 기대지 않는다. 동작은 바뀌지 않으므로 기존 테스트가 그대로 통과하는 것이 첫째 기준이다.

## Spec Reference

> Based on: `docs/topics/mailbox-shared-code/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #386

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/mailbox-shared-code/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages`의 파일에만 적용한다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml packages/shared/src/protocol/version.ts
```

### P-T 기존 테스트

기존 테스트 파일은 Story 3의 property 테스트 두 개 말고는 고치지 않는다. 공개 이름의 목록을 보는 테스트가 있으면 그 목록에 새 이름을 더하는 것만 된다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 글자 폭 스키마

- **Type**: tdd
- **Goal**: 원본 바이트 폭 스키마의 구현이 한 곳에만 있다(G1, G4).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the shared text schemas
    - `packages/shared/src/protocol/legacyText.test.ts`. 스펙 §3.5의 첫 항목이다.
  - [x] T1.2 — Implement the two shared text schemas
    - `packages/shared/src/protocol/legacyText.ts`의 `legacyBytesSchema`와 `legacyChatTextSchema`. 배럴에는 `legacyBytesSchema`만 더한다.
  - [x] T1.3 — Replace the five wire copies
    - `boardCommands.ts`, `mailCommands.ts`, `memoCommands.ts`, `familyCommands.ts`, `titleDescriptionCommands.ts`. 칭호와 묘사의 이름표는 "칭호 값"과 "묘사 값"이다.
  - [x] T1.4 — Replace the four stored copies
    - `boardRepository.ts`, `mailRepository.ts`, `memoRepository.ts`, `familyRepository.ts`. 저장 경계가 금지 문자를 보지 않는 까닭의 주석을 남긴다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 한글과 ASCII로 상한은 받고 상한+1은 거부한다는 단언과, 빈 문자열을 받는다는 단언이 있다
  - [x] `legacyChatTextSchema`는 본문 금지 문자를 거부하고 `legacyBytesSchema`는 받는다는 단언이 있다
  - [x] 거부 문구 두 가지의 단언이 있다
  - [x] 코드 포인트가 상한을 넘는 입력은 오류가 하나뿐이라는 단언이 있다(폭을 재지 않고 끝난다)
  - [x] `git grep -lE 'legacyByteWidth\([a-z]+\) <=' -- packages/shared/src packages/server/src ':!*.test.ts'`의 출력이 `aliasCommands.ts`, `familyText.ts`, `legacyText.ts`, `renameRememberCommands.ts` 넷뿐이다
  - [x] `git grep -n 'legacyChatTextSchema' -- packages/shared/src/protocol/index.ts packages/server/src` 출력 0줄(exit 1)
  - [x] 저장소 넷에 금지 문자를 보지 않는 까닭의 주석이 있다. 지금 주석이 없는 곳에는 한 줄을 더한다
  - [x] P-F·P-L·P-T 통과
- **Done**: a5a38a2c29a0a82a819c0c86ff0968e9d1d5a33b
- **Commit**: `refactor(shared): 원본 바이트 폭 스키마를 한 곳에 모은다`
  ```
  Refs #386
  ```

### [x] Story 2: 레인 조립

- **Type**: tdd
- **Goal**: 오류를 로그로 남기는 레인의 조립이 한 곳에만 있다(G2, G4).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the logged lane
    - `packages/server/src/ws/loggedLane.test.ts`. 스펙 §3.5의 둘째 항목이다.
  - [x] T2.2 — Implement the logged lane
    - `packages/server/src/ws/loggedLane.ts`의 `createLoggedLane(logger, message, idField?)`.
  - [x] T2.3 — Use the logged lane in all ten places
    - `bankDeps.ts`, `boardDeps.ts`, `familyDeps.ts`(둘), `fingerDeps.ts`, `houseDeps.ts`, `mailDeps.ts`, `marriageDeps.ts`, `memoDeps.ts`, `voteDeps.ts`. 문구와 필드 이름을 그대로 넘기고, 로그에 싣지 않는 것을 적은 주석(본문, 배우자 이름)을 남긴다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 동기 예외와 거부마다 로그가 한 번 남고 문구와 필드가 맞다는 단언이 `characterId`, `familyId`, `houseId` 모두에 있다
  - [x] 오류 뒤에 다음 작업이 돈다는 단언과, 로거가 던져도 다음 작업이 돈다는 단언이 있다
  - [x] `git grep -n 'createBankLane(' -- packages/server/src ':!*.test.ts' ':!*.testutil.ts'`의 출력이 `bankLane.ts`와 `loggedLane.ts` 두 줄뿐이다
  - [x] 고치기 전과 후의 로그 문구 열 개와 필드 이름이 같음을 표로 보고서에 적는다
  - [x] 로그에 싣지 않는 것을 적은 주석(편지·메모·글의 본문, 배우자 이름)이 고치기 전과 같이 남아 있다
  - [x] 레인 인스턴스가 기능마다 따로 만들어진다(패거리는 둘)
  - [x] P-F·P-L·P-T 통과
- **Done**: 02bf1760d698e19ec02e368d0b68242a2c42b8bf
- **Commit**: `refactor(server): 오류를 기록하는 레인의 조립을 한 곳에 모은다`
  ```
  Refs #386
  ```

### [ ] Story 3: 동시성 테스트 준비

- **Type**: refactor
- **Goal**: 우편과 메모의 동시성 테스트가 준비 코드를 함께 쓰고 잡아내는 결함은 그대로다(G3).
- **Tasks**:
  - [ ] T3.1 — Extract the shared generators and yielding store
    - `packages/server/src/mail/inboxCap.testutil.ts`. 스펙 §3.3을 따른다.
  - [ ] T3.2 — Use the shared preparation in both property tests
    - `mailService.property.test.ts`와 `memoService.property.test.ts`. 판정과 단언은 각 파일에 남긴다.
  - [ ] T3.3 — Confirm both tests still catch a missing queue
    - `sendMail`과 `writeMemo`에서 받는 사람별 차례를 잠시 빼고 두 테스트를 돌린 뒤 되돌린다. 결과를 로컬 폴더에 남긴다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] 두 테스트의 사례 이름, 단언, 반복 횟수(동시성 500번, 메모의 나머지 1,000번), 늘 도는 경계 예가 고치기 전과 같다
  - [ ] 상한 20과 5가 제품 상수가 아니라 숫자로 적혀 있다
  - [ ] T3.3에서 두 테스트가 모두 실패한 기록이 로컬 폴더에 있다
  - [ ] T3.3을 되돌려 `git diff --name-only HEAD -- packages/server/src/mail/mailService.ts packages/server/src/memo/memoService.ts` 출력 0줄이다
  - [ ] 두 테스트 파일에 `yieldingStore`의 양보 코드가 따로 남지 않는다(`git grep -n 'await Promise.resolve()' -- packages/server/src/mail/mailService.property.test.ts packages/server/src/memo/memoService.property.test.ts` 출력 0줄, exit 1)
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `test(server): 우편과 메모의 동시성 테스트가 준비 코드를 함께 쓴다`
  ```
  Refs #386
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 검사 순서가 바뀌어 큰 입력의 폭을 재게 된다 | 오류가 하나뿐임을 단언한다 |
| 저장 스키마에 금지 문자 검사가 들어가 저장된 글을 못 읽는다 | 함수를 나누고 서버에는 하나만 공개한다. 기존 저장소 테스트가 지킨다 |
| 준비 코드를 옮기다 테스트가 결함을 못 잡게 된다 | 차례를 빼고 실패하는지 확인한다(T3.3) |

## Overall Acceptance Criteria

- [ ] G1: 폭 스키마의 구현이 한 곳에만 있다
- [ ] G2: 레인 조립이 한 곳에만 있다
- [ ] G3: 두 테스트가 준비 코드를 함께 쓰고 결함을 그대로 잡는다
- [ ] G4: 입력 판정, 저장 문서, 로그가 바뀌지 않았다
