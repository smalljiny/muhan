# Implementation Plan: finger-forge-class-followups

## Overview

이름 상한을 한 곳으로 모으고, 편지 시각과 직업전환의 전제를 검사하고, 대장간 테스트와 주석을 바로잡는다. Story는 다섯이다. 이름 상한(1) → 편지 시각(2) → 직업전환(3) → 대장간(4) → 기준 문서(5). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/finger-forge-class-followups/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #394, #375, #380. PR이 병합되면 세 이슈를 모두 닫는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/finger-forge-class-followups/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
C=packages/client/src
H=packages/shared/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- data "$S/bank" "$S/family" "$S/combat" "$S/world" "$S/items/forge.ts" "$S/items/flagTransitions.ts" "$S/ws/handlers/classChange.ts" "$S/ws/handlers/forge.ts" "$H/protocol/aliasCommands.ts" "$H/protocol/chatText.ts" "$C/commandLine/interpretAliasCommand.ts"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 예외는 Story 1이다. 지우는 상수(`FINGER_NAME_MAX`, `WHOIS_TARGET_MAX`)를 `CHARACTER_NAME_MAX`로 바꾸고, 두 정의의 값이 같은지 보던 단언은 같은 정의를 가리키는지 보는 단언으로 바꾼다. 40자 통과와 41자 거부의 경계 단언은 남긴다.

### P-X 계획 밖 변경

허용하지 않은 기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 이름 상한을 한 곳에 둔다

