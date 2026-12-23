# Implementation Plan: character-lookup-timeout

## Overview

캐릭터 이름과 명부 조회 셋에 30초 제한을 건다. 먼저 패거리 저장소에 있는 제한 코드와 테스트 도우미를 공용으로 옮기고(Story 1), 캐릭터 저장소에 적용한다(Story 2). 기준 문서(스펙 §3.4)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/character-lookup-timeout/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #411 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/character-lookup-timeout/`에 둔다.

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

### P-T 바꿀 파일

모두 `packages/server/src` 아래다.

- 제품 코드: 새 파일 `repo/readLimit.ts`, `repo/familyRepository.ts`, `repo/characterRepository.ts`, `family/familyDirectory.ts`(주석만)
- 테스트: 새 파일 `repo/characterRepository.timeout.test.ts`와 `repo/blockedReplies.testutil.ts`, `repo/familyRepository.timeout.test.ts`(도우미 옮기기와 상수 이름만), `family/familyDirectory.test.ts`(상수 이름만)

그 밖의 테스트와 호출자의 코드는 바꾸지 않는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 읽기 제한과 테스트 도우미를 공용으로 옮긴다

- **Type**: refactor
- **Goal**: 두 저장소가 한 곳의 제한을 쓸 수 있게 한다(G3). 동작은 바뀌지 않는다.
- **Tasks**:
  - [x] T1.1 — Move the read limit into a shared module
    - `repo/readLimit.ts`에 `READ_TIMEOUT_MS`, `SINGLE_BATCH_SIZE`, `readLimit(timeoutMs)`를 두고 `FamilyRepository`가 쓴다. 스펙 §3.1의 세 주석을 함께 옮긴다. 옛 상수 이름은 남기지 않는다.
  - [x] T1.2 — Move the reply blocking helpers into a test utility
    - `repo/blockedReplies.testutil.ts`. 응답 막기와 풀기, 연결 미리 만들기, 빌린 연결 세기, 걸린 시간 재기를 옮긴다. 상태는 부를 때마다 새로 만들고 모듈에 두지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `git grep -nE 'FAMILY_READ_TIMEOUT_MS|MEMBER_READ_BATCH_SIZE' -- packages`가 0줄이다(exit 1)
  - [x] `git grep -n 'AbortSignal.timeout(' -- packages/server/src/repo`의 제품 코드가 `readLimit.ts` 한 곳이다
  - [x] 스펙 §3.1의 세 주석이 `readLimit.ts`에 있고 `familyRepository.ts`에 두 벌로 남지 않았다
  - [x] `familyRepository.timeout.test.ts`의 단언이 상수 이름 말고는 그대로다
  - [x] 도우미 모듈에 모듈 수준의 변하는 상태가 없다
  - [x] P-F·P-L·P-T 통과
- **Done**: 55cf2f9b1a58007a77b00422445bd33c2477da47
- **Commit**: `refactor(server): 저장소 읽기 제한을 공용 모듈로 옮긴다`
  ```
  Refs #411
  ```

### [ ] Story 2: 캐릭터 이름과 명부 조회의 시간 제한

- **Type**: tdd
- **Goal**: 조회 셋이 30초 안에 끝나고 연결을 돌려주며(G1), 정상 결과는 그대로다(G2).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for lookups that never get a reply
    - `repo/characterRepository.timeout.test.ts`. 스펙 §3.3의 항목을 Story 1의 도우미로 본다.
  - [ ] T2.2 — Pass a fresh signal to the three lookups
    - 생성자의 셋째 선택 인자 `readTimeoutMs`를 두고 `findByNameCandidates`와 `findActiveRosterEntries`에 신호를 넘긴다. 뒤의 것에는 `SINGLE_BATCH_SIZE`도 넘긴다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다. 구현 전에도 통과하는 사례는 회귀 확인용이라고 구분해 적는다
  - [ ] 조회 셋이 저마다 제한 시간 뒤, 막은 시간보다 먼저 오류로 끝나고 빌린 연결이 0이 된다는 단언이 있다
  - [ ] 101건보다 긴 명부를 `getMore`를 막은 채 읽는다는 단언이 있다
  - [ ] 기본 제한이 30초라는 단언이 있다
  - [ ] `findById`, `findByAccount`, `isNameTaken`, `listNameOverlaps`와 쓰기가 신호를 만들지 않는다는 단언이 있다
  - [ ] 새 테스트 파일을 다섯 번 잇달아, CPU 부하를 준 채 다섯 번 돌려 모두 통과한 기록이 로컬 폴더에 있다
  - [ ] 지금 있는 `characterRepository` 테스트를 고치지 않고 통과한다
  - [ ] 기존 `new CharacterRepository(` 호출이 바뀌지 않았다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(server): 응답하지 않는 캐릭터 이름 조회를 30초 뒤에 끊는다`
  ```
  Refs #411
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 옮기면서 패거리 읽기의 제한이 빠진다 | 지금의 시간 제한 테스트가 단언을 바꾸지 않고 통과해야 한다 |
| 제한을 걸지 않기로 한 메서드에 신호가 들어간다 | 신호를 만들지 않는다는 단언으로 막는다 |
| 새 시간 테스트가 느린 CI에서 흔들린다 | 연결을 미리 만들고 하한에 여유를 두며, 부하를 준 채로도 돌려 본다 |

## Overall Acceptance Criteria

- [ ] G1: 조회 셋이 응답이 없으면 제한 시간에 끝나고 연결을 돌려준다
- [ ] G2: 기존 테스트가 그대로 통과하고 호출자의 코드가 바뀌지 않았다
- [ ] G3: 제한 값과 신호를 만드는 코드가 `readLimit.ts` 한 곳이다
