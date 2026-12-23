# Implementation Plan: overlapping-login-stale-entry

## Overview

새 세션이 언제나 그 캐릭터의 가장 최근 상태에서 시작하게 한다. Story는 셋이다. 진입 코어의 낡음 판정과 종결 엔트리 잡기(1) → 월드 진입에 연결(2) → 기준 문서(3). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/overlapping-login-stale-entry/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #421 (이 토픽이 닫는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `87ac7104`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/overlapping-login-stale-entry/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만이다. `$S/world/liveCharacterEntry.ts`(381줄)는 450줄, `$S/ws/fsm/sessionFsm.ts`(466줄)는 500줄을 넘지 않는다. 이미 800줄을 넘은 `sessionFsm.test.ts`와 `liveCharacterEntry.test.ts`에는 새 사례를 더하지 않고 새 파일에 둔다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. 패거리 파일은 병행 토픽 #411이 고치는 중이라 건드리지 않는다.

```bash
git diff --exit-code "$MB" -- packages/client packages/shared data "$S/save" "$S/repo" "$S/bank" "$S/family" "$S/ws/familyEntryWiring.ts" "$S/ws/liveSessionLifecycleAdapter.ts" "$S/ws/sessionLifecycle.ts" "$S/ws/sessionRegistry.ts"
```

### P-T 기존 테스트

기존 단언을 고치거나 지우지 않는다. `SessionLiveWorld`를 손으로 만든 테스트(`sessionFsm.test.ts`, `app.test.ts`, `liveWorldWiring.occupantHidden.test.ts` 가운데 컴파일이 깨지는 곳)에는 새 필드만 더한다. 진입 코어를 쓰는 테스트는 코어의 함수를 그대로 잇고, 스텁을 쓰는 테스트는 "낡지 않음, 잡힌 엔트리 없음"을 돌려주게 한다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 진입 코어가 낡은 읽기를 알아본다

