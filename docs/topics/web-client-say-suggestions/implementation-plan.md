# Implementation Plan: web-client-say-suggestions

## Overview

말할 곳을 고르는 추천의 틈 셋을 고치고(Story 1), 로그 줄의 틈 둘을 고친다(Story 2). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-say-suggestions/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-say-suggestions/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
C=packages/client/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `App.test.tsx`는 이미 800줄을 넘었으므로 줄을 늘리지 않고 새 사례는 새 파일에 둔다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port packages/shared packages/server
```

### P-T 바꿀 파일

모두 `packages/client` 아래다.

- Story 1: `src/commandLine/suggestions.ts`와 그 테스트, 추천을 단언하는 `src`의 다른 테스트, `e2e/suggestions.spec.ts`
- Story 2: `src/useGameActions.ts`, `src/components/ChatSaidLine.tsx`, 그 모양을 두는 새 CSS 모듈, 이들의 테스트, 대화 줄을 보는 `e2e`의 스펙 파일 하나

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 쓴 문장을 보낼 곳을 늘 보인다

- **Type**: tdd
- **Goal**: 사람 이름이나 출구 이름과 겹치는 문장에도 `말`과 `잡담`이 있고(G1, G3), `이야기`를 받을 사람이 보인다(G2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for each row of the suggestion table
    - 스펙 §3.1의 표.
  - [x] T1.2 — Offer say and chat next to tell and name the receiver
  - [x] T1.3 — Fall back to say and chat for an exit that cannot be called
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] `<사람> <글>`에서 `이야기`, `말`, `잡담`의 차례와, `말`과 `잡담`이 이름을 포함한 글 전체를 보낸다는 단언이 있다
  - [x] `타이 손`이 나가고 `타이`가 있는 방에서 안내가 `이야기는 타이에게만 보냅니다`라는 단언이 있다
  - [x] `<사람> <동작>`에는 그 동작만 보인다는 단언이 있다
  - [x] 부를 수 없는 출구와 같은 글에 `말`과 `잡담`이 있고, 맞는 이름이 있으면 이름 버튼만 있다는 단언이 있다
  - [x] 바꾼 기존 단언은 까닭과 함께 로컬 폴더의 `changed-assertions.md`에 적는다
  - [x] P-F·P-L·P-T 통과
- **Done**: 16ce02f331deac2d1f640aa6a219afb4a69cb294
- **Commit**: `fix(client): 사람과 출구의 이름으로 시작하는 문장에도 말할 버튼을 둔다`
  ```
  Refs #459
  ```

### [x] Story 2: 로그 줄의 번호와 이어진 줄을 바로잡는다

- **Type**: tdd
- **Goal**: `벗어`의 번호가 서버와 같고(G4), 줄이 바뀐 대화가 이어진 줄로 보인다(G5).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the worn item number and the wrapped line
  - [x] T2.2 — Leave worn items without a slot out of the count
  - [x] T2.3 — Indent the wrapped lines of a chat message
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 슬롯이 없는 장비가 앞에 있어도 번호가 밀리지 않고, 그 장비를 벗으면 명령은 나가고 로그 줄은 없다는 단언이 있다
  - [x] 브라우저 테스트가 넓은 공백이 든 긴 본문에서 둘째 줄의 시작이 첫 줄보다 `2em` 안쪽임을 폭 390px에서 본다
  - [x] 같은 테스트가 대화 줄이 로그의 폭을 넘지 않음을 본다
  - [x] 대화 줄의 글자(`textContent`)가 그대로라는 기존 단언을 바꾸지 않는다
  - [x] P-F·P-L·P-T 통과
- **Done**: eb1d8dac9a6a02dccb99367913550b1dfb462e8e
- **Commit**: `fix(client): 벗어의 번호와 줄이 바뀐 대화의 모양을 바로잡는다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 버튼이 늘어 좁은 화면에서 뒤쪽이 가려진다 | 줄은 지금처럼 옆으로 스크롤된다. `이야기`를 앞에 둔다 |
| 들여쓰기가 다른 로그 줄에 번진다 | 모양을 `ChatSaidLine`의 요소에만 둔다 |

## Overall Acceptance Criteria

- [ ] G1, G3: 사람이나 출구의 이름과 겹치는 문장에 `말`과 `잡담`이 있다
- [ ] G2: `이야기`를 받을 사람의 이름이 보인다
- [ ] G4: `벗어`의 번호가 서버와 같다
- [ ] G5: 줄이 바뀐 대화가 이어진 줄로 보인다
