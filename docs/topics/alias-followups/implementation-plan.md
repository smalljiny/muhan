# Implementation Plan: alias-followups

## Overview

#338에 남은 여섯 항목을 항목마다 한 Story로 끝낸다. 와이어 필드(1) → 전수 테스트(2) → 명령 대기열(3) → 폭 계산(4) → 문구 표(5) → 캐릭터 확정(6) 순서다. Story끼리 기대지 않으므로 하나씩 되돌릴 수 있다.

## Spec Reference

> Based on: `docs/topics/alias-followups/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #338

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/alias-followups/`에 둔다.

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

기존 테스트에서 바꿔도 되는 것은 다음뿐이다. 그 밖의 사례와 단언은 지우거나 약하게 하지 않는다.

- `legacyPad.test.ts`에서 지우는 두 함수의 사례(없는 것은 `legacyByteWidth.test.ts`로 옮긴다)
- `expandAlias.property.test.ts`에서 두 폭 함수가 같은지 보던 사례의 삭제
- `aliasCommands.test.ts`에서 `ALIAS_TEXT.listNameWidth`를 새 상수로 바꾸기
- `useCommandQueue`를 부르는 테스트에 새 콜백 `onFull` 더하기

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 와이어 필드의 상한

- **Type**: tdd
- **Goal**: 상한이 없던 세 필드에 상한이 있고, 너무 긴 줄을 친 사용자가 까닭을 본다(G1, 스펙 §3.2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the three field limits
    - 세 필드마다 상한과 상한 + 1, 빈 문자열을 본다. `debug:echo:result`와 `session:prompt`가 상한을 넘는 값도 받는 것을 함께 본다.
  - [x] T1.2 — Bound the three command fields
    - `promptId`와 `characterId`는 `commandIdSchema`, `text`는 명령 쪽에만 `CHAT_TEXT_MAX`를 건다. `freeTextPayloadSchema`는 바꾸지 않는다. `debug:echo`에 상한이 없다고 적은 주석(`chatCommands.ts`, `commands.ts`)을 고친다.
  - [x] T1.3 — Reject overlong passthrough lines in the interpreter
    - `interpretCommandLine`이 `passthrough`를 돌려주는 모든 갈래에 한 곳에서 건다. 문구는 스펙 그대로다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1과 해석기의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 512자는 `passthrough`, 513자는 `reject`인 단언이 `!` 줄, 핸들러 없는 동사, 핸들러가 `passthrough`를 돌려주는 줄마다 있다
  - [x] 두 이벤트 스키마가 바뀌지 않았고 상한을 넘는 값을 받는 단언이 있다
  - [x] 서버가 만드는 `promptId`가 모두 64자 안이라는 단언이 있다
  - [x] `debug:echo`에 상한이 없다고 적은 주석이 남지 않았다
  - [x] P-F·P-L·P-T 통과
- **Done**: 85d0f12fac493fdfe5d9ac6149e22b084f7eca3e
- **Commit**: `fix(shared): 상한이 없던 세 명령 필드에 길이 상한을 둔다`
  ```
  Refs #338
  ```

### [x] Story 2: 상관 키 전수 테스트

- **Type**: tdd
- **Goal**: 객체 수준 검사가 `id`를 막으면 전수 테스트가 실패한다(G5, 스펙 §3.6).
- **Tasks**:
  - [x] T2.1 — Prove the current gap with a fake schema
    - `id`에 객체 수준 조건을 거는 가짜 스키마를 테스트 안에 만들어, 지금 방식으로는 걸리지 않고 견본 방식으로는 걸리는 것을 보인다.
  - [x] T2.2 — Add a valid sample per refined command branch
    - 견본이 없는 갈래가 있으면 명령 이름을 보이며 실패한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] 객체 수준 검사가 붙은 갈래마다 견본이 있고, 견본 하나를 빼면 그 명령의 이름과 함께 실패한 기록이 로컬 폴더에 있다
  - [x] 견본마다 65자 `id`는 `id`의 `too_big` 하나만 나고 64자, 빈 문자열, 생략은 통과한다
  - [x] 가짜 스키마의 조건을 견본 방식이 잡는 단언이 있다
  - [x] 제품 코드가 바뀌지 않았다
  - [x] P-F·P-L·P-T 통과
- **Done**: f30939b369bd33abf9192944e948d50bcd9ef2d6
- **Commit**: `test(shared): 객체 수준 검사가 상관 키를 막는지 전수로 본다`
  ```
  Refs #338
  ```

### [x] Story 3: 명령 대기열의 상한

- **Type**: tdd
- **Goal**: 기다리는 사용자 줄이 20개를 넘지 않고, 넘친 줄은 까닭을 알린다(G1, 스펙 §3.1).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the full queue
    - 순수 상태와 훅을 나누어 본다. 가짜 시계를 쓴다.
  - [x] T3.2 — Refuse typed lines beyond the limit
    - `commandQueue.ts`에 `COMMAND_QUEUE_TYPED_MAX`와 `COMMAND_QUEUE_FULL_TEXT`를 두고 훅에 `onFull`을 더한다. 콜백은 다른 콜백처럼 ref로 읽어 `submit` 참조를 유지한다.
  - [x] T3.3 — Show the refusal in the banner
    - `App.tsx`에서 `client.rejectLocally`로 잇는다. 이 파일은 병행 토픽도 고치므로 이 연결만 더한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 20줄까지 받고 21번째에서 `onFull`이 한 번 불리며 `onAccept`가 불리지 않는 단언이 있다
  - [x] 한 줄이 나가면 다시 받는 것과, 펼친 조각을 세지 않는 것의 단언이 있다
  - [x] App 테스트가 넘친 줄의 문구가 배너에 보이고 로그와 이전 명령에 남지 않는 것을 본다
  - [x] `onFull`이 바뀌어도 `submit` 참조가 그대로이고 최신 `onFull`이 불리는 단언이 있다
  - [x] `App.tsx`의 변경이 `onFull` 연결과 그 import뿐이다
  - [x] P-F·P-L·P-T 통과
