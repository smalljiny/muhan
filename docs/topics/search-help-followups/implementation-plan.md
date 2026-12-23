# Implementation Plan: search-help-followups

## Overview

검색·추적 핸들러의 결합을 풀고 도움말 조회의 빈 주제를 막는다. Story는 넷이다. 통지 함수 위치(1) → 추적의 해제 뒤 엔트리와 주석(2) → 도움말(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/search-help-followups/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #371, #374

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/search-help-followups/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘는 파일은 줄 수를 늘리지 않는다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- data packages/shared packages/client "$S/ws/hideCooldowns.ts" "$S/ws/hideWiring.ts" "$S/ws/stealthRelease.ts" "$S/ws/commandRegistryDeps.ts" "$S/ws/handlers/flee.ts" "$S/ws/handlers/peek.ts" "$S/help/helpCorpus.ts"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 테스트 파일의 import 경로는 고칠 수 있다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 관찰자 통지를 공용 모듈로 옮긴다

- **Type**: refactor
- **Goal**: 핸들러가 다른 핸들러에서 통지 함수를 가져오지 않고, 의존 묶음 타입의 출처가 하나다(G1, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Move the observer notice into its own module
    - `$S/ws/searchTrackObservers.ts`를 만들어 `notifySearchTrackObservers`와 `ObservedActor`를 본문 그대로 옮긴다. `handlers/search.ts`와 `handlers/track.ts`가 여기서 가져온다.
  - [x] T1.2 — Import the deps type from its source module
    - `handlers/search.ts`의 타입 재export와 주석을 지운다. `$S/ws/router.ts`, `handlers/search.test.ts`, `handlers/track.test.ts`는 `searchTrackDeps.js`에서 타입을 가져온다. `$S/ws/searchTrackDeps.ts`는 머리 주석의 "라우터가 핸들러를 통해 이 타입을 본다"만 새 구조에 맞춘다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/search.test.ts src/ws/handlers/track.test.ts src/ws/router.searchTrack.test.ts src/ws/searchTrack` exit 0
  - [x] `grep -nE "from './search\.js'" packages/server/src/ws/handlers/track.ts packages/server/src/ws/handlers/track.test.ts` 출력 0줄(exit 1)
  - [x] `grep -nE 'export type|T5\.4' packages/server/src/ws/handlers/search.ts` 출력 0줄(exit 1)
  - [x] `grep -rln 'export function notifySearchTrackObservers' packages/server/src` 출력이 `packages/server/src/ws/searchTrackObservers.ts` 한 줄이다(exit 0)
  - [x] `grep -n '핸들러를 통해' packages/server/src/ws/searchTrackDeps.ts` 출력 0줄(exit 1)이고, 그 파일의 diff에서 바뀐 줄이 모두 주석이다
  - [x] P-F·P-L 통과
- **Done**: 29980bb81c7f2d5ffeeb1f0395ce9ced18d0035d
- **Commit**: `refactor(server): 검색·추적의 관찰자 통지를 공용 모듈로 옮긴다`
  ```
  추적 핸들러가 검색 핸들러에서 통지 함수를 가져오고, 라우터는 의존 묶음
  타입을 핸들러의 재export로 받고 있었다.

  Refs #371
  ```

### [x] Story 2: 추적이 은신 해제가 돌려준 엔트리를 쓴다

- **Type**: refactor
- **Goal**: 해제 뒤 레지스트리를 다시 조회하지 않는다. 판정 순서와 결과는 그대로다(G2, G5의 주석, 스펙 §3.2·§3.4).
- **Tasks**:
  - [x] T2.1 — Use the entry returned by the stealth release
    - `$S/ws/handlers/track.ts`를 스펙 §3.2대로 고친다.
  - [x] T2.2 — Document the negative range of the track interval
    - `$S/world/searchTrack.ts`의 `trackInterval` 주석에 민첩 보너스 6과 7에서 음수인 것, 하한 0은 `HideCooldowns.remaining`이 맡는 것, 표시에 쓰지 않는 것을 적는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/track.test.ts src/world/searchTrack.test.ts src/ws/searchTrackSocket.integration.test.ts` exit 0
  - [x] `grep -n 'liveRegistry.get' packages/server/src/ws/handlers/track.ts` 출력 0줄(exit 1)
  - [x] `git diff "$MB" -- packages/server/src/world/searchTrack.ts`에서 바뀐 줄이 모두 주석이고 T2.2의 세 내용이 있다
  - [x] P-F·P-L 통과
- **Done**: 8bcc652e2272be49fb5ae5deef9a6fa103a6ec17
- **Commit**: `refactor(server): 추적이 은신 해제가 돌려준 엔트리를 쓴다`
  ```
  도망과 같은 방식으로 맞춘다. 추적 대기 간격이 음수일 수 있다는 것도
  주석에 적는다.

  Refs #371
  ```

### [x] Story 3: 도움말 조회의 빈 주제를 막는다

- **Type**: tdd
- **Goal**: 빈 주제는 어느 주술과도 맞지 않고, 자원 읽기는 실패 뒤 다시 시도된다(G3, G4, 스펙 §3.3).
- **Tasks**:
  - [x] T3.1 — Write tests for the empty topic and the corpus retry
    - `$S/help/helpLookup.test.ts`: `matchHelpSpell('')`이 `null`이다.
    - `$S/help/helpCorpus.test.ts`: 첫 읽기만 실패시키면 첫 호출은 throw하고, 두 번째 호출은 자원을 돌려주며, 세 번째 호출은 같은 객체다. 모듈을 새로 불러 다른 테스트가 보관한 값의 영향을 받지 않게 하고, 끝나면 감시를 되돌린다. 이 사례는 고치기 전에도 통과하는 회귀 확인용이다.
  - [x] T3.2 — Return null for an empty help topic
    - `$S/help/helpLookup.ts`의 `matchHelpSpell`에 방어를 두고, 호출 전에 걸러야 한다는 주석을 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/help` exit 0
  - [x] 빈 주제 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 재시도 테스트는 회귀 확인용으로 구분해 적었다
  - [x] 재시도 테스트가 실패를 보관하도록 잠시 바꾼 코드에서 실패한 기록이 로컬 폴더에 있다. 바꾼 코드는 되돌렸다(P-F 통과)
  - [x] P-F·P-L 통과
- **Done**: b68c5093a8342b7fb6f3ce238a0a61440ed35a40
- **Commit**: `fix(server): 도움말의 빈 주제는 어느 주술과도 맞지 않는다`
  ```
  matchHelpSpell('')이 첫 주술을 돌려주었다. 지금 호출 경로는 빈 주제를 먼저
  걸러 드러나지 않는다. 자원 읽기의 재시도도 테스트로 고정한다.

  Refs #374
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 새 위치와 빠진 근거를 적는다(G5, 스펙 §3.4).
- **Tasks**:
  - [ ] T4.1 — Update the search and track reference
    - `docs/specs/thief-search-skills.md`: 모듈 표와 관찰자 통지 문단의 `notifySearchTrackObservers` 위치를 `ws/searchTrackObservers.ts`로 고친다. 대기 저장소의 메모리 상계(캐릭터마다 숫자 하나, 서버가 켜져 있는 동안 명령을 쓴 캐릭터 수까지, 지우는 단계 없음)를 적는다.
  - [ ] T4.2 — Update the help and command line references
    - `docs/specs/help-welcome.md`: 개요와 D3에 `info-commands.md` W7의 예외임을 적는다.
    - `docs/specs/command-line-verbs.md`: `#347 가운데`로 시작하는 문단 앞에 빈 줄을 넣는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -c 'searchTrackObservers' docs/specs/thief-search-skills.md` 출력이 2 이상이다(exit 0)
  - [ ] `docs/specs/thief-search-skills.md`의 diff에 메모리 상계의 세 내용이 모두 있다
  - [ ] `grep -c 'W7' docs/specs/help-welcome.md` 출력이 2 이상이다(exit 0)
  - [ ] `grep -B1 '^#347 가운데' docs/specs/command-line-verbs.md | head -1` 출력이 빈 줄이다(exit 0)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
- **Commit**: `docs(specs): 검색·추적과 도움말 문서의 빠진 근거를 채운다`
  ```
  Refs #371
  Refs #374
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 통지 함수를 옮기다 순환 의존이 생긴다 | 새 모듈은 라우터와 핸들러를 가져오지 않는다. `pnpm deps:check`가 본다 |
| 해제 뒤 엔트리를 바꾸다 대기 거부 때의 은신 해제가 달라진다 | 해제 위치를 그대로 두고 기존 추적 테스트의 단언을 고치지 않는다 |

## Overall Acceptance Criteria

- [ ] G1: 통지 함수와 의존 묶음 타입의 출처가 각각 한 모듈이다
- [ ] G2: 추적이 `releaseStealth`의 반환 엔트리를 쓰고 기존 테스트가 그대로 통과한다
- [ ] G3: `matchHelpSpell('')`이 `null`이다
- [ ] G4: 재시도 테스트가 있다
- [ ] G5: 주석과 세 문서가 고쳐졌다
