# Implementation Plan: stored-family-names

## Overview

금지 문자가 든 저장된 패거리 이름 하나가 패거리 표 전체를 막지 않게 한다. Story는 넷이다. 보내는 이름(1) → 저장소 읽기와 가입 신청(2) → 금지 집합과 프로토콜 번호(3) → 기준 문서(4). 보내는 쪽을 먼저 고쳐, 읽기를 풀었을 때 스키마에 어긋난 이벤트가 나가는 중간 상태가 없다. 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/stored-family-names/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #304의 일부. 닫지 않는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/stored-family-names/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
P=packages/shared/src/protocol
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. develop의 프로토콜 번호가 올랐으면 이 토픽의 번호를 develop + 1로 다시 맞춘다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. `ops/`는 병행 토픽이 고치고 있다.

```bash
git diff --exit-code "$MB" -- packages/client/src data "$S/ops" "$S/mail" "$S/memo" "$S/family/familyStore.ts" "$S/family/familyDirectory.ts"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 예외는 프로토콜 번호를 단언하는 줄뿐이다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다. 보이지 않는 문자는 소스와 문서에 이스케이프나 `U+` 표기로만 적는다.

## Story List

### [x] Story 1: 패거리 이름을 보낼 때 스키마에 맞춘다

- **Type**: tdd
- **Goal**: 패거리 이름을 싣는 이벤트가 늘 스키마를 통과한다(G2, G6, 스펙 §3.2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the outgoing family name
    - 새 파일 `$S/family/familyName.test.ts`: 정상 이름은 그대로다. 금지 문자는 지운다. 금지 문자뿐인 이름과 지우고 나면 해체 표시가 되는 이름은 `이름없음`이다. 저장될 수 있는 어떤 이름을 넣어도 결과가 `familyNameSchema`를 통과한다(property).
    - 새 파일 `$S/ws/handlers/familyStoredName.test.ts`: 스펙 §3.2에 적은 모든 이벤트가 금지 문자가 든 패거리 이름에서도 `serverEventSchema`를 통과한다. 두목 이름에 금지 문자가 있거나 40자를 넘어도 목록이 통과하고(이모지가 잘리는 경계 포함), 그 두목이 접속해 있으면 `bossOnline`이 참이다.
  - [x] T1.2 — Add the function and use it at every send site
    - 새 파일 `$S/family/familyName.ts`. 쓰는 곳은 `$S/family/familyRules.ts`(`familyEntry`), `$S/ws/handlers/familyJoin.ts`, `familyLeave.ts`, `familyInfo.ts`, `infoWhoCommand.ts`다. `runJoinOpen`의 접속 판정은 `family.dissolved`와 저장된 `family.bossName`으로 한다. 두목 이름은 `$S/mail/senderName.ts`의 `toSenderName`을 가져다 쓰고 그 결과를 `CHARACTER_NAME_MAX`에서 코드 포인트 단위로 자른다. `familyInfo.ts`는 패거리누구의 두 갈래와 패거리원 명부, 세 곳이다.
    - `grep -rn 'family: \|familyName: \|family\.name' packages/server/src/ws packages/server/src/family --include='*.ts'`로 빠진 곳이 없는지 보고 결과를 로컬 폴더에 남긴다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/family src/ws/handlers` exit 0
  - [x] T1.2의 검색 결과가 로컬 폴더에 있고, 패거리 이름을 이벤트에 싣는 줄이 모두 새 함수를 거친다
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: 9dc122f9d4b14f95d5e38adcb4a7fc43587ce47d
- **Commit**: `fix(server): 패거리 이름을 보낼 때 금지 문자를 지운다`
  ```
  이름 하나가 새 규칙에 걸리면 클라이언트가 목록 이벤트를 통째로 버린다. 두목 이름도
  같은 방식으로 정리한다.

  Refs #304
  ```

### [x] Story 2: 새 규칙에 걸리는 패거리 문서도 읽는다

