# Implementation Plan: web-client-layout-foundation

## Overview

시안의 리소스와 기준을 저장소로 옮기고 게임 화면을 3단 배치와 로그 하나로 바꾼다. Story는 여덟이다. 리소스(1) → 토큰과 기본 스타일(2) → `DESIGN.md`(3) → 로그 분류와 문구(4) → 로그 하나(5) → 넓은 화면 배치(6) → 모바일(7) → 기준 문서(8). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/web-client-layout-foundation/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #455

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 시안 사본 `$D`는 git에 없고 worktree의 같은 경로에 복사돼 있다. 로컬 기록은 `docs/_local/topics/web-client-layout-foundation/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
C=packages/client/src
D=docs/_local/design/web-client-20261223
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘는 파일은 줄 수를 늘리지 않는다.

### P-F 동결

서버, shared, 월드 데이터를 바꾸지 않는다. 의존성을 더하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only "$MB" -- packages/server packages/shared packages/port data pnpm-lock.yaml 'packages/*/package.json'
```

### P-T 기존 테스트

기존 테스트의 사례를 지우지 않는다. 컴포넌트가 바뀌면 같은 것을 새 컴포넌트에서 단언하도록 옮긴다. 바꿔도 되는 단언은 스펙이 바꾼 것뿐이다. 이벤트 타입 이름과 JSON 표시, 로그의 역할과 이름, 방 패널의 이름·설명·알림, 연결 상태 문구, 색 값이다. 없앤 사례는 까닭과 함께 로컬 폴더에 적는다.

### P-C 색 값

Story 2부터 출력 0줄(exit 1)이다.

```bash
grep -rnE '#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3}\b' packages/client/src --include='*.css' --include='*.tsx' --include='*.ts' --exclude='tokens.css' --exclude='*.test.*' | grep -vE '#[0-9]+\b'
```

### P-X 계획 밖 변경

기존 단언이 깨지거나, 다른 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 글꼴과 그림을 저장소에 둔다

- **Type**: config
- **Goal**: 화면이 쓸 리소스가 저장소에 있다(G1, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Add the two font files with the license text
    - `$D/font/`의 세 파일을 `packages/client/src/assets/fonts/`로 복사한다. 내용은 바꾸지 않는다.
  - [x] T1.2 — Extract the logo from the design copy
    - `$D/Main.dc.html` 머리글의 `svg`를 `packages/client/src/assets/logo.svg`로 꺼낸다.
  - [x] T1.3 — Extract the entry scene layers as data
    - `$D/Entry.dc.html`의 `pre` 층을 순서대로 `packages/client/src/assets/entry-scene.json`에 담는다. 층마다 색과 줄 배열이고 HTML 엔티티는 글자로 푼다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] 글꼴 두 파일과 `OFL.txt`의 `shasum -a 256`이 `$D/font/`의 것과 같다
  - [x] `entry-scene.json`의 층 수와 각 층의 글자가 시안의 `pre`와 같다. 견준 스크립트의 출력이 로컬 폴더에 있다
  - [x] `logo.svg`의 `path`가 시안의 것과 같다
  - [x] P-F·P-L 통과
- **Done**: 820a17520d42d4b6812c3552911f5b5aef2a0ed3
- **Commit**: `chore(client): 시안의 글꼴과 로고와 접속 화면 그림을 더한다`
  ```
  글꼴은 원본을 WOFF2로 형식만 바꾼 것이고 라이선스 전문을 함께 둔다.

  Refs #455
  ```

### [x] Story 2: 디자인 토큰과 기본 스타일

