# Implementation Plan: family-membership-hardening

## Overview

패거리를 떠난 사람이 옛 소속으로 남는 틈을 닫고, 명령 대기열과 가입 허가의 경쟁을 고친다. Story는 여섯이다. 소속 추적기와 정리(1) → 접속 직후의 패거리말(2) → 주기 점검과 번호 재사용(3) → 두 단계 레인(4) → 허가와 탈퇴(5) → 기준 문서(6). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/family-membership-hardening/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #411 (공지 정책과 능력치 이벤트의 체력·도력 항목이 남으므로 닫지 않는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `ee7e911b`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/family-membership-hardening/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만이다. `ws/plugin.ts`와 `ws/liveWorldWiring.ts`는 늘리지 않는다. `index.ts`는 10줄까지만 늘린다. 패거리 핸들러 파일은 각각 400줄 미만으로 둔다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- packages/client packages/shared/src/schema data "$S/bank" "$S/repo" "$S/economy" ':(exclude)packages/shared/src/protocol/familyText*' packages/shared/src/protocol
```

### P-T 기존 테스트

기대 결과를 약하게 만들지 않는다. 아래 네 경우만 준비 코드나 문구를 고치고, 고친 테스트 이름과 이유를 로컬 기록과 PR 본문에 적는다.

| 경우 | 고칠 수 있는 것 |
|---|---|
| 다른 서버 흐름의 소속 쓰기를 가짜 저장소의 `Map`을 직접 고쳐 흉내 낸 테스트 | 같은 쓰기를 `store`의 메서드로 부르도록 준비 코드만 바꾼다. 운영 CLI를 흉내 낸 것은 그대로 둔다 |
| 레인 `'0'`이나 조회의 패거리 레인을 전제로 한 준비 코드(`familyInfo.test.ts:300-335`, `familyLane.integration.test.ts:62`) | 새 레인에 맞춰 같은 상황을 만든다. 거부 문구와 결과는 그대로다 |
| 묶음의 필드 목록(`familyDeps.test.ts:28-47`)과 가짜 저장소의 `directory` 제외 목록 | 새 필드를 더한다 |
| 스펙 §3.5가 바꾼 CLI 문구와 5분 대기(`familyCli.create.test.ts:113-150`, `familyCli.test.ts:140-150`) | 새 문구로 바꾸고, 재사용 성공 사례의 해체 시각을 5분보다 앞으로 둔다 |

### P-X 계획 밖 변경

표에 없는 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다. 컴파일만 깨진 픽스처의 한 줄 추가는 하고 기록한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 낡은 읽기로 거울을 바꾸지 않는다

- **Type**: tdd
- **Goal**: 소속 정리가 읽은 소속이 최신인지 확인한 뒤에만 거울을 바꾼다(G3, 스펙 §3.1·§3.2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the membership tracker
    - 새 `$S/family/familyTracker.test.ts`: 캐릭터별 판이 따로 오른다. 미확인 표시는 그 배치의 토큰으로만 지워지고, 다시 배치하면 옛 토큰으로 지워지지 않는다.
    - 새 `$S/family/familyStore.revision.test.ts`: 소속 쓰기 여섯이 성공·false·reject 어느 쪽이든 호출자의 `await`가 이어지기 전에 그 캐릭터의 판을 올린다. 읽기와 공지 쓰기는 올리지 않는다.
  - [x] T1.2 — Add the tracker and carry it in the store bundle
    - 새 `$S/family/familyTracker.ts`. `createFamilyStore`가 만들어 `tracker` 필드로 싣고 여섯 쓰기를 감싼다. 가짜 저장소도 실제 조립의 `tracker`를 그대로 내보낸다.
  - [x] T1.3 — Write failing tests for reconcileActor
    - 새 `$S/ws/handlers/familyActor.reconcile.test.ts`: 거울이 꺼진 사람의 행을 읽는 동안 추방되면 한 번도 켜지지 않는다(등록 호출을 모두 기록해 확인). 행이 지워졌다 되살아나는 사이 읽어도 거울이 켜진 채 남는다. 바뀐 것이 없으면 한 번만 읽는다. 해체된 행은 지우고 거울을 끈다. 판이 계속 바뀌면 5회 뒤 오류이고 거울은 그대로다.
  - [x] T1.4 — Compare revisions before applying the mirror
    - 적용 뒤의 확인 읽기를 없앤다. 함수 주석을 새 규칙으로 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/family/familyTracker.test.ts src/family/familyStore.revision.test.ts src/ws/handlers/familyActor.reconcile.test.ts` exit 0
  - [x] P-F·P-L 통과, P-T 밖의 기존 단언 변경 없음
