# Implementation Plan: server-events-split

## Overview

`packages/shared/src/protocol/events.ts`에 직접 적힌 이벤트 32종을 영역별 새 파일 다섯으로 옮긴다. 와이어·동작·공개 이름은 그대로다. Story는 둘이다. 1은 시스템·월드·성장, 2는 전투·소지품과 문서다. 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/server-events-split/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #396 (한 항목만 다루므로 닫지 않는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `01d2815b`에서 읽은 값이다. 밀렸으면 이벤트 이름을 따른다.

### P-0 도우미와 기준 출력

셸을 새로 열 때마다 앞의 세 줄을 다시 실행한다. 기준 출력은 Story 1을 시작하기 전에 한 번만 만든다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
L=docs/_local/topics/server-events-split
dump() { (cd packages/shared && node ../server/node_modules/tsx/dist/cli.mjs --eval "import { z } from 'zod'; import * as e from './src/protocol/events.ts'; import * as b from './src/protocol/index.ts'; process.stdout.write(JSON.stringify({ schema: z.toJSONSchema(e.serverEventSchema), events: Object.keys(e).sort(), barrel: Object.keys(b).sort() }, null, 1))"); }
dump > "$L/before.json"
```

`z.toJSONSchema`가 표현할 수 없는 형으로 실패하면 `{ unrepresentable: 'any' }`를 앞뒤 모두 똑같이 넘긴다. 기준 출력의 `schema.oneOf`(또는 `anyOf`) 길이가 `serverEventSchema.options` 길이와 같은지 확인해 빈 출력끼리 비교하지 않게 한다.

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 병합으로 `packages/shared/src/protocol`이 바뀌었으면 병합한 `origin/develop`의 임시 worktree에서 기준 출력을 다시 만든다. rebase는 하지 않는다.

### P-F 옮기기 규칙

- 정의와 바로 위 주석을 글자 그대로 옮긴다. 각 정의는 `<영역><이름>EventSchema`로 이름 붙인 상수가 된다. 들여쓰기만 바뀐다.
- 합집합의 같은 자리에 그 상수를 넣는다. 새 파일은 `events.ts`를 import하지 않는다.
- 타입 별칭과 재수출은 `events.ts`에 남긴다. 새 상수를 배럴에 노출하지 않는다.
- 기존 테스트 파일을 고치지 않는다: `git diff --exit-code "$MB" -- 'packages/**/*.test.ts' 'packages/**/*.test.tsx'`가 exit 0이다.
- `packages/server`와 `packages/client`를 고치지 않는다. 단, 정의 위치를 가리키는 주석은 Story 2에서 고칠 수 있다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, 기준 출력이 달라지거나, 서버·클라이언트 코드를 고쳐야 하면 커밋하지 않고 멈춰 원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 아래가 모두 exit 0이다.

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
dump > "$L/after.json" && diff "$L/before.json" "$L/after.json"
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 시스템·월드·성장 이벤트를 옮긴다

- **Type**: refactor
- **Goal**: 20종을 새 파일 셋으로 옮긴다(G2·G3).
- **Tasks**:
  - [x] T1.1 — Record the baseline output
    - P-0의 `before.json`을 만들고 이벤트 수를 로컬 기록에 적는다.
  - [x] T1.2 — Move eight events to systemEvents.ts
    - `system:hello`·`system:reload`·`debug:echo:result`·`error`·`session:prompt`·`session:characterList`·`session:entered`·`session:resumed`와 `errorCodeSchema`.
  - [x] T1.3 — Move six events to worldEvents.ts
    - `world:room`·`world:presence`·`world:hid`·`world:hideObserved`·`world:unveiled`·`world:stealthFailed`와 `unveilCauseSchema`.
  - [x] T1.4 — Move six events to progressEvents.ts
    - `progress:*` 다섯과 `character:stats`, `SPELL_MASK_BYTES`, `wireStatsSchema`.
- **Completion Criteria**:
  - [x] P-V의 모든 명령이 exit 0
  - [x] P-F의 테스트 보존 명령이 exit 0
  - [x] `git diff --exit-code "$MB" -- packages/server packages/client packages/shared/src/protocol/version.ts packages/shared/src/protocol/index.ts` exit 0
  - [x] `grep -c 'type: z.literal(' packages/shared/src/protocol/events.ts` 출력이 12(시작할 때 32)
- **Done**: 63f3bc8289d24c27aef0bf94c0638ce691dd0631
- **Commit**: `refactor(shared): 시스템·월드·성장 이벤트를 영역별 파일로 옮긴다`
  ```
  events.ts가 799줄이라 이벤트를 더 넣을 수 없다. 정의를 글자 그대로 옮기며
  와이어 계약과 공개 이름은 바뀌지 않는다.

  Refs #396
  ```

### [ ] Story 2: 전투·소지품 이벤트를 옮기고 문서를 맞춘다

- **Type**: refactor
- **Goal**: 남은 12종을 옮겨 `events.ts`에 등록과 재수출만 남긴다(G1~G3).
- **Tasks**:
  - [ ] T2.1 — Move eight events to combatEvents.ts
    - `combat:attacked`·`combat:observed`·`combat:aggro`·`combat:round`·`combat:flee`·`combat:upDmgResult`·`combat:upDmgObserved`·`combat:upDmgExpired`와 `strikeResultShape`.
  - [ ] T2.2 — Move four events to inventoryEvents.ts
    - `item:gotGold`·`item:got`·`inventory:snapshot`·`inventory:added`.
  - [ ] T2.3 — Fix the documents and comments that name the old location
    - `docs/specs/transport-protocol.md`의 `events.ts` 설명과 `session.ts` 재사용 문장, `docs/specs/world-view.md` 구조 표, 코드 주석(`roomView.ts`·`session.ts`·`inventoryItemView.ts` 등). "상한에 가까워 따로 둔다"는 과거 이유는 그대로 둔다.
- **Completion Criteria**:
  - [ ] P-V의 모든 명령이 exit 0
  - [ ] P-F의 테스트 보존 명령이 exit 0
  - [ ] `grep -c 'z.strictObject' packages/shared/src/protocol/events.ts` 출력이 0(0건이라 exit 1)
  - [ ] `events.ts`와 새 파일 다섯이 모두 400줄 이하다
  - [ ] `grep -n "from './events.js'" packages/shared/src/protocol/{system,world,progress,combat,inventory}Events.ts` 출력 0줄, exit 1
  - [ ] `git diff --exit-code "$MB" -- packages/shared/src/protocol/version.ts packages/shared/src/protocol/index.ts` exit 0
  - [ ] `git diff "$MB" -- packages/server packages/client`의 변경 줄이 모두 주석이다
  - [ ] `grep -rn 'events\.ts' docs/specs packages/shared/src packages/server/src packages/client/src --include='*.md' --include='*.ts' --include='*.tsx'` 출력을 읽어 틀린 위치 안내가 없음을 로컬 기록에 남긴다
- **Commit**: `refactor(shared): 전투·소지품 이벤트를 영역별 파일로 옮긴다`
  ```
  events.ts에는 합집합 등록과 재수출만 남는다. 정의 위치를 적은 문서와 주석을
  함께 고친다.

  Refs #396
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 옮기다 제약 하나가 빠진다 | 기준 출력 비교, 글자 그대로 옮기기, 기존 이벤트 테스트 |
| JSON Schema가 표현하지 못하는 제약이 빠진다 | 옮긴 정의의 `refine`·`superRefine` 수를 전후로 세고 기존 테스트를 돌린다 |
| 순환 import로 스키마 평가가 실패한다 | 새 파일이 `events.ts`를 import하지 않음을 검사하고 `deps:check`를 돌린다 |
| 진행 중인 다른 토픽이 `events.ts`를 고친다 | 지금 진행 중인 토픽은 프로토콜 폴더를 고치지 않는다. P-B로 경계마다 확인한다 |

## Overall Acceptance Criteria

- [ ] G1: `events.ts`에 직접 적힌 정의가 없고 400줄 이하다
- [ ] G2: 기준 출력이 전후로 같고 `PROTOCOL_VERSION`이 그대로다
- [ ] G3: `events.ts`와 배럴이 내보내는 이름이 같고 서버·클라이언트 코드 변경이 없다
