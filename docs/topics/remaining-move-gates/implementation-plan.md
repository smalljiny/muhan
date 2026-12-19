# Implementation Plan: remaining-move-gates

## Overview
`world/moveGates.ts`의 출발 측 게이트 배열에서 항상 통과하던 stub 네 행(침묵 2·비행 6·성별 10·11·무소지 12)을 원본 `command2.c` `move()`(357-444행) 판정과 문구로 강제한다. 침묵·비행은 이동자 `flags`만 읽으므로 기존 입력으로 바로 강제하고(Story 1), 성별·무소지는 `MoveGateActor`·`TryMoveActor`에 `gender`·`carriedWeight`를 더해 이동 핸들러가 라이브 문서와 `carryState`에서 싣게 한 뒤 강제한다(Story 2). 마지막으로 기준 문서 `docs/specs/movement-rooms.md`의 stub 표기를 고친다(Story 3). 게이트 순서·이름(`MOVE_GATE_ORDER`)과 와이어 프로토콜은 바뀌지 않으며, 등반(13)·패거리결혼(18~20)은 stub으로 남는다.

## Spec Reference
> Based on: `docs/topics/remaining-move-gates/spec.md`

## Story List

### [x] Story 1: 침묵·비행 게이트 강제
- **Type**: tdd
- **Goal**: 이동자 flags의 PSILNC와, XFLYSP 출구에서 PFLYSP가 없는 이동자를 원문으로 거부한다.
- **Tasks**:
  - [x] T1.1 — Write failing tests for silenceGate and flightGate in moveGates.test.ts
    - `silenceGate`: `withActor({ flags: flagsHex(PSILNC) })` → `{ ok: false, reason: '당신은 움직일수 없습니다' }`, 플래그 없음 → `{ ok: true }`.
    - `flightGate`: `makeExit([XFLYSP])` + PFLYSP 없음 → `{ ok: false, reason: '그 쪽으로는 날아서 가야 될것 같군요' }`, `makeExit([XFLYSP])` + `flagsHex(PFLYSP)` → 통과, XFLYSP 없는 출구 + PFLYSP 없음 → 통과.
    - 배열 순서 검증: `evaluateMoveGates`에 PSILNC 이동자 + 전투 중 출발 방을 주면 침묵 문구가 먼저 나온다(침묵 2가 전투 3보다 앞). XFLYSP 출구 + XNGHTO 낮 시각이면 비행 문구가 먼저 나온다(비행 6이 시간 7보다 앞).
    - `XFLYSP === 11`을 단언한다(mtype.h:540).
  - [x] T1.2 — Add XFLYSP constant and silenceGate/flightGate predicates to moveGates.ts
    - `export const XFLYSP = 11`을 기존 XNGHTO 등 상수 블록에 둔다. `PSILNC`·`PFLYSP`는 `./hexFlags.js`에서 import한다.
    - `silenceGate`: `F_ISSET(input.actor.flags, PSILNC)`이면 거부(c2:362). `flightGate`: `hasFlag(input.exit.flags, XFLYSP) && !F_ISSET(input.actor.flags, PFLYSP)`이면 거부(c2:395).
    - JSDoc에 오라클 행 번호와 "문구 끝 마침표 제거" 관례를 적는다.
  - [x] T1.3 — Replace the 침묵 and 비행 passStub entries in MOVE_DEPARTURE_GATES
    - `name`은 `'침묵'`·`'비행'` 그대로 두고 `evaluate`만 바꾼다. 행 주석을 `// 2 PSILNC 강제`·`// 6 XFLYSP 강제`로 고친다.
  - [x] T1.4 — Rewrite the stub pass-through test to use a remaining stub bit
    - 기존 `순서-유지 stub 게이트` 케이스가 XFLYSP(11)로 stub 통과를 단언하므로, 남은 stub인 등반 출구 비트(XCLIMB=8)로 바꾼다(`makeExit([8, 18])` → `{ ok: true }`).
  - [x] T1.5 — Update the moveGates.ts header comment to list silence and flight as enforced
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/moveGates.test.ts` 통과(침묵·비행 거부·통과 케이스, 순서 케이스 포함)
  - [x] `MOVE_GATE_ORDER` 기존 순서 검증 테스트가 수정 없이 통과한다(게이트 이름·순서 보존)
  - [x] `grep -nE "name: '(침묵|비행)', evaluate: passStub" packages/server/src/world/moveGates.ts`가 exit 1, 출력 없음
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`·`pnpm --filter server test` 통과
- **Done**: 57419cef157026d48a65c9891d21713c7a17a095
- **Commit**: `feat(server): 이동 게이트에서 침묵·비행 조건을 원본대로 강제한다`
  ```
  침묵(PSILNC) 이동자와, 비행 전용 출구(XFLYSP)에서 PFLYSP가 없는 이동자를
  원본 move() 문구로 거부한다. 게이트 순서와 이름은 그대로다. (#199)
  ```