- **Type**: tdd
- **Goal**: 색과 크기를 한곳에서 정하고 외부 요청 없이 글꼴을 쓴다(G1·G3, 스펙 §3.3).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the health color tiers
    - 비율 80%·60%·40%·20%의 경계와 최대치 0을 본다.
  - [x] T2.2 — Add the token and base stylesheets
    - `packages/client/src/styles/tokens.css`, `base.css`를 만들고 `main.tsx`에서 불러온다. 값은 `$D/Guide.dc.html`에서 옮긴다.
  - [x] T2.3 — Replace the inline health bar colors with tokens
    - `EventLog.tsx`의 색 상수를 토큰으로 바꾸고, 비율에서 단계를 고르는 순수 함수를 둔다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 디자인 기준의 바탕과 선 8색, 글자 9색, 체력 5단계, 글자 크기 5단계, 간격이 `tokens.css`에 있다
  - [x] `base.css`에 초점 표시와 `prefers-reduced-motion` 처리가 있다
  - [x] `pnpm --filter client build` 산출물에 글꼴 두 개와 `OFL.txt`의 내용이 있고, `grep -rn 'fonts.googleapis\|fonts.gstatic' packages/client/dist packages/client/src packages/client/index.html` 출력이 0줄(exit 1)이다
  - [x] P-F·P-L·P-C 통과
- **Done**: 9f1330114bad073b3e38079053487b87ecba3748
- **Commit**: `feat(client): 디자인 토큰과 기본 스타일을 더한다`
  ```
  Refs #455
  ```

### [x] Story 3: DESIGN.md

- **Type**: config
- **Goal**: 시안을 열지 않아도 기준을 알 수 있다(G2, 스펙 §3.2).
- **Tasks**:
  - [x] T3.1 — Write the design reference at the repository root
    - `DESIGN.md`를 스펙 §3.2의 절 순서로 쓴다. `$D`의 화면 열세 장을 모두 보고 구성 요소와 배치를 적는다.
  - [x] T3.2 — Link the design reference from the readme
    - `README.md`의 문서 목록에 한 줄을 더한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `DESIGN.md`에 스펙 §3.2의 절이 모두 있다
  - [x] `tokens.css`의 변수 이름이 모두 `DESIGN.md`에 있고, `DESIGN.md`가 말하는 변수가 모두 `tokens.css`에 있다. 견준 명령의 출력이 로컬 폴더에 있다
  - [x] 지금 데이터로 안 되는 것 다섯(교전 중, 직업과 칭호, 주문 목록과 도력, 성향, 로그인)과 맡을 단계가 있다
  - [x] `git ls-files`에 없는 `docs/_local` 경로나 시안 링크를 가리키지 않는다
  - [x] P-F·P-L·P-C 통과
- **Done**: 8f9cac453e84983235a647d07f8109ba3579a2fc
- **Commit**: `docs: 웹 클라이언트의 디자인 기준을 쓴다`
  ```
  Refs #455
  ```

### [x] Story 4: 로그 줄의 분류와 문구

- **Type**: tdd
- **Goal**: 모든 이벤트에 분류가 있고 JSON이 나오지 않는다(G5, 스펙 §3.5).
- **Tasks**:
  - [x] T4.1 — Build one valid sample per server event type
    - 이벤트 타입 전체를 키로 요구하는 표를 테스트 도우미로 둔다. 400줄이 넘으면 나눈다. 모두 `serverEventSchema`를 통과한다.
  - [x] T4.2 — Write failing tests for categories and missing sentences
    - 분류 이름과 탭, 전투 줄의 우선순서, 그리지 않는 것, 새 문구 셋, 모든 표본에서 JSON이 나오지 않는 것을 본다.
  - [x] T4.3 — Implement the category table and the new sentences
    - `packages/client/src/components/logCategory.ts`를 만들고 `describeEvent.ts`에 문구를 더한다. 전투와 채팅 판정은 `isCombatLogEvent`와 `streamChannelOf`를 부른다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T4.2의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 분류표에서 타입 하나를 지우면 `type-check`가 실패한 기록이 로컬 폴더에 있다. 지운 것은 되돌렸다
  - [x] 표본 전체에서 `describeEvent`의 결과가 null이거나 `{`로 시작하지 않는다
  - [x] P-F·P-L·P-C 통과
