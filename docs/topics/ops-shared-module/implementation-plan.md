# Implementation Plan: ops-shared-module

## Overview

운영 명령의 공용 함수를 중립 모듈로 옮기고, 숨은 문자가 낀 접속 문자열을 가리고 거부한다. Story는 여섯이다. 공용 모듈(1) → 숨은 문자가 낀 스킴(2) → BOM(3) → 안건 문항(4) → 개인 집 정리(5) → 기준 문서(6). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/ops-shared-module/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #465

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/ops-shared-module/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages`의 파일에만 적용한다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml packages/shared/src/protocol/version.ts
```

### P-T 기존 테스트

기존 테스트의 사례와 단언을 지우거나 바꾸지 않는다. 바꿔도 되는 것은 아래뿐이다.

- 옮긴 함수의 import 경로
- `moveGates.family.test.ts`의 결혼 게이트 묶음(Story 5의 표대로)

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 공용 모듈

- **Type**: refactor
- **Goal**: 운영 명령이 함께 쓰는 함수가 중립 모듈에 있다(G1).
- **Tasks**:
  - [x] T1.1 — Move the shared functions into a neutral module
    - `packages/server/src/ops/opsCommand.ts`. 옮길 목록은 스펙 §3.1의 표다. 본문과 문구를 바꾸지 않는다. `selectCommand`의 제약은 `operands`와 `writes`만 적은 타입이다. 옛 자리에서 다시 내보내지 않는다.
  - [x] T1.2 — Use the module from the family and house commands
    - `familyArgs.ts`, `familyCli.ts`, `houseArgs.ts`, `houseCli.ts`의 import를 바꾼다.
  - [x] T1.3 — Use the module from the vote command
    - `voteAgendaCli.ts`의 `EXIT_OK`, `EXIT_REJECTED`, `CONFIRM_FLAG`, `printLines`를 지우고 가져다 쓴다. 인자 해석은 그대로 둔다. `ops:names`는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `grep -nE "from './(family|house|vote)" $S/ops/opsCommand.ts` 출력 0줄(exit 1)
  - [x] `grep -nE "from './family" $S/ops/houseArgs.ts $S/ops/houseCli.ts $S/ops/voteAgendaCli.ts` 출력 0줄(exit 1)
  - [x] `grep -nE 'const (EXIT_OK|EXIT_REJECTED|CONFIRM_FLAG)|function printLines' $S/ops/voteAgendaCli.ts` 출력 0줄(exit 1)
  - [x] 옮긴 함수마다 정의가 `opsCommand.ts` 한 곳에만 있고 본문과 문구가 옮기기 전과 같다(`git diff HEAD`로 견준 결과를 보고서에 적는다)
  - [x] `git diff HEAD -- $S/ops/nameCheckCli.ts` 출력 0줄
  - [x] P-F·P-L·P-T 통과
- **Done**: 7bf9913f207f7b2fc72ec030b4e12390eae2d6de
- **Commit**: `refactor(server): 운영 명령이 함께 쓰는 함수를 한 모듈로 모은다`
  ```
  Refs #465
  ```

### [x] Story 2: 숨은 문자가 낀 스킴

