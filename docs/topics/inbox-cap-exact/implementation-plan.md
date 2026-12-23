# Implementation Plan: inbox-cap-exact

## Overview

편지 보내기와 메모 남기기의 상한 판정과 저장을 받는 사람마다 한 번에 하나씩 돌린다. Story는 넷이다. 키별 차례 도구(1) → 우편(2) → 메모(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/inbox-cap-exact/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #356

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/inbox-cap-exact/`에 둔다.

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

기존 테스트의 사례와 단언을 지우거나 바꾸지 않는다. 바꿔도 되는 것은 `sendMail`과 `writeMemo` 호출에 인자 하나를 더하는 것, 두 명령의 의존 묶음을 만드는 테스트 도우미와 묶음의 모양을 보는 단언에 `perRecipient`를 더하는 것뿐이다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 키별 차례 도구

- **Type**: tdd
- **Goal**: 같은 키의 작업을 하나씩 돌리고 결과를 돌려준다(G3).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the keyed serial runner
    - 풀리는 때를 테스트가 정하는 Promise로 순서를 본다. 실제 시간을 기다리지 않는다.
  - [x] T1.2 — Implement the keyed serial runner
    - `packages/server/src/util/keyedSerial.ts`의 `createKeyedSerial()`. `run`과 `size`만 둔다. 대기 수의 상한은 두지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 같은 키의 세 작업이 부른 순서대로 하나씩 돌고 저마다 자기 결과를 받는다는 단언이 있다
  - [x] 다른 키의 작업은 앞 키의 작업이 끝나지 않아도 시작한다는 단언이 있다
  - [x] 앞 작업이 거부되거나 동기로 던져도 다음 작업이 돌고, 실패는 그 작업을 부른 쪽만 받는다는 단언이 있다
  - [x] 실패한 작업 뒤에 처리되지 않은 거부(`unhandledRejection`)가 남지 않는다는 단언이 있다
  - [x] 마지막 작업이 끝나면 성공이든 실패든 `size()`가 0이라는 단언이 있다
  - [x] 대기 작업이 5개를 넘어도 거부하지 않는다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 6b2c3e0cd9d4b09a3791917ddd6b20270d89b54d
- **Commit**: `feat(server): 같은 키의 작업을 하나씩 돌리는 도구를 만든다`
  ```
  Refs #356
  ```

### [x] Story 2: 우편함의 상한을 정확히 지킨다

- **Type**: tdd
- **Goal**: 여러 보낸이가 동시에 보내도 우편함은 20통을 넘지 않는다(G1).
- **Tasks**:
  - [x] T2.1 — Write failing tests for concurrent senders
    - 개수 조회가 늦게 풀리는 가짜 저장소에 19통을 두고 두 보낸이가 함께 보낸다.
  - [x] T2.2 — Run the limit check and the insert in one turn
    - `packages/server/src/mail/mailService.ts`의 `sendMail`이 `KeyedSerial`을 마지막 필수 인자로 받는다. 받는 사람 찾기와 줄 없는 확정은 차례 밖에 둔다. `composeMail`, 읽기, 지우기는 바꾸지 않는다. 파일 머리의 근사라는 설명을 고친다.
  - [x] T2.3 — Create the runner when the mail deps are assembled
    - `packages/server/src/ws/mailDeps.ts`의 묶음에 `perRecipient`를 두고 `ws/handlers/mail.ts`가 넘긴다.
  - [x] T2.4 — Add a property test and a MongoDB test
    - 통합 테스트는 `ws/mailLiveWorld.integration.test.ts`의 준비 코드를 따른다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 19통에서 두 보낸이가 함께 보내면 하나는 `mail:sent`를, 하나는 `MAIL_TEXT.mailboxFull`을 받고 20통이 된다는 단언이 있다
  - [x] 한 사람의 저장이 실패해도 기다리던 다음 사람의 편지는 저장된다는 단언이 있다
  - [x] 받는 사람이 다르면 기다리지 않는다는 단언이 있다
  - [x] 없는 받는 사람과 줄 없는 확정은 앞 작업이 끝나지 않아도 답한다는 단언이 있다
  - [x] 임의의 시작 개수와 보낸이들에서 20통과 보낸이별 5통을 넘지 않는다는 property 단언이 있다
  - [x] 실제 MongoDB에서 서로 다른 보낸이의 편지를 한꺼번에 보내 정확히 20통이 된다는 단언이 있다
  - [x] `git diff HEAD -- $S/mail/mailService.ts`에서 `composeMail`, `readMail`, `deleteMail`의 본문이 바뀌지 않았다
  - [x] `grep -n '근사' $S/mail/mailService.ts` 출력 0줄(exit 1)
  - [x] P-F·P-L·P-T 통과
- **Done**: e2d6ca806484f3729756486289f9b818eee6c1a3
- **Commit**: `fix(server): 여러 사람이 동시에 보내도 우편함 상한을 지킨다`
  ```
  Refs #356
  ```

### [x] Story 3: 메모함의 상한을 정확히 지킨다

- **Type**: tdd
- **Goal**: 여러 보낸이가 동시에 남겨도 메모함은 20건을 넘지 않는다(G2).
- **Tasks**:
  - [x] T3.1 — Write failing tests for concurrent memo senders
    - Story 2와 같은 방식이다.
  - [x] T3.2 — Run the memo limit check and the insert in one turn
    - `packages/server/src/memo/memoService.ts`의 `writeMemo`. 받는 사람 찾기, 길이, 빈 본문의 판정은 차례 밖에 둔다. 파일 머리의 근사라는 설명을 고친다.
  - [x] T3.3 — Create the runner when the memo deps are assembled
    - `packages/server/src/ws/memoDeps.ts`와 `ws/handlers/memo.ts`. 우편과 다른 인스턴스다.
  - [x] T3.4 — Add a property test and a MongoDB test
    - 통합 테스트는 `ws/memoLiveWorld.integration.test.ts`의 준비 코드를 따른다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 19건에서 두 보낸이가 함께 남기면 하나는 남고 하나는 `MEMO_TEXT.inboxFull`을 받아 20건이 된다는 단언이 있다
  - [x] 한 사람의 저장이 실패해도 기다리던 다음 사람의 메모는 남는다는 단언이 있다
  - [x] 없는 받는 사람, 너무 긴 본문, 빈 본문은 앞 작업이 끝나지 않아도 답한다는 단언이 있다
  - [x] 임의의 시작 개수와 보낸이들에서 20건과 보낸이별 5건을 넘지 않는다는 property 단언이 있다
  - [x] 실제 MongoDB에서 서로 다른 보낸이의 메모를 한꺼번에 남겨 정확히 20건이 된다는 단언이 있다
  - [x] 우편과 메모의 묶음이 서로 다른 `perRecipient`를 가진다는 단언이 있다
  - [x] `grep -n '근사' $S/memo/memoService.ts` 출력 0줄(exit 1)
  - [x] P-F·P-L·P-T 통과
- **Done**: 383c0f7afeb76073b3c74a0f9e889c8e30a49db8
- **Commit**: `fix(server): 여러 사람이 동시에 남겨도 메모함 상한을 지킨다`
  ```
  Refs #356
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 정확한 상한과 그 전제를 적는다.
- **Tasks**:
  - [ ] T4.1 — Update the mail reference
    - `docs/specs/mail.md`에서 상한을 근사로 적은 곳(상수 표, 알려진 한계, 원본과의 차이, 결정 표의 OQ2)을 고치고 스펙의 D1, D2를 옮긴다. 읽기 한도 40통을 두는 까닭은 전에 넘친 편지로 바꾼다.
  - [ ] T4.2 — Update the memo reference
    - `docs/specs/growth-personal-commands.md`의 메모 상한을 같게 고친다.
  - [ ] T4.3 — Record the two known limits
    - 두 문서에 스펙 §6의 두 한계를 적는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] 두 문서에서 우편함과 메모함의 상한을 근사라고 적은 문장이 없다(`grep -n '근사' docs/specs/mail.md docs/specs/growth-personal-commands.md`의 남은 줄이 다른 내용임을 보고서에 적는다)
  - [ ] 두 문서가 단일 프로세스라는 전제와, 응답이 오지 않는 DB와 서버가 겹쳐 도는 배포의 한계를 적는다
  - [ ] `mail.md`가 읽기 한도 40통을 두는 까닭과, 대기 수를 제한하지 않는 까닭을 적는다
  - [ ] `git diff --name-only HEAD -- packages` 출력 0줄(exit 0)
  - [ ] P-F 통과
- **Commit**: `docs(specs): 우편함과 메모함의 상한이 정확한 까닭을 적는다`
  ```
  Refs #356
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 앞 작업의 실패가 뒤 작업이나 프로세스로 번진다 | Story 1에서 거부, 동기 예외, 처리되지 않은 거부를 단언한다 |
| 차례를 기다리다 서로 멈춘다 | 차례 안에서는 저장소만 부르고 레인에 작업을 넣지 않는다 |
| 응답 없는 DB가 같은 받는 사람의 다른 보낸이를 막는다 | 다른 받는 사람에는 번지지 않는다는 것을 단언하고 한계를 문서에 적는다 |

## Overall Acceptance Criteria

- [ ] G1: 우편함이 20통을 넘지 않는다
- [ ] G2: 메모함이 20건을 넘지 않는다
- [ ] G3: 다른 받는 사람은 기다리지 않고, 한 사람의 실패가 다음 사람을 막지 않는다