- **Done**: b14fed8f113eda259bc4851278f19e5ee2bffa2f
- **Commit**: `feat(client): 로그 줄마다 분류를 정하고 빠진 문구를 채운다`
  ```
  Refs #455
  ```

### [x] Story 5: 로그를 하나로 합친다

- **Type**: tdd
- **Goal**: 받은 순서대로 한 로그에 쌓이고 탭으로 거른다(G5, 스펙 §3.5).
- **Tasks**:
  - [x] T5.1 — Write failing tests for the merged log
    - 방 띠 규칙(다른 방, 같은 방, 가려진 방, 마지막 띠), 탭과 채널 표시의 조합, 자동 스크롤, 탭을 바꿀 때 바닥, 버퍼 앞쪽이 잘린 경우를 본다.
  - [x] T5.2 — Add the merged log and remove the two old ones
    - `packages/client/src/components/GameLog.tsx`를 만들고 `CombatLog.tsx`, `EventLog.tsx`를 지운다. 두 컴포넌트의 테스트는 P-T대로 옮긴다.
  - [x] T5.3 — Move presence sentences from room state to the log
    - `RoomState.notices`와 방 패널의 알림 목록을 없앤다.
  - [x] T5.4 — Update the end-to-end selectors for the merged log
    - 로그 이름과, 핸드셰이크·에코 확인을 스펙 §3.6대로 바꾼다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T5.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 지우기 전 두 컴포넌트의 사례마다 옮긴 곳이나 없앤 까닭이 로컬 폴더의 표에 있다
  - [x] `grep -rnE 'CombatLog\b|EventLog\b|notices' packages/client/src --include='*.ts' --include='*.tsx'` 출력이 0줄(exit 1)이다
  - [x] 여러 줄 공백 보존, `ChatSaidLine`, `data-target-instance-id`를 단언하는 사례가 있다
  - [x] P-F·P-L·P-C 통과
- **Done**: 0247caf7f642aa0eefcdda3ae0b28887ca3c96b6
- **Commit**: `feat(client): 전투와 이벤트 로그를 하나로 합친다`
  ```
  방을 옮길 때만 방 설명을 로그에 띠로 그린다. 입퇴장 문장도 로그로
  옮긴다.

  Refs #455
  ```

### [x] Story 6: 넓은 화면의 3단 배치

- **Type**: tdd
- **Goal**: 1080px을 넘는 폭에서 3단이고 지금의 조작을 모두 할 수 있다(G4·G6, 스펙 §3.4).
- **Tasks**:
  - [x] T6.1 — Write failing tests for the header, meters and exits
    - 연결 상태 문구와 `data-status`, `재연결`이 보이는 조건, 20칸 막대, 출구의 자리와 그 밖의 출구, 없는 방위가 접근성 트리에 없는 것을 본다.
  - [x] T6.2 — Lay out the header, side panels and input area
    - `App.tsx`에서 배치 컴포넌트를 떼어 낸다. 모양은 CSS Modules로 둔다.
  - [x] T6.3 — Move the remaining forms into a collapsed section
    - 주문, 말, 설정 폼과 채널 표시를 `추가 입력`에 넣는다.
  - [x] T6.4 — Style the character selection and creation steps
    - 토큰과 기본 요소만 입힌다. 구조와 문구는 바꾸지 않는다(스펙 §3.4).
  - [x] T6.5 — Update the end-to-end selectors for the new layout
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T6.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 바꾸기 전 화면의 버튼과 입력칸 목록이 바꾼 뒤에도 모두 있다. 견준 표가 로컬 폴더에 있다
  - [x] `meter` 두 개와 숫자가 남아 있고 막대 칸은 `aria-hidden`이다
  - [x] 1440×900에서 찍은 화면 사진이 로컬 폴더에 있고, 시안의 평상시와 전투 화면에 견줘 다른 점을 적었다
  - [x] P-F·P-L·P-C 통과
