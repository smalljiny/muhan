# Implementation Plan: flee-exit-filters

## Overview
도망 출구 선택(`packages/server/src/world/flee.ts` `selectFleeExit`)의 후보 필터 `isFleeCandidate`에 원본 `flee()`(command7.c:36-55)가 거르는 등반(XCLIMB·XDCLIM && !PLEVIT)·무소지(XNAKED && 소지 무게 > 0)·성별(XFEMAL && 남성, XMALES && 남성 아님)·비행(XFLYSP && !PFLYSP) 조건을 원본 순서(닫힘 뒤, 투명 앞)로 더한다. 이를 위해 `FleeActor`에 `gender`·`carriedWeight`를 더하고, 명령과 자동 도주가 공유하는 실행 코어 `runFlee`(`ws/handlers/flee.ts`)가 이동 핸들러와 같은 출처(라이브 문서 `gender`, `carryState(live, flags).weightCarried`)로 값을 싣는다. 등반 비트 상수 `XCLIMB`(8)·`XDCLIM`(10)은 #199가 재사용할 수 있도록 `world/moveGates.ts`에 둔다. 마지막으로 D6 known-divergence 서술 네 곳(`world/flee.ts` D6 주석, `ws/handlers/flee.ts` JSDoc, `docs/specs/movement-rooms.md` §도망 경로·§제약사항)을 고친다. 이동 게이트 동작, 도망 굴림·손실·도착 판정, 프로토콜은 바꾸지 않는다.

## Spec Reference
> Based on: `docs/topics/flee-exit-filters/spec.md`

## Story List

