# Implementation Plan: family-sweep-recovery

## Overview

멈춘 소속 점검을 포기하고 새로 시작하게 하고, 명부를 한 번에 읽고, 부팅 시작을 고정한다. Story는 넷이다. 점검 포기(1) → 명부 일괄 읽기(2) → 부팅 조립(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/family-sweep-recovery/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #411 (일부). 이슈를 닫지 않는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/family-sweep-recovery/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
C=packages/client/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- packages/client packages/shared data "$S/ops" "$S/world" "$S/bank" "$S/combat" "$S/save" "$S/db" "$S/vote" "$S/repo/familyRepository.ts" "$S/family/familyDirectory.ts" "$S/family/familyTracker.ts" "$S/ws/handlers/familyInfo.ts" "$S/ws/handlers/familyLeave.ts" "$S/ws/handlers/familyJoin.ts"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 예외는 Story 2의 픽스처뿐이다. `FamilyStoreCharacters`의 가짜 구현(`$S/family/fakeFamilyStore.testutil.ts`, `$S/family/familyStore.revision.test.ts`)에서 `findById`를 새 메서드로 바꾼다.

### P-X 계획 밖 변경

허용하지 않은 기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 끝나지 않는 점검을 포기하고 새로 시작한다

- **Type**: tdd
- **Goal**: 점검이 끝나지 않으면 셋째 차례가 포기를 알리고 새 점검을 시작하며, 포기한 점검은 아무것도 바꾸지 않는다(G1, G2, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for giving up a stuck sweep
    - 새 파일 `$S/ws/familySweep.stuck.test.ts`. 소속 행 읽기가 영영 끝나지 않는 점검에서 첫째와 둘째 차례는 알리고 건너뛰고, 셋째 차례는 포기를 알리고 새 점검이 거울을 정리한다. 새 점검도 멈추면 다시 셋째 차례에 포기한다.
    - 포기한 점검의 응답이 뒤늦게 오면 거울, 미확인 표시, 소속 행이 그대로다. 번호 읽기에서 멈춘 경우와 한 사람의 정리에서 멈춘 경우를 따로 본다. 뒤의 경우는 해체된 패거리의 행을 읽다가 멈춘 것이고, 그 행을 지우지 않는다.
    - 포기한 점검이 새 점검이 도는 동안 끝나도, 다음 차례가 새 점검과 겹쳐 돌지 않는다.
    - 포기한 뒤 `stop`하면 새 점검도 더는 바꾸지 않는다.
  - [x] T1.2 — Give up the stuck sweep in the scheduler
    - `$S/ws/familySweep.ts`를 스펙 §3.1대로 고친다. `$S/ws/handlers/familyActor.ts`의 `reconcileActor`는 소속 행을 지우기 전에 `isCurrent`를 확인한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/familySweep src/ws/handlers/familyActor` exit 0
  - [x] `git diff --exit-code "$MB" -- "$S/ws/familySweep.test.ts" "$S/ws/handlers/familyActor.reconcile.test.ts"` exit 0
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례는 구분해 적었다
  - [x] P-F·P-L 통과
- **Done**: 01f02255ff2b3a5b249137b964d974d4109a30d5
- **Commit**: `fix(server): 멈춘 패거리 소속 점검을 포기하고 새로 시작한다`
  ```
  DB 응답 하나가 오지 않으면 그 뒤의 점검을 모두 건너뛰어, 해체한 패거리의
  소속 표시가 서버를 다시 켤 때까지 남을 수 있었다.

  Refs #411
  ```

### [x] Story 2: 명부를 한 번에 읽는다

- **Type**: tdd
- **Goal**: 명부 조회와 추방의 이름 찾기가 인원과 무관하게 DB를 두 번만 읽고 결과와 순서는 같다(G3, 스펙 §3.2).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the batched roster read
    - 새 파일 `$S/repo/characterRepository.roster.test.ts`(실 Mongo): 목록에 든 사람만 `_id`, `name`, `class`로 싣고, 삭제된 사람과 없는 id는 빠진다. 빈 목록은 DB를 부르지 않고 빈 배열이다. 명부에 필요 없는 필드가 손상된 문서는 읽히고, 이름이나 직업이 손상된 문서는 거부된다. 구버전 문서도 읽힌다.
    - 새 파일 `$S/family/familyStore.roster.test.ts`: 패거리원이 셋 이상이어도 `listRoster`와 `findMembersByName`이 각각 캐릭터 읽기를 한 번만 부르고, 저장소가 순서를 섞어 돌려줘도 가입 순서로 나온다.
  - [x] T2.2 — Add the batched read and use it in the family store
    - `$S/repo/characterRepository.ts`에 메서드를 더하고 `$S/family/familyStore.ts`의 `readMembers`와 `FamilyStoreCharacters`를 고친다. 가짜 구현 둘을 맞춘다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/family src/repo/characterRepository src/ws/handlers/family` exit 0
  - [x] `git diff --exit-code "$MB" -- "$S/family/familyStore.test.ts"` exit 0
  - [x] `grep -n 'findById' packages/server/src/family/familyStore.ts` 출력 0줄(exit 1)
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례는 구분해 적었다
  - [x] P-F·P-L 통과
- **Done**: cf199521e2bbc2867069c36abead75c7ded9d9ed
- **Commit**: `perf(server): 패거리 명부를 한 번에 읽는다`
  ```
  패거리원마다 캐릭터 문서 전체를 따로 읽었다. 명부에 쓰는 세 필드만 한 번에
  읽어, 다른 필드가 손상된 한 사람 때문에 명부와 추방이 실패하지도 않는다.

  Refs #411
  ```

### [x] Story 3: 부팅에서 점검의 시작을 빠뜨리지 못하게 한다

- **Type**: tdd
- **Goal**: 표 캐시와 점검을 함께 시작하는 함수가 멈추는 함수를 돌려주고 종료 절차가 그것을 쓴다(G4, 스펙 §3.3).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the startup helper
    - 새 파일 `$S/ws/familyUpkeep.test.ts`: 부르면 표를 바로 한 번 읽고 표와 점검의 주기 타이머가 하나씩 걸린다. 60초 차례에 어긋난 접속자가 정리된다. 표 읽기 실패와 점검 실패는 지금 문구로 기록된다. 돌려받은 함수를 부르면 두 타이머가 모두 걷히고, 여러 번 불러도 안전하다.
  - [x] T3.2 — Add the helper and use it at boot
    - 새 파일 `$S/ws/familyUpkeep.ts`에 함수를 두고 `$S/index.ts`의 시작과 종료 절차가 그것만 쓴다. 시작 순서와 기록 문구는 그대로다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/familyUpkeep src/ws/familySweep` exit 0
  - [x] `grep -nE 'directory\.(start|stop)|familySweep|createFamilySweep' packages/server/src/index.ts` 출력 0줄(exit 1)
  - [x] `index.ts`에서 시작 호출을 지우면 `pnpm --filter server exec tsc --noEmit`이 실패하는 것을 확인하고 되돌린 기록이 로컬 폴더에 있다
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: 459132ede48c1c393d9860241bdac145aab78234
- **Commit**: `refactor(server): 패거리 표와 소속 점검을 함께 시작하고 멈춘다`
  ```
  부팅에서 점검 시작을 빠뜨려도 알려 주는 검사가 없었다. 종료 절차가 시작이
  돌려준 함수로만 멈추므로 시작을 지우면 컴파일되지 않는다.

  Refs #411
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 새 동작을 적는다(스펙 §3.4).
- **Tasks**:
  - [ ] T4.1 — Update the reference document
    - `docs/specs/family-guild.md`: 셋째 차례의 포기와 포기한 점검이 바꾸지 않는 것, 이미 보낸 쓰기의 한계, 알려진 한계의 5분 문장, 명부의 일괄 읽기와 손상 문서의 처리(C10), 부팅 조립, 새 파일과 테스트의 목록, Mongo 전체 제한을 두지 않은 까닭.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 `docs/specs/family-guild.md`가 있다(커밋 직전 기준, exit 0)
  - [ ] 그 diff에 T4.1의 일곱 내용이 모두 있다
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
- **Commit**: `docs(specs): 패거리 점검의 포기와 명부 일괄 읽기를 적는다`
  ```
  Refs #411
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 포기한 점검이 늦게 끝나 새 점검의 상태를 지운다 | T1.1의 겹침 사례가 고정한다 |
| 일괄 읽기가 가입 순서를 잃는다 | T2.1이 섞인 순서를 돌려주는 저장소로 본다 |
| 부팅 순서가 바뀐다 | 두 시작의 순서와 자리를 그대로 두고 T3.1이 순서를 본다 |

## Overall Acceptance Criteria

- [ ] G1: 끝나지 않는 점검이 180초 뒤 새 점검으로 바뀐다
- [ ] G2: 포기한 점검은 아무것도 바꾸지 않는다
- [ ] G3: 명부와 추방의 이름 찾기가 DB를 두 번만 읽는다
- [ ] G4: 부팅에서 시작을 빠뜨리면 검사가 실패한다
