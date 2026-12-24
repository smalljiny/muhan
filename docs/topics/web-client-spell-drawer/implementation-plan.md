# Implementation Plan: web-client-spell-drawer

## Overview

배운 주문을 상태로 두고(Story 1), 주문 이름에 대상 버튼을 추천하고(Story 2), 서랍을 만든다(Story 3). 서랍이 대신하게 된 주문 폼을 뺀다(Story 4). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-spell-drawer/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #507 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-spell-drawer/`에 둔다.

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

모두 `packages/client` 아래다. 테스트는 같은 이름의 `.test` 파일을 뜻한다.

- Story 1: `src/transport`의 새 파일 `knownSpellsState.ts`와 테스트, `wsClient.ts`, `wsClient`의 테스트. 스냅샷을 통째로 적은 기존 테스트와 테스트 도우미
- Story 2: `src/commandLine`의 `suggestions.ts`, `suggestionTargets.ts`와 테스트, `src/components`의 `SuggestionBar.tsx`, `SuggestionBar.module.css`, `InputArea.tsx`와 테스트, `src/App.tsx`와 `src/App`의 테스트
- Story 3: `src/components`의 새 파일 `SpellDrawer.tsx`, `SpellDrawer.module.css`와 테스트, `SuggestionBar.tsx`, `SuggestionBar.module.css`, `InputArea.tsx`, `InputArea.module.css`와 테스트, `src/App.tsx`와 `src/App`의 테스트, `e2e`의 새 파일 `spellDrawer.spec.ts`와 `fakeGameServer.ts`, 추천 줄의 버튼을 모두 적은 e2e
- Story 4: `src/components`의 `CastForm.tsx`와 `CastForm.test.tsx`(지움), `InputArea.tsx`와 테스트, `src/App`의 테스트, `src/test`와 `e2e`에서 주문 폼을 쓰거나 말하는 파일, 주문 폼을 말하는 주석
- 공통: `src/test`의 새 테스트 도우미

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story 2, 3, 4는 커밋 전에 가짜 서버로 도는 파일도 따로 통과시킨다(exit 0). Story 3부터는 `spellDrawer`를 더한다. compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test logTables composeBox chatLine suggestionBar
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 배운 주문의 목록을 상태로 둔다

- **Type**: tdd
- **Goal**: 스펙 §3.1의 상태가 있다.
- **Tasks**:
  - [x] T1.1 — Write failing tests for the known spells state
  - [x] T1.2 — Keep the known spells in the client snapshot
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 받기 전, 받은 뒤, 새 목록으로 바뀜, `session:entered`, 같은 캐릭터의 `session:resumed`, 다른 캐릭터의 `session:resumed`마다 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 9ea5b232de242c055e4dc4c29210683375a4f46b
- **Commit**: `feat(client): 배운 주문의 목록을 상태로 둔다`
  ```
  Refs #507
  ```

### [x] Story 2: 주문 이름에 걸 수 있는 대상을 추천한다

- **Type**: tdd
- **Goal**: 스펙 §3.2의 표대로 추천하고, 누르면 버튼에 적힌 대상에게 건다(G3, G4).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the spell suggestions
  - [x] T2.2 — Suggest the allowed targets of a known spell
  - [x] T2.3 — Write failing tests for pressing a cast suggestion
  - [x] T2.4 — Cast by target id and keep the input line
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T2.1과 T2.3의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 스펙 §3.2 표의 다섯 줄마다 단언이 있다
  - [x] `targets`가 자신만, 사람만, 몬스터와 사람, 자신과 사람인 주문마다 버튼의 차례를 적은 단언이 있다
  - [x] 이름이 `해적`인 몬스터와 `해적왕`인 사람이 함께 있을 때 각 버튼의 프레임이 그 대상의 id를 싣는다는 단언이 있다
  - [x] 누른 뒤 입력줄의 글과 초점이 그대로이고, 다시 누르면 같은 프레임이 한 번 더 나간다는 단언이 있다
  - [x] 로그에 다시 칠 수 있는 글이 남는다는 단언이 있다
  - [x] 배운 주문이 없거나 모를 때 추천이 지금과 같다는 단언이 있다
  - [x] 주문과 이름이 같은 사람이 있으면 두 동작이 함께 나오고 안내는 주문의 것이라는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: b1299f7c1e6c35a2f43e035395e3a3ad72a4b1cb