- **Done**: 925bd2fc425197b4447c055d1addbab7a149f4e8
- **Commit**: `feat(client): 게임 화면을 3단으로 배치한다`
  ```
  Refs #455
  ```

### [x] Story 7: 모바일 배치

- **Type**: tdd
- **Goal**: 1080px 이하에서 한 단이고 패널을 아래에서 연다(G4, 스펙 §3.4).
- **Tasks**:
  - [x] T7.1 — Write failing tests for the bottom panels
    - 열기, 닫기 버튼, Esc, 연 버튼으로 돌아가는 초점, 한 번에 하나만 열리는 것을 본다.
  - [x] T7.2 — Add the mobile summary, exit row and bottom panels
  - [x] T7.3 — Add end-to-end checks for both viewports and requests
    - 스펙 §3.6의 배치와 외부 요청을 본다. 외부 요청은 모든 요청의 origin을 모아 앱의 것이 아닌 것이 0건인지 본다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T7.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 390×844에서 찍은 화면 사진(패널을 닫은 것, 방, 나)이 로컬 폴더에 있고 버튼 높이가 44px 이상이다
  - [x] 새 e2e 사례가 두 화면 크기와 외부 요청 0건을 단언한다. 로컬에서 돌리지 못했으면 그렇게 적고 CI에서 확인한다
  - [x] P-F·P-L·P-C 통과
- **Done**: 1e2bb90d344e84c3e72940f98cf3163636bfa113
- **Commit**: `feat(client): 좁은 화면에서 패널을 아래에서 연다`
  ```
  Refs #455
  ```

### [ ] Story 8: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 새 화면과 맞는다.
- **Tasks**:
  - [ ] T8.1 — Update the client module and layout references
    - `docs/specs/transport-shell.md`, `world-view.md`, `social-chat-ui.md`, `session-entry.md`, `transport-protocol.md`에서 두 로그, 방 패널의 알림, 배치 순서, 이벤트 이름 표시를 말하는 곳을 고친다.
  - [ ] T8.2 — Update other references to the removed log names
    - `docs/specs`의 다른 문서에서 현재 동작을 말하는 곳만 고치고, 지난 결정의 기록은 둔다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -rnE 'CombatLog|EventLog' docs/specs` 출력의 줄마다 지난 기록인지 확인한 표가 로컬 폴더에 있다
  - [ ] 다섯 문서가 `GameLog`, 분류, 방 띠, 탭과 채널 표시의 관계를 말하고 모양은 `DESIGN.md`를 가리킨다
  - [ ] `git diff --name-only HEAD -- packages` 출력 0줄(exit 0)
  - [ ] P-F·P-L·P-C 통과
- **Commit**: `docs(specs): 로그 하나와 3단 배치를 기준 문서에 적는다`
  ```
  Refs #455
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 테스트를 옮기다 검증이 약해진다 | P-T와 Story 5의 표로 사례마다 옮긴 곳을 남긴다 |
| 로컬에서 e2e를 돌리지 못한다 | 선택자를 Story마다 고치고 PR의 CI에서 확인한다. 실패하면 PR에서 고친다 |
| 폼을 접어 조작이 숨는다 | Story 6의 조작 목록 대조와 e2e의 `추가 입력` 열기로 확인한다 |

## Overall Acceptance Criteria

- [ ] G1: 리소스가 저장소에 있고 외부 요청이 0건이다
- [ ] G2: `DESIGN.md`가 토큰과 어긋나지 않고 빠진 데이터를 적는다
- [ ] G3: 색 값이 `tokens.css`와 `assets/`에만 있다
- [ ] G4: 두 화면 크기에서 배치가 스펙과 같다
- [ ] G5: 로그가 하나이고 분류와 탭이 있으며 이벤트 이름과 JSON이 보이지 않는다
- [ ] G6: 바꾸기 전의 조작이 모두 남아 있다
