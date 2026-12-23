# Implementation Plan: web-client-suggestions

## Overview

입력줄 위에 이어서 칠 말을 버튼으로 놓고, 이것이 대신하는 행동 버튼 막대와 말 폼을 뺀다. Story는 여섯이다. 대상과 부름말(1) → 추천 정하기(2) → 입력 상태 올리기(3) → 버튼 줄(4) → 말 폼 빼기(5) → 기준 문서(6). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/web-client-suggestions/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-suggestions/`에 둔다.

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

### P-T 기존 테스트

기존 테스트의 사례를 지우지 않는다. 바꿔도 되는 것은 다음뿐이다.

- Story 3: `CommandInput`을 직접 그리는 테스트가 `line`과 `onLineChange`를 넘기게 바꾸는 것. 단언은 바꾸지 않는다.
- Story 4: `ActionBar`의 사례를 `SuggestionBar`의 테스트로 옮기는 것. `소지품` 버튼의 사례는 입력줄 경로를 보는 단언으로 바꾼다. 버튼의 자리와 순서를 보는 단언도 바꾼다. `useGameActions`, `commandText`, `wsClient` 테스트에서 지운 `listInventory`의 사례를 뺀다.
- Story 5: 말 폼을 쓰던 사례를 입력줄과 `말` 버튼으로 바꾸는 것. 지운 `say`와 `sayCommandText`의 사례를 빼는 것. 다른 것을 보려고 `say`를 빌려 쓴 사례는 남은 메서드로 바꾼다.

바꾼 파일과 까닭을 로컬 폴더의 `changed-assertions.md`에 적는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 추천할 대상과 부름말

- **Type**: tdd
- **Goal**: 방과 소지품에서 대상, 버튼의 이름, 부름말, 동작의 글을 만든다(G2, 스펙 §3.1 「대상」).
- **Tasks**:
  - [x] T1.1 — Write failing tests for targets, labels and call words
    - 스펙 §3.1 대상 표의 다섯 종류를 줄마다 본다.
  - [x] T1.2 — Teach the command text module the look and follow verbs
    - `commandText.ts`의 동사 표에 `봐`와 `따라`를 더한다. `info:query`는 `action`이 `look`인지까지 확인한다.
  - [x] T1.3 — Add the suggestion target module
    - `packages/client/src/commandLine/suggestionTargets.ts`에 순수 함수로 둔다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 다섯 종류마다 동작의 순서와 글을 보는 단언이 있다
  - [x] `봐`와 뜻이 다른 `info:query`(`상태`)를 `봐`로 인정하지 않는다는 단언이 있다
  - [x] `늙은 해적` 둘의 버튼 이름이 `늙은 해적`, `늙은 해적 2`이고 부름말이 `늙은`, `늙은 2`라는 단언이 있다
  - [x] 사람의 부름말이 이름 그대로이고, `봐`와 `따라`의 번호가 본인을 포함해 센 값이라는 단언이 있다
  - [x] 부를 수 있는 동작이 없는 대상(`모두의 검`)이 빠지고, 같은 이름의 소지품과 사물이 하나만 나온다는 단언이 있다
  - [x] 방이 없거나 가려졌으면 방의 대상이 없다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 90fa6dc5c2974260a9fbcdb905a0ea9e2a37feb6
- **Commit**: `feat(client): 추천할 대상과 부르는 말을 정한다`
  ```
  Refs #459
  ```

### [x] Story 2: 입력줄에 맞는 추천을 정한다

- **Type**: tdd
- **Goal**: 입력줄의 글에서 추천과 안내를 정한다(G1, G2, G3, 스펙 §3.1).
- **Tasks**:
  - [x] T2.1 — Write failing tests for every row of the suggestion rules
    - 스펙의 「입력줄에 따른 추천」 표와 「대상을 고름」 목록을 줄마다 본다. 표의 순서가 갈리는 글(출구 이름이면서 동사인 `동`, 출구 이름으로 시작하는 몬스터)을 넣는다.
  - [x] T2.2 — Add the suggestion module
    - `packages/client/src/commandLine/suggestions.ts`에 `suggestionsFor`를 둔다.
  - [x] T2.3 — Add property tests for the texts that run
    - 임의의 이름 목록과 입력에서 `run`의 글을 `interpretCommandLine`으로 푼다. 본문이나 대상 이름의 상한을 넘는 말은 뺀다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 표의 여섯 줄마다 단언이 있고, `동`과 `동굴쥐`가 함께 있으면 `가`가 먼저 나온다는 단언이 있다
  - [x] 부를 수 없는 출구에는 `가`가 없다는 단언이 있다
  - [x] 가장 긴 부름말을 고르고(`해적 2`), 같은 부름말의 다른 종류는 동작을 합쳐 같은 글이 한 번만 나온다는 단언이 있다
  - [x] 도망수치의 정수, 와이어 범위 밖의 정수, 정수가 아닌 나머지를 가르는 단언이 있다
  - [x] `<이름> <말>`이 `이야기`가 되고, `검 어디서 샀어요`와 `오늘 뭐 먹어`가 `말`, `잡담`이 된다는 단언이 있다
  - [x] T2.3의 property 테스트가 두 가지를 본다. `run`의 글이 늘 명령으로 풀리고, 대상 동작의 글이 고른 대상의 단어와 번호를 부른다
  - [x] P-F·P-L·P-T 통과
- **Done**: 04a7c635bb695fc0e24df4233b9e0c66144644d9
- **Commit**: `feat(client): 입력줄에 이어서 칠 말을 정한다`
  ```
  Refs #459
  ```

### [x] Story 3: 입력줄의 상태를 올린다

- **Type**: refactor
- **Goal**: 입력줄 밖에서 글을 읽고 바꿀 수 있다. 동작은 그대로다(스펙 §3.2).
- **Tasks**:
  - [x] T3.1 — Move the input line state from the command input to the input area
    - `CommandInput`은 `line`과 `onLineChange`를 받는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] 방향키, Esc, 조합 중의 키, 제출을 보는 기존 단언이 바뀌지 않고 통과한다
  - [x] 폭이 바뀌어도 쓰던 글이 남는다는 기존 테스트가 통과한다
  - [x] P-F·P-L·P-T 통과
- **Done**: 62e0271ff2bf02abeb20d560c3dca9195d91da97
- **Commit**: `refactor(client): 입력줄의 상태를 입력 영역으로 올린다`
  ```
  Refs #459
  ```

### [x] Story 4: 추천 버튼 줄

- **Type**: tdd
- **Goal**: 추천이 버튼으로 보이고 친 것과 같이 돈다. 행동 버튼 막대를 대신한다(G1~G4, 스펙 §3.2~§3.4).
- **Tasks**:
  - [x] T4.1 — Write failing tests for the bar and its wiring
    - 컴포넌트 테스트와 `App` 수준의 새 파일로 나눈다.
  - [x] T4.2 — Add the suggestion bar in place of the action bar
    - `SuggestionBar.tsx`와 CSS 모듈을 만들고 `ActionBar`를 지운다. 색과 크기는 토큰을 쓴다.
  - [x] T4.3 — Fill or run from the input area and move focus
    - `run`은 `CommandInput`의 제출과 같은 콜백에 글을 넘긴다. `App.tsx`가 글쓰기 중인지를 `CommandLineProps`에 싣는다.
  - [x] T4.4 — Remove the unused inventory list action
    - `useGameActions`와 `PLAIN_COMMAND_TEXT`의 `listInventory`를 지우고, 호출부가 없으면 `WsClient.listInventory`도 지운다.
  - [x] T4.5 — Add an end-to-end test for picking a target and an action
    - `packages/client/e2e/suggestions.spec.ts`를 만든다. 서버 상태를 바꾸지 않는 동작(`봐`)을 쓰고, 390px 폭에서 버튼 줄의 높이가 버튼 하나의 높이와 같은지 본다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T4.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 이름을 누르면 `<부름말> `이 채워지고 커서가 끝에, 초점이 입력란에 있으며 프레임이 나가지 않는다는 단언이 있다
  - [x] 동작을 누르면 같은 글을 친 것과 같은 프레임과 로그 줄이 나오고, 입력줄이 비며, 위쪽 방향키로 그 글이 돌아온다는 단언이 있다
  - [x] 로컬에서 거부된 `run`(상한을 넘는 `말`)도 입력줄을 비우고 위쪽 방향키로 글이 돌아온다는 단언이 있다
  - [x] `말`, `잡담`, `이야기` 버튼이 저마다의 채팅 프레임을 보낸다는 단언이 있다
  - [x] `도망`이 입력줄의 글과 상관없이 맨 앞에 있고, 줄임말 조각이 도는 동안에도 바로 나간다는 단언이 있다
  - [x] `숨어`, `수련`, `잠력격발`이 입력줄이 비었을 때만 추천 뒤에 있다는 단언이 있다
  - [x] 미연결이면 보내는 버튼은 못 쓰고 이름 버튼은 쓸 수 있다는 단언이 있다
  - [x] 글쓰기 중에는 `도망`만 있다는 단언이 있다
  - [x] `run` 뒤의 초점을 키보드, 넓은 화면의 포인터, 좁은 화면의 포인터로 나눠 보는 단언이 있다
  - [x] 추천이 바뀌면 줄의 스크롤이 처음으로 돌아간다는 단언이 있다
  - [x] 줄이 이름 `이어 쓸 말`의 `group`이고 라이브 영역이 아니라는 단언이 있다
  - [x] `SuggestionBar`의 CSS 모듈이 동작에 `--color-action`, 이름에 `--color-text-heading`, `말`·`잡담`에 `--color-chat`, 안내에 `--color-text-muted`와 14px 글자 토큰을 쓴다
  - [x] `suggestions.spec.ts`에 이름 → `봐` → 결과 줄의 단언과 390px 폭의 높이 단언이 있다
  - [x] `grep -rnE 'ActionBar|listInventory' packages/client/src packages/client/e2e` 출력 0줄(exit 1)
  - [x] P-F·P-L·P-T 통과
- **Done**: 8ddb955b668d9c2ae65eaaaee713d35bee43d482
- **Commit**: `feat(client): 입력줄 위에 이어서 칠 말을 버튼으로 놓는다`
  ```
  Refs #459
  ```

### [x] Story 5: 말 폼을 뺀다

- **Type**: refactor
- **Goal**: `말` 버튼이 대신하는 폼과 쓰지 않는 코드를 지운다(G4, 스펙 §3.4).
- **Tasks**:
  - [x] T5.1 — Move the tests that used the say form to the command line
    - `packages/client/e2e/channelFilter.spec.ts`는 입력줄과 `말` 버튼을 쓴다.
  - [x] T5.2 — Remove the say form and the code only it used
    - `SayInput`, `useGameActions`의 `say`, `sayCommandText`를 지우고, 호출부가 없으면 `WsClient.say`도 지운다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `grep -rnE 'SayInput|sayCommandText|말 입력' packages/client/src packages/client/e2e` 출력 0줄(exit 1)
  - [x] `추가 입력`에 주문 폼, 설정 폼, 채널 표시가 남아 있다는 단언이 있다
  - [x] `channelFilter.spec.ts`가 `말` 버튼을 누르고, 나머지 단언은 그대로다
  - [x] P-F·P-L·P-T 통과
- **Done**: 372c0516cf10680d4e44006024fd05afddde7f9e
- **Commit**: `refactor(client): 추천이 대신하는 말 폼을 뺀다`
  ```
  Refs #459
  ```

### [ ] Story 6: 기준 문서

- **Type**: config
- **Goal**: 디자인 기준과 기준 문서가 구현과 맞는다.
- **Tasks**:
  - [ ] T6.1 — Update the design reference
    - `DESIGN.md`에서 만든 추천의 `(2단계)` 표시를 지운다. 방 종류가 필요한 추천(상점·게시판·우체국)과 상품의 `사`는 4단계 표에 까닭과 함께 옮긴다. 늘 있는 `도망`, 한 줄 스크롤, 부름말을 적는다. 주문을 고른 추천과 주문 서랍은 남은 일로 둔다.
  - [ ] T6.2 — Update the client shell reference
    - `docs/specs/transport-shell.md`의 구성에서 지운 컴포넌트를 빼고 추천의 규칙을 새 절로 적는다. 「버튼의 글」 표와 이전 명령의 서술을 고치고, 스펙의 D1~D7과 §6의 알려진 한계 둘을 옮긴다.
  - [ ] T6.3 — Update the references that name the removed parts
    - `docs/specs`의 `command-line-verbs.md`, `command-aliases.md`, `up-damage.md`, `class-skills.md`를 고친다. 그 밖에 아래 grep에 걸리는 문서도 고친다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -rnE 'ActionBar|SayInput|말 입력란' docs/specs DESIGN.md` 출력 0줄(exit 1)
  - [ ] `grep -nE '^### 추천 버튼$' DESIGN.md` 출력 1줄(exit 0)
  - [ ] `DESIGN.md`의 4단계 표에 상점·게시판·우체국의 추천과 상품의 `사`가 있다
  - [ ] `DESIGN.md`에 늘 있는 `도망`, 한 줄 스크롤, 부름말의 규칙이 있고 주문 서랍이 남은 일로 적혀 있다
  - [ ] `transport-shell.md`에 추천의 규칙, 고친 「버튼의 글」 표, D1~D7, 알려진 한계 둘이 있다
  - [ ] `git diff --name-only HEAD -- packages` 출력 0줄(exit 0)
  - [ ] P-F·P-L 통과
- **Commit**: `docs: 추천 버튼의 기준을 고쳐 적는다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 버튼이 고른 것과 다른 대상을 부른다 | 부름말로 채우고, property 테스트로 단어와 번호를 확인한다. 숨은 개체와 별칭의 한계는 기준 문서에 적는다 |
| 추천이 바뀌며 급한 버튼이 움직인다 | `도망`을 맨 앞에 고정하고 대기열을 거치지 않게 한다 |
| 휴대폰에서 버튼을 누를 때마다 화면 키보드가 올라온다 | 좁은 화면의 포인터에서는 초점을 옮기지 않는다 |
| 말 폼을 쓰던 테스트가 많이 바뀐다 | Story를 나누고 P-T가 허용하는 이유만 받는다 |

## Overall Acceptance Criteria

- [ ] G1: 빈 입력줄에 `봐`, `소지품`, 방의 대상이 보인다
- [ ] G2: 이름과 동작을 눌러 친 것과 같은 명령을 보낸다
- [ ] G3: 문장을 `말`, `잡담`, `이야기`로 보낸다
- [ ] G4: 행동 버튼 막대와 말 폼이 없고, 하던 일을 그대로 할 수 있다
