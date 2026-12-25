# Implementation Plan: stacked-marks-limit

## Overview

공용 함수의 규칙(Story 1), 새 이름과 물건 이름(Story 2)으로 나눈다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/stacked-marks-limit/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #304

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/stacked-marks-limit/`에 둔다.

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
git diff --name-only HEAD -- data packages/port packages/client packages/shared legacy pnpm-lock.yaml ':(exclude)packages/shared/src/protocol/chatText*' ':(exclude)packages/shared/src/index.ts' ':(exclude)packages/shared/src/protocol/index.ts'
```

### P-T 바꿀 파일

- Story 1: `packages/shared/src/protocol/chatText.ts`와 그 테스트(`chatText*.test.ts`), 이 함수를 쓰는 서버의 대화 테스트 하나
- Story 2: `packages/server/src/ws/fsm/sessionDeciders.ts`, `packages/server/src/ws/handlers/forge.ts`, `packages/server/src/ws/handlers/renameRemember.ts`와 그 테스트, 내보내기에 필요하면 `packages/shared/src/index.ts`와 `packages/shared/src/protocol/index.ts`

와이어 스키마 파일과 `PROTOCOL_VERSION`은 고치지 않는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 이어진 결합 문자를 셋까지만 남긴다

- **Type**: tdd
- **Goal**: 스펙 §3.1과 §3.2의 세 함수를 고친다(G2, G3).
- **Tasks**:
  - [x] T1.1 — Write failing tests for long runs of combining marks
  - [x] T1.2 — Limit the runs in the three clean-up functions
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 세 함수마다 결합 문자 셋은 남고 넷째부터 지워진다는 단언이 있다
  - [x] 폭 0 연결자나 태그 문자를 사이에 끼워도 셋까지만 남는다는 단언이 있다(본문의 두 함수)
  - [x] 풀어 쓴 한글, 풀어 쓴 베트남어, 태국어, 피부색과 연결자가 든 이모지, 지역 깃발이 바뀌지 않는다는 단언이 있다
  - [x] property 테스트: 임의의 글에서 결과의 어느 구간에도 결합 문자가 셋을 넘지 않고, 두 번 적용한 결과가 한 번과 같다
  - [x] 상한 길이의 입력에서 걸리는 시간이 길이에 비례함을 확인한 기록이 로컬 폴더에 있다
  - [x] 방 말하기로 보낸 글이 줄어든 채 다른 사람에게 간다는 서버 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: c5d25604c2f1a61af78e6503d9716be773b73d3b
- **Commit**: `fix(shared): 한 글자에 이어 붙인 결합 문자를 셋까지만 남긴다`
  ```
  Refs #304
  ```

### [ ] Story 2: 새 캐릭터 이름과 물건 이름에도 적용한다

- **Type**: tdd
- **Goal**: 스펙 §3.2의 나머지를 넣는다(G1, G2).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for new character names and item names
  - [ ] T2.2 — Reject a new character name with a long run of marks
  - [ ] T2.3 — Clean the item name before the server stores it
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 결합 문자 셋이 이어진 이름은 받고 넷은 `session_state`로 거부하며 이름 단계에 머문다는 단언이 있다
  - [ ] 풀어 쓴 한글 이름을 전과 같이 받는다는 단언이 있다
  - [ ] 명명, 제련, 무기만들기에서 넷째부터 지운 이름이 저장된다는 단언이 있다
  - [ ] `containsForbiddenChatChars`와 `containsForbiddenNameChars`의 판정이 바뀌지 않았다는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(server): 결합 문자를 쌓은 이름으로 캐릭터를 만들지 못하게 한다`
  ```
  Refs #304
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 저장된 이름과 견주는 곳이 한쪽만 줄어 어긋난다 | `stripForbiddenNameChars`를 쓰는 비교(`familyJoin.ts`, `aliases.ts`)를 읽고, 넷 이상이 든 저장 값에서도 지금 되던 일이 되는지 테스트로 확인한다. 어긋나면 P-X에 따라 보고한다 |
| 이모지가 깨진다 | 연결자와 태그는 지우지 않고, 대표 이모지를 단언에 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 결합 문자가 넷 이상 이어진 이름으로 캐릭터를 만들 수 없다
- [ ] G2: 남이 쓴 글과 물건 이름에서 넷째부터 지워진다
- [ ] G3: 결합 문자를 쓰는 보통의 글이 그대로 남는다