### [x] Story 2: 성별·무소지 게이트와 이동자 입력 확장
- **Type**: tdd
- **Goal**: 이동자 입력에 성별과 소지 무게를 싣고, XFEMAL·XMALES·XNAKED 출구를 원문으로 강제한다.
- **Tasks**:
  - [x] T2.1 — Write failing gate tests for genderGate and nakedGate in moveGates.test.ts
    - 중립 `actor`에 `gender: 1`(남성)·`carriedWeight: 0`을 더하고 기존 케이스가 그대로 통과하는지 확인한다.
    - `genderGate`: XFEMAL(12) 출구 + `gender: 1` → `'여성만 들어갈수 있습니다. 여탕인가~~'`(문구 그대로, 끝이 마침표가 아님). XFEMAL + `gender: 2`·`undefined` → 통과. XMALES(13) 출구 + `gender: 2` → `'남성만 들어갈수 있습니다'`, `gender: undefined` → 같은 거부, `gender: 1` → 통과.
    - `nakedGate`: XNAKED(7) 출구 + `carriedWeight: 1` → `'뭘 가지고는 들어갈수 없습니다'`, `carriedWeight: 0` → 통과, XNAKED 없는 출구 + `carriedWeight: 50` → 통과.
    - 순서 케이스: 출발 방에 MPGUAR 경비 몬스터가 있고 출구에 XPGUAR+XMALES가 있으면 여성 이동자에게 경비 문구가 먼저 나온다(경비 9 < 성별 10·11). XMALES+XNAKED를 함께 단 출구에 여성·소지 무게 > 0이면 성별 문구가 먼저 나온다(성별 < 무소지).
    - 상수 단언: `XNAKED === 7`·`XFEMAL === 12`·`XMALES === 13`, moveGates의 남성 로컬 상수 === `items/flags.ts`의 `MALE`(`MOVE_GATE_CLASS` 선례처럼 테스트만 `items/`를 import).
  - [x] T2.2 — Extend MoveGateActor with gender and carriedWeight and add the two predicates
    - `MoveGateActor`에 `readonly gender: number | undefined`·`readonly carriedWeight: number`를 더하고 JSDoc에 출처(라이브 문서 `gender`, `carryState(...).weightCarried` = 오라클 `weight_ply`)를 적는다.
    - `export const XNAKED = 7`·`XFEMAL = 12`·`XMALES = 13`과 남성 값 로컬 상수(`1`)를 moveGates.ts에 둔다(`items/` import 금지).
    - `genderGate`: XFEMAL && 남성이면 거부(c2:428), 이어서 XMALES && !남성이면 거부(c2:433). 남성 판정은 `gender === 1`, 미설정은 남성 아님.
    - `nakedGate`: `hasFlag(exit.flags, XNAKED) && actor.carriedWeight > 0`이면 거부(c2:438).
    - `MOVE_DEPARTURE_GATES`의 `'성별'`·`'무소지'` 행 `evaluate`만 바꾸고 주석을 `강제`로 고친다. `'등반'` 행은 passStub 그대로 둔다.
  - [x] T2.3 — Extend TryMoveActor and forward gender and carriedWeight in tryMove
    - `TryMoveActor`의 `Pick<MoveGateActor, ...>`에 `'gender' | 'carriedWeight'`를 더하고 JSDoc을 고친다.
    - `tryMove.ts`의 `gateInput.actor` 리터럴(현재 characterId·level·class·flags만 복사)에 두 필드를 추가한다.
  - [x] T2.4 — Supply gender and carriedWeight in the move handler actor
    - `ws/handlers/move.ts`에서 flags를 한 번 합성해 변수로 두고, `gender: live.character.gender`, `carriedWeight: carryState(live, flags).weightCarried`를 `moveActor`에 싣는다(`../../items/carryState.js` import). 핸들러 JSDoc의 "이동 게이트가 읽는 값" 설명에 성별·소지 무게를 더한다.
    - `tryMove`를 부르는 프로덕션 경로는 이 핸들러 하나다(`grep -rn 'tryMove(' packages/server/src --include='*.ts'` 기준. 도망은 `relocateOccupant`만 써 게이트를 타지 않는다).
  - [x] T2.5 — Update every TryMoveActor fixture to include gender and carriedWeight
    - `world/tryMove.test.ts`의 `GATE_STATS`, `world/worldRuntime.test.ts`의 `mover`, `world/e2eAttackRoute.test.ts`의 `tryMove(` 인자 리터럴에 `gender: 1`·`carriedWeight: 0`을 더한다.
  - [x] T2.6 — Add tryMove and move handler tests for the new inputs
    - `tryMove.test.ts`: XMALES 출구 + `gender: undefined` 이동자 → `ok: false`·`'남성만 들어갈수 있습니다'`, `gender: 1` → `ok: true`. XNAKED 출구 + `carriedWeight: 3` → 거부(gateInput 복사 누락을 잡는다).
    - `ws/handlers/move.test.ts`: 출발 방 출구에 XNAKED를 세팅하고 라이브 인벤토리에 무게 > 0 아이템이 있으면 `error{rule_rejected, '뭘 가지고는 들어갈수 없습니다'}`, 빈 인벤토리면 `world:room` 성공. 캐릭터 `gender: 1` + XFEMAL 출구 → `'여성만 들어갈수 있습니다. 여탕인가~~'` 거부, `gender` 미설정(기존 픽스처) + XFEMAL → 성공.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/moveGates.test.ts src/world/tryMove.test.ts src/ws/handlers/move.test.ts` 통과(성별·무소지 거부·통과·순서 케이스, 핸들러 배선 케이스 포함)
  - [x] moveGates 남성 로컬 상수와 `items/flags.ts` `MALE`이 같다는 단언 테스트가 통과한다
  - [x] `grep -n "items/" packages/server/src/world/moveGates.ts`가 exit 1, 출력 없음(게이트 모듈이 `items/`를 import하지 않는다)
  - [x] `grep -nE "evaluate: passStub" packages/server/src/world/moveGates.ts` 출력이 `'등반'`·`'패거리결혼'` 두 행뿐이다
  - [x] `MOVE_GATE_ORDER` 기존 순서 검증 테스트가 수정 없이 통과한다(게이트 이름·순서 보존)
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`·`pnpm --filter server test` 통과, `pnpm build` 성공
- **Done**: 413bb941cb69edceccca5c953d1e0d13393cfff1
- **Commit**: `feat(server): 이동 게이트에서 성별·무소지 출구를 원본대로 강제한다`
  ```
  이동자 입력에 성별과 소지 무게(weight_ply)를 더하고, 여탕·남탕 출구(XFEMAL·XMALES)와
  무소지 출구(XNAKED)를 원본 move() 문구로 거부한다. 남성 판정은 gender === 1이며
  미설정은 남성이 아니다. (#199)
  ```

