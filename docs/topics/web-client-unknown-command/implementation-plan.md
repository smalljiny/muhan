# Implementation Plan: web-client-unknown-command

## Overview

모르는 명령에 원본의 문구로 답하고 고쳐 쓴 글을 정하는 함수를 만든다(Story 1). 그 결과와 `도움말`을 추천 버튼으로 보인다(Story 2). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-unknown-command/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #518 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-unknown-command/`에 둔다.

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

- Story 1: `src/components/describeSystemEvent.ts`와 `describeSystemEvent.test.ts`, `e2e/transport.spec.ts`(문구의 단언만), 새 파일 `src/commandLine/commandCorrections.ts`와 `commandCorrections.test.ts`
- Story 2: `src/App.tsx`, `src/components/GameScreen.tsx`, `src/components/InputArea.tsx`, `src/commandLine/suggestions.ts`와 `suggestions.test.ts`, 새 파일 `src/App.unknownCommand.test.tsx`. 빈 입력줄의 추천에 `도움말`이 더해져 깨지는 기존 테스트와 `e2e/suggestionBar.spec.ts`, `e2e/suggestions.spec.ts`는 그 단언만 고치고 보고에 적는다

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

### [x] Story 1: 모르는 명령에 원본의 문구로 답하고 고쳐 쓴 글을 정한다

- **Type**: tdd
- **Goal**: 스펙 §3.1과 §3.2를 넣는다(G1, G2의 바탕).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the reply text of an unknown command
  - [x] T1.2 — Reply with the original text when the verb is not in the verb table
  - [x] T1.3 — Write failing tests for command corrections
  - [x] T1.4 — Build corrections from word order and similar verbs
- **Completion Criteria**:
  - [x] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0. 아직 쓰는 곳이 없는 이름 때문에 `knip`이 실패하면 Story 1과 Story 2를 한 커밋으로 묶지 말고 멈춰 보고한다
  - [x] T1.1과 T1.3의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 명령표에 없는 동사에는 원본의 문구, 옮기지 않은 명령과 `!`로 시작하는 줄에는 지금 문구라는 단언이 있다
  - [x] `공격 쥐`가 `쥐 공격`이 되고, 자모 하나가 틀린 동사가 바른 동사로 바뀌며 앞의 낱말이 그대로라는 단언이 있다
  - [x] 자모 여섯까지는 거리 1, 더 길면 2까지라는 경계의 단언이 있다
  - [x] 셋이 넘지 않고, 해석하지 못하는 글, 방 말하기, 원래 줄과 같은 글, 겹치는 글, 공백으로 끝나는 글이 나오지 않고, 글자 후보에 감정표현이 없다는 것을 임의의 줄로 확인하는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 4a34e3b95145d12fbb70a5571117f08cc466ac85
- **Commit**: `feat(client): 모르는 명령에 원본의 문구로 답하고 고쳐 쓸 글을 찾는다`
  ```
  Refs #518
  ```

### [ ] Story 2: 고쳐 쓴 글과 도움말을 추천 버튼으로 보인다

- **Type**: tdd
- **Goal**: 스펙 §3.3을 넣는다(G2, G3).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for the buttons after an unknown command
  - [ ] T2.2 — Show corrections and the help button until the next input
  - [ ] T2.3 — Add the help button to the suggestions of an empty line
- **Completion Criteria**:
  - [ ] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 고쳐 쓴 글의 버튼을 누르면 입력줄만 채워지고 프레임이 나가지 않으며, `도움말`을 누르면 `도움말`을 친 것과 같은 프레임과 로그가 남는다는 단언이 있다
  - [ ] 다음 명령, 글 입력, 재접속, 대화나 글쓰기의 시작으로 보통의 추천으로 돌아가고, 글을 쳤다 지워도 다시 나오지 않는다는 단언이 있다
  - [ ] 아직 옮기지 않은 명령과 `!`로 시작하는 줄 뒤에는 보통의 추천이 보인다는 단언이 있다
  - [ ] 채운 고쳐 쓴 글이 Enter로 나가고, 공백으로 끝나는 채운 글은 지금처럼 막힌다는 단언이 있다
  - [ ] 여러 조각 가운데 앞의 것이 실패하고 뒤의 것이 성공하면 보이지 않고, 마지막 것이 실패하면 그 조각으로 보인다는 단언이 있다
  - [ ] 빈 입력줄의 추천이 `봐`, `소지품`, `도움말`, 이름 버튼의 순서라는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 모르는 명령 뒤에 고쳐 쓴 글과 도움말 버튼을 보인다`
  ```
  Refs #518
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 비슷하지 않은 명령을 권한다 | 거리의 상한을 짧은 동사에 더 좁게 두고 채우기만 한다 |
| 추천 줄이 길어져 이름 버튼이 화면 밖으로 밀린다 | 버튼 줄은 옆으로 넘긴다. 이름 버튼의 수는 그대로 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 모르는 명령에 원본의 문구가 보인다
- [ ] G2: 고쳐 쓴 글과 `도움말`이 보이고 대신 보내지 않는다
- [ ] G3: 빈 입력줄에 `도움말`이 보인다
