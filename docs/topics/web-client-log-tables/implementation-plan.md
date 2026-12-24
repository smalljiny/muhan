# Implementation Plan: web-client-log-tables

## Overview

먼저 표의 내용을 만드는 순수 함수를 두고(Story 1), 로그에 표를 그리고 글 목록과 글의 버튼을 잇는다(Story 2). 다음으로 품목의 줄을 입력줄과 잇고(Story 3) 기준 문서를 고친다(Story 4). Story 2만 있어도 품목은 읽을 수 있는 표로 보인다.

## Spec Reference

> Based on: `docs/topics/web-client-log-tables/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-log-tables/`에 둔다.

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

- 품목, 글 목록, 글의 공백 맞춤 글을 기대하는 단언을 표를 기대하도록 바꾸는 것.
- 스크롤이나 여러 줄 보존을 보려고 이 세 이벤트를 빌려 쓴 사례는 다른 여러 줄 이벤트로 바꾸는 것.

바꾼 파일과 까닭을 로컬 폴더의 `changed-assertions.md`에 적는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 표의 내용을 정한다

- **Type**: tdd
- **Goal**: 세 이벤트에서 표의 머리, 줄, 본문, 할 일을 만든다(G1, G3, 스펙 §3.2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the contents of the three tables
    - 스펙 §3.2의 표와 목록을 줄마다 본다.
  - [x] T1.2 — Add pure functions that build the table contents
    - `packages/client/src/components/logTable.ts`에 둔다. React를 모른다. 날짜는 게시판 문구가 쓰는 서울 시각 함수를 함께 쓴다.
  - [x] T1.3 — Add the lookup for the next article
    - 이 글보다 앞서 받은 목록 중 가장 최근 것에서 찾는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 표마다 제목, 덧붙이는 말, 줄의 이름·보조·값, 할 일의 글을 보는 단언이 있다
  - [x] 쉼표가 든 값, 서울 시각의 날짜, 목록과 글 머리에서 지운 글의 `삭제됨`, 빈 올린이(구분 기호도 빠짐)와 빈 제목의 단언이 있다
  - [x] 값이 가진 돈보다 큰 상품, 같은 상품, 능력치를 받지 않은 때를 가르는 단언이 있다
  - [x] 다음 글을 찾는 경우와, 목록이 없음·목록에 없는 글·맨 아래 글·지운 글을 건너뜀의 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 760a623164dc95640c74601176e058aa453bd270
- **Commit**: `feat(client): 품목과 게시판 표의 내용을 정한다`
  ```
  Refs #459
  ```

### [x] Story 2: 로그에 표를 그린다

- **Type**: tdd
- **Goal**: 세 결과가 표로 보이고, 글 목록과 글의 버튼이 친 것과 같이 돈다(G1, G3, G4, 스펙 §3.1, §3.3, §3.4).
- **Tasks**:
  - [x] T2.1 — Write failing tests for table items and their buttons
    - 항목 만들기는 순수 함수 테스트로, 버튼은 `App` 수준의 새 파일로 나눈다.
  - [x] T2.2 — Turn the three results into table items
    - `gameLogItems`에 표 항목을 더하고 `lastVisibleSeq`가 표를 보이는 항목으로 센다. 표로 그리는 이벤트의 공백 맞춤 글을 지운다. 비어 있는 목록의 한 줄은 남긴다.
  - [x] T2.3 — Draw the table inside the log
    - 컴포넌트와 CSS 모듈을 새로 만든다. 품목의 줄은 이 Story에서는 글자로만 그린다.
  - [x] T2.4 — Send the board commands and scroll to the bottom
    - 글은 `CommandInput`의 제출과 같은 콜백에 넘긴다. 입력줄의 글은 건드리지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 비어 있는 품목과 글 목록은 지금의 한 줄이고, 표의 탭 분류가 지금과 같다는 단언이 있다
  - [x] 바닥 근처에서 표가 붙으면 바닥으로 내려가고, 위를 보고 있을 때 붙으면 그대로라는 단언이 있다
  - [x] 글 목록의 줄, `써`, 다음 글, `게시판`을 누르면 같은 글을 친 것과 같은 프레임과 명령 줄이 나오고, 입력줄에 쓰던 글이 남는다는 단언이 있다
  - [x] 위를 보던 중에 누르면 바닥으로 내려간다는 단언이 있다
  - [x] 쓰는 중과 미연결일 때 버튼을 못 쓴다는 단언이 있다
  - [x] 이어진 두 번째 누름이 보내지 않는다는 단언이 있다
  - [x] 표가 이름 있는 구역이고, 제목이 제목 요소이며, 줄이 목록이라는 단언이 있다
  - [x] 종류마다 가장 최근 표의 버튼만 Tab으로 가고, 앞선 표의 버튼도 누를 수 있다는 단언이 있다
  - [x] 올린이, 제목, 본문이 저마다 다른 요소에 글자로 들어간다는 단언이 있다
  - [x] 새 이벤트가 붙을 때 이미 그린 표를 다시 그리지 않는다는 단언이 있다
  - [x] 표의 CSS 모듈이 스펙과 `DESIGN.md`가 정한 토큰을 쓰고, 색을 직접 적은 값이 없다
  - [x] P-F·P-L·P-T 통과
- **Done**: 6546eab4bc2d5edc03d25bb1cfda70be54490982
- **Commit**: `feat(client): 품목과 게시판을 로그 안의 표로 그린다`
  ```
  Refs #459
  ```

### [x] Story 3: 품목에서 골라 산다

- **Type**: tdd
- **Goal**: 품목의 줄을 누르면 부름말이 채워지고 `사`로 산다(G2, 스펙 §3.3, §3.4).
- **Tasks**:
  - [x] T3.1 — Write failing tests for picking and buying a product
    - 부름말은 순수 함수 테스트로, 고르고 사는 흐름은 `App` 수준으로 본다.
  - [x] T3.2 — Teach the command text module the buy verb
    - `commandText.ts`의 동사 표에 `사`를 더하고, `item:shop`은 `action`이 `buy`인지까지 확인한다.
  - [x] T3.3 — Fill the input line from a product row
    - 고른 상품을 `GameScreen`이 들고 로그와 입력 영역에 넘긴다. 채운 줄에서 벗어나면 푼다.
  - [x] T3.4 — Suggest only buying while a product is picked
  - [x] T3.5 — Show the current gold without announcing it
  - [x] T3.6 — Add an end-to-end test for narrow tables
    - `packages/client/e2e`에 새 파일을 둔다. 서버를 거치지 않고 표를 띄울 길이 없으면 실제 상점이나 게시판이 있는 방까지 걸어가지 말고, 이 Task를 빼고 까닭을 보고한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 첫 단어가 같은 상품이 여럿일 때 줄마다 제 번호로 산다는 단언이 있다
  - [x] 부를 수 없는 이름의 줄은 누르지 못한다는 단언이 있다
  - [x] 줄을 누르면 프레임 없이 입력줄이 채워지고, 초점이 입력란에 있으며, `도망`과 `사`만 보인다는 단언이 있다
  - [x] `사`를 누르면 `<부름말> 사`를 친 것과 같은 프레임과 명령 줄이 나오고 입력줄이 빈다는 단언이 있다
  - [x] 채운 그대로 Enter를 눌러도 프레임이 없다는 단언이 있다
  - [x] 고른 줄만 `aria-pressed`가 참이고, 입력줄을 고치거나 비우면 풀리며 추천이 보통의 규칙으로 돌아간다는 단언이 있다
  - [x] 같은 이름의 소지품이 있어도 고른 상품에는 `사`만 보인다는 단언이 있다
  - [x] 쓰는 중에는 줄을 못 쓰고, 미연결이면 줄은 쓸 수 있고 `사`는 못 쓴다는 단언이 있다
  - [x] 가진 돈이 바뀌면 흐림과 머리의 말이 바뀌고, 그 말이 라이브 영역의 알림에서 빠져 있다는 단언이 있다
  - [x] 가진 돈이 바뀔 때 글 목록과 글의 표를 다시 그리지 않는다는 단언이 있다
  - [x] 좁은 폭에서 표가 가로로 넘치지 않는다는 e2e 단언이 있거나, 두지 못한 까닭이 보고에 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 2d034eba7b25f0dc868e1e6d50320333fc63b3e0
- **Commit**: `feat(client): 품목 표에서 상품을 골라 산다`
  ```
  Refs #459
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 디자인 기준과 기준 문서가 구현과 맞는다(스펙 §3.6).
- **Tasks**:
  - [ ] T4.1 — Update the design reference
    - 「로그 안의 표」에서 만든 것과 남은 것(설정, 편지)을 나누고, 추천의 표에서 상품의 `사`를 만든 것으로 옮긴다.
  - [ ] T4.2 — Update the client shell reference
    - `docs/specs/transport-shell.md`에 표의 규칙, 스펙의 D1~D6, 스펙 §6의 한계를 적는다.
  - [ ] T4.3 — Update the shop and board references
    - `docs/specs/shop-commands.md`와 `docs/specs/bulletin-boards.md`의 클라이언트 표시를 고친다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `DESIGN.md`에 만든 표 셋과 남은 표 둘이 나뉘어 있고, 상품의 `사`가 아직 만들지 않은 추천에 없다
  - [ ] `transport-shell.md`에 표의 규칙과 D1~D6, 투명한 상품과 별칭의 한계가 있다
  - [ ] `shop-commands.md`와 `bulletin-boards.md`가 공백 맞춤 글 대신 표를 적는다
  - [ ] `git diff --name-only HEAD -- packages` 출력 0줄(exit 0)
  - [ ] P-F·P-L 통과
- **Commit**: `docs: 로그 안의 표의 기준을 고쳐 적는다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 고른 것과 다른 상품을 산다 | 부름말과 번호를 목록에서 만들고 해석기로 확인한다. 투명한 상품과 별칭의 한계는 문서에 적는다 |
| 글 목록 100줄이 로그에 여러 번 쌓여 느려진다 | 표를 메모하고 바뀌는 값은 필요한 표에만 넘긴다 |
| 가진 돈이 바뀔 때마다 화면 낭독이 표를 다시 읽는다 | 그 자리를 알림에서 뺀다 |
| 자동 스크롤의 판정이 흔들린다 | 기존 스크롤 테스트를 그대로 두고 표의 사례를 더한다 |

## Overall Acceptance Criteria

- [ ] G1: 품목, 글 목록, 글이 표로 보인다
- [ ] G2: 품목의 줄과 `사`로 산다
- [ ] G3: 글 목록에서 글로, 글에서 다음 글과 목록으로 간다
- [ ] G4: 탭, 채널 표시, 자동 스크롤, 화면 낭독의 규칙이 그대로다