- **Type**: tdd
- **Goal**: 스킴 글자 사이에 숨은 문자가 끼어도 가리고 거부한다(G2).
- **Tasks**:
  - [x] T2.1 — Write failing tests for schemes with hidden characters
    - 스킴의 글자 사이마다 숨은 문자를 끼우는 property 테스트와 스펙 §3.6의 고정 예를 둔다. BOM 예는 스킴 글자 사이에 낀 경우만 여기서 본다.
  - [x] T2.2 — Find schemes while ignoring hidden characters
    - `packages/server/src/ops/opsOutput.ts`. 숨은 문자를 뺀 글에서 찾고 시작과 끝을 원문의 자리로 되돌린다(스펙 §3.2). 숨은 문자의 판정은 `escapeHiddenChars`와 함수 하나를 함께 쓴다.
  - [x] T2.3 — Reject such strings in the name operands
    - `containsConnectionScheme`이 같은 찾기를 쓴다. `ops:family`와 `ops:house`에 넣어 확인하는 테스트를 더한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 두 스킴의 어느 글자 사이에 숨은 문자를 끼워도 비밀번호가 `maskedMessage`의 결과에 남지 않는다는 property 단언이 있다
  - [x] U+200B, U+FEFF, U+202E, U+FE0F, U+E0001, 줄바꿈, 탭이 낀 고정 예가 있다
  - [x] 한 줄에 접속 문자열이 둘이고 하나에만 숨은 문자가 끼어도 둘 다 가린다는 단언이 있다
  - [x] 스킴 밖의 숨은 문자는 지워지지 않고 지금처럼 `\uXXXX`로 나온다는 단언이 있다
  - [x] 숨은 문자가 없는 임의의 글에서 결과가 고치기 전 규칙과 같다는 단언이 있다
  - [x] `ops:family create`의 이름과 두목, `boss`의 두목, `ops:house assign`과 `release`의 이름 자리에서 1로 끝나고, 연결하지 않으며, 출력에 넣은 값의 비밀번호가 없다는 단언이 있다
  - [x] 숨은 문자의 판정식이 `opsOutput.ts`에 하나만 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 28415ab1b9cdd309c93727c829a8696022606ec2
- **Commit**: `fix(server): 숨은 문자가 낀 접속 문자열도 가리고 거부한다`
  ```
  Refs #465
  ```

### [x] Story 3: BOM

- **Type**: tdd
- **Goal**: BOM이 가리는 범위를 끊지 않고 코드 표기로 보인다(G3).
- **Tasks**:
  - [x] T3.1 — Write failing tests for byte order marks
    - 지금은 BOM을 보는 단언이 없으므로 새로 더한다.
  - [x] T3.2 — Stop treating a byte order mark as whitespace
    - `opsOutput.ts`의 가리기와 공백 줄이기. 다른 공백류는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] `mongodb://ops:my<BOM>pw`가 통째로 가려진다는 단언이 있다
  - [x] 스킴 바로 뒤가 BOM이면 가린다는 단언이 있다
  - [x] 오류 줄의 BOM이 `\ufeff`로 나온다는 단언이 있다
  - [x] 줄바꿈, 탭, U+2028, U+2029, U+00A0은 지금처럼 이어진 만큼 공백 하나가 된다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: e078a9fa4e0861250bbcf0d171a030f93bbf1263
- **Commit**: `fix(server): 운영 명령의 오류 줄에서 BOM을 드러낸다`
  ```
  Refs #465
  ```

### [x] Story 4: 안건 문항

- **Type**: tdd
- **Goal**: `ops:vote`가 찍는 문항의 숨은 문자가 보인다(G4).
- **Tasks**:
  - [x] T4.1 — Write failing tests for hidden characters in questions
  - [x] T4.2 — Escape hidden characters in the printed questions
    - `voteAgendaCli.ts`의 `questionLine`. 탭을 기준으로 나눠 `escapeHiddenChars`를 씌우고 다시 탭으로 잇는다. 저장하는 값은 바꾸지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T4.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] U+202E와 U+009B가 든 문항이 미리 보기, `show`, `tally`에서 `\u202e`와 `\u009b`로 나온다는 단언이 있다
  - [x] 문항의 탭과 역슬래시는 그대로 나온다는 단언이 있다
  - [x] `set --yes`로 저장한 문항이 원문 그대로라는 단언이 있다
  - [x] `git diff --name-only HEAD -- $S/vote packages/shared` 출력 0줄
  - [x] P-F·P-L·P-T 통과
- **Done**: cd59e5c6b3c7c2e3257538765dccda1edefb5f2c
- **Commit**: `fix(server): 안건을 찍을 때 문항의 숨은 문자를 드러낸다`
  ```
  Refs #465
  ```

### [x] Story 5: 개인 집 정리

