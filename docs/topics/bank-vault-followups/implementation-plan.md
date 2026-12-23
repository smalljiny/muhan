# Implementation Plan: bank-vault-followups

## Overview

은행 보관 명령과 접속이 저장을 기다리는 물건을 모두 검증하지 않게 하고, 통지 방과 문구를 바로잡는다. Story는 셋이다. 대기 문서 고르기(1) → 통지 방·문구·거름 조건(2) → 기준 문서(3). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/bank-vault-followups/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #314 (일부). 명령 `id`의 길이 상한은 #338·#340과 함께 남는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/bank-vault-followups/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- packages/shared packages/client data "$S/save" "$S/repo" "$S/family" "$S/ops" "$S/world/liveCharacterEntry.ts" "$S/items/inventoryOrder.ts" "$S/ws/handlers/bankGold.ts" "$S/ws/handlers/bankObservers.ts" "$S/ws/liveWorldWiring.ts"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 예외는 `$S/ws/bankGates.test.ts`에서 줄바꿈을 뺀 네 문구를 적은 줄(사례 이름 포함)뿐이다. `BankVaultScene`에 방이 더해져 준비 코드가 컴파일되지 않으면 준비 코드만 고친다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 결과에 쓰이지 않는 대기 문서는 검증하지 않는다

