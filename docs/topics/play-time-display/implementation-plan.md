# Implementation Plan: play-time-display

## Overview

`정보`에 접속시간 줄을, `사용자검색`에 나이 열을 그린다. 두 이벤트에 필수 키가 생기면 서버와 클라이언트가 함께 바뀌어야 빌드가 통과하므로, 명령마다 와이어부터 화면까지 한 Story로 끝낸다. 프로토콜 번호는 Story 1에서 한 번만 올린다. 기준 문서(스펙 §3.5)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/play-time-display/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #478

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/play-time-display/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 병합 직전의 develop 값 + 1이다. develop이 85 이상이면 번호와 그 번호를 적은 주석, 테스트를 다시 매긴다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages`의 파일에만 적용한다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml
```

### P-T 바꿀 파일

- 제품 코드
  - `packages/shared/src/protocol`: `infoSheetEvents.ts`, `infoEvents.ts`, `version.ts`
  - `packages/server/src/ws/handlers`: `infoSheetCommand.ts`, `infoWhoCommand.ts`
  - `packages/client/src/components`: `describeStatusSheet.ts`, `describeWhoEvent.ts`
- 테스트: 위 파일의 테스트, 두 결과 이벤트를 만들거나 기대하는 테스트, 프로토콜 번호를 적은 `protocol/index.test.ts`와 `protocol/version.test.ts`. 필요하면 같은 폴더에 새 테스트 파일을 둔다

기존 테스트에서는 새 키, 새 줄, 새 열, 프로토콜 번호만 바꾼다. 누적과 저장 코드, `progression/playTime.ts`는 고치지 않는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 정보의 접속시간 줄

- **Type**: tdd
- **Goal**: `정보`가 원본 자리에 원본 형식의 접속시간 줄을 그린다(G1). 필드가 없으면 0분이다(G3).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the play time value and line
    - 스펙 §3.4의 `정보` 쪽 항목. 줄 문구는 스펙 §3.3 표의 모든 행을 리터럴로 적는다.
  - [x] T1.2 — Add the required playedSeconds key and raise the protocol version
    - `infoSheetResultSchema`의 상한은 `PLAYED_SECONDS_MAX`다. `version.ts`에 85 항목을 더한다. 항목에는 Story 2의 `age`도 함께 적는다.
  - [x] T1.3 — Send the live value from the info command
    - `buildInfoSheetResult`가 `character.playedSeconds ?? 0`을 싣는다. 정산하지 않는다.
  - [x] T1.4 — Draw the play time line on the info sheet
    - 직업 줄 바로 다음에 두고 그 뒤 빈 줄 하나를 지킨다. 파일 머리 주석을 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 스키마가 0과 `PLAYED_SECONDS_MAX`를 받고 음수, 상한 + 1, 소수, 키 없음을 거부한다는 단언이 있다
  - [x] 스펙 §3.3 표의 모든 행이 리터럴 단언으로 있다
  - [x] 접속시간 줄이 직업 줄 다음이고 그 뒤가 빈 줄, 능력치 줄 순서라는 단언이 있다
  - [x] 필드가 있는 캐릭터와 없는 캐릭터의 서버 결과 단언이 있고, 명령 뒤 라이브 캐릭터가 그대로라는 단언이 있다
  - [x] `infoSheetLiveWorld` 통합 테스트가 새 키를 본다
  - [x] `PROTOCOL_VERSION`이 `origin/develop`의 값 + 1이다
  - [x] `describeStatusSheet.ts`에 접속시간 줄을 그리지 않는다는 주석이 남지 않았다
  - [x] P-F·P-L·P-T 통과
- **Done**: 2b59b49fc749db941fae950d9b849c8f2900f119
- **Commit**: `feat(server): 정보에 누적 접속 시간을 보인다`
  ```
  Refs #478
  ```

### [ ] Story 2: 사용자검색의 나이 열

- **Type**: tdd
- **Goal**: `사용자검색`이 원본 자리에 나이 열을 그리고(G2), 필드가 없으면 18세다(G3).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for the age value and column
    - 스펙 §3.4의 `사용자검색` 쪽 항목. 머리줄과 행은 리터럴로 적는다.
  - [ ] T2.2 — Add the required age key to the whois result
    - 하한은 `AGE_BASE_YEARS`다. 접속 시간은 싣지 않는다.
  - [ ] T2.3 — Send the age of the found character
    - `runWhois`가 `ageFromPlayedSeconds`로 구한다.
  - [ ] T2.4 — Draw the age column between the title and the race
    - `%-4s`와 `%-4d` 칸 뒤에 두 칸을 띄운다. 구분선은 그대로다. 파일 머리와 스키마의 주석을 고친다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 스키마가 18을 받고 17, 소수, 키 없음, `playedSeconds`가 든 결과를 거부한다는 단언이 있다
  - [ ] 필드 없음은 18세, 86399초는 18세, 86400초는 19세라는 서버 단언이 있다
  - [ ] 머리줄과 행 전체의 리터럴 단언이 있고, 다섯 자리 나이도 자르지 않는다는 단언이 있다
  - [ ] `infoWhoLiveWorld` 통합 테스트가 새 키를 본다
  - [ ] 이름 없음, 숨김, 실명의 거부 테스트를 고치지 않고 통과한다
  - [ ] `PROTOCOL_VERSION`이 Story 1에서 정한 값 그대로다(P-B로 다시 매긴 경우는 제외)
  - [ ] `git grep -nE '나이 열은' -- packages`가 0줄이다(exit 1)
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(server): 사용자검색에 나이를 보인다`
  ```
  Refs #478
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 필수 키가 빠진 테스트 이벤트가 남아 화면 테스트가 실제와 다른 모양을 본다 | 타입 검사와 스키마 테스트가 잡는다. 형 변환으로 피하지 않는다 |
| 병행 토픽이 먼저 프로토콜 번호를 올린다 | P-B에서 다시 매긴다 |
| 남의 접속 시간이 새어 나간다 | `사용자검색` 스키마가 strict이고 `playedSeconds`를 거부한다는 단언을 둔다 |

## Overall Acceptance Criteria

- [ ] G1: `정보`에 접속시간 줄이 원본 자리와 형식으로 나온다
- [ ] G2: `사용자검색`에 나이 열이 원본 자리에 나오고 투표와 결혼의 나이와 같은 함수로 구한다
- [ ] G3: 필드가 없는 캐릭터가 0분과 18세로 보이고 거부 판정과 저장 값이 바뀌지 않았다