- **Done**: 18ffcd8c3947551c7b64d630ca27db4b58e8444f
- **Commit**: `fix(server): 낡은 소속을 읽고 패거리 표시를 켜지 않는다`
  ```
  접속 정리와 추방이 겹치면 추방된 사람의 표시가 잠깐 켜졌고, 확인 읽기가
  실패하면 그대로 남았다. 소속을 쓸 때마다 올리는 번호로 읽은 값이 최신인지
  확인한 뒤에만 바꾼다. 다시 읽기는 5회에서 멈춘다.

  Refs #411
  ```

### [x] Story 2: 소속을 확인하기 전에는 패거리말을 막는다

- **Type**: tdd
- **Goal**: 새 접속의 정리가 성공하기 전에는 패거리말을 하지도 듣지도 못한다(G2, 스펙 §3.3).
- **Tasks**:
  - [x] T2.1 — Write failing tests for unconfirmed talk
    - 새 `$S/ws/familyUnconfirmed.test.ts`: 새 배치 직후 화자는 `FAMILY_TEXT.busy`로 거부되고 청자는 건너뛴다. 정리가 끝나면 둘 다 된다. 정리가 실패하면 계속 막히고, 본인의 다음 패거리 명령이 성공하면 풀린다. 재연결은 막지 않는다. 옛 배치의 늦은 정리는 새 배치를 풀지 않는다. 거울이 꺼진 사람은 지금처럼 W1로 거부된다.
  - [x] T2.2 — Mark at placement and confirm on success
    - `familyEntryWiring.ts`가 `isNew`일 때 배치와 같은 동기 구간에서 표시한다. `reconcileActor`가 시작할 때 토큰을 읽고 적용과 같은 동기 구간에서 지운다. `familyTalk.ts`는 동기로 두고 저장소를 읽지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/familyUnconfirmed.test.ts src/ws/handlers/familyTalk.test.ts` exit 0
  - [x] `git diff --exit-code "$MB" -- "$S/ws/handlers/familyTalk.test.ts"` exit 0
  - [x] P-F·P-L 통과
- **Done**: 28c8b7a8a8b12601262974c851c558eb866b8716
- **Commit**: `fix(server): 접속 직후 소속을 확인하기 전에는 패거리말을 막는다`
  ```
  접속하지 않은 동안 추방된 사람이 재접속 직후 옛 패거리의 말을 주고받을 수
  있었다. 확인에 실패하면 막은 채 두고 다음 확인이 푼다.

  Refs #411
  ```

### [x] Story 3: 해체한 패거리의 접속자를 주기로 정리한다

- **Type**: tdd
- **Goal**: 해체된 패거리원의 거울이 60초 주기의 점검에서 꺼지고, 해체한 번호는 5분 뒤에만 다시 쓴다(G1, 스펙 §3.4·§3.5).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the sweep
    - 새 `$S/ws/familySweep.test.ts`(가짜 clock): 행이 사라진 접속자의 거울만 끄고 마킹한다. 정상 패거리원은 `findMembershipsIn` 말고는 읽지 않는다. 신청자 행만 있는데 거울이 켜진 사람도 정리한다. 미확인인 사람은 거울이 꺼져 있어도 정리한다. 접속하지 않은 사람의 미확인 표시는 지운다. 한 번호의 읽기 실패와 한 사람의 정리 실패가 나머지를 막지 않는다. 앞 점검이 끝나지 않으면 건너뛴다. 정지 뒤에는 돌지 않는다. 아무에게도 송신하지 않는다.
  - [x] T3.2 — Implement the sweep and start it next to the directory refresh
    - 새 `$S/ws/familySweep.ts`. 간격은 60초이고 `familyDirectory`처럼 `unref`한 타이머를 쓴다. `index.ts`가 `directory.start`·`stop` 옆에서 시작하고 멈춘다.
  - [x] T3.3 — Write failing tests for number reuse
    - 새 `$S/ops/familyCli.reuse.test.ts`(기존 CLI 테스트의 하네스 재사용): 해체 4분 59.5초 뒤에는 `1초 뒤에`로 거부, 정확히 5분 뒤에는 성공. 미리 보기도 거부한다. 다시 해체하면 새로 기다린다. 거부하면 DB가 그대로다. 해체한 적 없는 번호는 기다리지 않는다.
  - [x] T3.4 — Reject early reuse in createFamily and fix the notices
    - 순서는 쓰는 중인 번호 → 5분 대기 → 이름 겹침이다. 남은 초는 올림해 1 이상이다.
  - [x] T3.5 — Prove the whole path with real Mongo
    - 새 `$S/ws/familySweep.integration.test.ts`: 접속자 둘이 있는 패거리를 `runFamilyCli`로 해체 → 점검 한 번 → 두 사람의 거울이 꺼짐 → 5분 뒤 같은 번호로 창설 → 새 두목의 패거리말이 옛 패거리원에게 가지 않고, 옛 패거리원의 패거리말은 W1로 거부된다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/familySweep.test.ts src/ws/familySweep.integration.test.ts src/ops/familyCli.reuse.test.ts` exit 0
  - [x] `grep -n 'familySweep' "$S/index.ts"`에 시작과 정지가 모두 있다
  - [x] P-F·P-L 통과