### [ ] Story 3: 이동·방 기준 문서의 게이트 표기 갱신
- **Type**: config
- **Goal**: `docs/specs/movement-rooms.md`가 침묵·비행·성별·무소지를 강제 게이트로 기술하게 한다.
- **Tasks**:
  - [ ] T3.1 — Mark gates 2, 6, 10·11, 12 as enforced in the gate table of movement-rooms.md
    - `### 게이트 검사` 표에서 네 행의 처리를 `**강제**`, 대기 에픽을 `—`로 바꾼다. 등반(13)·패거리결혼(18·19·20) 행은 stub 그대로 둔다.
    - 표 아래에 입력 출처 한 문단을 더한다: 성별은 라이브 문서 `gender`(`=== 1`이 남성, 미설정은 남성 아님), 소지 무게는 `carryState`의 `weightCarried`(착용품 포함), 침묵·비행은 합성 flags의 PSILNC·PFLYSP.
    - 같은 문서에서 `TryMoveActor`·`MoveGateInput`을 설명하는 문장(입력 필드 나열)에도 `gender`·`carriedWeight`를 더한다.
  - [ ] T3.2 — Update enforced gate count and stub list across movement-rooms.md
    - 개요 문단·컴포넌트 배치 표의 `moveGates.ts` 행·제약사항 첫 항목의 "강제 게이트 9종"/"강제 9종"을 실제 강제 목록에 맞게 고치고, stub 목록을 등반 13·패거리결혼 18~20으로 줄인다.
  - [ ] T3.3 — Revise the flee candidate-filter known-divergence rationale
    - 제약사항의 "도망 후보 필터 범위" 항목은 근거가 "이동 게이트의 같은 조건이 stub이라 둘을 맞췄다"이다. 이동 게이트가 비행·성별·무소지를 강제하게 됐으므로, 도망 후보 필터는 이번 범위 밖으로 남는 known-divergence라고 근거를 고친다(필터 구현은 스펙 Non-goal).
- **Completion Criteria**:
  - [ ] `grep -nE '^\| (2|6|10·11|12) \|' docs/specs/movement-rooms.md` 출력의 네 행 모두 `**강제**`를 포함한다
  - [ ] `grep -nE '강제 (게이트 )?9종' docs/specs/movement-rooms.md`가 exit 1, 출력 없음
  - [ ] `grep -n 'stub이라 둘을 맞췄' docs/specs/movement-rooms.md`가 exit 1, 출력 없음
  - [ ] `grep -nE '^\| (13|18·19·20) \|' docs/specs/movement-rooms.md` 출력의 두 행 모두 `stub(pass)`를 포함한다(등반·패거리결혼 보존)
- **Commit**: `docs(specs): 이동 게이트 표에서 침묵·비행·성별·무소지를 강제로 고친다`
