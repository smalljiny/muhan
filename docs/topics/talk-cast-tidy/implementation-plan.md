# Implementation Plan: talk-cast-tidy

## Overview

게이트 판정을 합치고(Story 1), 대화 핸들러의 플래그와 import를 정리한다(Story 2). 두 Story 모두 동작을 바꾸지 않는다. 기준 문서(스펙 §3.4)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/talk-cast-tidy/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #407 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/talk-cast-tidy/`에 둔다.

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
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml packages/client
```

### P-T 바꿀 파일

기존 단언은 바꾸지 않는다. 합치며 없어지는 대련장 예외와 통일하는 표 오류 문구(스펙 §3.1)를 보는 단언만 예외다. 그 밖에는 import 경로와 스텁의 준비 값만 바꾸고, 파일과 까닭을 로컬 폴더의 `changed-assertions.md`에 적는다. 새 파일은 `packages/server/src/magic` 아래에만 둔다.

- Story 1: `packages/server/src`의 `ws/castGates.ts`, `ws/debuffCastGates.ts`, `ws/buffCastGates.ts`, `ws/handlers/talkCast.ts`, `talk/monsterCast.ts`, 단계 판정을 가져다 쓰는 파일의 import와 그 테스트
- Story 2: `packages/server/src/ws`의 `handlers/talk.ts`, `handlers/talkCast.ts`, `playerDeathNotice.ts`와 대화 테스트, `packages/shared/src/protocol/talkEvents.ts`(import만)

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 시전 단계 판정을 하나로 합친다

- **Type**: refactor
- **Goal**: 플레이어와 몬스터가 같은 단계 판정을 쓴다(G1). 결과는 그대로다(G4).
- **Tasks**:
  - [x] T1.1 — Move the support, debuff, and buff step checks into the magic layer
  - [x] T1.2 — Point the player gates and item gates at the shared checks
  - [x] T1.3 — Replace the copied monster gate switches with the shared checks
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `grep -nE "case '(mana|class|knowledge|arena)'" packages/server/src/talk/monsterCast.ts packages/server/src/ws/castGates.ts packages/server/src/ws/debuffCastGates.ts packages/server/src/ws/buffCastGates.ts`가 0줄이다(exit 1)
  - [x] 새 모듈이 `ws/`와 `talk/`를 import하지 않는다(`pnpm deps:check` exit 0과 import 줄 확인)
  - [x] `ws/castGates.ts`와 `ws/debuffCastGates.ts`가 옮긴 두 함수를 다시 내보내지 않는다
  - [x] 새 모듈의 단위 테스트가 단계마다 통과와 거부의 경계(마나가 같을 때, 무적의 우회, 클래스 하한, 대련장, `minClass` 없음)를 단언한다
  - [x] 기존 게이트, 아이템 사전 게이트, `monsterCast` 테스트의 단언이 P-T의 예외 말고는 그대로 통과한다
  - [x] P-F·P-L·P-T 통과
- **Done**: 45c600f31f2d51b39c01a2844ec3a5d38f1bc543
- **Commit**: `refactor(server): 플레이어와 몬스터의 시전 단계 판정을 합친다`
  ```
  Refs #407
  ```

### [ ] Story 2: 대화 핸들러의 플래그와 import를 정리한다

- **Type**: refactor
- **Goal**: 행위자 플래그가 하나이고(G2) import와 서식이 맞는다(G3). 결과는 그대로다(G4).
- **Tasks**:
  - [ ] T2.1 — Use one actor flags value for judging and observer notices
  - [ ] T2.2 — Build invisible actors in talk tests from the live document
  - [ ] T2.3 — Merge split imports and format the talk actions test
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -rn 'observedFlags' packages/server/src`가 0줄이다(exit 1)
  - [ ] 투명한 사람의 대화를 감지하지 못하는 관찰자가 못 보고, 대화로 은둔법이 걸린 그 대화는 본다는 단언이 있다
  - [ ] 바뀐 테스트의 이벤트 단언이 전과 같다(`changed-assertions.md`에 준비 값만 바뀐 것을 적는다)
  - [ ] 세 파일에 같은 모듈의 import가 하나씩이고 `npx prettier --check packages/server/src/ws/handlers/talk.actions.test.ts`가 exit 0이다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `refactor(server): 대화 핸들러의 행위자 플래그를 하나로 합친다`
  ```
  Refs #407
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 판정을 옮기다 주문의 단계 순서나 문구가 바뀐다 | 순서는 표의 `gateOrder`에 그대로 두고 기존 단언을 고치지 않는다 |
| 모듈을 부분 mock하는 테스트가 옮긴 함수를 놓친다 | 재export의 까닭을 적은 기존 주석을 따르고, 깨지는 테스트는 기록한다 |
| 은둔법이 걸린 뒤의 플래그로 통지를 거른다 | 주문 전의 값을 쓴다는 단언을 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 단계 판정이 하나씩만 있다
- [ ] G2: 대화 핸들러의 행위자 플래그가 하나다
- [ ] G3: import와 서식이 맞는다
- [ ] G4: 명령의 결과가 그대로다