- **Type**: tdd
- **Goal**: 다른 사람의 대기 문서가 늘어도 스키마 검증 횟수가 늘지 않고, 겹친 결과는 그대로다(G1, G2, 스펙 §3.1·§3.2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for skipping irrelevant pending documents
    - 새 파일 `$S/world/overlayPendingHoldings.test.ts`: 다른 주체의 문서 여러 건은 전체 스키마로 검증하지 않는다. 검증 횟수는 시간을 재지 말고, 원시 문서에 접근을 세는 getter를 두거나 스키마의 `safeParse`를 감시해 센다. 다른 주체의 손상된 문서는 로그 없이 건너뛴다. 주인을 알 수 없는 손상 문서와 `null`은 로그 한 건씩이다. 저장된 집합에 있는 id의 문서는 주인이 누구든 검증하고 뺀다. 같은 id가 앞에서 더해졌으면 뒤 문서도 본다.
  - [x] T1.2 — Write a property test against the previous rules
    - 같은 파일이나 옆 파일에, 저장된 집합과 대기 목록(내 것, 남의 것, 다른 종류의 주인, 툼스톤, 손상, 겹치는 id)을 무작위로 만들어 모든 문서를 검증하는 단순한 참조 구현과 결과가 같은지 본다. 참조 구현은 테스트 파일에만 둔다. 이 사례는 회귀 확인용이다.
  - [x] T1.3 — Share one overlay function between the bank and the inventory
    - 새 파일 `$S/world/overlayPendingHoldings.ts`에 공용 함수를 둔다. `overlayPendingObjects`와 `overlayPendingBankHoldings`는 이름, 인자, 로그의 필드와 문구를 그대로 두고 그 함수를 부른다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/world src/bank` exit 0
  - [x] `$S/world/overlayPendingObjects.test.ts`와 `$S/bank/bankVault.test.ts`를 고치지 않았다(`git diff --exit-code "$MB" -- packages/server/src/world/overlayPendingObjects.test.ts packages/server/src/bank/bankVault.test.ts` exit 0)
  - [x] `grep -rln 'objectTombstoneSchema.safeParse' packages/server/src/world packages/server/src/bank --include='*.ts' --exclude='*.test.ts'` 출력이 `overlayPendingHoldings.ts` 한 줄이다(exit 0)
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례는 구분해 적었다
  - [x] P-F·P-L 통과
- **Done**: 28cfaad713185d960e6af8d8e02b336cc337eab5
- **Commit**: `perf(server): 결과에 쓰이지 않는 저장 대기 물건은 검증하지 않는다`
  ```
  은행 보관 명령과 접속이 서버 전체의 저장 대기 물건을 하나씩 전체 스키마로 검증했다.
  주인과 id만 먼저 보고 남의 물건은 건너뛴다. 겹친 결과는 그대로다.

  Refs #314
  ```

### [x] Story 2: 통지는 명령한 은행으로, 문구는 앞뒤 줄바꿈 없이

- **Type**: tdd
- **Goal**: 관찰 통지가 명령한 방에 나가고, 거부 문구의 앞뒤 줄바꿈이 없고, 거름 조건을 테스트가 지킨다(G3~G5, 스펙 §3.3·§3.4).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the room of the notice
    - 새 파일 `$S/ws/handlers/bankVaultRoom.test.ts`: 보관, `모두` 보관, 받아, `모두` 받아, 사라지는 이벤트 물건마다 보관함을 읽는 동안 행위자가 다른 방으로 옮긴다. 통지는 은행에만 나가고, 옮겨 간 방에는 나가지 않으며, 물건은 옮겨지고 본인 결과가 온다. 방을 옮기지 않은 사례는 회귀 확인용이다.
  - [x] T2.2 — Write failing tests for messages without edge line breaks
    - `BANK_MESSAGES`의 모든 문구가 앞뒤에 줄바꿈이 없다는 사례를 더하고, 기존 네 문구의 기대값을 고친다.
  - [x] T2.3 — Pin the filter differences with table tests
    - 새 파일 `$S/ws/bankFilterMatrix.test.ts`: 스펙 §3.4 표의 모든 칸을 단일과 `모두`의 판정 함수로 확인한다. 단일 받아의 이벤트 물건이 사라지는 칸은 판정 함수가 아니라 `bankVaultTrade.ts`의 `applyRetrieve`가 정하므로 그 함수로 확인한다. 줄마다 `bank.c`나 `object.c`의 줄 번호를 적는다. 동작을 바꾸지 않으므로 회귀 확인용이다. 표와 다른 칸이 나오면 고치지 말고 멈춰 보고한다.
  - [x] T2.4 — Carry the starting room through the vault flow
    - `$S/ws/handlers/bankVaultFlow.ts`가 해석한 방을 `BankVaultScene`에 싣고, `$S/ws/handlers/bankVaultTrade.ts`의 통지가 그 방을 쓴다. 쓰지 않게 된 `resolveRoom` 의존은 이 파일의 타입에서 뺀다.
  - [x] T2.5 — Trim the four rejection messages
    - `$S/ws/bankGates.ts`의 `depositCap`·`vaultFull`·`storeContainer`·`retrieveAllHeavy`와 문구 규칙을 적은 주석.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers src/ws/bankGates.test.ts src/ws/bankFilterMatrix.test.ts` exit 0
  - [x] `grep -n 'resolveRoom' packages/server/src/ws/handlers/bankVaultTrade.ts` 출력 0줄(exit 1)
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례는 구분해 적었다
  - [x] P-F·P-L 통과
- **Done**: 15ad36618096b8a81195056a07aab80d625ee945
- **Commit**: `fix(server): 보관·받아 통지를 명령한 은행으로 보낸다`
  ```
  보관함을 읽는 사이 방을 옮기면 통지가 옮겨 간 방에 나갔다. 거부 문구 앞뒤의 터미널
  줄바꿈도 상점처럼 뺀다. 단일과 모두의 거름 조건이 원본과 같음을 테스트로 굳힌다.

  Refs #314
  ```

### [ ] Story 3: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 대기 문서를 고르는 규칙, 통지 방, 문구 규칙, 거름 조건, 남는 한계를 적는다.
- **Tasks**:
  - [ ] T3.1 — Update the reference documents
    - `docs/specs/bank-items.md`: 줄바꿈 규칙(본문과 결정 표), 통지 방, 거름 조건 표, 공용 겹치기 함수. 저장이 끝내 실패해 버려진 물건은 보관함에 다시 보일 수 있다는 한계.
    - `docs/specs/live-world-foundation.md`와 `docs/specs/save-policy.md`: 읽는 쪽이 남의 대기 문서를 검증 없이 건너뛰는 규칙과 로그가 남는 경우.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 위 세 파일이 있다(커밋 직전 기준, exit 0)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
- **Commit**: `docs(specs): 은행 보관의 통지 방과 대기 물건 규칙을 문서에 더한다`
  ```
  단일과 모두의 거름 조건 표와, 저장이 끝내 실패했을 때의 한계도 적는다.

  Refs #314
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 건너뛴 문서 때문에 지운 물건이 되살아나거나 옮겨 간 물건이 남는다 | 저장된 집합에 있는 id는 늘 검증한다. T1.2가 옛 규칙과 무작위로 견준다 |
| 남의 손상된 문서가 로그 없이 지나간다 | 주인이 읽을 때와 저장할 때 로그가 남는다(스펙 §3.2) |
| 떠난 사람의 통지가 은행에 뒤늦게 나온다 | 원본의 순서와 방을 따른 것이다. 지연은 DB 읽기 한 번이다 |

## Overall Acceptance Criteria

- [ ] G1: 남의 대기 문서가 늘어도 스키마 검증 횟수가 늘지 않는다
- [ ] G2: 겹친 결과가 전과 같다
- [ ] G3: 통지는 명령한 은행에만 나간다
- [ ] G4: 거부 문구 앞뒤에 줄바꿈이 없다
- [ ] G5: 거름 조건의 차이가 원본과 같음을 테스트가 지킨다