- **Type**: refactor
- **Goal**: 캐릭터 이름 상한의 정의가 하나이고 클라이언트가 그것을 쓴다(G1, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Keep one definition of the character name limit
    - `$H/schema/character.ts`의 정의를 `$H/protocol/payloads.ts`의 상수를 다시 내보내는 것으로 바꾸고, `$H/protocol/index.ts`에 이름을 더한다. 두 곳의 충돌 설명 주석을 새 구조에 맞춘다.
  - [x] T1.2 — Remove the client copies
    - `$C/commandLine/interpretFingerCommand.ts`와 `$C/commandLine/interpretWhoCommand.ts`가 `shared/protocol`의 상수를 쓴다. 관련 테스트를 P-T대로 맞춘다.
  - [x] T1.3 — Correct the original function range comments
    - 다섯 파일의 `394-467`을 `394-468`로 고친다: `$H/protocol/fingerCommands.ts`, `$H/protocol/fingerCommands.test.ts`, `$S/finger/fingerRules.ts`, `$S/finger/fingerRules.test.ts`, `$C/commandLine/interpretFingerCommand.ts`. 원본의 닫는 중괄호 줄은 `iconv -c -f euc-kr -t utf-8 legacy/muhan/src/command11.c | sed -n '394p;468p'`로 확인한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `grep -rnE 'NAME_MAX = 40|TARGET_MAX = 40' packages/*/src --include='*.ts' --exclude='*.test.ts'` 출력이 `packages/shared/src/protocol/payloads.ts` 한 줄이다(exit 0)
  - [x] `grep -rn '394-467' packages/*/src docs/specs --include='*.ts' --include='*.md'` 출력 0줄(exit 1)
  - [x] 40자 통과와 41자 거부를 보는 단언이 저장 스키마, 사용자정보, 사용자검색에 모두 남아 있다
  - [x] P-F·P-L 통과
- **Done**: bf8e2164beb694ef26527c88fec96c070c4d1b50
- **Commit**: `refactor(shared): 캐릭터 이름 상한을 한 곳에 둔다`
  ```
  같은 값이 네 곳에 따로 적혀 있었다. 저장 스키마가 와이어의 상수를 다시
  내보내 두 배럴의 이름이 충돌하지 않는다. 사용자정보의 원본 함수 범위
  주석도 바로잡는다.

  Refs #394
  ```

### [x] Story 2: 손상된 편지 시각을 거부한다

- **Type**: tdd
- **Goal**: 올바르지 않거나 음수인 시각이면 가장 최근 편지의 조회가 실패한다(G2, 스펙 §3.2).
- **Tasks**:
  - [x] T2.1 — Write failing tests for corrupted mail times
    - `$S/repo/mailRepository.latestSentAt.test.ts`(실 Mongo): 문자열, 숫자, 없는 시각, 1970년 이전 시각이 든 문서를 직접 넣으면 조회가 실패한다. 1970년 1월 1일 0시는 0으로 통과한다. 조회는 가장 최근 문서만 본다.
    - 사용자정보 핸들러 테스트에 저장소 읽기가 실패할 때의 답을 보는 사례가 없으면 하나 더한다.
  - [x] T2.2 — Validate the latest mail time
    - `$S/repo/mailRepository.ts`의 `latestSentAt`을 스펙 §3.2대로 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/repo/mailRepository src/finger src/ws/handlers/finger` exit 0
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례는 구분해 적었다
  - [x] P-F·P-L 통과
- **Done**: 149cf9aa82414095703abb842ce284996d1b6197
- **Commit**: `fix(server): 손상된 편지 시각을 사용자정보에 싣지 않는다`
  ```
  다른 읽기와 달리 가장 최근 편지의 시각만 검증 없이 돌려줬다.

  Refs #394
  ```

### [x] Story 3: 직업전환의 전제를 검사한다

- **Type**: tdd
- **Goal**: 경험치가 모자란 입력을 거부하고 전투 중 전환을 테스트가 고정한다(G3, G4, 스펙 §3.3).
- **Tasks**:
  - [x] T3.1 — Write tests for the experience guard and a change during combat
    - 직업전환 순수 함수 테스트: 경험치 99,999는 `RangeError`이고 100,000은 통과해 경험치 0이 된다. 입력 객체는 바뀌지 않는다.
    - `$S/ws/handlers/classChange.test.ts`: 전투상태의 체력과 도력이 새 최대치보다 크면 결과, 라이브 문서, 전투상태가 모두 새 최대치이고, 전투상태의 직업과 레벨이 새 값이다. 회귀 확인용이다.
  - [x] T3.2 — Reject a class change without enough experience
    - `$S/progression/classChange.ts`의 `applyClassChange` 첫머리에 검사를 두고 JSDoc을 맞춘다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/progression/classChange src/ws/handlers/classChange` exit 0
  - [x] 전투 중 사례가 지키는 코드를 잠깐 바꾸면 실패하는 것을 기록하고 되돌렸다(기록은 로컬 폴더)
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례는 구분해 적었다
  - [x] P-F·P-L 통과
- **Done**: dd84012d4c7e7bebc98bc9aad6928be86aff4869
- **Commit**: `fix(server): 경험치가 모자란 직업전환 적용을 거부한다`
  ```
  전제를 주석으로만 두어, 어기면 음수 경험치가 저장될 수 있었다.

  Refs #380
  ```

### [x] Story 4: 대장간 테스트와 주석

- **Type**: refactor
- **Goal**: 대장간 테스트가 실제 제작 경로와 같은 플래그 전이를 쓰고 주석이 바르다(G5, 스펙 §3.4).
- **Tasks**:
  - [x] T4.1 — Use the purchase transition in the real data test
    - `$S/items/forge.realData.test.ts`의 `toOwnedObject` 호출에 `purchaseTransition`을 명시한다.
  - [x] T4.2 — Correct the class and material names in comments
    - `$S/ws/forgeLiveWorld.integration.test.ts`의 주석 둘을 실제 상수와 원본(`command7.c`)에서 확인해 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/items/forge src/ws/forgeLiveWorld.integration.test.ts` exit 0
  - [x] `git diff --name-only HEAD -- packages`가 위 두 파일만 낸다(커밋 직전 기준, exit 0)
  - [x] P-F·P-L 통과
- **Done**: 1657cc3c52833effe478cf0d2dafc527d5c8aa9c
- **Commit**: `test(server): 대장간 테스트를 실제 제작 경로에 맞춘다`
  ```
  Refs #375
  ```

### [ ] Story 5: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 새 동작을 적는다(스펙 §3.5).
- **Tasks**:
  - [ ] T5.1 — Update the reference documents
    - `docs/specs/user-finger.md`와 `docs/specs/mail.md`: 가장 최근 편지의 시각 검증과 실패의 처리, 이름 상한의 출처를 적는다.
    - `docs/specs/growth-personal-commands.md`: 직업전환 적용의 경험치 검사를 적는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 세 파일이 있다(커밋 직전 기준, exit 0)
  - [ ] 그 diff에 T5.1의 네 내용이 모두 있다
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
- **Commit**: `docs(specs): 편지 시각 검증과 직업전환 검사를 적는다`
  ```
  Refs #394
  Refs #380
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 다시 내보낸 이름이 배럴에서 충돌한다 | 같은 정의를 가리키므로 충돌하지 않는다. P-V의 빌드와 타입 검사가 확인한다 |
| shared의 스키마와 프로토콜이 서로를 가져와 순환한다 | `payloads.ts`는 스키마를 가져오지 않는다. `pnpm deps:check`가 확인한다 |

## Overall Acceptance Criteria

- [ ] G1: 이름 상한의 정의가 하나다
- [ ] G2: 손상된 편지 시각이면 조회가 실패한다
- [ ] G3: 경험치가 모자란 적용은 `RangeError`다
- [ ] G4: 전투 중 직업전환을 테스트가 고정한다
- [ ] G5: 대장간 테스트와 주석이 실제 경로와 맞는다
