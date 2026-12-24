# Implementation Plan: web-client-tight-screens

## Overview

글자 검사를 먼저 떼어 내고(Story 1), 배너(Story 2)와 글쓰기 칸(Story 3)을 고친다. 두 Story는 새 검사로 고치기 전의 실패를 먼저 보인다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-tight-screens/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-tight-screens/`에 둔다.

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

`packages/client/` 기준이다.

- `src/components/SessionErrorBanner.tsx`, `SessionErrorBanner.module.css`와 그 테스트
- `src/components/ComposeBox.tsx`, `ComposeBox.module.css`와 그 테스트
- `src/components/InputArea.module.css`. 글쓰기 칸의 배치를 맞추는 데 필요할 때만 고친다
- `e2e/textSize.spec.ts`, 새 `e2e/brokenText.ts`, 새 `e2e/tightScreens.spec.ts`

`e2e/composeBox.spec.ts`의 기존 단언은 고치지 않는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story마다 커밋 전에 가짜 서버로 도는 파일도 따로 통과시킨다(exit 0). `tightScreens`는 Story 2부터 넣고, `firstTimeTips`는 develop에 있을 때만 넣는다. 시작 전에 `lsof -nP -iTCP:5173 -sTCP:LISTEN`으로 포트가 비었거나 이 worktree의 서버인지 본다. compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test logTables composeBox chatLine suggestionBar spellDrawer newLines unseenTells overflowFade textSize firstSteps firstTimeTips tightScreens
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 글자 검사를 떼어 내고 보는 화면을 넓힌다

- **Type**: refactor
- **Goal**: 스펙 §3.3의 앞 세 항목을 넣는다(G3).
- **Tasks**:
  - [x] T1.1 — Move the broken text check into its own file and split it
  - [x] T1.2 — Run the check on the large size and the narrow and short screens
- **Completion Criteria**:
  - [x] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [x] `brokenText`가 새 파일에 있고 함수마다 50줄 이하이며, 찾는 문제의 종류(가로로 나감, 세로로 나감, 겹침, 칸이 넘침, 한 줄보다 낮음)가 그대로다
  - [x] 종류마다 CSS를 잠시 깨뜨리면 검사가 잡는 것을 확인한 기록이 로컬 폴더에 있다
  - [x] `크게`, 폭 360px, 320×450, 390×450에서 머리글과 로그를 본다. 고쳐야 통과하는 배너와 글쓰기 칸의 사례는 Story 2와 3에서 넣는다
  - [x] 새 사례가 가짜 서버 브라우저 테스트의 시간을 30초 넘게 늘리지 않는다
  - [x] P-F·P-L·P-T 통과
- **Done**: 1f34086a73ab471c97c5796ee33c415f17a7fafb
- **Commit**: `test(client): 글자가 잘리는지 보는 검사를 떼어 내고 좁은 화면까지 본다`
  ```
  Refs #459
  ```

### [x] Story 2: 오류 배너의 안내와 문구를 이어 흘린다

- **Type**: tdd
- **Goal**: 스펙 §3.1을 넣는다(G1).
- **Tasks**:
  - [x] T2.1 — Write failing browser tests for the banner width
  - [x] T2.2 — Let the guidance and the message share one column
  - [x] T2.3 — Test scrolling the short banner with the keyboard
  - [x] T2.4 — Run the broken text check on the banner on the added screens
- **Completion Criteria**:
  - [x] P-V 여섯 명령과 `tightScreens.spec.ts`를 넣은 가짜 서버 브라우저 테스트가 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 폭 320px, 360px, 390px의 세 글자 크기에서 `session_state`의 안내와 22자 문구가 배너에서 `닫기`를 뺀 폭을 함께 쓴다는 단언이 있다
  - [x] 문구 안의 줄바꿈이 남고, 넓은 화면의 짧은 오류는 한 줄이라는 단언이 있다
  - [x] `크게`, 폭 360px, 320×450, 390×450에서 오류 배너에 `brokenText`를 돌려 문제가 없다는 단언이 있다
  - [x] `닫기`에 초점을 두고 아래 화살표로 끝까지 읽은 뒤 Enter로 닫는다는 단언이 있다
  - [x] 기존 테스트의 단언을 고치지 않고 통과한다
  - [x] P-F·P-L·P-T 통과
- **Done**: 7fb22fdfc4b8cddef11d29662ace7978130a986f
- **Commit**: `fix(client): 좁은 화면에서도 오류 문구가 넓게 보이게 한다`
  ```
  Refs #459
  ```

### [x] Story 3: 빠듯한 화면에서 글 칸이 보인다

- **Type**: tdd
- **Goal**: 스펙 §3.2를 넣는다(G2).
- **Tasks**:
  - [x] T3.1 — Write failing browser tests for the visible line of the body
  - [x] T3.2 — Hide the guide and show the reason in place of the heading
  - [x] T3.3 — Run the broken text check on the compose box on the added screens
- **Completion Criteria**:
  - [x] P-V 여섯 명령과 `tightScreens.spec.ts`를 넣은 가짜 서버 브라우저 테스트가 모두 exit 0
  - [x] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 320×450, 360×450, 390×450의 세 글자 크기에서 편지와 게시글의 글 한 줄이 `도망`과 아래 버튼에 가리지 않는다는 단언이 있다. 까닭이 떠 있을 때도 본다
  - [x] `크게`, 폭 360px, 320×450, 390×450에서 편지와 게시글의 글쓰기 칸에 `brokenText`를 돌려 문제가 없다는 단언이 있다. 까닭이 떠 있을 때도 본다
  - [x] 빠듯한 화면에서 까닭이 생기거나 사라져도 두 버튼의 자리가 같고, 까닭이 보이는 동안 제목이 보이지 않으며 높이를 차지하지 않는다는 단언이 있다
  - [x] 칸의 접근성 이름, 스크린 리더에 남긴 마침표 안내, 한 번만 있는 까닭의 글을 단언한다
  - [x] 390×450의 `보통`과 눕힌 휴대폰에서 마침표 안내가 버튼 옆에 보인다는 단언이 있다. 눕힌 휴대폰은 바뀌지 않았는지만 보고 배치를 고치지 않는다
  - [x] 로그의 최소 높이와 버튼의 44px을 줄이지 않았다
  - [x] 기존 테스트의 단언을 고치지 않고 통과한다
  - [x] P-F·P-L·P-T 통과
- **Done**: e157592cefd96966c87de4a07ad02b9d24580014
- **Commit**: `fix(client): 좁고 낮은 화면에서 쓰고 있는 글이 보이게 한다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 배너가 글쓰기 칸 위에 걸치는 계산이 배너 안의 구조에 기댄다 | `composeBox.spec.ts`의 긴 오류 사례를 고치지 않고 통과시킨다 |
| `더 크게`의 320×450에서는 버튼만 남겨도 여유가 1~2px뿐이다 | 구현 전에 재고, 모자라면 글 칸과 제목 칸 사이의 여백에서 줄인다. 로그와 버튼은 줄이지 않는다 |

## Overall Acceptance Criteria

- [ ] G1: 오류 배너의 안내와 문구가 폭을 함께 쓴다
- [ ] G2: 좁고 낮은 화면에서 글 한 줄이 보인다
- [ ] G3: 브라우저 테스트가 두 목표와 넓힌 화면을 지킨다