- **Type**: tdd
- **Goal**: 저장된 이름은 금지 문자를 검사하지 않고 읽고, 보이는 이름으로 가입을 신청할 수 있다(G1, G3, G4, G6, 스펙 §3.1·§3.3).
- **Tasks**:
  - [x] T2.1 — Write failing tests for reading stored names
    - 새 파일 `$S/repo/familyRepository.storedName.test.ts`: 금지 문자가 든 이름의 문서가 있어도 `listFamilies`·`getFamily`·`findFamilyByName`이 저장된 값 그대로 돌려준다. 공백, 15바이트, 해체 표시 이름은 전처럼 던진다. `putFamily`는 금지 문자가 든 이름을 거부하고 쓰지 않는다. `setBoss`·`setSubsidy`·해체는 그런 문서에도 된다.
    - `$P/familyText.test.ts`에 두 스키마의 차이가 금지 문자 하나뿐이라는 사례를 더한다.
  - [x] T2.2 — Write failing tests for applying by the visible name
    - 새 파일 `$S/ws/handlers/familyJoin.storedName.test.ts`: 목록에 보인 이름으로 신청된다. 정확히 같은 이름이 있으면 그 패거리다. 지운 이름이 같은 것이 둘이면 번호가 작은 쪽이다. `이름없음`으로는 찾지 않는다. 없는 이름의 거부 문구는 전과 같다. 정확히 같은 이름이 있으면 목록을 읽지 않는다.
  - [x] T2.3 — Split the schema and add the fallback lookup
    - `$P/familyText.ts`(저장된 이름 스키마, `protocol/index.ts`로 노출), `$S/repo/familyRepository.ts`, `$S/ws/handlers/familyJoin.ts`.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/repo src/family src/ws/handlers` exit 0
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: d9813352623f5c6bddb57af453997aef31c9b52b
- **Commit**: `fix(server): 이름 규칙에 걸리는 패거리가 있어도 목록을 읽는다`
  ```
  읽을 때도 이름 금지 문자를 검사해, 규칙이 넓어지기 전에 저장된 이름 하나가 패거리
  목록과 운영 명령을 모두 막았다. 쓸 때의 규칙은 그대로다.

  Refs #304
  ```

### [x] Story 3: 거란 소자 채움 문자를 이름에서 막는다

- **Type**: tdd
- **Goal**: `U+16FE4`가 든 이름을 새로 만들 수 없다(G5, 스펙 §3.4).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the added character
    - `$P/chatText.invisible.test.ts`: `U+16FE4`는 이름에서 금지되고, 본문에서는 남으며, 이 문자와 공백뿐인 본문은 빈 본문이다. 양옆 문자(`U+16FE3`, `U+16FE5`)는 막지 않는다.
  - [x] T3.2 — Add the character and raise the protocol number
    - `$P/chatText.ts`, `$P/version.ts`(번호와 이력), 번호를 단언하는 `$P/version.test.ts`·`$P/index.test.ts`.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter shared exec vitest run src/protocol` exit 0
  - [x] `PROTOCOL_VERSION`이 `origin/develop`의 값 + 1이다
  - [x] P-F·P-L 통과
- **Done**: f2d5e1e12048ba804f4123fa472bda2299b5ec76
- **Commit**: `feat(shared): 거란 소자 채움 문자를 이름에서 막는다`
  ```
  글자 모양이 거의 없어 겉보기가 같은 이름을 만들 수 있다. 이름을 싣는 명령과 이벤트의
  검사가 좁아져 프로토콜 번호를 올린다.

  Refs #304
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 저장된 이름과 보내는 이름의 차이를 적는다.
- **Tasks**:
  - [ ] T4.1 — Update the reference documents
    - `docs/specs/family-guild.md`: 저장·보내는 이름 규칙과 신청의 찾는 순서를 적고, 목록 전체를 읽지 못한다는 한계를 지운다. 보이는 이름이 겹치면 입력란이 앞 번호의 두목 접속 여부로 거부할 수 있다는 한계를 더한다(스펙 D3). 운영 명령은 저장된 이름을 그대로 보여 준다고 적는다.
    - `docs/specs/transport-protocol.md`: 번호 이력, 금지 집합, 패거리 이름을 싣는 이벤트.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 위 두 파일이 있다(커밋 직전 기준)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 저장된 패거리 이름을 읽고 보내는 규칙을 문서에 더한다`
  ```
  이름 하나가 목록 전체를 막던 한계를 지우고, 보낼 때 정리하는 규칙을 적는다.

  Refs #304
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 이름을 싣는 곳을 하나 빠뜨려 이벤트가 버려진다 | T1.1이 이벤트마다 `serverEventSchema`로 확인하고, T1.2가 검색 결과를 남긴다 |
| 두목 이름을 바꾼 값으로 접속을 판정한다 | T1.1의 `bossOnline` 사례가 지킨다 |
| 다른 패거리에 신청된다 | 정확히 같은 이름이 먼저다. T2.2가 순서를 본다 |

## Overall Acceptance Criteria

- [ ] G1: 금지 문자가 든 이름이 저장돼 있어도 목록과 운영 명령이 된다
- [ ] G2: 패거리 이름과 목록의 두목 이름을 싣는 이벤트가 늘 스키마를 통과한다
- [ ] G3: 보이는 이름으로 신청된다
- [ ] G4: 금지 문자가 든 이름은 저장되지 않는다
- [ ] G5: `U+16FE4`가 든 이름을 만들 수 없다
- [ ] G6: 기존 테스트의 단언이 번호를 빼고 그대로 통과한다
