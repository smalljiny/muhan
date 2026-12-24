# Implementation Plan: web-client-compose-box

## Overview

글을 줄로 바꾸는 규칙을 먼저 만들고(Story 1), 칸을 붙여 편지와 게시글을 그 칸으로 옮기고(Story 2), 쓰는 동안의 화면과 초점을 맞춘다(Story 3). 기준 문서(스펙 §7)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-compose-box/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-compose-box/`에 둔다.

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

모두 `packages/client` 아래다. 기존 단언은 새 규칙 때문에 깨지는 것만 바꾸고, 파일과 까닭을 로컬 폴더의 `changed-assertions.md`에 적는다. 대장간, 직업전환, 투표, 패거리의 단언은 바꾸지 않는다.

- Story 1: `src/commandLine`의 새 파일
- Story 2: `src/commandLine`의 `composer.ts`, `composerMail.ts`, `composerBoard.ts`, `useComposer.ts`와 그 테스트, `src/App.tsx`, `src/transport/wsClient.ts`, `src/components`의 `GameScreen.tsx`, `InputArea.tsx`, `CommandInput.tsx`, `GameLog.tsx`, `GameLogRow.tsx`, `gameLogRows.ts`, `logCategory.ts`, `describeMailEvent.ts`, `describeBoardEvent.ts`와 그 스타일과 테스트, `src/App.mail.test.tsx`, `src/App.board.test.tsx`, 편지나 게시글을 쓰는 다른 앱 테스트와 `e2e`의 파일
- Story 3: `src/App.tsx`, `src/components`의 `GameScreen.tsx`, `InputArea.tsx`, `SidePanel.tsx`, `usePanelSheet.ts`, `ExitRow.tsx`, `PanelButtons.tsx`, Story 2가 만든 칸, 그 스타일과 테스트, `e2e`의 새 파일
- Story 2와 3은 `src/components`에 새 파일을 둘 수 있다

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 칸의 글을 줄로 바꾸고 보낼 수 있는지 정한다

- **Type**: tdd
- **Goal**: 긴 줄을 잃지 않고 나누고(G3), 보낼 수 없는 까닭을 정한다(G2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for splitting text and judging drafts
  - [x] T1.2 — Split the text into wire lines without losing characters
    - 스펙 §3.2. 묶인 글자는 `Intl.Segmenter`로 가른다.
  - [x] T1.3 — Judge why a draft cannot be sent
    - 스펙 §3.3의 표와 순서.
  - [x] T1.4 — Detect the finishing and cancelling lines from a text change
    - 스펙 §3.4. 바뀌기 전과 뒤의 글을 받는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] property 테스트가 있다. 나온 모든 줄이 `mailLineSchema`나 `boardLineSchema`를 통과하고, 이어 붙인 줄은 금지 문자와 줄바꿈과 끝의 빈 줄을 뺀 원문과 같다
  - [x] 상한과 같은 줄, 한 바이트 넘는 줄, 상한의 경계에 걸린 한글과 묶인 이모지, 상한보다 긴 묶음 하나의 단언이 있다
  - [x] 스펙 §3.3 표의 까닭마다, 그리고 둘이 겹칠 때 위의 것이 나온다는 단언이 있다
  - [x] 마지막 줄 끝에 줄바꿈 하나가 더해진 때만 끝낸다는 단언이 있다. 붙여 넣은 글, 가운데 줄의 `.`, `...`로 시작하는 줄, 편지의 `!!`은 끝내지 않는다
  - [x] P-F·P-L·P-T 통과
- **Done**: c89dd65a24bd73d024bca44a8c5765788778902a
- **Commit**: `feat(client): 여러 줄 글을 잘리지 않게 줄로 나누는 규칙을 더한다`
  ```
  Refs #459
  ```

### [x] Story 2: 편지와 게시글을 글쓰기 칸에서 쓴다

- **Type**: tdd
- **Goal**: 쓰기 허락이 오면 칸이 열려 보내거나 그만둘 수 있고(G1, G2, G4), 다른 갈래는 그대로다(G6).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the compose box and its effects
  - [x] T2.2 — Hold a draft instead of collected lines for mail and board
    - 스펙 §3.1. 훅은 커서 뒤의 이벤트만 본다(#356).
  - [x] T2.3 — Render the compose box in place of the command input
    - 스펙 §3.3, §3.4. 색과 크기는 `styles/tokens.css`의 토큰만 쓴다.
  - [x] T2.4 — Cancel the draft and leave a notice line in the log
    - 스펙 §3.5.
  - [x] T2.5 — Drop the old writing guides from the log and the banner
    - 스펙 §3.7.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 편지와 게시글을 버튼과 `.` 줄로 보낸 프레임이 `mail:send`, `board:post`와 정확히 같고 한 번만 간다는 앱 테스트가 있다
  - [x] 줄 수 표시와 보낸 줄 수가 같고, 상한을 넘으면 색이 바뀌고 글이 남는다는 단언이 있다
  - [x] 보낼 수 없는 글은 버튼과 `.` 줄 모두 보내지 않고 까닭이 보이며, 아직 쓰지 않은 칸에는 까닭이 없다는 단언이 있다
  - [x] `그만두기`와 게시글의 `!!`이 프레임 없이 칸을 닫고 로그에 한 줄을 남기며, 그 줄이 전체 탭에만 있다는 단언이 있다
  - [x] 새 쓰기 허락, 재접속, 캐릭터 변경에서 글을 버린다는 단언이 있다
  - [x] 글쓰기 중에 별칭과 명령 대기열을 거치지 않고 로그의 표와 `설정` 버튼을 못 쓴다는 기존 단언이 통과한다
  - [x] 대장간, 직업전환, 투표, 패거리의 기존 테스트가 단언을 바꾸지 않고 통과한다
  - [x] 편지와 게시글의 옛 안내 줄, `제목: ` 줄, 안내 배너가 나오지 않는다는 단언이 있다
  - [x] composer 훅이 이미 본 이벤트를 다시 읽지 않는다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: f41f1b281b516d144ce039855421e6bfd3d595e4
- **Commit**: `feat(client): 편지와 게시글을 여러 줄 칸에서 쓴다`
  ```
  Refs #459
  Refs #356
  ```

### [ ] Story 3: 쓰는 동안 다른 조작을 막고 초점을 맞춘다

- **Type**: tdd
- **Goal**: 칸이 열린 동안 다른 조작이 눌리지 않고(G5), 키보드와 좁은 화면에서 쓸 수 있다.
- **Tasks**:
  - [ ] T3.1 — Write failing tests for inert areas and focus moves
  - [ ] T3.2 — Make the panels and extra inputs inert while the box is open
  - [ ] T3.3 — Move the focus when the box opens and closes
  - [ ] T3.4 — Keep the buttons visible on a narrow and short screen
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 스펙 §3.6이 적은 영역마다 `inert`이고 로그, 탭, 오류 배너, `도망`은 아니라는 단언이 있다. 한 줄 입력을 쓰는 갈래에서는 아무것도 `inert`가 아니다
  - [ ] 좁은 화면에서 열린 패널이 닫힌다는 단언이 있다
  - [ ] 열 때(편지, 게시글)와 닫을 때(보내기, 그만두기, `.` 줄, 좁은 화면의 손가락)의 초점과, 제목 칸의 Enter가 글 칸으로 가는 단언이 있다
  - [ ] 칸이 제목으로 이름을 갖고, 줄 수는 라이브 영역이 아니며 까닭은 라이브 영역이라는 단언이 있다
  - [ ] `e2e`의 새 파일이 390×450 화면에서 40줄을 쓴 뒤에도 두 버튼이 화면 안에 있고 가로로 넘치지 않으며 버튼의 높이가 44px 이상인 것을 확인하고 로컬에서 통과한다
  - [ ] 넓은 화면과 390px 화면에서 편지와 게시글의 칸을 찍은 사진이 로컬 폴더에 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 글을 쓰는 동안 옆 패널을 막고 초점을 칸에 둔다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 한글 조합을 끝내는 Enter로 글이 나간다 | 키가 아니라 글의 변화로 가리고 조합 사례를 테스트에 둔다 |
| 다른 갈래의 한 줄 입력이 깨진다 | 그 테스트의 단언을 바꾸지 않는다 |
| 쓰기 허락과 줄임말의 남은 조각이 겹친다 | composer가 열리는 때와 대기열을 멈추는 규칙을 바꾸지 않고 기존 경합 테스트를 지킨다 |
| `Intl.Segmenter`가 없는 브라우저 | 없으면 코드 포인트로 가른다. 글은 잃지 않는다 |

## Overall Acceptance Criteria

- [ ] G1: 편지와 게시글을 칸에서 쓰고 한 번에 보낸다
- [ ] G2: 줄 수, 상한, 까닭이 보인다
- [ ] G3: 긴 줄이 잘리지 않는다
- [ ] G4: 그만두면 로그에 남는다
- [ ] G5: 쓰는 동안 다른 조작이 막히고 `도망`은 남는다
- [ ] G6: 다른 글쓰기는 그대로다
