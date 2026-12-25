# Implementation Plan: account-character-limit

## Overview

상한의 계약과 생성(Story 1), 세션의 안내(Story 2)로 나눈다. Story 1만으로도 상한은 지켜지고, Story 2가 까닭을 알린다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/account-character-limit/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #432

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/account-character-limit/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘은 파일은 줄을 늘리지 않고 새 사례를 새 파일에 둔다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port packages/shared packages/client legacy pnpm-lock.yaml
```

### P-T 바꿀 파일

모두 `packages/server/src` 아래다.

- Story 1 제품 코드: `auth/sessionAuthPort.ts`, `auth/firebaseSessionAuthAdapter.ts`, `auth/inMemorySessionAuthAdapter.ts`, `repo/characterRepository.ts`
- Story 1 테스트: 위 파일의 테스트, `repo`의 조회 시간 제한 테스트, 새 계약 테스트. 포트나 저장소의 가짜 객체에 메서드를 더하는 데 필요하면 그 테스트 파일
- Story 2 제품 코드: `ws/fsm/sessionFsm.ts`, `ws/fsm/sessionModel.ts`
- Story 2 테스트: `ws/fsm`의 새 파일, `ws/sessionAuthFlow.integration.test.ts`나 새 통합 테스트

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 계정이 가진 캐릭터가 다섯이면 새로 만들지 않는다

- **Type**: tdd
- **Goal**: 스펙 §3.1, §3.2, §3.4를 넣는다(G1).
- **Tasks**:
  - [x] T1.1 — Write failing contract tests for the character limit on both adapters
  - [x] T1.2 — Add the limit constant and the contract error to the port
  - [x] T1.3 — Count the live characters of an account in the repository
  - [x] T1.4 — Check the limit and insert in one turn per account
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 두 어댑터 모두 다섯째는 만들고 여섯째는 `CharacterLimitError`로 거부하며, 하나를 지우면 다시 만든다는 단언이 있다
  - [x] 실제 MongoDB를 쓰는 테스트에서 넷을 가진 계정이 동시에 여러 번 만들어도 하나만 성공하고 문서가 다섯이라는 단언이 있다. 차례를 지키는 코드를 잠시 빼면 실패하는 것을 확인한 기록이 로컬 폴더에 있다
  - [x] 앞의 생성이 실패해도 다음 생성이 진행되고, 다른 계정의 생성은 기다리지 않는다는 단언이 있다
  - [x] 자리가 없고 이름도 이미 있으면 상한의 에러가 난다는 단언이 있다
  - [x] 여섯을 이미 가진 계정이 목록을 모두 받고 고르고 지울 수 있으며, 넷이 될 때까지 만들지 못한다는 단언이 있다
  - [x] 개수 조회에 다른 조회와 같은 시간 제한이 걸린다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 658ee1135aa8328ca4142d9e19e8af3c9cb15b24
- **Commit**: `feat(server): 한 계정의 캐릭터를 다섯으로 제한한다`
  ```
  같은 계정의 여러 연결이 함께 만들어도 넘지 않게 계정별로 차례를 지킨다.

  Refs #432
  ```

### [ ] Story 2: 자리가 없으면 생성 대화를 시작하기 전에 알린다

- **Type**: tdd
- **Goal**: 스펙 §3.3을 넣는다(G2).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for a full account at the select and confirm steps
  - [ ] T2.2 — Refuse to start the creation dialogue when the account is full
  - [ ] T2.3 — Return to the select step when the final check refuses the character
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 다섯을 가진 계정이 새 캐릭터 생성을 고르면 `error{rule_rejected}`와 스펙의 문구만 받고 선택 화면에 머물며, 이어서 가진 캐릭터를 고를 수 있다는 단언이 있다
  - [ ] 넷을 가진 계정은 지금처럼 이름 물음을 받는다는 단언이 있다
  - [ ] 확정에서 거부되면 캐릭터 목록, 선택 물음, 오류의 순서로 받고 선택 화면으로 돌아간다는 단언이 있다
  - [ ] 그 오류는 한 번만 나가고, 다음에 선택 화면으로 돌아올 때는 나가지 않는다는 단언이 있다. 목록 조회가 실패한 경우도 본다
  - [ ] 기다리는 사이 소켓이 닫히면 두 자리 모두 아무것도 보내지 않고 상태가 그대로라는 단언이 있다
  - [ ] 실제 소켓을 쓰는 통합 테스트 하나가 다섯을 가진 계정의 거부를 본다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(server): 캐릭터 자리가 없으면 생성 대화를 시작하기 전에 알린다`
  ```
  Refs #432
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 한 계정으로 여러 캐릭터를 만드는 테스트가 상한에 걸린다 | P-V의 전체 테스트로 찾는다. 계정을 나누어 고치고 까닭을 로컬 폴더의 `changed-assertions.md`에 적는다. compose가 필요한 브라우저 테스트는 CI에서 확인한다 |
| 차례를 기다리는 작업 안에서 같은 계정의 차례를 다시 기다린다 | 한 구간에는 세기와 넣기만 둔다 |
| 오류가 선택 물음보다 먼저 나가 화면에서 지워진다 | 순서를 단언한다 |

## Overall Acceptance Criteria

- [ ] G1: 어떤 경로로도 한 계정의 살아 있는 캐릭터가 새로 만들어 다섯을 넘지 않는다
- [ ] G2: 자리가 없으면 생성 대화를 시작하지 않고 까닭을 알린다