- **Done**: 8c983a89028124f7441a652a1e9971852c4013eb
- **Commit**: `fix(client): 기다리는 명령을 스무 줄까지만 받는다`
  ```
  Refs #338
  ```

### [x] Story 4: 폭 계산

- **Type**: refactor
- **Goal**: 원본 바이트 폭 계산이 shared 한 곳에만 있다(G2, 스펙 §3.3).
- **Tasks**:
  - [x] T4.1 — Replace the client width helpers with the shared ones
    - `legacyPad.ts`의 두 채우기 함수, `legacyText.ts`, `describeFamilyEvent.ts`, `describeWhoEvent.ts`가 `legacyByteWidth`, `truncateLegacyBytes`를 쓴다.
  - [x] T4.2 — Remove the duplicates and move their unique tests
    - 지운 사례와 옮긴 사례를 보고서에 표로 적는다. `legacyByteWidth.ts` 머리말에서 클라이언트 함수를 가리키던 말을 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `git grep -nE 'legacyWidth|truncLegacy' -- packages/client packages/shared` 출력 0줄(exit 1)
  - [x] 표시 테스트(`describe*.test.ts`, `legacyText`의 테스트)가 고치지 않고 통과한다
  - [x] 지운 사례마다 `legacyByteWidth.test.ts`에 같은 것을 보는 사례가 있다(두 함수의 동치 사례는 뺀다)
  - [x] P-F·P-L·P-T 통과
- **Done**: 734003eb39814bcf4bcb0ff2e00de6c0039755c9
- **Commit**: `refactor(client): 원본 바이트 폭 계산을 공용 함수로 모은다`
  ```
  Refs #338
  ```

### [x] Story 5: 문구 표

- **Type**: refactor
- **Goal**: `ALIAS_TEXT`에 문구만 있다(G4, 스펙 §3.5).
- **Tasks**:
  - [x] T5.1 — Move the list name width out of the text table
    - `ALIAS_LIST_NAME_WIDTH`를 원본 위치 주석과 함께 내보내고 쓰는 두 곳을 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `git grep -n 'listNameWidth' -- packages` 출력 0줄(exit 1)
  - [x] `ALIAS_TEXT`의 값이 모두 문자열이라는 단언이 있다
  - [x] 새 상수의 값 14와 원본 위치(`alias.c:170`)를 `aliasCommands.test.ts`가 본다
  - [x] P-F·P-L·P-T 통과
- **Done**: 4245a0b043fbec9bc1daf4ebaf12545578cc0dbc
- **Commit**: `refactor(shared): 줄임말 문구 표에서 칸 폭을 꺼낸다`
  ```
  Refs #338
  ```

### [ ] Story 6: 캐릭터 확정

- **Type**: tdd
- **Goal**: 다섯 핸들러가 캐릭터 확정 함수 하나를 함께 쓴다(G3, 스펙 §3.4).
- **Tasks**:
  - [ ] T6.1 — Write a failing test for the shared commit
    - 등록 뒤 표시의 순서, 한 번씩만 부르는 것, 나머지 라이브 필드 보존을 본다.
  - [ ] T6.2 — Add the shared commit and use it in the five handlers
    - `aliases.ts`, `options.ts`, `titleDescription.ts`, `selfBuff.ts`, `upDmg.ts`. 뒤의 둘은 `commitFailure`의 끝 두 줄만 바꾼다.
  - [ ] T6.3 — Point the two commit functions at each other
    - `commitLiveCharacter`와 `commitRefreshedCharacter`의 주석에 언제 무엇을 쓰는지 적는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T6.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] `git grep -n 'liveRegistry.register' -- packages/server/src/ws/handlers/aliases.ts packages/server/src/ws/handlers/options.ts packages/server/src/ws/handlers/titleDescription.ts packages/server/src/ws/handlers/selfBuff.ts packages/server/src/ws/handlers/upDmg.ts`의 결과가 주석뿐이다
  - [ ] 다섯 핸들러의 기존 테스트가 고치지 않고 통과한다
  - [ ] `commitFailure` 두 곳의 까닭 주석이 그대로 있고, 두 확정 함수의 주석이 서로를 가리킨다
  - [ ] 스펙 §3.4가 뺀 다른 핸들러가 바뀌지 않았다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `refactor(server): 캐릭터 문서를 확정하는 두 줄을 한 함수로 모은다`
  ```
  Closes #338
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 상한이 정상 프레임을 막는다 | 서버가 만드는 `promptId`를 단언으로 보고 캐릭터 id는 UUID, ObjectId보다 넉넉하다 |
| 병행 토픽과 `App.tsx`에서 부딪힌다 | 연결 한 곳만 더하고 병합 때 다시 확인한다 |
| 확정 순서가 바뀐다 | 순서와 횟수를 보는 테스트를 먼저 쓴다 |

## Overall Acceptance Criteria

- [ ] G1: 대기열과 세 필드에 상한이 있고 사용자가 친 줄이 걸리면 문구가 보인다
- [ ] G2: 폭 계산이 shared 한 곳에만 있다
- [ ] G3: 다섯 핸들러가 `commitLiveCharacter`를 쓴다
- [ ] G4: `ALIAS_TEXT`에 문구만 있다
- [ ] G5: 객체 수준 검사가 `id`를 막으면 전수 테스트가 실패한다
