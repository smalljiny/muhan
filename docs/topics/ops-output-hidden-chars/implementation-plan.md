# Implementation Plan: ops-output-hidden-chars

## Overview

운영 명령의 출력에 남은 세 문제를 고친다. Story는 셋이다. 숨은 문자(1) → 이름 인자와 안내(2) → 기준 문서(3). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/ops-output-hidden-chars/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #404

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/ops-output-hidden-chars/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

의존성을 더하지 않는다. 운영 DB에 접속하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port packages/shared packages/client
```

### P-T 기존 테스트

기존 테스트의 사례를 지우지 않는다. 바꿔도 되는 단언은 소속 경합 안내 문구 두 곳(`familyCli.create.test.ts`, `familyCli.names.test.ts`)뿐이다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, 다른 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 오류 줄의 숨은 문자를 드러낸다

- **Type**: tdd
- **Goal**: `maskedMessage`를 거친 줄에 숨은 문자가 그대로 나오지 않는다(G1, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for hidden characters in the three lines
    - 스펙 §3.4의 네 문자와, 접속 문자열과 섞인 경우, 그대로여야 하는 한글과 역슬래시 경로를 본다.
  - [x] T1.2 — Escape hidden characters after masking
    - `packages/server/src/ops/opsOutput.ts`의 `maskedMessage`만 고친다. 순서는 스펙 D1이다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] `DB 오류:`, `대상 DB:`, `파일을 읽을 수 없습니다:` 줄마다 ESC가 `\u001b`로 나온다는 단언이 있다
  - [x] 비밀번호 안에 숨은 문자가 있어도 비밀번호의 조각이 남지 않는다는 단언이 있다
  - [x] 한글 문구와 역슬래시가 든 경로가 그대로 나온다는 단언이 있다
  - [x] `opsOutput.test.ts`의 기존 단언이 바뀌지 않았다
  - [x] P-F·P-L 통과
- **Done**: 02c941d535da0a55f3ae392f6836ce8ab25e2253
- **Commit**: `fix(server): 운영 명령의 오류 줄에서 숨은 문자를 드러낸다`
  ```
  Refs #404
  ```

### [x] Story 2: 이름 인자의 접속 문자열과 경합 안내

- **Type**: tdd
- **Goal**: 이름 자리의 접속 문자열을 연결 전에 거부하고 경합 안내가 늘 맞다(G2·G3, 스펙 §3.2·§3.3).
- **Tasks**:
  - [x] T2.1 — Write failing tests for connection strings in name arguments
    - 세 이름 자리에 두 스킴과 대문자 스킴을 넣는다.
  - [x] T2.2 — Reject connection strings before connecting
    - `packages/server/src/ops/familyArgs.ts`에 두고 `familyCli.ts`의 `create`와 `boss` 해석이 부른다. 스킴을 찾는 함수는 `opsOutput.ts`에서 내보낸다. 패거리 이름은 형식 검사보다 먼저 본다.
  - [x] T2.3 — Reword the membership race guidance
    - 스펙 §3.2의 문구로 바꾸고 기존 단언 두 곳을 맞춘다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 거부한 출력에 넣은 사용자 이름, 비밀번호, 호스트가 없고, env 읽기와 연결이 0번이며, 종료 코드가 1이라는 단언이 있다
  - [x] 스킴이 값 중간에 있어도, 길이 제한을 넘는 패거리 이름이어도 스펙 §3.3의 문구가 나온다는 단언이 있다
  - [x] 숨은 문자가 든 두목 이름의 경합 안내에서 명령 부분에 이름이 들어 있지 않다는 단언이 있다
  - [x] P-F·P-L 통과
- **Done**: fb863030cb981a9334829c7ad3a9aed5c70c366e
- **Commit**: `fix(server): 패거리 운영 명령이 이름 자리의 접속 문자열을 되비추지 않는다`
  ```
  소속 경합 안내는 붙여 쓸 수 없는 이름 대신 자리 이름을 적는다.

  Refs #404
  ```

### [ ] Story 3: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 바뀐 출력과 맞는다.
- **Tasks**:
  - [ ] T3.1 — Update the masking section of the vote reference
    - `docs/specs/vote-ballot.md`의 접속 문자열 가리기 절에 숨은 문자와 순서를 적고, 이름 인자를 가리지 않는다는 문장을 고친다.
  - [ ] T3.2 — Update the operator command section of the family reference
    - `docs/specs/family-guild.md`의 순서와 이름 찍기를 고친다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -n '접속 문자열이어도 가리지 않는다' docs/specs/vote-ballot.md` 출력 0줄(exit 1)
  - [ ] `git diff --name-only HEAD -- packages` 출력 0줄(exit 0)
  - [ ] P-F·P-L 통과
- **Commit**: `docs(specs): 운영 명령의 출력 규칙을 고쳐 적는다`
  ```
  Refs #404
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 드러내기를 먼저 해 가리기 규칙이 달라진다 | 순서를 고정하고 섞인 입력을 단언한다 |
| 오류 줄의 평범한 글자까지 바뀐다 | 한글과 역슬래시 경로가 그대로라는 단언을 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 세 줄에 숨은 문자가 그대로 나오지 않는다
- [ ] G2: 경합 안내가 어떤 이름에서도 맞다
- [ ] G3: 이름 자리의 접속 문자열이 화면에 남지 않는다
