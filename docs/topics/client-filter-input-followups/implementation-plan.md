# Implementation Plan: client-filter-input-followups

## Overview

채널 표시 필터와 입력란 말하기의 작은 후속 항목을 정리한다. Story는 셋이다. 채널 필터(1) → 말하기(2) → 기준 문서(3). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/client-filter-input-followups/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #382, #360. PR이 병합되면 두 이슈를 모두 닫는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/client-filter-input-followups/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
C=packages/client/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- packages/server packages/shared data "$C/App.tsx" "$C/transport" "$C/components/channelFilterStorage.ts" "$C/components/streamChannel.ts" "$C/components/EventLog.tsx"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 표 테스트에는 행만 더한다.

### P-X 계획 밖 변경

허용하지 않은 기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 채널 표시 필터

- **Type**: tdd
- **Goal**: 미연결 조작을 고정하고, 저장소가 없는 환경과 묶음의 배치를 고친다(G1~G3, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Write tests for a disconnected client, a missing storage and the layout
    - `$C/App.channelFilter.test.tsx`: 진입한 뒤 소켓이 닫히면 행동 단추는 막히지만 채널 체크박스는 켜져 있다. 끄면 그 채널의 줄이 이벤트 로그에서 빠지고 저장소에 남으며, 다시 켜면 돌아온다.
    - `$C/components/useChannelFilter.test.tsx`: `window.localStorage`가 `undefined`이면 모두 켠 상태로 시작하고, 토글이 상태만 바꾸고, 읽기와 쓰기 함수(`channelFilterStorage`)를 부르지 않는다.
    - `$C/components/ChannelFilter.test.tsx`: `fieldset`에 `display` 스타일이 없고, 체크박스를 감싼 요소가 `flex`이며, `legend`가 `fieldset`의 첫 자식이다.
  - [x] T1.2 — Fix the storage guard and move the layout style
    - `$C/components/useChannelFilter.ts`와 `$C/components/ChannelFilter.tsx`를 스펙 §3.1대로 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter client exec vitest run src/App.channelFilter.test.tsx src/components/useChannelFilter.test.tsx src/components/ChannelFilter.test.tsx` exit 0
  - [x] `grep -n 'eslint-disable' packages/client/src/components/useChannelFilter.ts packages/client/src/components/ChannelFilter.tsx` 출력 0줄(exit 1)
  - [x] 저장소와 배치 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 미연결 테스트는 회귀 확인용이며, `App.tsx`에서 체크박스를 미연결일 때 막도록 잠깐 바꾸면 실패하는 것을 기록하고 되돌렸다
  - [x] P-F·P-L 통과
- **Done**: 354144f61c770e18f7d3cb571b0a9f9e53ec2c86
- **Commit**: `fix(client): 저장소가 없는 환경과 채널 묶음의 배치를 다룬다`
  ```
  localStorage가 undefined인 환경에서 선언한 타입과 실제 값이 달랐다. 연결이
  끊겨도 채널을 고를 수 있다는 것을 통합 테스트로 고정한다.

  Refs #382
  ```

### [x] Story 2: 입력란 말하기

- **Type**: tdd
- **Goal**: 말하기 판정이 이미 구한 값을 쓰고 경계 입력 셋을 표 테스트가 고정한다(G4, 스펙 §3.2).
- **Tasks**:
  - [x] T2.1 — Add the three boundary rows
    - `$C/commandLine/interpretCommandLine.say.test.ts`의 원본 대조 표에 스펙 §3.2의 세 행을 원본 줄 주석과 함께 더한다.
  - [x] T2.2 — Use the resolved handler name in the say branch
    - `$C/commandLine/interpretCommandLine.ts`의 말하기 분기 조건을 `handlerName === 'say'`로 바꾼다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter client exec vitest run src/commandLine` exit 0
  - [x] `grep -n "entry?.handler === 'say'" packages/client/src/commandLine/interpretCommandLine.ts` 출력 0줄(exit 1)
  - [x] 세 행이 지키는 코드를 잠깐 바꾸면 실패하는 것을 기록하고 되돌렸다(기록은 로컬 폴더)
  - [x] P-F·P-L 통과
- **Done**: 22d953df3a896c3adb66778aa8030cb9c7fa0358
- **Commit**: `test(client): 입력란 말하기의 경계 입력을 고정한다`
  ```
  말하기 분기는 바로 위에서 구한 핸들러 이름을 쓴다. 해석 결과는 같다.

  Refs #360
  ```

### [ ] Story 3: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 원본 줄과 화면 구조를 바르게 적는다(스펙 §3.3).
- **Tasks**:
  - [ ] T3.1 — Update the reference documents
    - `docs/specs/command-line-verbs.md`: 원본 줄 범위를 `global.c:203-557`로 고친다.
    - `docs/specs/social-chat-ui.md`: 체크박스를 감싼 요소, 저장소가 없을 때의 동작, 미연결 통합 테스트를 적는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -n '203-557·254-256' docs/specs/command-line-verbs.md` 출력 0줄(exit 1)
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 두 파일이 있다(커밋 직전 기준, exit 0)
  - [ ] `docs/specs/social-chat-ui.md`의 diff에 T3.1의 세 내용이 모두 있다
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
- **Commit**: `docs(specs): 채널 표시 필터의 구조와 원본 줄을 맞춘다`
  ```
  Refs #382
  Refs #360
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 감싼 요소가 묶음의 이름이나 읽는 순서를 바꾼다 | 역할과 이름을 주지 않고, 기존 컴포넌트 테스트를 고치지 않는다 |
| 처음부터 통과하는 테스트가 아무것도 지키지 않는다 | 코드를 잠깐 바꿔 실패하는 것을 기록한다 |

## Overall Acceptance Criteria

- [ ] G1: 미연결 상태의 채널 조작을 통합 테스트가 고정한다
- [ ] G2: 저장소가 `undefined`이면 메모리로만 동작한다
- [ ] G3: `fieldset`에 배치 스타일이 없다
- [ ] G4: 경계 입력 셋이 표 테스트에 있다
