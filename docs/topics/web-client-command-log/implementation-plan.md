# Implementation Plan: web-client-command-log

## Overview

로그에 내가 한 일을 `>` 줄로 남기고 입력줄에서 이전 명령을 부르게 한다. Story는 일곱이다. 머리말(1) → 자동 스크롤(2) → 명령 글 만들기(3) → 기록과 줄(4) → 입력줄과 버튼 연결(5) → 이전 명령(6) → 기준 문서(7). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/web-client-command-log/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-command-log/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
C=packages/client/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `App.test.tsx`는 이미 800줄을 넘었으므로 줄을 늘리지 않고 새 사례는 새 파일에 둔다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port packages/shared packages/server
```

### P-T 기존 테스트

기존 테스트의 사례를 지우지 않는다. 바꿔도 되는 단언은 다음뿐이다.

- Story 1: 문장에서 `[전투] `와 채널 머리말을 뺀 기대값. 채널을 가리던 단언은 분류 이름을 보는 단언으로 바꿔 같은 것을 확인한다.
- Story 4·5: 로그의 줄 수나 순서를 세는 단언에 명령 줄이 더해진 경우. 스냅샷 전체를 견주는 단언에 `commands`가 더해진 경우.

바꾼 파일과 까닭을 로컬 폴더의 `changed-assertions.md`에 적는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 다른 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 분류 이름과 겹치는 머리말을 뺀다

- **Type**: tdd
- **Goal**: 문장이 분류 이름을 되풀이하지 않고 채널은 분류 이름으로 구분된다(G4, 스펙 §3.5).
- **Tasks**:
  - [x] T1.1 — Write failing tests for sentences without the repeated prefix
    - 전투 여섯 이벤트와 `chat:said` 다섯 채널을 본다. 다섯 채널의 분류 이름과 `chatSaidParts`의 이름이 같다는 단언을 먼저 둔다.
  - [x] T1.2 — Drop the combat and channel prefixes
    - `describeEvent.ts`, `describePvpEvent.ts`, `describeChatEvent.ts`, `ChatSaidLine.tsx`를 고치고 머리말을 설명하는 주석을 맞춘다. 쓰지 않게 된 `chatSaidParts`의 이름 표는 지운다.
  - [x] T1.3 — Update the end-to-end assertions that read the prefix
    - `packages/client/e2e/channelFilter.spec.ts`와 `attack.spec.ts`의 설명을 맞춘다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 다섯 채널마다 로그 줄의 분류 이름이 `말`, `외침`, `표현`, `잡담`, `환호`라는 단언이 있다
  - [x] 본문이 `[말] 나래: 안녕`인 말의 화자 요소가 실제 화자라는 단언이 있다
  - [x] `grep -rnF '[전투]' packages/client/src packages/client/e2e` 출력 0줄(exit 1)
  - [x] P-F·P-L·P-T 통과
- **Done**: 2fedbc59e83aaccbbaeeb7cfa5ee122e364fc2da
- **Commit**: `feat(client): 로그 문장에서 분류 이름과 겹치는 머리말을 뺀다`
  ```
  Refs #459
  ```

### [x] Story 2: 보이는 줄이 생겼을 때만 바닥을 따라간다

- **Type**: tdd
- **Goal**: 그리지 않는 이벤트가 로그를 움직이지 않는다(G5, 스펙 §3.6).
- **Tasks**:
  - [x] T2.1 — Write a failing scroll test for events without a line
    - 바닥에서 20px 올린 상태에서 `character:stats`가 오는 경우와, 그 뒤 보이는 이벤트가 오는 경우를 본다.
  - [x] T2.2 — Follow the bottom by the last visible item
    - `gameLogRows.ts`에 화면에 그리는 마지막 항목의 번호를 찾는 순수 함수를 두고 `GameLog.tsx`가 쓴다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 보이지 않는 이벤트 뒤에는 `scrollTop`이 그대로이고 보이는 이벤트 뒤에는 바닥이라는 단언이 있다
  - [x] 그리는 항목이 하나도 없으면 번호가 없다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: d4ea63d1ab554f550186e094a1d45817722d2326
- **Commit**: `fix(client): 보이지 않는 이벤트가 로그를 바닥으로 내리지 않게 한다`
  ```
  Refs #459
  ```

### [x] Story 3: 버튼의 명령 글을 만든다

- **Type**: tdd
- **Goal**: 조작마다 다시 칠 수 있는 명령 글을 만드는 순수 함수가 있다(G2, 스펙 §3.3).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the target word and each action text
    - 스펙 §3.3 표의 모든 줄과 `<대상>`의 규칙을 본다.
  - [x] T3.2 — Add the command text module
    - `packages/client/src/commandLine/commandText.ts`에 둔다. 부를 수 있는 이름인지는 만든 글을 `interpretCommandLine`으로 풀어 확인하고 규칙을 따로 만들지 않는다.
  - [x] T3.3 — Add property tests for the target word
    - 공백과 숫자가 든 한글 이름 목록에서, 부를 수 있다고 판정한 글을 `interpretCommandLine`으로 푼 결과를 `shared/naming`의 `matchTarget`에 넣으면 같은 대상이 나온다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 스펙 §3.3 표의 줄마다 글과, 그 글을 `interpretCommandLine`으로 푼 명령의 종류를 보는 단언이 있다
  - [x] `작은 거미`, `작은 쥐`가 `작은 공격`, `작은 2 공격`이 되고, `30 백금 조각들`, `!표식`은 모든 대상 동사에서, `모두 검`, `백냥 주머니`는 전체나 돈으로 읽는 동사에서 이름 전체가 남는다는 단언이 있다(`모두의 검`은 해석기가 이름으로 풀어 부를 수 있으므로 고쳤다)
  - [x] T3.3의 property 테스트가 통과한다
  - [x] P-F·P-L 통과
- **Done**: c0be9741306ad7712c8c621dda25ccc053df951e
- **Commit**: `feat(client): 버튼으로 한 일을 다시 칠 수 있는 명령으로 적는다`
  ```
  Refs #459
  ```

### [x] Story 4: 명령을 기록하고 로그에 그린다

- **Type**: tdd
- **Goal**: 기록한 명령이 이벤트와 순서대로 `>` 줄로 보인다(G1, 스펙 §3.1).
- **Tasks**:
  - [x] T4.1 — Write failing tests for the command buffer and the merged order
    - 번호, 상한, 앞선 명령 빼기, 재연결, 세 탭과 채널 표시를 본다.
  - [x] T4.2 — Record commands in the client snapshot
    - `wsClient.ts`에 `commands`와 `logCommand`를 더한다.
  - [x] T4.3 — Merge commands into the log items
    - `gameLogRows.ts`가 두 배열을 번호 순서로 합치고 Story 2의 함수가 명령 줄도 센다. 방 띠의 판정은 바꾸지 않는다.
  - [x] T4.4 — Draw the command row
    - 새 컴포넌트로 그리고 메모한다. 색은 `GameLog.module.css`에 토큰으로 더한다. `GameScreen.tsx`가 `commands`를 넘긴다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T4.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 이벤트가 상한에 차면 남은 첫 이벤트보다 앞선 명령이 빠진다는 단언이 있다
  - [x] `logCommand`가 `events` 배열의 참조를 바꾸지 않는다는 단언이 있다
  - [x] 명령 줄이 `전체` 탭에만 있고, 스크린 리더용 글 `명령`이 있다는 단언이 있다
  - [x] 명령 줄이 붙을 때 바닥이면 따라가고 40px보다 위면 그대로라는 단언이 있다
  - [x] 새 이벤트가 와도 이미 그린 명령 줄이 다시 그려지지 않는다는 단언이 있다
  - [x] 두 `world:room` 사이에 명령 줄이 있어도 방 띠의 항목이 명령이 없을 때와 같다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 784d1afe9c09cf2b4db85143c7178b840c0fa72e
- **Commit**: `feat(client): 로그에 내가 한 명령을 남기는 줄을 만든다`
  ```
  Refs #459
  ```

### [x] Story 5: 입력줄과 버튼을 기록에 잇는다

- **Type**: tdd
- **Goal**: 친 명령과 버튼으로 한 일이 스펙 §3.2의 때에 한 번씩 남는다(G1).
- **Tasks**:
  - [x] T5.1 — Write failing tests for every path that logs a command
    - 스펙 §3.2의 남기는 경로와 남기지 않는 경우를 모두 본다. 새 파일에 둔다.
  - [x] T5.2 — Log typed lines when the queue accepts them
    - `useCommandQueue.ts`가 줄을 받을 때 한 번 부르는 콜백을 더하고 `App.tsx`가 잇는다.
  - [x] T5.3 — Log button actions after a successful send
    - `useGameActions.ts`가 누른 순간의 스냅샷에서 이름과 목록을 찾아 Story 3의 함수로 글을 만든다. 보내는 프레임은 바꾸지 않는다.
  - [x] T5.4 — Add an end-to-end test for typed and pressed commands
    - `packages/client/e2e/commandLog.spec.ts`를 새로 만든다. 친 명령의 줄이 결과 줄보다 앞에 있는지 본다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T5.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 줄임말은 친 글 한 줄만 남고, 글쓰기 줄과 자동으로 보낸 명령은 남지 않는다는 단언이 있다
  - [x] 보내기에 실패한 말과 주문은 남지 않고 다시 보내 성공하면 한 줄이라는 단언이 있다
  - [x] 목록에서 찾지 못한 대상은 남지 않고 프레임은 나간다는 단언이 있다
  - [x] `useGameActions`의 모든 콜백에 로그 줄 단언이 있다
  - [x] `commandLog.spec.ts`에 친 명령의 줄이 결과 줄보다 앞에 있다는 단언과, 버튼을 누른 뒤의 명령 줄 단언이 있다
  - [x] 보내는 프레임을 보는 기존 단언이 바뀌지 않았다
  - [x] P-F·P-L·P-T 통과
- **Done**: 293d81bd0e40f09856c9bd8989b9d449175b7945
- **Commit**: `feat(client): 친 명령과 버튼으로 한 일을 로그에 남긴다`
  ```
  Refs #459
  ```

### [x] Story 6: 이전 명령을 부르고 Esc로 비운다

- **Type**: tdd
- **Goal**: 입력줄의 방향키와 Esc가 스펙 §3.4대로 동작한다(G3).
- **Tasks**:
  - [x] T6.1 — Write failing tests for the history state and the keys
    - 순수 상태와 컴포넌트를 나눠 본다. 조합 중과 보조 키, 글쓰기 중을 포함한다.
  - [x] T6.2 — Add the command history
    - 상태는 순수 함수로 두고 `useCommandHistory`가 React에 잇는다. `App.tsx`에 두고 `CommandInput.tsx`에 넘긴다. 기억하는 때는 Story 5의 콜백과 같다.
  - [x] T6.3 — Handle the arrow and Escape keys in the command input
    - Enter는 손대지 않는다.
  - [x] T6.4 — Extend the end-to-end test with recalling a command
    - Story 5의 e2e 파일에 사례를 더한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T6.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 쓰던 글이 아래쪽 방향키로 돌아온다는 단언과, 불러온 글을 고치면 자리가 처음으로 돌아간다는 단언이 있다
  - [x] `isComposing`과 `keyCode` 229에서 방향키와 Esc가 글을 바꾸지 않는다는 단언이 있다
  - [x] 100개를 넘으면 오래된 것부터 빠지고, 바로 앞과 같은 글은 한 번만 들어간다는 단언이 있다
  - [x] 재접속 뒤에도 이전 명령을 부를 수 있다는 단언이 있다
  - [x] Enter의 `keydown`이 막히지 않고(`defaultPrevented`가 거짓) 폼 제출로 한 번만 보낸다는 단언이 있다
  - [x] `commandLog.spec.ts`에 위쪽 방향키로 이전 명령이 입력줄에 돌아온다는 단언이 있다
  - [x] 좁은 화면에서 연 패널이 Esc로 닫히는 기존 테스트가 그대로 통과한다
  - [x] P-F·P-L·P-T 통과
- **Done**: 1851db9ffda7479ef4df94c22b693ebea36a9a77
- **Commit**: `feat(client): 입력줄에서 이전 명령을 부르고 Esc로 비운다`
  ```
  Refs #459
  ```

### [ ] Story 7: 기준 문서

- **Type**: config
- **Goal**: 디자인 기준과 기준 문서가 구현과 맞는다.
- **Tasks**:
  - [ ] T7.1 — Update the design reference
    - `DESIGN.md`에서 만든 항목의 `(2단계)` 표시를 지우고, 아래쪽 방향키와 버튼이 남기는 글의 규칙을 적는다. 추천 버튼과 주문 서랍은 2단계로 남긴다.
  - [ ] T7.2 — Update the client shell reference
    - `docs/specs/transport-shell.md`의 구조, 결정 표에서 명령을 로그에 남기지 않는다는 줄, 로그 줄과 자동 스크롤을 고친다. 스펙의 D1~D5를 옮긴다.
  - [ ] T7.3 — Update the references that quote the prefixes
    - `docs/specs/combat.md`, `docs/specs/command-line-verbs.md`에서 머리말을 적은 곳을 고친다. `transport-protocol.md`의 흉내 설명은 지금도 맞으므로 두고, 틀린 곳만 고친다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -n '로그에 남기지 않는다(#455)' docs/specs/transport-shell.md` 출력 0줄(exit 1)
  - [ ] `grep -nF '[전투]' docs/specs/combat.md docs/specs/transport-shell.md` 출력 0줄(exit 1)
  - [ ] `grep -cE '^### (추천 버튼|주문 서랍) \(2단계\)$' DESIGN.md` 출력이 2다(exit 0)
  - [ ] `git diff HEAD -- docs/specs/transport-protocol.md`에 본문의 머리말 흉내를 설명하는 두 곳의 삭제가 없다
  - [ ] `DESIGN.md`에 아래쪽 방향키와 버튼이 남기는 글의 규칙이 있다
  - [ ] `git diff --name-only HEAD -- packages` 출력 0줄(exit 0)
  - [ ] P-F·P-L 통과
- **Commit**: `docs: 로그의 명령 줄과 입력줄의 기준을 고쳐 적는다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 명령 줄이 더해져 줄 수를 세는 테스트가 많이 깨진다 | P-T가 허용하는 이유만 받고 바꾼 단언을 모두 적는다 |
| 적힌 번호가 다른 대상을 가리킨다 | property 테스트로 `matchTarget`과 견준다. 별칭과 숨은 개체의 차이는 스펙에 적었다 |
| 한글 조합 중의 키를 처리해 글자가 사라진다 | 두 가지 조합 표지를 모두 보고 Enter는 손대지 않는다 |

## Overall Acceptance Criteria

- [ ] G1: 친 명령과 버튼으로 한 일이 `>` 줄로 남는다
- [ ] G2: 버튼이 남긴 줄을 다시 칠 수 있다
- [ ] G3: 이전 명령을 부르고 Esc로 비운다
- [ ] G4: 머리말이 겹치지 않고 채널이 구분된다
- [ ] G5: 보이지 않는 이벤트가 로그를 움직이지 않는다
