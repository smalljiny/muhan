# Implementation Plan: mailbox-read-limits

## Overview

다섯 저장소의 읽기에 이미 있는 30초 제한을 건다. Story 하나다. 기준 문서(스펙 §3.4)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/mailbox-read-limits/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #411 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/mailbox-read-limits/`에 둔다.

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
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml packages/shared packages/client
```

### P-T 바꿀 파일

모두 `packages/server/src` 아래다.

- 제품 코드: `repo`의 `mailRepository.ts`, `memoRepository.ts`, `boardRepository.ts`, `voteRepository.ts`, `houseRepository.ts`. `repo/readLimit.ts`는 주석만 고칠 수 있다
- 테스트: 새 파일 `repo/mailboxRepositories.timeout.test.ts`와, 끊긴 뒤의 명령을 보는 `ws/handlers`의 우편 테스트 하나(새 파일이거나 있는 파일에 더하기). `repo/blockedReplies.testutil.ts`는 있는 그대로 쓴다

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 다섯 저장소의 읽기를 30초에 끊는다

- **Type**: tdd
- **Goal**: 읽기는 제한 안에 끝나고(G1), 쓰기는 그대로이며(G2), 호출자는 끊긴 읽기를 다른 저장소 오류처럼 처리한다(G3).
- **Tasks**:
  - [ ] T1.1 — Write failing timeout tests for the reads of the five repositories
    - `familyRepository.timeout.test.ts`의 방식을 따르고 mongod를 한 번만 띄운다.
  - [ ] T1.2 — Write regression tests for writes and for a mail command after a cut read
  - [ ] T1.3 — Apply the read limit to every read listed in the spec
    - 스펙 §3.1의 표를 따른다. 생성자의 마지막 선택 인자로 값을 받는다.
  - [ ] T1.4 — Set the batch size on the three unbounded list reads
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다. 구현 전에도 통과하는 사례는 회귀 확인용이라고 구분해 적는다
  - [ ] 스펙 §3.1 표의 읽기 메서드마다 제한 뒤 시간 초과로 끝난다는 단언이 있고, 끝난 뒤 빌린 연결이 0이라는 단언이 있다
  - [ ] `VoteRepository`의 내부 읽기 둘도 끊긴다는 단언이 있다. 그 읽기를 쓰는 공개 메서드로 본다
  - [ ] `listBallots`, `listResidents`, `listInvites`가 101건이 넘는 결과를 `getMore`가 막힌 채로 다 읽는다는 단언이 있다. `listInvites`는 127건으로 본다
  - [ ] `allocateNumber`, `insertPost`, `readAndCount`, `toggleDeleted`와 우편, 메모, 투표, 집의 쓰기가 제한보다 오래 걸려도 반영된다는 단언이 있다. 안에서 먼저 읽는 `replaceAgenda`와 `removeAgenda`를 뺀 쓰기는 신호를 만들지 않는다는 단언도 있다
  - [ ] 다섯 저장소 모두 제한 값을 넘기지 않으면 30초라는 단언이 있다
  - [ ] 우편 명령의 읽기가 끊기면 지금의 DB 오류 답이 가고 같은 캐릭터의 다음 명령이 돈다는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(server): 우편·메모·게시판·투표·집의 읽기를 30초에 끊는다`
  ```
  Refs #411
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 읽으면서 바꾸는 호출에 제한이 걸려 두 번 반영된다 | 안에서 먼저 읽는 둘을 빼고, 스펙 §3.1의 "걸지 않는 것"마다 신호를 만들지 않는다고 단언한다 |
| 시간을 재는 테스트가 느린 CI에서 흔들린다 | 정확한 시각이 아니라 막은 시간과의 앞뒤만 본다. 있는 테스트의 여유 값을 쓴다 |

## Overall Acceptance Criteria

- [ ] G1: 다섯 저장소의 읽기가 30초 안에 끝나고 연결을 돌려준다
- [ ] G2: 쓰기에는 제한이 없다
- [ ] G3: 끊긴 읽기는 다른 저장소 오류처럼 처리된다
- [ ] G4: 기준 문서가 코드와 같다(문서 단계에서 확인한다)
