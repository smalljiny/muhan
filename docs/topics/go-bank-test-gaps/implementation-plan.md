# Implementation Plan: go-bank-test-gaps

## Overview

이동과 은행 테스트의 빈틈을 메우고 낡은 주석을 고친다. 실행 코드는 바꾸지 않는다. Story는 셋이다. 이동(1) → 은행(2) → 주석(3). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/go-bank-test-gaps/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #363, #314. PR이 병합되면 두 이슈를 모두 닫는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/go-bank-test-gaps/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
C=packages/client/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- packages/client data "$S/ops" "$S/family" "$S/repo" "$S/db" "$S/bank" "$S/combat" "$S/index.ts" "$S/world/goGates.ts" "$S/world/tryMove.ts" "$S/world/moveGates.ts" "$S/world/stealth.ts" "$S/ws/handlers/bankCommand.ts" "$S/ws/handlers/bankVaultFlow.ts" "$S/ws/handlers/bankVaultTrade.ts"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 사례와 단언을 더하기만 한다.

### P-X 계획 밖 변경

허용하지 않은 기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

### P-D 지키는 코드를 바꿔 보기

새 테스트는 처음부터 통과한다. 그래서 테스트마다 그것이 지키는 코드를 작업 트리에서 잠깐 바꿔 실패하는 것을 보고, 바꾼 내용과 실패한 테스트 이름을 로컬 폴더에 적은 뒤 되돌린다. 되돌린 뒤 P-F를 다시 확인한다.

## Story List

### [x] Story 1: 이동 테스트

- **Type**: tdd
- **Goal**: 대기 단계가 은신 단계를 막는 것, 경비 판정의 일치, 고정 문구의 짝을 테스트가 지킨다(G1~G3, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Prove that the attack wait stops the stealth roll
    - `$S/world/tryMove.go.test.ts`: 숨은 도둑이 대기로 거부되면 은신 굴림과 해제를 부르지 않고 `stealth`는 `not-hidden`이다. 같은 이동자가 대기 없이 가면 굴림을 한 번 부른다.
  - [x] T1.2 — Compare both guard verdicts on every input
    - `$S/world/goGates.property.test.ts`의 경비 문구 property에 두 결과의 `ok`가 같다는 단언을 더한다.
  - [x] T1.3 — Pin the fixed messages through the ordered evaluation
    - `$S/world/goGates.order.test.ts`: 스펙 §3.1의 열 게이트마다 그 게이트만 거부하는 입력으로 `evaluateGoDepartureGates`나 `evaluateGoDestinationGates`의 문구를 원문 문자열로 확인한다. 원본 줄을 주석으로 단다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/world/tryMove.go.test.ts src/world/goGates` exit 0
  - [x] T1.3의 사례가 열 게이트를 모두 담고 `GO_TEXT`를 가져오지 않는다
  - [x] P-D 기록이 로컬 폴더에 있다
  - [x] `git diff --name-only HEAD -- packages | grep -v '\.test\.ts$'` 출력 0줄(exit 1)
  - [x] P-F·P-L 통과
- **Done**: eaa61c2aba141f27636a941b637aa486404137e1
- **Commit**: `test(server): 이동 대기와 게이트 문구의 빈틈을 메운다`
  ```
  대기 거부 테스트의 이동자는 원래 은신 굴림을 하지 않아 단계 순서가 바뀌어도
  통과했다.

  Refs #363
  ```

### [x] Story 2: 은행 테스트

- **Type**: tdd
- **Goal**: 기다리는 동안 방을 옮긴 은행 명령의 판정과 통지 방을 테스트가 지킨다(G4, 스펙 §3.2).
- **Tasks**:
  - [x] T2.1 — Cover queued commands whose actor moved
    - `$S/ws/handlers/bankVaultRoom.test.ts`: 앞 명령이 레인을 잡은 동안 보관과 받아를 하나씩 보내고 방을 옮긴다. 은행이 아닌 방이면 거부가 본인에게 가고 두 방 모두 그 명령의 통지가 없고 물건이 그대로다. 다른 은행이면 물건이 옮겨지고 통지는 옮긴 은행에만 나간다. 명령이 정말 기다렸다는 것(방을 옮기기 전에 처리되지 않았음)도 확인한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/bank` exit 0
  - [x] P-D 기록이 로컬 폴더에 있다
  - [x] `git diff --name-only HEAD -- packages | grep -v '\.test\.ts$'` 출력 0줄(exit 1)
  - [x] P-F·P-L 통과
- **Done**: df9ee2eec8d0a58babdf495ad30020b4929521e6
- **Commit**: `test(server): 기다리는 동안 방을 옮긴 은행 명령을 고정한다`
  ```
  차례가 왔을 때의 방으로 다시 판정하는 동작에 테스트가 없었다.

  Refs #314
  ```

### [ ] Story 3: 낡은 주석

- **Type**: refactor
- **Goal**: 주석 넷이 지금의 코드와 원본에 맞는다(G5, 스펙 §3.3).
- **Tasks**:
  - [ ] T3.1 — Correct the four stale comments
    - 스펙 §3.3 표의 네 자리를 고친다. 원본 줄은 `iconv -c -f euc-kr -t utf-8 legacy/muhan/src/bank.c | grep -n 'broadcast_rom'`으로 확인한다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- packages`가 스펙 §3.3의 네 파일만 낸다(커밋 직전 기준, exit 0)
  - [ ] 그 diff의 바뀐 줄이 모두 주석이다
  - [ ] P-F·P-L 통과
- **Commit**: `docs(server): 은행 관련 주석의 원본 줄과 함수 이름을 맞춘다`
  ```
  Refs #314
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 처음부터 통과하는 테스트가 아무것도 지키지 않는다 | P-D가 실패를 기록하게 한다 |
| 다른 게이트가 먼저 거부해 문구가 우연히 맞는다 | 기준 입력이 모든 게이트를 통과함을 기존 테스트가 확인하고, 사례마다 한 게이트만 바꾼다 |

## Overall Acceptance Criteria

- [ ] G1: 대기 단계가 은신 단계를 막는 것을 테스트가 증명한다
- [ ] G2: 경비 property가 통과 여부도 비교한다
- [ ] G3: 고정 문구 열 개의 짝을 순차 평가로 확인한다
- [ ] G4: 기다린 은행 명령의 방을 확인한다
- [ ] G5: 주석 넷이 맞는다
