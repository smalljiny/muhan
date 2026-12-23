# Implementation Plan: family-read-timeout

## Overview

패거리 저장소의 읽기마다 30초 제한을 둔다. 순서는 읽기의 제한(1) → 표 갱신 간격과의 관계(2)다. 2는 1이 만든 상수를 쓴다. 기준 문서(스펙 §3.5)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/family-read-timeout/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #411 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/family-read-timeout/`에 둔다.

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

기존 테스트의 사례와 단언은 바꾸지 않는다. 더해도 되는 것은 `family/familyDirectory.test.ts`의 사례 하나다. 테스트 도우미는 `repo/mongoTestDb.testutil.ts`에 선택 인자를 더하는 것만 된다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 패거리 읽기의 시간 제한

- **Type**: tdd
- **Goal**: 읽기 여덟이 제한 시간 안에 끝나고 연결을 돌려준다(G1, G3).
- **Tasks**:
  - [x] T1.1 — Let the Mongo test helper enable server test commands
    - `createMongoTestDb`의 선택 인자다. 켜면 mongod를 `--setParameter enableTestCommands=1`로 띄운다. 넘기지 않으면 지금과 같다.
  - [x] T1.2 — Write failing tests for reads that never get a reply
    - 새 파일 `packages/server/src/repo/familyRepository.timeout.test.ts`. `failCommand`의 `blockConnection`으로 `find`와 `aggregate`의 응답을 막고, 생성자에 짧은 제한을 넣는다. 스펙 §3.4의 다섯 항목을 본다. 빌린 연결 수는 클라이언트의 `connectionCheckedOut`, `connectionCheckedIn` 이벤트로 센다.
    - 사례마다 끝난 뒤 `failCommand`를 끈다. 앞 사례가 막은 것이 다음 사례로 넘어가지 않게 한다.
  - [x] T1.3 — Pass a fresh abort signal to every family read
    - `packages/server/src/repo/familyRepository.ts`. `FAMILY_READ_TIMEOUT_MS`, 생성자의 둘째 인자 `readTimeoutMs`, 비공개 `readOptions()`를 둔다. `countMemberships`의 두 집계는 신호 하나를 함께 쓴다.
    - 주석에는 `timeoutMS`를 쓰지 않는 까닭, 쓰기에 걸지 않는 까닭을 적는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.2의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 읽기 여덟이 저마다 제한 시간 뒤, 막은 시간보다 먼저 오류로 끝난다는 단언이 있다
  - [x] 끝난 뒤 빌린 연결 수가 0이라는 단언이 있다
  - [x] 한 읽기가 끊겨도 같은 클라이언트의 다른 읽기가 정상으로 끝나고, 끊긴 뒤의 다음 읽기가 정상 결과를 준다는 단언이 있다
  - [x] 제한보다 오래 걸리는 쓰기가 끊기지 않고 끝난다는 단언이 있다
  - [x] 기본 제한이 30초라는 단언이 있다
  - [x] 사례마다 `failCommand`를 끄고, 새 테스트 파일을 따로 돌려 10초 안에 끝난다. 잰 시간을 보고서에 적는다
  - [x] 새 테스트 파일을 다섯 번 잇달아 돌려 모두 통과한 기록이 로컬 폴더에 있다
  - [x] `git grep -n 'AbortSignal.timeout' -- packages/server/src/repo/familyRepository.ts`가 한 줄이고, 쓰기 메서드는 `readOptions()`를 부르지 않는다
  - [x] 두 주석(T1.3)이 있다
  - [x] `createMongoTestDb`를 부르는 기존 코드가 바뀌지 않았다
  - [x] P-F·P-L·P-T 통과
- **Done**: feb49e88b4517f2a1f3979f624697cbb3313f608
- **Commit**: `fix(server): 응답하지 않는 패거리 읽기를 30초 뒤에 끊는다`
  ```
  Refs #411
  ```

### [ ] Story 2: 표 갱신이 겹치지 않는 조건

- **Type**: tdd
- **Goal**: 표 갱신 간격이 읽기 제한보다 길다는 관계를 테스트가 지킨다(G2).
- **Tasks**:
  - [ ] T2.1 — Write a failing test for the interval and limit relation
    - `packages/server/src/family/familyDirectory.test.ts`에 사례 하나를 더한다. 내보낸 `REFRESH_INTERVAL_MS`가 `FAMILY_READ_TIMEOUT_MS`보다 큰지 본다.
  - [ ] T2.2 — Export the refresh interval and explain the relation
    - `packages/server/src/family/familyDirectory.ts`. 값은 60초 그대로다. 주석에 "읽기 제한보다 길어 앞 읽기와 겹치지 않는다"는 관계를 적는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] `REFRESH_INTERVAL_MS`의 값이 60_000 그대로이고 주석이 관계를 적는다
  - [ ] `familyDirectory.ts`에 겹침을 막는 상태를 더하지 않았다
  - [ ] `git diff --name-only "$MB" HEAD -- packages/server/src/ws` 출력 0줄이다. develop을 병합했으면 다시 잰 `MB`로 본다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `refactor(server): 패거리 표 갱신 간격이 읽기 제한보다 길어야 함을 고정한다`
  ```
  Refs #411
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 시간에 기대는 테스트가 CI에서 흔들린다 | 막는 시간을 제한 시간보다 넉넉히 길게 두고, 정확한 시각이 아니라 먼저 끝났는지만 본다. 다섯 번 잇달아 돌린다 |
| 끊긴 연결이 풀 전체를 비워 다른 읽기까지 실패한다 | 함께 돌던 읽기가 정상으로 끝나는지 테스트한다 |
| 쓰기까지 끊겨 반영됐는지 알 수 없게 된다 | 쓰기는 신호를 받지 않고, 오래 걸리는 쓰기의 테스트가 지킨다 |

## Overall Acceptance Criteria

- [ ] G1: 응답이 없는 패거리 읽기가 30초 안에 끝나고 연결을 돌려준다
- [ ] G2: 표 갱신 간격이 읽기 제한보다 길다
- [ ] G3: 기존 패거리 테스트가 바뀌지 않고 통과한다
