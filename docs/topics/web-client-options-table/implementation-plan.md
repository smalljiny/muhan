# Implementation Plan: web-client-options-table

## Overview

설정의 지금 값과 표를 먼저 만들고(Story 1), `설정` 버튼을 더하며 폼을 뺀다(Story 2). 폼은 표가 생긴 뒤에 빠지므로 도망수치를 바꿀 길이 끊기지 않는다. 기준 문서(스펙 §3.6)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-options-table/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-options-table/`에 둔다.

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

모두 `packages/client` 아래다. 기존 단언은 새 규칙 때문에 깨지는 것만 바꾸고, 파일과 까닭을 로컬 폴더의 `changed-assertions.md`에 적는다.

- Story 1: `src/transport/wsClient.ts`, `src/components`의 `gameLogRows.ts`, `logTable.ts`, `LogTableView.tsx`, `LogTableView.module.css`, `GameLog.tsx`, `GameLogRow.tsx`, `GameScreen.tsx`, `InputArea.tsx`, `describeAccountEvent.ts`, `describeEvent.ts`와 그 테스트, `src/commandLine/commandText.ts`와 그 테스트, `src/App.options.test.tsx`, `e2e/logTables.spec.ts`
- Story 2: `src/App.tsx`, `src/useGameActions.ts`, `src/components`의 `Header.tsx`, `Header.module.css`, `PanelButtons.tsx`, `PanelButtons.module.css`, `GameScreen.tsx`, `GameLog.tsx`, `InputArea.tsx`, `usePanelSheet.ts`와 그 테스트, 지우는 `OptionsForm.tsx`와 `OptionsForm.test.tsx`, `src/App.options.test.tsx`, `src/App.layout.test.tsx`, `src/commandLine/commandText.ts`와 그 테스트, `e2e/logTables.spec.ts`, 설정 폼을 쓰는 다른 테스트
- 두 Story 모두 `src/components`와 `src/transport`에 새 파일을 둘 수 있다. 설정의 상태를 정하는 순수 함수는 `src/transport/inventoryState.ts`처럼 `wsClient.ts` 밖에 둔다

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 설정을 표로 그리고 누르면 바꾼다

- **Type**: tdd
- **Goal**: `설정`의 결과가 지금 값을 보이는 표이고(G1), 줄을 누르면 바뀌며(G2), 바뀐 것은 한 줄로 남는다(G3).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the option state and the display rules
  - [x] T1.2 — Keep the current options and record the display kind on receipt
    - 스펙 §3.1의 표와 §3.2의 순서를 따른다. 정한 것은 로그의 이벤트에 적는다.
  - [x] T1.3 — Render the options table with live values
    - 스펙 §3.3. 지금 값이 null이면 받을 때의 값을 보이고 줄은 듣지 않는다.
  - [x] T1.4 — Drop character:options from the multiline event types
  - [x] T1.5 — Run toggles in place and fill the flee threshold name
    - 켜고 끄는 줄은 로그를 내리지 않는다. 도망수치는 이름 버튼과 같은 길로 채운다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다. 구현 전에도 통과하는 사례는 회귀 확인용이라고 구분해 적는다
  - [x] 스펙 §3.1 표의 행마다, 그리고 §3.2의 네 갈래마다 단언이 있다. `optionSet` 바로 뒤의 목록, 앞의 값을 모를 때, 여럿이 바뀐 때의 순서가 들어 있다
  - [x] 로그의 상한으로 앞의 이벤트가 빠져도 한 줄이 표로 바뀌지 않는다는 단언이 있다
  - [x] 표의 줄마다 누르면 보내는 명령(패거리귀환은 켜짐과 꺼짐 둘)과 `>` 줄, 누른 뒤 표의 값과 로그의 한 줄을 보는 앱 테스트가 있다
  - [x] `해제`로 목록 없이 바뀐 값이 이미 그린 모든 설정 표에 보인다는 단언이 있다
  - [x] 켜고 끄는 줄은 로그의 스크롤을 내리지 않고, 이어서 누른 클릭과 되풀이되는 Enter를 보내지 않는다는 단언이 있다
  - [x] 도망수치 줄은 프레임을 보내지 않고 입력줄에 채우며, 다시 누르면 다시 채운다는 단언이 있다. 추천에 `50 설정`과 `해제`가 나온다
  - [x] 다른 방으로 옮겨도 설정 표가 듣고, Tab이 가장 최근 설정 표에만 가며, 다른 종류의 표의 규칙은 그대로라는 단언이 있다
  - [x] 다른 캐릭터로 들어온 뒤 앞의 표가 받을 때의 값을 보이고 듣지 않는다는 단언이 있다
  - [x] 미연결과 글쓰기 중에 못 쓰는 줄이 스펙과 같다는 단언이 있다
  - [x] 값의 자리에 `aria-live="off"`가 있고, 설정 값이 바뀔 때 품목, 글 목록, 글의 표를 다시 그리지 않는다는 단언이 있다
  - [x] `MULTILINE_EVENT_TYPES`에 `character:options`가 없고, 바뀐 한 줄과 표가 이 목록 없이 그려진다
  - [x] `e2e/logTables.spec.ts`에 좁은 화면에서 설정 줄의 높이가 44px 이상이고 켜진 값과 꺼진 값의 글자색이 토큰과 같다는 단언이 있고 로컬에서 통과한다
  - [x] P-F·P-L·P-T 통과
- **Done**: 141e2251e4c6a803b3298433f87489cb242bc755
- **Commit**: `feat(client): 설정을 로그 안의 표로 보이고 눌러서 바꾼다`
  ```
  Refs #459
  ```

### [ ] Story 2: 설정 버튼을 두고 도망수치 폼을 뺀다

- **Type**: tdd
- **Goal**: 버튼으로 설정 표를 열고(G4), `추가 입력`에서 도망수치 폼이 없어진다(G5).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for the settings button on wide and narrow screens
  - [ ] T2.2 — Add the settings button that shows the table in the log
    - 스펙 §3.4. 로그의 탭을 `전체`로 바꾸고 바닥으로 내린 뒤 `설정`을 친 것처럼 보낸다.
  - [ ] T2.3 — Remove the flee threshold form and the code only it used
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 넓은 화면과 좁은 화면에 `설정` 버튼이 하나씩만 있고 진입 전 화면에는 없다는 단언이 있다
  - [ ] 전투 탭에서 누르면 전체 탭으로 바뀌고 표가 보이며 바닥으로 내려가고, 입력줄에 쓰던 글이 남는다는 단언이 있다
  - [ ] 좁은 화면에서 연 패널이 닫히고, 미연결과 글쓰기 중에 버튼을 못 쓴다는 단언이 있다
  - [ ] `grep -rn 'OptionsForm' packages/client/src packages/client/e2e`가 0줄이다(exit 1)
  - [ ] 넓은 화면과 390px 화면에서 표와 버튼을 찍은 사진이 로컬 폴더에 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 설정 버튼을 두고 도망수치 폼을 뺀다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 지금 값이 바뀔 때마다 모든 표를 다시 그린다 | 가진 돈처럼 설정 표에만 넘긴다. 다시 그리지 않는다는 단언을 둔다 |
| 뒤집는 명령이 두 번 가 원래대로 돌아간다 | 이어서 누른 클릭과 되풀이되는 Enter를 막는다 |
| 설정 표에 방 규칙이 걸린다 | 설정은 방과 상관없다는 갈래를 따로 두고 단언한다 |

## Overall Acceptance Criteria

- [ ] G1: 설정이 지금 값을 보이는 표다
- [ ] G2: 줄을 누르면 바뀌고 도망수치는 이름을 채운다
- [ ] G3: 바뀐 것만 한 줄로 남는다
- [ ] G4: 넓은 화면과 좁은 화면에 `설정` 버튼이 있다
- [ ] G5: 도망수치 폼이 없다