- **Type**: refactor
- **Goal**: 빈 명단이 표에서 지워지고 게이트 테스트가 한 용어를 쓴다(G5).
- **Tasks**:
  - [x] T5.1 — Drop the entry when an invite list becomes empty
    - `packages/server/src/house/houseDirectory.ts`의 `replaceInvites`. 표를 새로 만들어 바꾸는 방식은 그대로다.
  - [x] T5.2 — Merge the marriage gate cases into the house gate tests
    - `packages/server/src/world/moveGates.family.test.ts`의 `결혼 게이트 (20)` 묶음을 아래 표대로 옮긴다. 옮기는 사례의 이름에는 "집 번호"를 쓴다.

      | 지금 사례 | 처리 |
      |---|---|
      | special 0이면 통과 | `moveGates.house.test.ts`에 있으므로 지운다 |
      | special 키가 없으면 통과(번호 없는 사람) | 표에 한 줄 더한다 |
      | special이 0이 아니면 DM 미만 거부 | 있으므로 지운다 |
      | familyId가 special과 같아도 거부 | 표에 한 줄 더한다 |
      | DM 이상 통과 | 있으므로 지운다 |
      | RONMAR 없는 방 통과, 도착 방 없음 통과 | 옮긴다 |

- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `replaceInvites`가 빈 명단에서 항목을 지우고, `houseDirectory.test.ts`가 고치지 않은 채 통과한다
  - [x] 표의 여섯 줄마다 `moveGates.house.test.ts`에서 같은 입력과 결과를 확인하는 사례를 보고서에 짝지어 적는다
  - [x] `grep -n '결혼 번호' $S/world/moveGates.family.test.ts $S/world/moveGates.house.test.ts` 출력 0줄(exit 1)
  - [x] `moveGates.family.test.ts`의 다른 묶음은 바뀌지 않았다(쓰지 않게 된 import와 상수 정리는 뺀다)
  - [x] P-F·P-L·P-T 통과
- **Done**: 515be9598f38609b609a8c0206f6a8473434251c
- **Commit**: `refactor(server): 빈 초대 명단을 지우고 사유지 게이트 테스트를 모은다`
  ```
  Refs #465
  ```

### [ ] Story 6: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 새 모듈과 가리는 규칙을 적는다.
- **Tasks**:
  - [ ] T6.1 — Update the masking rules
    - `docs/specs/vote-ballot.md` §접속 문자열 가리기와 숨은 문자. 스킴에 숨은 문자가 끼면 가리지 않는다는 한계를 지우고 새 규칙과 BOM을 적는다. 문항을 찍는 모양과 스펙의 D2, D3, D4를 옮긴다.
  - [ ] T6.2 — Record the shared module
    - `vote-ballot.md`, `family-guild.md`, `private-house.md`의 파일 표에 `ops/opsCommand.ts`를 적는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -n '스킴으로 보지 않는다' docs/specs/vote-ballot.md` 출력 0줄(exit 1)
  - [ ] `vote-ballot.md`가 숨은 문자를 무시하는 것은 스킴을 찾을 때뿐이라는 것, BOM의 처리, 문항의 탭과 역슬래시를 적는다
  - [ ] 세 문서가 `opsCommand.ts`를 적는다(`grep -l 'opsCommand.ts' docs/specs/*.md` 출력에 셋이 모두 있다)
  - [ ] `git diff --name-only HEAD -- packages` 출력 0줄
  - [ ] P-F 통과
- **Commit**: `docs(specs): 운영 명령의 공용 모듈과 가리는 규칙을 적는다`
  ```
  Refs #465
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 뺀 글의 자리를 원문으로 잘못 되돌려 비밀번호가 남는다 | 글자 사이마다 끼우는 property 테스트와 서로게이트 두 개짜리 예로 확인한다 |
| 가리는 규칙이 넓어져 드라이버의 안내 문구가 사라진다 | 숨은 문자가 없는 글의 결과가 고치기 전과 같다고 단언한다 |
| 함수를 옮기다 문구나 종료 코드가 바뀐다 | 기존 세 명령의 테스트를 고치지 않고 통과시킨다 |

## Overall Acceptance Criteria

- [ ] G1: 공용 함수가 중립 모듈에 있고 집과 투표가 패거리 파일을 가져오지 않는다
- [ ] G2: 숨은 문자가 낀 접속 문자열이 가려지고 거부된다
- [ ] G3: BOM이 가리는 범위를 끊지 않고 코드로 보인다
- [ ] G4: 문항의 숨은 문자가 코드로 보인다
- [ ] G5: 빈 명단이 지워지고 게이트 테스트가 한 용어를 쓴다
