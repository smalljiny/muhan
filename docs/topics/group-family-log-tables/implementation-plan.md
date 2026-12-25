# Implementation Plan: group-family-log-tables

## Overview

그룹의 표로 읽기만 하는 표의 틀을 만들고(Story 1), 패거리의 목록에 쓴다(Story 2). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/group-family-log-tables/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #62

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/group-family-log-tables/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/client/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘은 파일은 줄을 늘리지 않고 새 사례를 새 파일에 둔다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0). `packages/shared`에서는 문구 파일 둘과 그 테스트만 고칠 수 있다.

```bash
git diff --name-only HEAD -- data packages/port packages/shared packages/server legacy pnpm-lock.yaml ':(exclude)packages/shared/src/protocol/groupText*' ':(exclude)packages/shared/src/protocol/familyText*'
```

### P-T 바꿀 파일

- Story 1: `packages/client/src/components`의 새 모듈, `logTable.ts`, `gameLogRows.ts`, `LogTableView.tsx`, `LogTableView.module.css`, `describeGroupEvent.ts`, `GameLogRow.tsx`와 그 테스트
- Story 2: 위 파일과 `describeFamilyEvent.ts`, 그 테스트, 새 e2e 파일 하나, `packages/client/e2e/family.spec.ts`
- 두 Story 모두: `packages/shared/src/protocol`의 `groupText.ts`와 `familyText.ts`에서 쓰는 곳이 없어진 문구와 그 단언

이벤트 스키마와 `packages/server`는 고치지 않는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다. Story 2는 새 e2e와 `e2e/logTables.spec.ts`, `e2e/textSize.spec.ts` 가운데 compose 없이 도는 것도 통과한다. compose가 필요한 `e2e/family.spec.ts`는 CI에서 확인한다. 시작 전에 5173 포트를 다른 프로세스가 쓰지 않는지 본다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 그룹원 목록을 표로 보인다

- **Type**: tdd
- **Goal**: 스펙 §3.1의 `group:members`와 §3.2의 모양을 넣는다(G1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the group member table
  - [x] T1.2 — Add a read-only table to the log tables
  - [x] T1.3 — Draw the group member list with it
  - [x] T1.4 — Remove the padded text that is no longer used
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 대장이 첫 줄이고 `대장`이 붙으며, 나머지는 받은 순서이고, 머리의 수가 대장을 포함한다는 단언이 있다
  - [x] 네 자리 이상의 체력에 쉼표가 들어간다는 단언이 있다
  - [x] 투명인 사람은 `이름(*)님`, 가려진 사람은 `누군가`로 나온다는 단언이 있다
  - [x] 표 안에 버튼이 없고, 방을 옮긴 뒤에도 흐려지지 않는다는 단언이 있다
  - [x] 분류와 보이는 탭이 전과 같고 표 하나를 새 글 하나로 센다는 단언이 있다
  - [x] T1.4로 지운 문구와 도우미를 가리키는 코드가 `packages`에 없다
  - [x] P-F·P-L·P-T 통과
- **Done**: 64327f961f29758b736cfb4bb63524fcc7f59305
- **Commit**: `feat(client): 그룹원 목록을 로그의 표로 보인다`
  ```
  Refs #62
  ```

### [ ] Story 2: 패거리의 목록을 표로 보인다

- **Type**: tdd
- **Goal**: 스펙 §3.1의 패거리 목록 넷을 넣는다(G2, G3, G4).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for the four family tables
  - [ ] T2.2 — Draw the online, roster and all-family lists as tables
  - [ ] T2.3 — Draw the join list as a table with the two questions below
  - [ ] T2.4 — Remove the padded text that is no longer used
  - [ ] T2.5 — Add a browser test for narrow screens and larger text
- **Completion Criteria**:
  - [ ] P-V의 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 네 목록의 제목, 덧붙이는 말, 줄이 스펙 §3.1의 표와 같다는 단언이 있다
  - [ ] 신청자의 `신청중`, 자르지 않은 직업 이름, 해체한 패거리가 `두목` 없이 `*해체*`로 나오는 단언이 있다
  - [ ] 가입 목록의 표 아래에 질문 두 줄이 순서대로 나오고, 이어서 이름을 치면 전과 같이 신청이 간다는 단언이 있다
  - [ ] 빈 목록, `whois`, `leave`, `news`는 전과 같은 글로 나온다는 단언이 있다
  - [ ] T2.4로 지운 문구와 도우미를 가리키는 코드가 `packages`에 없다
  - [ ] 브라우저 테스트: 폭 320px의 `보통`과 `더 크게`, 폭 1440px에서 그룹과 패거리의 다섯 표가 가로로 넘치지 않고, 한 사람의 이름과 값이 같은 줄 상자 안에 있다. 가장 긴 이름도 본다
  - [ ] 폭 390px과 1440px에서 다섯 표를 찍어 눈으로 확인한 기록이 로컬 폴더에 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 패거리의 목록을 로그의 표로 보인다`
  ```
  Refs #62
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 글의 모양을 보는 기존 단위 테스트와 e2e가 깨진다 | 표로 바뀐 갈래의 단언만 표의 내용으로 옮기고, 글로 남는 갈래의 단언은 고치지 않는다 |
| 같은 이벤트가 표와 글로 갈려 한쪽이 빠진다 | 가르는 곳을 `tableEventOf` 하나로 두고, 종류마다 표나 글 가운데 하나만 나오는 것을 테스트한다 |

## Overall Acceptance Criteria

- [ ] G1: `그룹`의 결과가 이름, 대장, 체력, 도력의 표로 보인다
- [ ] G2: `패거리누구`, `패거리원`, `모든패거리`의 결과가 표로 보인다
- [ ] G3: 가입 목록이 표로 보이고 이어지는 질문과 답이 전과 같다
- [ ] G4: 폭 320px의 `더 크게`에서 다섯 표가 가로로 넘치지 않는다