### [x] Story 1: 도망 후보 필터에 등반·무소지·성별·비행 조건 추가
- **Type**: tdd
- **Goal**: `isFleeCandidate`가 원본 2~6 조건을 원본 순서로 거르고, `runFlee`가 `gender`·`carriedWeight`를 이동 핸들러와 같은 출처로 실어 명령·자동 도주 두 경로가 함께 바뀐다.
- **Tasks**:
  - [x] T1.1 — Write failing filter tests for climb, naked, gender, flight in flee.test.ts
    - 파일: `packages/server/src/world/flee.test.ts`
    - 기존 `it.each(... D6 known-divergence)` 테스트(150-160행)를 삭제하고, 파일 상단의 로컬 상수 `XNAKED`·`XCLIMB`·`XDCLIM`·`XFLYSP`·`XFEMAL`·`XMALES`(28-34행)를 지운 뒤 `./moveGates.js`에서 import한다(`XCLIMB`·`XDCLIM`은 T1.3에서 export되므로 이 시점에는 import 오류로 RED). `PLEVIT`·`PFLYSP`는 `./hexFlags.js`, 남성 값은 `MOVE_GATE_MALE`을 import한다.
    - 기본 픽스처 `actor`에 `gender: undefined`, `carriedWeight: 0`을 더한다.
    - 다층 guard 원칙: 각 케이스의 출구는 검증 대상 비트 하나만 켜고(XCLOSD 없음), 이동자는 앞선 필터를 모두 통과하는 값(전투 중인 방, currentHour 12, 경비 몬스터 없음)을 쓴다. 출구 배열은 `[특수, 남]`으로 두어 거르면 `'남'`, 통과하면 `'특수'`가 선택됨을 본다.
    - 등반: XCLIMB·XDCLIM 각각 PLEVIT 없으면 `'남'`, `flags: flagsHex(PLEVIT)`면 `'특수'`.
    - 무소지: XNAKED에서 `carriedWeight: 1`이면 `'남'`, `carriedWeight: 0`이면 `'특수'`.
    - 성별: XFEMAL에서 `gender: MOVE_GATE_MALE`이면 `'남'`, `gender: 2`·`undefined`면 `'특수'`. XMALES에서 `gender: 2`·`undefined`면 `'남'`, `gender: MOVE_GATE_MALE`이면 `'특수'`.
    - 비행: XFLYSP에서 PFLYSP 없으면 `'남'`, `flags: flagsHex(PFLYSP)`면 `'특수'`.
    - 전부 걸러짐: `[XFLYSP 출구]` 하나뿐인 전투 방에서 PFLYSP 없으면 `{ kind: 'failed' }`이고 rng 호출 0회(`scriptedRng([])`).
    - 굴림 수: `[XFLYSP 출구, 남]`에서 rng가 `[100, 1]`이면 rng 호출 1회로 `'남'`이 선택된다(거른 출구는 굴리지 않는다).
  - [x] T1.2 — Write failing runFlee tests for gender and carried weight sourcing
    - 파일: `packages/server/src/ws/handlers/flee.runFlee.test.ts`
    - `setup`에 출구 flags·캐릭터 override·인벤토리를 받는 옵션을 더한다(기본값은 현 동작 유지). 출구 flags는 `exitFlags(...)`(`world/roomFixtures.testutil.js`), 무게 아이템은 `makeObjectInstance({ name: '돌', weight: 5 })`(`items/objectFixtures.testutil.js`)를 쓴다(이동 핸들러 테스트 선례).
    - 출구가 하나(`북`)뿐이고 전투 중인 방을 쓰며, 앞선 필터를 모두 통과한다.
    - XNAKED 출구 + 인벤토리 무게 5 → `events: [combat:flee{failed}]`, rng 미호출.
    - XNAKED 출구 + 착용(`equipped: true`) 무게 5 → `failed`(착용품 포함, D2).
    - XNAKED 출구 + 빈 인벤토리 → `fled` 방향 `북`.
    - XFEMAL 출구 + `gender: 1` 캐릭터 → `failed`. `gender` 미설정 캐릭터 → `fled`.
  - [x] T1.3 — Export XCLIMB and XDCLIM bit constants from moveGates.ts
    - 파일: `packages/server/src/world/moveGates.ts`
    - 신규 상수 블록(34-47행)에 비트 번호 순으로 `XCLIMB = 8`(mtype.h:537), `XDCLIM = 10`(mtype.h:539)을 JSDoc과 함께 둔다. JSDoc에는 도망 후보 필터가 쓰고 이동 등반 게이트(#199)가 재사용할 값임을 적는다.
    - mtype.h 비트 번호는 `legacy/muhan/util/ed/mtype.h:529-548`에서 확인한다.
    - 이동 게이트 배열·`passStub` 등반 항목은 바꾸지 않는다.
  - [x] T1.4 — Add gender and carriedWeight to FleeActor and filter in original order
    - 파일: `packages/server/src/world/flee.ts`
    - `FleeActor`에 `readonly gender: number | undefined`, `readonly carriedWeight: number`를 더하고 필드 JSDoc을 `MoveGateActor`와 같은 의미로 적는다(`=== MOVE_GATE_MALE`만 남성, 미설정은 남성 아님 / `carryState().weightCarried` = 오라클 `weight_ply`).
    - import: `./moveGates.js`에서 `MOVE_GATE_MALE`·`XCLIMB`·`XDCLIM`·`XFEMAL`·`XFLYSP`·`XMALES`·`XNAKED`, `./hexFlags.js`에서 `PFLYSP`·`PLEVIT`.
    - `isFleeCandidate`의 XCLOSD 검사 뒤, XINVIS 검사 앞에 원본 순서로 넣는다: 등반(`(XCLIMB || XDCLIM) && !PLEVIT`) → 무소지(`XNAKED && carriedWeight > 0`) → XFEMAL && 남성 → XMALES && !남성 → 비행(`XFLYSP && !PFLYSP`). 함수가 50줄을 넘거나 분기가 길어지면 판정 하나를 지역 헬퍼(예: `isBodyBlocked`)로 뺀다.
    - `isFleeCandidate` JSDoc의 "(D6 제외)" 문구를 원본 1~8 전체 이식으로 고친다.
  - [x] T1.5 — Pass gender and carriedWeight from runFlee like the move handler
    - 파일: `packages/server/src/ws/handlers/flee.ts`
    - `import { carryState } from '../../items/carryState.js'`를 더하고, `selectFleeExit` 입력 actor에 `gender: character.gender`, `carriedWeight: carryState(live, flags).weightCarried`를 싣는다. `flags`는 이미 1회 합성한 값을 재사용한다(재합성 금지).
    - (3) 단계 주석 "G3a 후보 필터"에 무게·성별 출처를 한 줄 덧붙인다.
  - [x] T1.6 — Rewrite D6 known-divergence text in flee.ts header and handler JSDoc
    - `world/flee.ts` 헤더: 출구 루프 1번의 필터 목록(16행)에 등반·무소지·성별·비행을 원본 순서로 넣고, known-divergence 목록에서 D6 항목(28-30행)을 지운다. 다른 D 번호(D2·D8·D9·D16)는 그대로 둔다.
    - `ws/handlers/flee.ts` `createFleeHandler` JSDoc 234행("후보 필터 범위(등반·무소지·성별·비행 미적용)는 ... D6 known-divergence를 따른다")을 후보 필터가 원본 조건(등반·무소지·성별·비행 포함)을 모두 적용한다는 서술로 바꾼다.
  - [x] T1.7 — Run server type-check, lint, and tests until green
- **Completion Criteria**:
  - [x] `world/flee.ts`의 다른 known-divergence 항목(D2·D8·D9·D16)이 그대로 남아 있다(`grep -nE 'D(2|8|9|16):' packages/server/src/world/flee.ts`가 네 항목을 모두 출력)
  - [x] `pnpm --filter server exec vitest run src/world/flee.test.ts src/ws/handlers/flee.runFlee.test.ts` 가 통과하고, T1.1·T1.2의 신규 케이스(등반 2종·무소지·성별 XFEMAL/XMALES·비행·전부 걸러짐·굴림 수, runFlee 무소지 3종·성별 2종)가 모두 포함된다
  - [x] T1.1·T1.2의 신규 테스트가 T1.3~T1.5 구현 전에 실패했음을 Story 보고서에 기록한다(RED 확인)
  - [x] 각 신규 필터 테스트가 앞선 필터(XCLOSD·투명·비밀·NOSEE·시간·경비)를 모두 통과하는 입력을 쓴다(다층 guard 원칙 — 출구는 검증 대상 비트만 켬, 전투 중 방, currentHour 12, 경비 몬스터 없음)
  - [x] `grep -n "D6" packages/server/src/world/flee.ts packages/server/src/world/flee.test.ts packages/server/src/ws/handlers/flee.ts` 가 exit 1, 출력 없음
  - [x] `grep -nE "^const X(NAKED|CLIMB|DCLIM|FLYSP|FEMAL|MALES) =" packages/server/src/world/flee.test.ts` 가 exit 1, 출력 없음(로컬 상수 제거, moveGates에서 import)
  - [x] `grep -nE "export const X(CLIMB = 8|DCLIM = 10)" packages/server/src/world/moveGates.ts` 가 두 줄을 출력한다
  - [x] `isFleeCandidate` 본문의 검사 순서가 XCLOSD → 등반 → XNAKED → XFEMAL → XMALES → XFLYSP → XINVIS → XSECRT → XNOSEE → 시간 → 경비다(파일을 읽어 확인)
  - [x] `runFlee`가 `composeCharacterFlags`를 한 번만 호출하고 그 `flags`로 `carryState(live, flags).weightCarried`를 계산한다(`grep -c "composeCharacterFlags(" packages/server/src/ws/handlers/flee.ts` 출력 `1`)
  - [x] 이동 게이트 동작 보존: `pnpm --filter server exec vitest run src/world/moveGates.test.ts src/ws/handlers/move.test.ts` 통과, `MOVE_DEPARTURE_GATES`의 `'등반'` 항목은 여전히 `passStub`이다
  - [x] 자동 도주 경로 보존: `pnpm --filter server exec vitest run src/ws/autoFleeWiring.test.ts src/ws/fleeLiveWorld.integration.test.ts src/ws/handlers/flee.test.ts` 통과
  - [x] `pnpm --filter server type-check`, `pnpm --filter server lint`, `pnpm --filter server test` 가 모두 exit 0
- **Done**: 55530d11277eb5a797ea1d9075c9b57420949c27
- **Commit**: `feat(server): 도망 후보 필터에 등반·무소지·성별·비행 조건을 더한다`
  ```
  원본 flee()의 출구 루프처럼 닫힘 뒤·투명 앞에서 XCLIMB/XDCLIM(PLEVIT 없음),
  XNAKED(소지 무게 > 0), XFEMAL/XMALES(성별), XFLYSP(PFLYSP 없음) 출구를
  후보에서 뺀다. 성별·소지 무게는 이동 핸들러와 같은 출처로 실어 명령과
  자동 도주가 함께 바뀐다. 등반 비트 상수는 moveGates.ts에 둔다.
  ```

### [ ] Story 2: movement-rooms 기준 스펙의 도망 필터 서술 갱신
- **Type**: config
- **Goal**: `docs/specs/movement-rooms.md`의 §도망 경로와 §제약사항이 새 후보 필터와 입력 shape을 서술하고 D6 known-divergence 서술이 남지 않는다.
- **Tasks**:
  - [ ] T2.1 — Update selectFleeExit input shape and filter list in 도망 경로 section
    - 파일: `docs/specs/movement-rooms.md` §도망 경로(95행~)
    - 99행 입력 shape을 `actor: { characterId, class, flags, gender, carriedWeight, dexterity }`로 고친다.
    - 101행 제외 조건 목록을 원본 순서로 다시 쓴다: `XCLOSD` → 등반(`XCLIMB`·`XDCLIM` + `PLEVIT` 없음) → 무소지(`XNAKED` + 소지 무게 > 0) → 성별(`XFEMAL` + 남성, `XMALES` + 남성 아님) → 비행(`XFLYSP` + `PFLYSP` 없음) → `XINVIS` → `XSECRT`·`XNOSEE`·시간·경비. 이동 게이트와 판정식이 같다는 점과 등반은 낙상 없는 단순 제외라는 점(이동 등반 게이트 13과 다름)을 한 문장으로 적는다.
    - 118행 실행 순서 1단계에 `gender`(라이브 문서)·`carriedWeight`(같은 flags로 계산한 `carryState(live, flags).weightCarried`, 착용품 포함)를 싣는다는 서술을 더한다.
  - [ ] T2.2 — Remove the flee filter known-divergence bullet from 제약사항
    - 291행 "도망 후보 필터 범위(known-divergence)" 항목을 지운다. 등반 이동 게이트 stub(280행)·#199 서술은 그대로 둔다.
- **Completion Criteria**:
  - [ ] `grep -n "도망 후보 필터 범위" docs/specs/movement-rooms.md` 가 exit 1, 출력 없음
  - [ ] `grep -n "gender, carriedWeight, dexterity" docs/specs/movement-rooms.md` 가 §도망 경로의 `selectFleeExit` 입력 줄을 출력한다
  - [ ] §도망 경로 제외 조건 목록에 `XCLIMB`·`XDCLIM`·`PLEVIT`·`XNAKED`·`XFEMAL`·`XMALES`·`XFLYSP`·`PFLYSP`가 원본 순서(XCLOSD 뒤, XINVIS 앞)로 등장한다(파일을 읽어 확인)
  - [ ] 이동 게이트 서술 보존: 등반(13) stub 행과 280행 "강제 게이트 13종" 항목이 바뀌지 않는다(`git diff docs/specs/movement-rooms.md`에 해당 줄 변경 없음)
- **Commit**: `docs(specs): 도망 후보 필터의 등반·무소지·성별·비행 조건을 반영한다`