- **Done**: 3c86d5122ba149359f228eb0cbaa47936c39bee7
- **Commit**: `fix(server): 해체한 패거리의 접속자를 60초마다 정리한다`
  ```
  해체한 번호를 다시 쓰면 접속 중이던 옛 패거리원이 새 패거리의 말을 듣고 할 수
  있었다. 서버가 주기로 소속을 다시 보고, 운영 명령은 해체하고 5분이 지나야 그
  번호를 다시 쓴다.

  Refs #411
  ```

### [x] Story 4: 한 사람이 패거리 명령을 막지 못한다

- **Type**: tdd
- **Goal**: 한 사람은 패거리 레인에서 한 자리만 차지하고, 조회와 무소속은 그 레인을 쓰지 않는다(G4, 스펙 §3.6).
- **Tasks**:
  - [x] T4.1 — Write failing tests for the two lanes
    - 새 `$S/ws/handlers/familyCommand.lanes.test.ts`: 한 패거리원이 조회나 거부될 허가를 5건 이어 보내도 두목의 추방이 처리된다. 한 사람의 명령은 섞여 있어도 보낸 순서로 끝난다. 한 사람의 6번째 명령은 동기로 `busy`다. 여섯 사람이 동시에 쓰기 명령을 내면 여섯째만 비동기로 `busy`를 한 번 받는다. 무소속 여섯 명의 신청이 모두 처리된다. 패거리 레인의 일이 던져도 두 레인이 다음 일을 돌린다.
  - [x] T4.2 — Add the person lane and route by command
    - `FamilyHandlerDeps`에 `personLane`을 더하고 `lane`은 패거리 레인으로 둔다. 어느 명령이 패거리 레인을 쓰는지는 `familyCommand.ts`의 한 곳에서 정하고, 명령 종류가 늘면 컴파일이 막히게 한다. `bank/bankLane.ts`는 고치지 않는다. 레인 `'0'`을 없앤다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/familyCommand.lanes.test.ts src/ws/familyLane.integration.test.ts src/ws/handlers/familyInfo.test.ts` exit 0
  - [x] P-F·P-L 통과, P-T 밖의 기존 단언 변경 없음
- **Done**: f7743b2f675742e3ab85bb6b948b43dc811d83cf
- **Commit**: `fix(server): 한 사람이 패거리 명령 대기열을 채우지 못하게 한다`
  ```
  조회나 거부될 명령을 연달아 보내면 두목의 허가와 추방이 거부됐다. 사람마다
  차례를 먼저 세우고, 소속이나 공지를 바꾸는 명령만 패거리 대기열에 하나씩
  넣는다.

  Refs #411
  ```

### [x] Story 5: 허가와 탈퇴가 어긋난 상태를 남기지 않는다

- **Type**: tdd
- **Goal**: 해체된 패거리의 허가와 소지금 상한을 넘는 허가를 거부하고, 알림을 만들지 못하면 상태를 바꾸지 않는다(G5·G6, 스펙 §3.7).
- **Tasks**:
  - [x] T5.1 — Write failing tests for the rules
    - 새 `$S/family/familyRules.goldCap.test.ts`: 받는 쪽이 `Number.MAX_SAFE_INTEGER`에 딱 맞으면 허가, 1을 넘으면 새 거부. 두목의 부족이 먼저다. 보조금 0이면 상한에서도 허가다.
  - [x] T5.2 — Write failing tests for the approve race and event order
    - 새 `$S/ws/handlers/familyJoin.race.test.ts`: 행을 올린 뒤 해체되면 `approveNotApplicant`이고 두 사람의 금화·거울·마킹이 그대로이며 행이 남지 않는다. 문서를 다시 읽다 실패하면 신청 행이 신청 시각까지 돌아오고 `internal`이다. 그 사이 받는 쪽 소지금이 늘어 상한을 넘으면 되돌리고 거부한다. 이벤트 생성이 던지면 금화·거울이 그대로이고 행이 돌아온다. 탈퇴도 이벤트 생성이 던지면 금화가 그대로이고 가입 시각까지 돌아온다.
  - [x] T5.3 — Add the refusal text and implement both flows
    - `FAMILY_TEXT`에 `approveTargetGoldFull` 하나를 더한다. 원본에 없는 문구임을 주석과 `familyText.test.ts`의 원문 대조 예외에 적는다. `settleSubsidy`가 두 거부를 구별해 돌려준다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/family/familyRules.goldCap.test.ts src/ws/handlers/familyJoin.race.test.ts` exit 0
  - [x] `git diff --exit-code "$MB" -- "$S/ws/handlers/familyJoin.approve.test.ts" "$S/ws/handlers/familyLeave.test.ts"` exit 0(P-T로 고친 준비 코드가 있으면 그 내용을 기록하고 이 항목을 대신한다)
  - [x] P-F·P-L 통과
