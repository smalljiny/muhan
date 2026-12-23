# Implementation Plan: ws-plugin-split

## Overview

770줄인 `ws/plugin.ts`를 역할별 파일로 나누고 접속 처리의 조립을 한 함수에 드러낸다. 순서는 지키는 테스트(1) → 접속 처리의 조립(2) → 송신과 업그레이드 전 검사(3) → 연결과 프레임(4) → 작은 정리(5)다. 옮기기 전에 지금 코드에서 통과하는 테스트로 순서를 먼저 고정한다.

## Spec Reference

> Based on: `docs/topics/ws-plugin-split/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #329

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/ws-plugin-split/`에 둔다.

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

기존 테스트에서 바꿔도 되는 것은 다음뿐이다. 사례와 단언은 지우거나 약하게 하지 않는다.

- `createSafeSend`와 `gameAuthPreValidation`의 import 경로(`frameSerialization.regression.test.ts`, `memoNoticeWiring.test.ts`, `quota.gate.test.ts`, `safeSend.test.ts`)
- `withWorldNotices` 하나로 편지나 패거리까지 보던 사례가 부르는 함수와 그 사례의 이름(`mailNoticeWiring.test.ts`, `familyEntryWiring.test.ts`)
- `commandRegistryDeps.test.ts`에 `deps.save` 단언 더하기

### P-O 지킬 순서

스펙 §3.1의 순서 다섯 가지를 O1~O5로 부른다. 코드를 옮기는 Story는 커밋 전에 옮긴 코드를 옛 코드와 나란히 읽어 다섯 가지를 확인하고 결과를 보고서에 적는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 순서를 지키는 테스트

- **Type**: tdd
- **Goal**: 옮기다 깨지기 쉬운 순서 다섯 가지를 테스트가 지킨다(G3).
- **Tasks**:
  - [x] T1.1 — Map each ordering rule to the tests that guard it
    - O1~O5마다 지키는 기존 테스트의 파일과 이름을 표로 적는다. 테스트가 정말 지키는지는 순서를 잠시 어긋나게 해 실패하는 것으로 본다.
  - [x] T1.2 — Add tests for the rules that no test guards
    - 표에서 빈 칸인 것만 더한다. 지금 제품 코드에서 통과해야 한다. 소켓을 흉내 내어 보기 어려운 것은 더하지 않고 까닭을 표에 적는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] O1~O5의 표가 로컬 폴더에 있고, 칸마다 지키는 테스트나 더하지 않은 까닭이 있다
  - [x] 표의 테스트마다 순서를 어긋나게 했을 때 실패한 기록이 로컬 폴더에 있다
  - [x] 더할 테스트가 없으면 이 Story는 커밋하지 않고 표만 보고한다
  - [x] 제품 코드가 바뀌지 않았다(`git diff --name-only HEAD -- packages/server/src ':!*.test.ts' ':!*.testutil.ts'` 출력 0줄)
  - [x] P-F·P-L·P-T 통과
- **Done**: 530760c21121ff8b69e54ff611b28ef63115aab4
- **Commit**: `test(server): 게임 소켓 연결의 처리 순서를 테스트로 고정한다`
  ```
  Refs #329
  ```

### [x] Story 2: 접속 처리의 조립

- **Type**: tdd
- **Goal**: 접속 처리를 감싸는 순서가 한 함수에 있고 각 감싸개는 자기 일만 한다(G2).
- **Tasks**:
  - [x] T2.1 — Write a failing test for the composed entry wiring
    - `liveWorldEntryWiring.test.ts`. 추종 저장소, 입장 공지, 패거리 정리, 메모와 편지가 모두 붙는지와 새 배치에서 이벤트가 나가는 순서를 본다.
  - [x] T2.2 — Compose the four wrappers in one function
    - `packages/server/src/ws/liveWorldEntryWiring.ts`의 `withEntryWirings`. 안쪽부터 추종과 그룹, 입장과 퇴장 공지, 패거리, 편지와 메모다. 순서의 까닭을 주석에 모은다.
  - [x] T2.3 — Remove the hidden wrappers from the world notice wiring
    - `worldNoticeWiring.ts`에서 두 감싸개의 호출과 import를 뺀다. `plugin.ts`는 `withEntryWirings`만 부른다.
  - [x] T2.4 — Point the mixed tests at the composed function
    - P-T의 둘째 항목이다. 감싸개의 자리를 적은 다른 테스트 머리말의 주석도 맞게 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] `git grep -nE 'withMailNotice|withFamilyEntry' -- packages/server/src/ws/worldNoticeWiring.ts` 출력 0줄(exit 1)
  - [x] `git grep -nE 'with(WorldNotices|FollowGroups|MailNotice|FamilyEntry)' -- packages/server/src/ws/plugin.ts` 출력 0줄(exit 1)
  - [x] 새 배치에서 입장 공지, 메모, 편지 알림이 나가는 순서와, 퇴장 때 공지가 나가는 단언이 있다
  - [x] `withEntryWirings`의 주석이 감싸는 순서와 까닭을 적고, 다른 파일에 남은 옛 자리의 설명이 없다
  - [x] P-F·P-L·P-T 통과
- **Done**: d891afbc700c54598853f775e9480a4a287e43cd
- **Commit**: `refactor(server): 접속 처리를 감싸는 순서를 한 함수에 모은다`
  ```
  Refs #329, #356
  ```

### [x] Story 3: 송신과 업그레이드 전 검사

