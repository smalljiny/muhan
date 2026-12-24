# Implementation Plan: web-client-text-size

## Overview

글자 크기를 고르고 기억하는 기능을 먼저 넣고(Story 1), 가장 큰 글자에서 잘리거나 넘치는 곳을 브라우저로 찾아 고친다(Story 2). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-text-size/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-text-size/`에 둔다.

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

- 새 파일 `src/components/textSizeStorage.ts`, `useTextSize.ts`, `TextSizePicker.tsx`와 그 테스트, `src/App.textSize.test.tsx`, `e2e/textSize.spec.ts`
- `src/App.tsx`, `src/components/GameScreen.tsx`, `src/components/InputArea.tsx`, `src/components/forms.module.css`, `src/styles/tokens.css`와, 새 속성 때문에 고쳐야 하는 기존 테스트의 준비 코드
- 브라우저 저장소를 얻는 함수를 `useChannelFilter.ts`에서 떼어 같이 쓸 때만 `src/components/useChannelFilter.ts`와 그 함수의 새 파일
- Story 2에서 글자가 잘리거나 넘치는 곳의 `*.module.css`와 `src/styles/base.css`. `보통`의 배치는 그대로여야 한다

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story마다 커밋 전에 가짜 서버로 도는 파일도 따로 통과시킨다(exit 0). compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test logTables composeBox chatLine suggestionBar spellDrawer newLines unseenTells overflowFade textSize
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 글자 크기를 세 단계에서 고르고 기억한다

- **Type**: tdd
- **Goal**: 스펙 §3.1과 §3.2를 넣는다(G1, G2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for storing and restoring the text size
  - [x] T1.2 — Apply the chosen text size to the document and remember it
  - [x] T1.3 — Add the text size radio group to the extra inputs
- **Completion Criteria**:
  - [x] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0. `textSize.spec.ts`는 Story 2에서 더한다
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 저장한 값의 복원, 깨진 값과 모르는 값, 읽기와 쓰기가 던지는 저장소, 저장소가 없는 브라우저를 단언한다
  - [x] 고르면 `data-text-size`가 바로 바뀌고 `보통`이면 속성이 없으며, 재접속한 뒤에도 남는다는 단언이 있다
  - [x] 첫 화면을 그리기 전에 속성이 달리고, 미연결이어도 고를 수 있다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 320fdaa5c0aa6f967c5aae4ff26b50f0fb35a8b3
- **Commit**: `feat(client): 글자 크기를 세 단계에서 고르고 기억한다`
  ```
  Refs #459
  ```

### [ ] Story 2: 커진 글자가 잘리거나 넘치지 않게 한다

- **Type**: tdd
- **Goal**: 스펙 §3.3을 넣는다(G3).
- **Tasks**:
  - [ ] T2.1 — Add failing browser tests for the layout at the largest text size
  - [ ] T2.2 — Let fixed rows and columns grow with the text
- **Completion Criteria**:
  - [ ] P-V 여섯 명령과 `textSize.spec.ts`를 넣은 가짜 서버 브라우저 테스트가 모두 exit 0
  - [ ] 고치기 전에 잘리거나 넘친 곳의 목록이 로컬 폴더에 있고, 저마다 지금 통과하는 단언이 있다. 없으면 없다고 적는다
  - [ ] 폭 320px, 390px, 1440px의 `더 크게`에서 페이지가 가로로 넘치지 않고, 머리글, 탭 줄, 상품 표, 추천 버튼, 옆 패널, 글쓰기 칸의 글자가 잘리지 않는다는 단언이 있다
  - [ ] 로그의 네 글자 분류 이름(`감정표현`, `패거리말`)이 `더 크게`에서 한 줄로 칸 안에 들고 문장과 겹치지 않는다는 단언이 있다
  - [ ] 폭 320px의 `더 크게`에서 탭과 `99+` 새 글 버튼이 겹치지 않는다는 단언이 있다
  - [ ] 바닥을 따라가던 로그가 크기를 바꾼 뒤에도 바닥에 있다는 단언이 있다
  - [ ] `보통`의 배치를 보는 기존 브라우저 테스트를 고치지 않고 통과한다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(client): 커진 글자가 잘리거나 넘치지 않게 한다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 배치를 고치다가 `보통`의 화면이 바뀐다 | 기존 브라우저 테스트를 고치지 않는 것을 완료 기준으로 둔다 |
| 테스트가 `<html>`의 속성이나 저장한 값을 다음 테스트에 남긴다 | 테스트마다 지운다 |

## Overall Acceptance Criteria

- [ ] G1: 고르면 모든 글자가 바로 바뀐다
- [ ] G2: 새로 고치거나 다시 접속해도 남는다
- [ ] G3: 가장 큰 글자에서도 넘치거나 잘리지 않는다