- **Done**: 65b2de08196bf75f427c996e30aaaca0fc2f0027
- **Commit**: `fix(server): 해체된 패거리의 가입 허가와 소지금 초과를 막는다`
  ```
  허가하는 순간 운영자가 해체하면 보조금이 옮겨졌다. 행을 올린 뒤 패거리를 다시
  보고, 받는 사람의 소지금이 저장할 수 있는 범위를 넘으면 거부한다. 알릴 내용을
  먼저 만들어 중간에 실패해도 금화와 소속이 어긋나지 않는다.

  Refs #411
  ```

### [ ] Story 6: 기준 문서

- **Type**: config
- **Goal**: `docs/specs/family-guild.md`가 새 동작을 설명한다.
- **Tasks**:
  - [ ] T6.1 — Update the reference document
    - 소속 정리(판 비교, 미확인, 60초 점검), 서버 흐름(두 레인, 허가 순서), 운영 명령(5분 대기와 문구), 원본과의 차이(새 거부 문구), Decisions, 테스트 절.
  - [ ] T6.2 — Rewrite the known limits
    - 고친 한계(:299·:300·:302·:303·받는 쪽 상한)를 지운다. 남는 한계 셋을 적는다: 점검이 5분 넘게 실패하는 동안의 번호 재사용, 접속 직후 이동·PvP·누구 목록이 거울을 보는 짧은 시간, 추방의 DB 응답을 기다리는 사이.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -nE "레인 .'0'|키가 .'0'|다음 접속이나 소속을 정리하는 패거리 명령까지" docs/specs/family-guild.md` 출력 0줄, exit 1
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 패거리 소속 점검과 처리 순서를 문서에 더한다`
  ```
  해체한 번호는 5분 뒤에 다시 쓸 수 있고, 접속 중인 옛 패거리원은 60초 주기의
  점검에서 정리된다.

  Refs #411
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 정상 패거리원의 거울이 꺼진다 | 점검은 직접 끄지 않고 `reconcileActor`로 다시 읽어 확인한다. T3.1이 정상 패거리원을 확인한다 |
| 확인 실패로 패거리말이 계속 막힌다 | 60초 점검과 본인의 패거리 명령이 다시 시도한다(T2.1·T3.1) |
| 두 레인이 서로 기다려 멈춘다 | 패거리 레인의 일은 사람 레인에 넣지 않는다. T4.1이 던지는 경우까지 확인한다 |
| 허가 되돌리기가 해체와 겹쳐 행을 남긴다 | 해체면 행을 지우고, 남은 행은 소속 정리가 지운다(T5.2) |

## Overall Acceptance Criteria

- [ ] G1: 실 Mongo에서 해체 → 점검 → 5분 뒤 재창설 뒤에도 옛 패거리원이 새 패거리말을 듣거나 하지 못한다
- [ ] G2: 정리가 끝나기 전과 실패한 뒤에는 패거리말이 막힌다
- [ ] G3: 추방과 정리가 겹쳐도 거울이 켜지지 않고 다시 읽기가 5회에서 멈춘다
- [ ] G4: 한 사람의 연속 명령이 두목의 명령을 거부시키지 않는다
- [ ] G5·G6: 해체·상한·이벤트 생성 실패에서 금화·거울·소속 행이 어긋나지 않는다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