- **Type**: refactor
- **Goal**: 안전한 송신과 업그레이드 전 검사가 자기 파일에 있다(G1, G3).
- **Tasks**:
  - [x] T3.1 — Move the safe send factory into its own file
    - `packages/server/src/ws/safeSend.ts`. 본문과 주석을 그대로 옮긴다.
  - [x] T3.2 — Move the upgrade gate into its own file
    - `packages/server/src/ws/gameAuthPreValidation.ts`. O1을 적은 주석을 함께 옮기고 줄 번호로 가리키던 말은 고친다.
  - [x] T3.3 — Update the import paths of the four tests
    - P-T의 첫 항목이다. `plugin.ts`에서 다시 내보내지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] 두 함수의 본문이 옮기기 전과 같다(주석의 자리 설명은 뺀다). 견준 결과를 보고서에 적는다
  - [x] O1의 주석이 새 파일에 있고 줄 번호로 가리키는 말이 없다
  - [x] `git grep -nE 'createSafeSend|gameAuthPreValidation' -- packages/server/src/ws/plugin.ts`에 import와 부르는 줄만 있다
  - [x] 새 파일 둘이 `plugin.ts`를 가져오지 않는다
  - [x] P-F·P-L·P-T·P-O 통과
- **Done**: cc4ed6d2460016f7f9272caf38625cd7c66c2c03
- **Commit**: `refactor(server): 안전한 송신과 업그레이드 전 검사를 따로 둔다`
  ```
  Refs #329
  ```

### [x] Story 4: 연결과 프레임

- **Type**: refactor
- **Goal**: 연결 하나의 수명과 프레임 하나의 처리가 자기 파일에 있다(G1, G3).
- **Tasks**:
  - [x] T4.1 — Move the frame processing into its own file
    - `packages/server/src/ws/gameFrame.ts`의 `createFrameProcessor`. `buildSession`, `frameToText`, `assertNever`도 옮긴다.
  - [x] T4.2 — Move the connection lifecycle into its own file
    - `packages/server/src/ws/gameSocket.ts`의 `createGameSocketHandler`. 유량 검사와 프레임 줄 세우기, `close` 정리를 함께 옮긴다.
  - [x] T4.3 — Reduce the plugin to assembly
    - `plugin.ts`에는 상수, Fastify 타입 확장, `registerWebsocket`이 남는다. `socketForContext`처럼 조립만 쓰는 도우미도 남는다. 옮긴 뒤 자리가 맞지 않는 주석을 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `plugin.ts`가 450줄 이하이고 새 파일은 모두 400줄 미만이다
  - [x] 옮긴 코드의 본문이 클로저 값을 인자로 받는 것 말고는 옮기기 전과 같다. 견준 결과를 보고서에 적는다
  - [x] 지금 코드의 까닭 주석이 사라지지 않았고, 옛 자리를 가리키는 말이 남지 않았다
  - [x] `git grep -n "plugin.js" -- packages/server/src/ws/gameFrame.ts packages/server/src/ws/gameSocket.ts packages/server/src/ws/safeSend.ts packages/server/src/ws/gameAuthPreValidation.ts` 출력 0줄(exit 1)
  - [x] `getConfig()`를 부르는 자리와 횟수가 옮기기 전과 같다
  - [x] `packages/server/src/ws`의 커버리지 네 값이 옮기기 전보다 낮아지지 않았다. 두 값을 보고서에 적는다
  - [x] P-F·P-L·P-T·P-O 통과
- **Done**: c70978d1ae1c3430311f4322fb6805d1df3ecf83
- **Commit**: `refactor(server): 게임 소켓의 연결과 프레임 처리를 조립에서 떼어 낸다`
  ```
  Refs #329
  ```

### [ ] Story 5: 작은 정리

- **Type**: refactor
- **Goal**: #329에 남은 두 항목을 끝낸다(G4).
- **Tasks**:
  - [ ] T5.1 — Drop the prettier ignore on the disconnect reasons
    - `sessionRegistry.ts`의 `DisconnectReason`. 값은 그대로다.
  - [ ] T5.2 — Assert the save command wiring
    - `commandRegistryDeps.test.ts`에 `deps.save` 단언을 `deps.quit`과 같은 방법으로 더한다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git grep -n 'prettier-ignore' -- packages/server/src/ws/sessionRegistry.ts` 출력 0줄(exit 1)
  - [ ] `DisconnectReason`의 값 다섯 개가 그대로다
  - [ ] `deps.save`가 묶음의 참조를 그대로 싣는다는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `refactor(server): 종료 사유 타입의 서식과 저장 명령 조립의 확인을 정리한다`
  ```
  Closes #329
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 옮기다 `await`나 리스너 순서가 달라져 정원이 샌다 | Story 1에서 순서를 테스트로 먼저 고정하고 P-O로 다시 읽는다 |
| 접속 처리의 순서가 바뀐다 | 네 감싸개를 모두 붙인 테스트가 이벤트 순서를 본다 |
| 까닭을 적은 주석이 사라진다 | Story 3·4의 완료 기준으로 확인한다 |

## Overall Acceptance Criteria

- [ ] G1: `plugin.ts`가 450줄 이하이고 새 파일은 모두 400줄 미만이다
- [ ] G2: 접속 처리의 순서가 `withEntryWirings`에 있다
- [ ] G3: 기존 소켓 테스트가 P-T 밖의 변경 없이 통과한다
- [ ] G4: #329의 남은 항목이 끝났다