- **Commit**: `feat(client): 주문 이름에 걸 수 있는 대상을 추천한다`
  ```
  Refs #507
  ```

### [x] Story 3: 배운 주문을 고르는 서랍을 만든다

- **Type**: tdd
- **Goal**: 스펙 §3.3의 서랍이 있다(G1, G2, G5).
- **Tasks**:
  - [x] T3.1 — Write failing component tests for the spell drawer
  - [x] T3.2 — Build the spell drawer
  - [x] T3.3 — Write failing tests for the drawer in the input area
  - [x] T3.4 — Open the drawer from the suggestion bar
  - [x] T3.5 — Write browser tests for the drawer on a phone and a desktop
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T3.1과 T3.3의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 묶음의 차례, 빈 묶음, 배운 주문이 없음, 목록을 모름, 드는 도력마다 단언이 있다
  - [x] 도력이 드는 도력과 같으면 누를 수 있고 하나 모자라면 누를 수 없다는 단언, 도력이 바뀌면 따라 바뀐다는 단언, 고른 주문은 모자라도 누를 수 있다는 단언이 있다
  - [x] 고르기, 다시 눌러 비우기, 이름을 쳐서 고르기의 `aria-pressed`와 입력줄의 글을 보는 단언이 있다
  - [x] 이름의 앞부분이 같은 두 주문에서 고른 것만 눌린 것으로 보인다는 단언이 있다
  - [x] 글쓰기 칸이 열리면 버튼과 서랍이 없고 `도망`만 남으며, 닫으면 앞의 상태로 돌아온다는 단언이 있다
  - [x] 좁은 화면에서 손가락으로 고르면 입력줄에 초점이 없고, 키보드로 고르거나 넓은 화면이면 있다는 단언이 있다
  - [x] 주문 50개를 배운 캐릭터로 390×844, 390×450, 1280×800에서 서랍의 높이가 스펙의 상한을 넘지 않고, 안에서 끝까지 스크롤되고, 로그와 `도망`이 화면에 남는다는 브라우저 단언이 있다
  - [x] 색은 `DESIGN.md`의 토큰만 쓴다
  - [x] P-F·P-L·P-T 통과
- **Done**: 3e0ed5186399d5d225cc51591c114862c330d318
- **Commit**: `feat(client): 배운 주문을 고르는 서랍을 만든다`
  ```
  Refs #507
  ```

### [ ] Story 4: 추가 입력에서 주문 폼을 뺀다

- **Type**: refactor
- **Goal**: 주문 폼이 없고 `추가 입력`에는 채널 표시만 있다(G6).
- **Tasks**:
  - [ ] T4.1 — Move the wiring tests of the cast form to the drawer
  - [ ] T4.2 — Remove the cast form
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] `git grep -nE "CastForm|주문 폼|cast-spell|cast-target" -- packages/client`가 exit 1(출력 없음)이다
  - [ ] 주문 폼으로 보던 연결 단언(자신, 몬스터, 사람 프레임, 끊긴 동안 막힘)이 서랍이나 추천의 테스트에 있고, 옮긴 자리를 로컬 기록에 적었다
  - [ ] `추가 입력`을 열면 채널 표시만 있다는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `refactor(client): 주문 서랍이 대신하는 주문 폼을 뺀다`
  ```
  Refs #507
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 주문 이름과 같은 말로 시작하는 문장을 보내기 어렵다 | 이어 쓴 글이 대상과 맞지 않으면 `말`, `잡담`을 보인다 |
| 주문이 많으면 서랍이 로그를 가린다 | 높이를 묶고 안에서 스크롤하며, 50개로 잰다 |
| 고른 대상이 떠난 뒤 다른 대상이 그 자리에 온다 | id로 보내므로 다른 대상에게 걸리지 않고 서버가 거절한다 |

## Overall Acceptance Criteria

- [ ] G1, G2: 서랍에 배운 주문이 묶여 있고 도력이 모자란 것은 못 쓴다
- [ ] G3, G4: 대상 버튼을 누르면 그 대상에게 걸리고 고른 주문이 남는다
- [ ] G5: 휴대폰에서 서랍을 열어도 로그와 `도망`이 보인다
- [ ] G6: 주문 폼이 없다
