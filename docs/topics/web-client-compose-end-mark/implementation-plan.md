# Implementation Plan: web-client-compose-end-mark

## Overview

보낼 글을 만들 때 마지막 `.` 줄을 빼고(Story 1), 낮은 화면의 오류 배너를 낮춘다(Story 2). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-compose-end-mark/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-compose-end-mark/`에 둔다.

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

- Story 1: `packages/client/src/commandLine/composeDraft.ts`와 `composeDraft.test.ts`, `packages/client/src/components/ComposeBox.tsx`와 `ComposeBox.test.tsx`. 규칙이 바뀌어 깨지는 앱 테스트가 있으면 그 단언만 고치고 보고에 적는다
- Story 2: `packages/client/src/components/SessionErrorBanner.module.css`, `packages/client/e2e/composeBox.spec.ts`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story마다 커밋 전에 가짜 서버로 도는 파일도 따로 통과시킨다(exit 0). compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test logTables composeBox chatLine suggestionBar spellDrawer
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 마지막 마침표 줄을 보낼 글에서 뺀다

- **Type**: tdd
- **Goal**: 스펙 §3.1을 넣는다(G1, G2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for a draft that ends with a lone dot line
  - [x] T1.2 — Leave the closing dot line out of the draft
  - [x] T1.3 — Judge and send the same draft from Enter and from the buttons
- **Completion Criteria**:
  - [x] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 제목 없이 `.`과 Enter로 거절된 게시글에 제목을 쓰고 버튼으로 올리면 `.`이 나가지 않는다는 단언이 있다
  - [x] 미연결일 때 `.`과 Enter를 친 편지를 연결된 뒤 버튼으로 보내면 `.`이 나가지 않는다는 단언이 있다
  - [x] 상한까지 쓴 글에 `.` 줄을 더해도 줄 수가 늘지 않고 보낼 수 있다는 단언이 있다
  - [x] `.`뿐인 글, 마지막 두 줄이 모두 `.`인 글(하나만 빠짐), `..`, 공백이 붙은 `.`, 뒤에 줄바꿈이 있는 `.`, 게시글의 `!!`를 버튼으로 보낼 때의 단언이 있다
  - [x] 붙여 넣은 줄바꿈으로 보내지 않는다는 기존 단언이 그대로다
  - [x] P-F·P-L·P-T 통과
- **Done**: 8c6f462bc59178bc7aae00b8aaf27a22761676a9
- **Commit**: `fix(client): 끝내는 마침표 줄을 본문으로 보내지 않는다`
  ```
  Refs #459
  ```

### [ ] Story 2: 낮은 화면에서 오류 배너가 글 칸을 가리지 않게 한다

- **Type**: tdd
- **Goal**: 스펙 §3.2를 넣는다(G3).
- **Tasks**:
  - [ ] T2.1 — Write a failing browser test for a three line error on a short screen
  - [ ] T2.2 — Lower the error banner on short narrow screens
- **Completion Criteria**:
  - [ ] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 390×450에서 긴 게시글을 쓰는 중에 세 줄짜리 오류가 뜬 직후, 이어 쓰지 않아도 글 칸이 `도망`과 버튼 사이에 한 줄 넘게 보인다는 단언이 있다
  - [ ] 같은 화면에서 `닫기`가 스크롤하지 않아도 모두 보이고, 배너를 끝까지 스크롤해도 보이며, 문구의 마지막 줄까지 스크롤로 닿는다는 단언이 있다
  - [ ] 기존 화면 크기의 글쓰기 칸 테스트가 고치지 않고 통과한다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(client): 낮은 화면에서 오류 배너가 글 칸을 가리지 않게 한다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 본문의 `.`까지 빠진다 | 마지막 줄이 정확히 `.` 하나일 때 한 번만 뺀다. 경계의 단언을 둔다 |
| 배너가 낮아 오류를 읽지 못한다 | 안에서 스크롤되고 `닫기`가 남는지 브라우저에서 잰다 |

## Overall Acceptance Criteria

- [ ] G1: 마지막 `.` 줄이 버튼으로도 나가지 않는다
- [ ] G2: 줄 수, 까닭, 보내는 글이 한 초안에서 나온다
- [ ] G3: 390×450에서 오류 배너가 떠도 글 칸이 보인다
