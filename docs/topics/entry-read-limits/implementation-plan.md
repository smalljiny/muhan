# Implementation Plan: entry-read-limits

## Overview

저장소 다섯의 조회에 있는 도우미로 30초 제한을 건다(Story 1). 이어 끊긴 조회 뒤의 접속, 생성, 삭제, 은행 흐름을 실제 소켓과 DB로 확인한다(Story 2). `docs/specs`의 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/entry-read-limits/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #411 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/entry-read-limits/`에 둔다.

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
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml packages/shared packages/client
```

### P-T 바꿀 파일

모두 `packages/server/src` 아래다.

- 제품 코드: `repo`의 `characterRepository.ts`, `accountRepository.ts`, `objectRepository.ts`, `bankRepository.ts`, `worldRepository.ts`. `repo/readLimit.ts`는 주석만 고칠 수 있다
- 테스트: 있는 파일 `repo/characterRepository.timeout.test.ts`, 새 파일 `repo/entryRepositories.timeout.test.ts`, 접속과 은행을 보는 새 통합 테스트 `ws/entryReadLimit.integration.test.ts`. `repo/blockedReplies.testutil.ts`는 있는 그대로 쓴다

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 다섯 저장소의 조회를 30초에 끊는다

- **Type**: tdd
- **Goal**: 스펙 §3.1의 조회가 제한 안에 끝나거나 오류를 낸다(G1, G2).
- **Tasks**:
  - [x] T1.1 — Write failing timeout tests for the reads listed in the spec
    - 있는 시간 제한 테스트의 방식을 따르고 mongod를 한 번만 띄운다.
  - [x] T1.2 — Apply the read limit to every read listed in the spec
    - 스펙 §3.1의 표를 따른다. 생성자의 마지막 선택 인자로 값을 받는다.
  - [x] T1.3 — Set the batch size on the owned object read
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다. 구현 전에도 통과하는 사례는 회귀 확인용이라고 구분해 적는다
  - [x] 스펙 §3.1 표의 조회마다 제한 뒤 시간 초과로 끝난다는 단언과, 끝난 뒤 빌린 연결이 0이라는 단언이 있다
  - [x] `isNameTaken`의 조회 둘이 제한 하나를 함께 쓴다는 단언이 있다. 두 조회의 합이 제한을 넘으면 끊긴다
  - [x] `insert`의 앞 조회가 끊기면 문서가 만들어지지 않는다는 단언이 있다
  - [x] `findByOwner`(물건)가 101건이 넘는 결과를 `getMore`가 막힌 채로 순서대로 다 읽는다는 단언이 있다
  - [x] `characterRepository.timeout.test.ts`에서 `findById`, `findByAccount`, `isNameTaken`이 제한 없는 목록에서 제한 있는 목록으로 옮겨졌다. `insert`는 앞 조회가 신호를 하나 만들므로 제한 없는 목록에서 빠진다. `listNameOverlaps`, `insertIfAbsent`, `updateById`, `softDelete`, `deleteById`는 남는다
  - [x] 다섯 저장소의 쓰기가 제한보다 오래 걸려도 반영된다는 단언이 있다. `CharacterRepository.insert`는 앞 조회가 끝난 뒤 삽입만 늦춰서 본다
  - [x] 다섯 저장소 모두 제한 값을 넘기지 않으면 30초라는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 5a45f6ddc2aea55349a57aebd5d44c985608fdf6
- **Commit**: `fix(server): 접속·생성·은행의 조회를 30초에 끊는다`
  ```
  Refs #411
  ```

### [ ] Story 2: 끊긴 조회 뒤의 접속과 은행을 확인한다

- **Type**: tdd
- **Goal**: 조회가 끊겨도 결과를 받고 다시 할 수 있으며, 캐릭터와 물건과 금화가 그대로다(G3).
- **Tasks**:
  - [ ] T2.1 — Add an integration test for entry, creation and deletion after a cut read
    - 스펙 §3.2의 표를 따른다. 제한 시간을 짧게 넣은 저장소로 조립한다.
  - [ ] T2.2 — Add an integration test for a bank command after a cut read
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] 스펙 §3.2 표의 행마다 받는 이벤트와 남는 단계의 단언이 있다
  - [ ] 소유 확인, 캐릭터, 소지품 가운데 어느 조회가 끊겨도 월드에 등록되지 않고, DB가 답하면 같은 연결에서 다시 골라 소지품까지 그대로 들어간다는 단언이 있다
  - [ ] 은행 조회가 끊긴 뒤 같은 캐릭터의 다음 은행 명령이 돌고, 소지금과 잔액이 그대로라는 단언이 있다
  - [ ] Story 1의 제한을 잠시 빼면 이 테스트가 실패한다는 기록이 로컬 폴더에 있다
  - [ ] 제품 코드의 변경이 없다. 결함을 찾으면 P-X를 따른다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `test(server): 끊긴 조회 뒤의 접속과 은행을 고정한다`
  ```
  Refs #411
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 소지품 조회가 끊겼는데 빈 소지품으로 들어가 저장이 물건을 지운다 | Story 2에서 끊긴 뒤 다시 들어가 소지품을 단언한다 |
| 시간을 재는 테스트가 느린 CI에서 흔들린다 | 정확한 시각이 아니라 막은 시간과의 앞뒤만 본다. 있는 테스트의 여유 값을 쓴다 |

## Overall Acceptance Criteria

- [ ] G1: 접속과 생성의 조회가 30초 안에 끝나거나 오류를 낸다
- [ ] G2: 은행, 물건, 방 상태, 계정의 조회도 같다
- [ ] G3: 끊긴 조회 뒤에 캐릭터, 소지품, 금화가 그대로다
