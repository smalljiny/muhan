# Implementation Plan: ops-output-hygiene

## Overview

운영 명령이 찍는 이름의 숨은 문자를 드러내고, 접속 문자열을 가리지 않던 두 줄을 가린다. Story는 셋이다. 이름 드러내기(1) → 접속 문자열 가리기(2) → 기준 문서(3). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/ops-output-hygiene/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #304 (일부), #404 (일부). 두 이슈 모두 닫지 않는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/ops-output-hygiene/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- packages/shared packages/client data "$S/ws" "$S/world" "$S/bank" "$S/repo" "$S/family" "$S/vote" "$S/db" "$S/ops/familyMain.ts" "$S/ops/nameCheckMain.ts" "$S/ops/voteAgendaMain.ts" "$S/ops/opsEnv.ts"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 평범한 이름의 출력이 바뀌면 안 된다는 기준이기도 하다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 이름의 숨은 문자를 드러낸다

- **Type**: tdd
- **Goal**: `ops:names`와 `ops:family`가 찍는 이름에서 숨은 문자가 `\uXXXX`로 보이고, 평범한 이름의 출력은 그대로다(G1, G2, G4, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for revealing hidden characters
    - `$S/ops/opsOutput.test.ts`나 새 파일 `$S/ops/opsNames.test.ts`: 이름 금지 문자의 대표(점자 빈칸, `U+FFFC`, `U+1D159`, `U+13440`, `U+16FE4`, 변이 선택자, ZWJ, 짝 없는 서로게이트)와 지금 바꾸는 문자(`U+0600`, C1 제어 문자, 줄 구분자)가 모두 바뀐다. 보이는 문자(한글, 이모지, 한자)는 그대로다. 글자 그대로 `\u2800`인 이름과 점자 빈칸인 이름이 다르게 찍힌다.
    - 무작위 문자열로 확인한다: 찍은 결과에 이름 금지 문자가 없고, 서로 다른 두 이름의 결과가 다르다. 금지 여부는 `containsForbiddenNameChars`로 판정하고 집합을 테스트에 다시 적지 않는다.
    - 이 파일들의 숨은 문자는 이스케이프나 코드 포인트로만 적는다.
  - [x] T1.2 — Write failing tests for every line of the family command that prints a name
    - 새 파일 `$S/ops/familyCli.names.test.ts`: 숨은 문자와 줄바꿈이 든 저장된 패거리 이름과 두목 이름으로 `list`·`show`·`create`·`boss`·`subsidy`·`dissolve`의 미리 보기, 결과, 거부 문구를 본다. 출력한 줄마다 숨은 문자와 줄바꿈이 없다. 운영자가 넣은 두목 이름을 되비추는 거부 문구도 같다. 저장소에 넘기는 값은 원래 값이다.
    - `$S/ops/nameCheckCli.test.ts`에 지금 그대로 나오는 문자의 사례를 더한다.
  - [x] T1.3 — Add the shared functions and use them in both commands
    - `$S/ops/opsOutput.ts`에 스펙 §3.1의 두 함수를 두고 `$S/ops/nameCheckCli.ts`와 `$S/ops/familyCli.ts`가 쓴다. `nameCheckCli.ts`에 따로 있던 정규식과 함수는 지운다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ops` exit 0
  - [x] `grep -n 'UNESCAPED_INVISIBLES' packages/server/src/ops/nameCheckCli.ts` 출력 0줄(exit 1)
  - [x] `familyCli.ts`에서 이름을 찍는 자리를 모두 적은 목록과 각 자리를 지키는 테스트 이름이 로컬 폴더에 있다
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례는 구분해 적었다
  - [x] P-F·P-L 통과
- **Done**: a3c7c8a3430605cfedf7ab82729d16acfc8c6c10
- **Commit**: `fix(server): 운영 명령이 찍는 이름의 숨은 문자를 드러낸다`
  ```
  점자 빈칸 같은 문자가 든 이름은 다른 이름과 똑같이 보였고, ops:family는 줄바꿈이나
  제어 문자가 든 저장된 이름을 그대로 찍었다. 이름 금지 집합을 그대로 써서 앞으로
  막는 문자가 늘면 함께 드러난다.

  Refs #304
  ```

### [x] Story 2: 남은 두 줄의 접속 문자열을 가린다

- **Type**: tdd
- **Goal**: 파일 읽기 오류 줄과 대상 DB 줄도 접속 문자열을 가린다(G3, G4, 스펙 §3.2).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the two unmasked lines
    - `$S/ops/opsConnection.test.ts`: `target`에 접속 문자열이 든 DB 이름이 있으면 `대상 DB:` 줄에 비밀번호가 없고, 뒤의 호스트 표시는 남는다. 평범한 대상은 글자까지 그대로다.
    - `ops:vote`의 테스트 파일 하나에: 경로 자리에 접속 문자열을 넣은 읽기 오류 줄에 비밀번호가 없다. 평범한 경로의 오류 줄은 그대로다. 접속 문자열은 가짜 값이다.
  - [x] T2.2 — Route both lines through the shared masking function
    - `$S/ops/opsOutput.ts`가 가린 한 줄 메시지를 돌려주는 함수를 내보내고, `$S/ops/opsConnection.ts`와 `$S/ops/voteAgendaCli.ts`가 쓴다. 가리는 규칙은 바꾸지 않는다. 쓰는 곳이 없어진 내보내기는 지운다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ops` exit 0
  - [x] `grep -n 'errorMessage(' packages/server/src/ops/voteAgendaCli.ts` 출력 0줄(exit 1)
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례는 구분해 적었다
  - [x] P-F·P-L 통과
- **Done**: fffd37d7bcffb35707f7454e9dfd1d02a4f1b35c
- **Commit**: `fix(server): 파일 오류와 대상 DB 줄의 접속 문자열도 가린다`
  ```
  파일 경로나 DB 이름 자리에 접속 문자열을 잘못 넣으면 비밀번호가 화면에 나왔다.
  DB 오류 줄과 같은 규칙으로 가린다.

  Refs #404
  ```

### [ ] Story 3: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 이름을 찍는 규칙, 가리는 줄, 퍼센트 인코딩 안내를 적는다(G5, 스펙 §3.3).
- **Tasks**:
  - [ ] T3.1 — Update the reference documents
    - `docs/specs/vote-ballot.md`: 가리는 줄 셋, 비밀번호의 특수문자를 퍼센트 인코딩하라는 안내와 까닭, 새 운영 명령을 만들 때 쓰는 공용 함수.
    - `docs/specs/family-guild.md`와 `docs/specs/account-character.md`: 이름을 찍는 규칙. 숨은 문자를 표시하지 않는다는 옛 문장은 지운다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 위 세 파일이 있다(커밋 직전 기준, exit 0)
  - [ ] `grep -n '보이지 않는 문자를 따로 표시하지 않는다' docs/specs/family-guild.md` 출력 0줄(exit 1)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
- **Commit**: `docs(specs): 운영 명령이 이름과 접속 문자열을 찍는 규칙을 더한다`
  ```
  비밀번호의 특수문자를 퍼센트 인코딩하라는 안내도 적는다.

  Refs #304
  Refs #404
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 이름을 찍는 자리를 하나 빠뜨린다 | Story 1의 목록과 T1.2가 하위 명령의 모든 문구를 본다 |
| 바꾼 이름이 저장되거나 찾는 데 쓰인다 | T1.2가 저장소에 넘기는 값을 확인한다 |
| 가리기가 어느 DB인지까지 지운다 | 호스트 표시가 남는지 T2.1이 확인한다 |

## Overall Acceptance Criteria

- [ ] G1: 두 명령이 찍는 이름의 숨은 문자가 모두 보인다
- [ ] G2: 다른 이름은 다르게 찍히고 줄이 늘지 않는다
- [ ] G3: 접속 문자열이 드러나던 두 줄을 가린다
- [ ] G4: 평범한 출력은 글자까지 그대로다
- [ ] G5: 퍼센트 인코딩 안내가 기준 문서에 있다
