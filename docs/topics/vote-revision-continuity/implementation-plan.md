# Implementation Plan: vote-revision-continuity

## Overview

안건을 지웠다 새로 올려도 개정 번호가 이어지게 하고, 투표 자격을 확정 직전에 다시 보고, `ops:vote`가 필요한 때만 DB를 건드리게 한다. Story는 넷이다. 개정 번호(1) → 레인 안 재확인과 0초 정산(2) → 운영 명령(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/vote-revision-continuity/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #404 (이 토픽은 닫지 않는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `04ba701c`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/vote-revision-continuity/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

이 토픽이 만들거나 고치는 코드·테스트 파일은 모두 400줄 미만이다. 넘으면 새 테스트 파일로 나눈다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- packages/client packages/shared data "$S/index.ts" "$S/vote/voteRules.ts" "$S/vote/agendaText.ts" "$S/ws/handlers/vote.ts" "$S/ops/opsEnv.ts" "$S/ops/familyCli.ts" "$S/ops/familyMain.ts" "$S/ops/nameCheckCli.ts" "$S/ops/nameCheckMain.ts"
```

### P-T 기존 테스트

아래만 고친다. 그 밖의 기존 단언은 고치거나 지우지 않는다.

- `$S/repo/voteRepository.test.ts`: 안건을 지운 뒤 새로 등록하면 revision 1이라는 단언은 이어진 번호로 바꾼다. 지운 뒤 `voteAgendas`의 문서가 0건이라는 단언은 `current` 문서가 0건이라는 단언으로 바꾼다.
- `$S/ops/voteAgendaCli.test.ts`: 사례 사이의 초기화를 `removeAgenda` 호출에서 두 컬렉션 비우기로 바꾼다. 실행 도우미 `run`이 주입하는 묶음을 새 모양에 맞춘다. 사례의 종료 코드·출력 단언은 그대로다.

### P-X 계획 밖 변경

P-T에 없는 기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다. 운영 DB에 접속하지 않는다. `ops:vote`를 실제 DB에 돌리지 않는다.

## Story List

### [x] Story 1: 안건을 지워도 개정 번호가 이어진다

- **Type**: tdd
- **Goal**: 지운 뒤 새로 등록한 안건의 번호가 지우기 전보다 크다(G1, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the kept revision
    - `$S/repo/voteRepository.test.ts`: 3번 안건을 지우고 등록하면 4번이다. 등록하지 않고 두 번 지워도 번호가 내려가지 않는다. 안건이 없을 때 지우면 `lastRevision` 문서가 생기지 않는다. 처음 등록은 1번이다. 스키마에 맞지 않는 안건도 지워지고, `revision`이 1 이상의 정수면 그 번호를 잇고 아니면 기존 번호를 둔다. 번호를 쓴 뒤 안건 삭제가 실패해도 다시 지우고 등록하면 번호가 더 크다. `lastRevision` 문서가 형식에 맞지 않으면 등록이 던지고 안건을 쓰지 않는다. `readAgenda`는 `lastRevision` 문서만 있으면 null이다.
    - `$S/vote/voteService.revision.test.ts`(새 파일, 실제 저장소와 `mongoTestDb.testutil.ts`): 1번 안건의 문항을 받은 뒤 안건을 지우고 같은 문항 수로 새로 등록하면, 옛 번호의 확정이 "투표 안건이 바뀌었습니다. 다시 투표하세요."로 거부되고 투표가 0건이다.
  - [x] T1.2 — Keep the last removed revision
    - `$S/repo/voteRepository.ts`: `_id: 'lastRevision'` 문서와 strict 스키마를 더한다. `removeAgenda`는 안건의 `revision`만 읽어 `$max`로 번호를 올린 뒤 지운다. `replaceAgenda`는 두 번호 가운데 큰 값에 1을 더한다. `replaceAgenda`의 "한계" 주석을 새 동작으로 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/repo/voteRepository.test.ts src/vote src/ws/voteLiveWorld.integration.test.ts` exit 0
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: ff7a0ca0697d320323f7b854fc4be8367031e57d
- **Commit**: `fix(server): 투표 안건을 지워도 개정 번호가 이어진다`
  ```
  안건을 지우고 새로 올리면 번호가 1부터 다시 시작해, 지우기 전 문항을 열어 둔
  사람의 확정이 새 안건의 투표로 저장될 수 있었다. 지운 안건의 가장 큰 번호를
  남겨 다음 안건이 그보다 큰 번호를 받는다.

  Refs #404
  ```

### [x] Story 2: 투표 자격을 다시 보고, 0초는 정산하지 않는다

- **Type**: tdd
- **Goal**: 확정 직전에 나이·투표소를 다시 보고(G2), 더할 시간이 없으면 문서를 바꾸지 않는다(G5).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the checks inside the lane
    - `$S/ws/handlers/vote.lane.test.ts`: 레인이 막힌 사이 투표소를 떠나면 두 명령이 원문 거부를 보내고 쓰기는 0회다. 안건을 읽는 동안 떠나도 같다. 나이가 모자라게 바뀐 경우도 같다. 안건을 읽는 동안 라이브가 없어지면 보내지 않고 쓰지 않는다. 투표소를 떠났고 안건도 없으면 투표소 거부가 먼저다.
    - `$S/ws/playTimeWiring.test.ts`: 기준점이 있고 1초가 되기 전에 정산하면 받은 문서와 같은 객체를 돌려주고 `playedSeconds` 키를 만들지 않는다. 시각이 거꾸로 간 경우도 키를 만들지 않는다. 그 뒤 다시 정산해도 더하지 않는다.
  - [x] T2.2 — Check again after the agenda is read, skip empty settlements
    - `$S/vote/voteService.ts`: 스펙 §3.2의 순서대로 안건을 읽은 뒤 라이브와 `voteGateMessage`를 다시 본다. 판정과 `writeBallot` 호출 사이에 `await`를 두지 않는다. 나이·투표소를 레인 앞에서만 본다고 적은 주석을 고친다.
    - `$S/ws/playTimeWiring.ts`: `settle`이 0초면 받은 문서를 돌려준다. 기준점은 지운다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/vote src/ws/playTimeWiring src/vote src/ws/voteLiveWorld.integration.test.ts` exit 0
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: 9d9760b07b77722b0c6b02caec53ca78dad91211
- **Commit**: `fix(server): 투표를 저장하기 직전에 나이와 투표소를 다시 본다`
  ```
  명령을 겹쳐 보내면 투표소를 떠난 뒤에도 확정이 저장될 수 있었다. 안건을 읽은
  뒤 자격을 다시 본다. 더할 접속 시간이 0초인 정산은 문서에 키를 만들지 않는다.

  Refs #404
  ```

### [x] Story 3: 운영 명령이 필요한 때만 DB에 연결한다

- **Type**: tdd
- **Goal**: 사용법·파일 오류는 연결 없이 끝나고 인덱스는 `set --yes`만 만들며(G3), 오류 줄이 접속 문자열을 모두 가린다(G4).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the order and the masking
    - `$S/ops/voteAgendaCli.order.test.ts`(새 파일, 가짜 env 판정·연결·저장소): 사용법 오류는 env 판정과 연결이 모두 0회이고 1이다. env가 틀리면 필드 이름만 찍고 2이며 파일도 읽지 않는다. 파일 읽기·해석 오류는 연결 0회이고 1이다. `init`은 `set --yes`에서만 1회이고 등록보다 먼저다. `set` 미리 보기·`show`·`close`·`open`·`tally`·`remove`·`remove --yes`에서는 0회다. 연결한 모든 경우에 닫기가 1회다. 명령이 던져도, `init`이 던져도 닫는다. 연결 실패는 접속 문자열을 가린 한 줄과 2다.
    - `$S/ops/opsOutput.test.ts`: 대문자·섞인 스킴, 스킴 뒤 따옴표로 시작하는 접속 문자열, 따옴표로 묶은 접속 문자열을 가린다. 결과에 사용자 이름과 비밀번호가 없다. 스킴만 적힌 안내 문구 두 가지는 그대로다.
  - [x] T3.2 — Parse first, connect late, create the index only for writes
    - `$S/ops/voteAgendaCli.ts`: 인자 해석을 순수 함수로 나눈다. 묶음은 저장소 대신 env 판정과 연결 함수(저장소·대상 표시·닫기를 돌려준다)를 받는다. 순서는 스펙 §3.3이다. 하위 명령의 출력과 종료 코드는 바꾸지 않는다.
    - `$S/ops/voteAgendaMain.ts`: `parseOpsEnv`·`connectMongo`·`VoteRepository`를 주입만 한다. 커버리지 제외 파일이므로 분기를 두지 않는다.
    - `$S/ops/opsOutput.ts`: 스펙 §3.4대로 정규식을 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ops` exit 0
  - [x] `env -u MONGODB_URI -u MONGODB_DB_NAME pnpm --filter server exec tsx src/ops/voteAgendaMain.ts nope`가 사용법을 찍고 exit 1이다(DB에 연결하지 않는다)
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: d1901a88e8343779107d2796c79977378573c06a
- **Commit**: `fix(server): 투표 운영 명령이 필요한 때만 DB에 연결한다`
  ```
  사용법이나 안건 파일이 틀려도 DB에 연결하고, 읽기 명령도 인덱스를 만들었다.
  인자와 파일을 먼저 보고 인덱스는 등록할 때만 만든다. 오류 줄은 스킴의 대소문자나
  따옴표와 관계없이 접속 문자열을 가린다.

  Refs #404
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 새 규칙과 맞는다.
- **Tasks**:
  - [ ] T4.1 — Update the reference documents
    - `docs/specs/vote-ballot.md`: 저장 표와 설명에 `lastRevision`을 더하고, 서버 흐름에 레인 안 재확인을, 운영 명령에 실행 순서와 인덱스를 적는다. 제약의 `remove` 뒤 `set` 항목을 지우고, 이 변경 전에 지운 안건은 한 번 1부터 시작한다는 것을 적는다. D10·D16을 맞춘다.
    - `docs/specs/play-time-age.md`: 0초 정산은 키를 만들지 않는다.
    - `docs/specs/persistence.md:185`: `lastRevision` 문서와 `init()`을 부르는 곳.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 위 세 파일이 있다(커밋 직전 기준)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 투표 개정 번호와 운영 명령의 순서를 문서에 맞춘다`
  ```
  지운 안건의 번호를 남기는 문서, 저장 직전의 자격 확인, 운영 명령이 DB에 연결하는
  때를 적는다.

  Refs #404
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 번호를 쓰고 지우기 전에 멈춘다 | 번호는 내려가지 않고 다시 실행하면 이어서 지운다. T1.1이 본다 |
| 깨진 안건을 지울 수 없게 된다 | `revision` 한 필드만 본다. T1.1이 본다 |
| 레인 안 판정이 거부 순서를 바꾼다 | 나이·투표소 → 안건 순서를 T2.1이 본다. 기존 단언은 그대로다 |
| 가리기를 넓혀 안내 문구가 사라진다 | T3.1이 안내 문구 두 가지를 본다 |

## Overall Acceptance Criteria

- [ ] G1: 지운 뒤 등록한 안건의 번호가 더 크고 옛 문항의 확정을 거부한다
- [ ] G2: 저장 직전에 나이·투표소를 본다
- [ ] G3: 사용법·파일 오류는 연결하지 않고, 인덱스는 `set --yes`만 만든다
- [ ] G4: 접속 문자열이 어떤 모양이어도 오류 줄에 나오지 않는다
- [ ] G5: 0초 정산은 문서를 바꾸지 않는다
- [ ] G6: 그 밖의 규칙·출력·종료 코드가 그대로다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
