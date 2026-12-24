# Implementation Plan: shared-test-fixtures

## Overview

테스트 도우미 셋을 하나씩 정리한다. 서로 기대지 않으므로 커밋마다 따로 되돌릴 수 있다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/shared-test-fixtures/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #404 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/shared-test-fixtures/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 병합한 뒤에는 새로 들어온 테스트가 옛 도우미를 쓰는지 본다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages`의 파일에만 적용한다.

### P-F 동결

제품 코드와 의존성을 바꾸지 않는다. 아래 출력이 0줄이다(파이프 끝의 `grep`이 exit 1).

```bash
git diff --name-only "$MB" | grep -vE '(\.test\.ts|\.testutil\.ts)$' | grep -v '^docs/'
```

### P-T 바꿀 파일

- Story 1: `packages/shared/src/schema`의 새 파일 `character.testutil.ts`와 `character*.test.ts` 아홉 파일
- Story 2: `packages/server/src/property`의 새 파일 `resolvePropertySeed.testutil.ts`, `resolvePropertySeed.test.ts`, `packages/server/src/bank`의 `bankGoldCoordinator.testutil.ts`와 `bankGoldCoordinator.testutil.test.ts`(지움), `resolvePropertySeed`를 가져오는 테스트
- Story 3: `packages/server/src/ws/mongoSocketHarness.testutil.ts`와 `buildMongoSocketApp`을 부르는 테스트와 도우미

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

테스트의 개수가 줄거나 늘지 않았는지 본다. 첫 Story 전에 고칠 파일들을 `vitest run <파일들> --reporter=json`으로 돌려 테스트 이름의 목록을 로컬 폴더에 남기고, Story마다 고친 파일의 목록과 견준다. 파일을 옮긴 Story 2는 파일 경로를 빼고 견준다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 캐릭터 스키마 테스트의 바탕 문서를 모은다

- **Type**: refactor
- **Goal**: 스펙 §3.1대로 바탕 문서가 한 곳에 있다(G1).
- **Tasks**:
  - [x] T1.1 — Record the test names and the base documents before the change
  - [x] T1.2 — Add the shared valid character helper
  - [x] T1.3 — Use the helper in the nine character schema tests
- **Completion Criteria**:
  - [x] P-V의 명령이 모두 exit 0이고 테스트 이름의 목록이 같다
  - [x] `git grep -n "function validCharacter" -- packages/shared`가 `character.testutil.ts`의 한 줄만 낸다(exit 0)
  - [x] 아홉 파일이 쓰는 바탕 문서의 `class`와 `schemaVersion`이 고치기 전과 같음을 견준 표가 로컬 폴더에 있다
  - [x] `pnpm --filter shared build` 뒤 `find packages/shared/dist -name '*testutil*'`의 출력이 0줄이다(exit 0)
  - [x] P-F·P-L·P-T 통과
- **Done**: f30389cf863bce8db0f490fcd7f6311316033f19
- **Commit**: `test(shared): 캐릭터 스키마 테스트의 바탕 문서를 모은다`
  ```
  Refs #404
  ```

### [x] Story 2: 씨앗을 정하는 도우미를 은행 밖으로 옮긴다

- **Type**: refactor
- **Goal**: 스펙 §3.2대로 옮긴다(G2).
- **Tasks**:
  - [x] T2.1 — Move the property seed helper and its test
  - [x] T2.2 — Import the helper from its new place in every caller
- **Completion Criteria**:
  - [x] P-V의 명령이 모두 exit 0이고 테스트 이름의 목록이 같다
  - [x] `git grep -nE "bankGoldCoordinator\.testutil" -- packages/server/src ':!packages/server/src/bank' ':!packages/server/src/ws/bankLiveWorld.integration.test.ts'`가 exit 1(출력 없음)이다. 구현 중 고침: `ws/bankLiveWorld.integration.test.ts`는 `makeBankGoldCoordinator`를 쓰는 은행 통합 테스트라 G2의 대상이 아니어서 뺀다
  - [x] `git grep -n "resolvePropertySeed" -- packages/server/src/bank/bankGoldCoordinator.testutil.ts`가 exit 1(출력 없음)이다
  - [x] P-F·P-L·P-T 통과
- **Done**: 2bf96b67716705920fdc144d2ade75943798cd49
- **Commit**: `test(server): 씨앗을 정하는 도우미를 은행 밖으로 옮긴다`
  ```
  Refs #404
  ```

### [x] Story 3: 소켓 앱 도우미의 선택 입력을 이름으로 받는다

- **Type**: refactor
- **Goal**: 스펙 §3.3의 모양으로 받는다(G3).
- **Tasks**:
  - [x] T3.1 — Take the optional inputs of the socket app helper by name
  - [x] T3.2 — Update every caller of the socket app helper
- **Completion Criteria**:
  - [x] P-V의 명령이 모두 exit 0이고 테스트 이름의 목록이 같다
  - [x] `buildMongoSocketApp`의 매개변수가 다섯이고, 부르는 곳에 자리를 채우는 `undefined` 인자가 없다. 부르는 파일마다 고치기 전에 준 입력과 고친 뒤의 입력을 견준 표가 로컬 폴더에 있다
  - [x] `wallNowMs`와 `bindPlayTime` 중 하나만 주면 `pnpm type-check`가 실패하는 것을 잠시 바꿔 확인하고 되돌린 기록이 로컬 폴더에 있다
  - [x] 주지 않은 필드는 묶음에 키가 없음을 확인한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 508620221e41f9e1de768c1dd1ba9545247d9a5d
- **Commit**: `test(server): 소켓 앱 도우미의 선택 입력을 이름으로 받는다`
  ```
  Refs #404
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 자리로 준 인자를 다른 이름에 옮겨 테스트가 다른 것을 확인한다 | 파일마다 고치기 전과 뒤의 입력을 견준 표를 남긴다 |
| 바탕 값이 바뀌어 단언의 뜻이 달라진다 | `class`와 `schemaVersion`을 파일마다 견준다 |

## Overall Acceptance Criteria

- [ ] G1: 바탕 문서가 한 곳에 있다
- [ ] G2: 은행이 아닌 테스트가 은행 도우미를 가져오지 않는다
- [ ] G3: 선택 입력을 이름으로 준다
- [ ] G4: 테스트의 개수, 이름, 단언이 그대로다
