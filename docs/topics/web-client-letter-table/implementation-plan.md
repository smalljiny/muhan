# Implementation Plan: web-client-letter-table

## Overview

받은 편지를 편지마다 표로 그리고 `답장 쓰기`를 둔다(Story 1). 글쓰기 칸에서 붙여 넣거나 끌어다 놓은 줄바꿈으로는 글을 끝내지 않는다(Story 2). `DESIGN.md`와 `docs/specs`는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-letter-table/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-letter-table/`에 둔다.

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

- Story 1 제품 코드: `src/components`의 `logTable.ts`, `gameLogRows.ts`, `LogTableView.tsx`, `LogTableParts.tsx`, `LogTableView.module.css`, `GameLogRow.tsx`, `describeMailEvent.ts`, 편지의 표를 그리는 새 파일, `src/commandLine/commandText.ts`
- Story 1 테스트: 위 파일들의 테스트, `src/components`의 `describeMailEvent.test.ts`, `describeSystemEvent.test.ts`, `GameLog.mail.test.tsx`, `src/App.mail.test.tsx`, 새 테스트 파일, `e2e/logTables.spec.ts`
- Story 2: `src/components/ComposeBox.tsx`와 `ComposeBox.test.tsx`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 받은 편지를 표로 그리고 답장 버튼을 둔다

- **Type**: tdd
- **Goal**: 편지마다 나뉘어 보이고(G1), 버튼 하나로 답장을 시작한다(G2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the letter table content and the reply command
    - 스펙 §3.1의 표와 §3.2의 버튼 조건을 행으로 둔다.
  - [x] T1.2 — Split the table frame so one log item can hold several sections
    - 다른 표의 마크업은 바꾸지 않는다.
  - [x] T1.3 — Draw the letters event as tables with a reply button
  - [x] T1.4 — Remove the old letter text and its leftovers
    - `describeMailEvent.ts`의 편지 글과 쓰는 곳이 없어진 함수, 여러 줄 이벤트 목록의 항목.
  - [x] T1.5 — Add a browser test for reading a letter and replying
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 편지 세 통이 받은 순서대로 구역 셋으로 그려지고, 저마다 제목, 시각, 본문, 버튼이 있다는 단언이 있다
  - [x] 본문의 빈 줄과 들여쓰기가 남고, 이름과 본문의 태그 모양 글자가 글자로만 보인다는 단언이 있다
  - [x] 버튼을 누르면 `mail:compose`가 그 편지의 보낸 사람으로 한 번 나가고 로그에 명령이 남는다는 단언이 있다
  - [x] 해석기로 풀어 보낸 사람이 나오지 않는 이름에는 버튼이 없고, 대소문자만 다른 이름에는 있다는 단언이 있다
  - [x] 다른 방, 글쓰기 중, 미연결, 앞선 편지 묶음에서 버튼의 상태가 스펙 §3.2와 같다는 단언이 있다
  - [x] `git grep -n "님에게서의 편지" -- packages/client/src`가 0줄이다(exit 1)
  - [x] 다른 표의 기존 단언은 바뀌지 않는다. 바꾼 단언은 까닭과 함께 `changed-assertions.md`에 적는다
  - [x] 브라우저 테스트가 편지를 읽고 답장 칸이 열리는 것까지 본다. 폭 390px에서 표가 화면을 넘지 않는다
  - [x] P-F·P-L·P-T 통과
- **Done**: a9dfde8d1edd63fb38846a57abe261dd08ed33b9
- **Commit**: `feat(client): 받은 편지를 표로 보이고 답장 버튼을 둔다`
  ```
  Refs #459
  ```

### [ ] Story 2: 붙여 넣은 줄바꿈으로 글을 끝내지 않는다

- **Type**: tdd
- **Goal**: 붙여 넣거나 끌어다 놓은 것만으로 글이 나가거나 버려지지 않는다(G3).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for a pasted and a dropped newline
  - [ ] T2.2 — Skip the ending check for pasted and dropped text
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 붙여 넣기와 끌어다 놓기마다 편지의 `.`, 게시글의 `.`과 `!!`가 글로 남는다는 단언이 있다
  - [ ] 그 뒤에 Enter를 쳐서 끝내는 것, 실행 취소, 까닭을 알리지 않는 입력의 동작이 그대로라는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(client): 붙여 넣은 줄바꿈으로 글을 보내지 않는다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 표의 틀을 나누다 다른 표의 모양이나 이름이 바뀐다 | 다른 표의 기존 단언을 바꾸지 않는다 |
| 이름이 명령으로 풀리며 다른 사람에게 답장한다 | 해석기로 푼 받는 사람이 보낸 사람과 같을 때만 버튼을 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 편지마다 보낸 사람, 시각, 본문이 나뉘어 보인다
- [ ] G2: 버튼 하나로 답장을 쓰기 시작한다
- [ ] G3: 붙여 넣거나 끌어다 놓은 것만으로 글이 끝나지 않는다