- **Type**: tdd
- **Goal**: 읽는 사이 종결이 있었는지, 종결 직전의 엔트리가 무엇인지 진입 코어가 답한다(스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for freshness and capture
    - 새 `$S/world/liveCharacterEntry.freshness.test.ts`. 저장소 읽기를 테스트가 직접 풀어 주는 Promise로 두고 순서를 만든다. 실제 시간을 기다리지 않는다.
    - `isFresh`: 종결 없이 읽은 결과는 참. 읽는 사이 같은 캐릭터가 배치됐다가 `release`되면 거짓. `findById` 대기 중과 `hydrateInventory` 대기 중의 종결을 각각 본다. `hydrate`가 끝난 뒤의 종결도 거짓. 등록된 엔트리를 그대로 돌려준 `hydrate` 뒤에 그 엔트리가 종결돼도 거짓. 라이브에 있으면 참. 다른 캐릭터의 종결은 영향이 없다. `hydrate`가 만들지 않은 객체는 라이브에 없으면 거짓. fence를 기다리는 동안의 종결은 읽기 전이므로 참이다. orphan 방 폴백으로 만든 결과도 같은 판정을 받는다.
    - `captureRelease`: `run` 안에서 종결되면 지우기 직전에 등록돼 있던 객체를 준다(종결 전에 새 객체로 `register`한 경우 그 새 객체). 종결이 없거나 다른 캐릭터만 종결되면 없음을 준다. `run`의 결과를 그대로 돌려준다. `run`이 던지면 그대로 던지고, 다음 호출에 앞의 것이 새지 않는다. 등록되지 않은 캐릭터의 `release`는 횟수를 올리지 않는다.
  - [x] T1.2 — Implement both in the entry core
    - `$S/world/liveCharacterEntry.ts`: 캐릭터별 종결 횟수 `Map`, 엔트리와 횟수를 짝짓는 `WeakMap`. 횟수는 `peekPendingCharacter`와 같은 동기 구간에서 읽는다. 등록된 엔트리를 돌려주는 두 갈래에서도 그 시점의 횟수를 짝짓는다. `release`는 레지스트리에서 지우는 같은 동기 구간에서 횟수를 올리고 잡는다.
    - `LiveCharacterEntry` 인터페이스에 두 함수를 필수로 더한다. `wrapLiveEntryWithCombat`는 `...entryCore`로 그대로 넘기므로 고치지 않는다. 파일 머리 주석에 낡음 판정을 적는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/world/liveCharacterEntry.freshness.test.ts src/world/liveCharacterEntry.test.ts` exit 0
  - [x] `git diff --exit-code "$MB" -- packages/server/src/world/liveCharacterEntry.test.ts` exit 0
  - [x] P-F·P-L 통과
- **Done**: eb6b6915d45e882b0d5658d8236ff09b2934e14d
- **Commit**: `feat(server): 캐릭터를 읽는 사이 끝난 세션을 알아본다`
  ```
  로그인이 캐릭터를 읽는 동안 다른 세션이 들어왔다 나갔는지와, 세션이 끝날 때의
  마지막 상태를 진입 코어가 알려 준다. 월드 진입에는 다음 변경에서 잇는다.

  Refs #421
  ```

### [x] Story 2: 새 세션이 최신 상태에서 시작한다

- **Type**: tdd
- **Goal**: 재로그인이 진행을 되돌리거나 물건을 되살리지 않는다(G1·G2·G3, 스펙 §3.2·§3.3).
- **Tasks**:
  - [x] T2.1 — Write failing FSM tests
    - 새 `$S/ws/fsm/sessionFsm.takeover.test.ts`. 실제 진입 코어·라이브 레지스트리·`createSessionRegistry`·`createSessionLifecycle`·`createLiveSessionLifecycleAdapter`를 잇고 저장소만 가짜로 둔다. 저장 표시는 가짜 대기열에 넣고 `peekPending*`이 그것을 돌려준다.
    - P1: A와 B가 함께 읽기 시작 → A 배치 → A의 금화·소지품·방이 바뀜 → B 진입. B는 A의 마지막 금화·소지품·방으로 시작하고, 버린 물건이 소지품에 없고, 점유는 한 방에만 있다.
    - P2: 접속 중 재로그인. 전투상태의 체력·도력과 정산한 접속 시간이 새 라이브 문서와 새 전투상태에 있다. 저장 표시한 문서와 새 라이브 문서의 값이 같다.
    - G2: B가 읽는 사이 A가 들어와 바꾸고 `끝`으로 나감 → B는 다시 읽어 A의 저장 표시를 겹친 상태로 시작한다. `enterWorld`는 한 번만 불리고, 다시 읽기 전에는 불리지 않는다.
    - 상한: 읽을 때마다 종결이 끼면 `hydrate`를 정확히 5번 부르고 `handleInput`이 reject한다(FSM이 오류 이벤트를 직접 보내지 않고 셸의 방어 `catch`가 `error{internal}`을 보낸다). 등록·배치·진입 이벤트가 없다. 다시 읽는 사이 소켓이 닫히면 등록 없이 그만둔다.
    - 캐릭터 생성 완료 경로도 같은 함수를 지난다(낡음 한 번 → 다시 읽기).
    - 종결 포트가 `release` 전에 던지면 등록돼 있던 엔트리로 들어간다.
    - 회귀: 첫 로그인은 `findById`·`hydrateInventory`가 한 번씩이다. 끊긴 세션의 재연결은 읽지 않고 `session:resumed`와 등록된 엔트리를 쓴다.
  - [x] T2.2 — Wire freshness and capture into world entry
    - `$S/ws/fsm/liveWorldEntry.ts`의 `SessionLiveWorld`에 두 함수를 필수로 더하고 `$S/ws/liveWorldBinding.ts`가 `binding.entry`에 잇는다.
    - `$S/ws/fsm/sessionFsm.ts`: 캐릭터 선택과 생성 완료의 `hydrate` → 닫힘 확인 → `enterCommand`를 한 비동기 함수로 모은다. 닫혔을 때 돌아갈 상태는 호출자가 준다. 낡음 확인부터 `place`까지 `await`를 두지 않는다. 상한 5는 이름 있는 상수다. `liveWorld`가 없으면 지금처럼 등록만 한다.
    - `$S/world/liveCharacterEntry.ts`의 `place`는 라이브에 등록된 엔트리가 있으면 그것을, 없으면 인자를 기준으로 방 해석·점유 확인·등록·방송·반환을 한다. 지금은 인자 문서의 방에서만 점유를 봐서, 읽는 사이 상대가 방을 옮기고 끊기면 재연결이 옛 문서를 등록하고 두 방을 점유한다. 등록됐지만 점유가 없으면 지금처럼 배치한다.
    - `hydrate`가 등록된 엔트리를 재로드하지 않는 규칙, `enterWorld` → `place` 순서, 진입 이벤트 순서는 그대로다. `enterCommand`와 `place`의 주석에서 틀리게 된 설명을 고친다.
  - [x] T2.3 — Prove it through the real plugin
    - 새 `$S/ws/pluginTakeover.integration.test.ts`. `pluginLiveWorld.test.ts`의 "evict된 소켓" 묶음과 같은 방식으로 소켓 둘을 붙인다. 두 소켓이 같은 캐릭터를 함께 고르고, 늦은 쪽의 저장소 읽기를 붙잡아 둔 채 앞 소켓이 방을 옮기고 물건을 버린다. 늦은 쪽이 들어온 뒤 `world:room`과 `inventory:snapshot`이 앞 소켓의 마지막 상태와 같고, 버린 물건이 바닥에만 있다. 이 테스트는 T2.2를 넣기 전에 먼저 써서 실패를 확인하고, 실패한 단언을 P-0의 기록 폴더 `red-pluginTakeover.txt`에 남긴다.
    - 준비 코드를 함께 쓰려면 기존 테스트의 도우미를 import만 하고 옮기지 않는다. export가 필요하면 `*.testutil.ts`에 새로 둔다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/fsm/sessionFsm.takeover.test.ts src/ws/pluginTakeover.integration.test.ts src/ws/fsm/sessionFsm.test.ts src/ws/pluginLiveWorld.test.ts src/ws/reconnectRevert.regression.test.ts src/ws/reconnectInventory.regression.test.ts` exit 0
  - [x] `test -s docs/_local/topics/overlapping-login-stale-entry/red-pluginTakeover.txt` exit 0, T2.2 이전 코드에서 실패한 단언이 적혀 있다
  - [x] `grep -nE 'liveWorld\??\.(hydrate|place)\(' "$S/ws/fsm/sessionFsm.ts"`에 각각 한 줄만 나온다
  - [x] P-F·P-L 통과, 고친 기존 테스트의 diff에 지운 단언이 없다
- **Done**: f8c34e7c63b4286fd43038a657208679eeac0eed
- **Commit**: `fix(server): 다시 로그인하면 옛 세션의 마지막 상태에서 이어 간다`
  ```
  같은 캐릭터로 거의 동시에 로그인하면 미리 읽어 둔 옛 문서로 시작해 진행이
  되돌아가고 버린 물건이 다시 생겼다. 접속 중에 다시 로그인하면 옛 세션이 마지막에
  정산한 체력과 접속 시간도 사라졌다. 옛 세션의 마지막 상태를 이어받고, 읽는 사이
  다른 세션이 다녀갔으면 다시 읽는다. 읽는 사이 상대가 방을 옮기고 끊겼으면
  재연결이 옛 문서를 등록하지 않고 접속 중이던 상태를 그대로 쓴다.

  Refs #421
  ```

### [ ] Story 3: 기준 문서

- **Type**: config
- **Goal**: 진입 순서와 낡음 판정이 기준 문서에 있다.
- **Tasks**:
  - [ ] T3.1 — Update the reference documents
    - `docs/specs/live-world-foundation.md`: 진입(hydrate → place) 절에 낡음 판정·잡기·다시 읽기를, FSM 순서 설명(:119-121)에 새 순서와 콜백 목록을 적는다. 결정 표에 스펙 D1~D4 가운데 남길 것을 옮긴다.
    - `docs/specs/live-world-foundation.md`의 `place` 멱등 설명을 등록된 엔트리 기준으로 고친다.
    - `docs/specs/session-lifecycle.md`: 재연결 흐름의 동시 재접속 경합 줄에 "나중 로그인이 옛 세션의 마지막 상태를 이어받는다"를 더한다.
  - [ ] T3.2 — State the remaining limits
    - 재로그인이 공격·주문 대기 시간과 매혹 목록을 지우는 것, 세션 종결이 아닌 오프라인 문서 변경은 판정하지 않는 것.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -c 'captureRelease' docs/specs/live-world-foundation.md` 출력이 1 이상
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 다시 로그인할 때의 진입 순서를 문서에 더한다`
  ```
  새 세션은 옛 세션의 마지막 상태를 이어받고, 읽는 사이 다른 세션이 다녀갔으면
  다시 읽는다.

  Refs #421
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 확인과 배치 사이에 `await`가 들어가 틈이 다시 생긴다 | T2.2가 한 동기 구간으로 묶고, T2.1의 P1·G2가 순서를 직접 만들어 확인한다 |
| 재연결까지 낡았다고 판정해 다시 읽는다 | 라이브에 있으면 참이다. T1.1과 T2.1의 회귀가 읽기 0회를 확인한다 |
| 물건이 사라지거나 두 곳에 생긴다 | T2.3이 바닥과 소지품을 함께 본다 |
| 잡힌 엔트리와 저장 대기열이 어긋난다 | T2.1의 P2가 두 값을 비교한다 |

## Overall Acceptance Criteria

- [ ] G1: 겹친 로그인과 접속 중 재로그인 모두 옛 세션의 마지막 문서·소지품으로 시작한다
- [ ] G2: 읽는 사이 들어왔다 나간 세션의 변경이 남는다
- [ ] G3: 첫 로그인의 DB 조회 수와 재연결 동작이 그대로다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
