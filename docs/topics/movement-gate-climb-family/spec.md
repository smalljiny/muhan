# 이동 게이트 — 등반·패거리결혼 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: mario
**Issue**: #199

> **Scope**: 이동 게이트 표에 stub으로 남은 등반(13)과 패거리결혼(18~20)을 원본 `move()`의 판정·굴림·피해·문구대로 강제한다. 등반은 거부가 아니라 낙상 굴림·피해·사망을 일으키는 부수효과 단계이고, 패거리결혼은 도착 방 플래그를 보는 거부 게이트다. 도망 후보 필터와 이동 게이트가 각자 가진 몸 조건 판정을 공용 술어로 모은다.

## 1. Overview

### 1.1 Background

PR #286이 침묵·비행·성별·무소지를, PR #292(#288)가 도망 후보 필터를 원본대로 옮겼다. `world/moveGates.ts`에는 등반(`passStub`, 13)과 패거리결혼(`passStub`, 18·19·20)만 남았다. 기준 문서 `docs/specs/movement-rooms.md`는 등반을 "순수 predicate 배열에 넣을 수 없는 부수효과 단계"로 미뤄 두었다.

| 단계 | 원본 | 판정·문구 |
|---|---|---|
| 등반 | `move`(command2.c:443-465) | `(XCLIMB ∨ XREPEL) ∧ ¬PLEVIT`일 때만 본다(:443-444). `fall = (XDCLIM ? 50 : 0) + 50 − fall_ply`(:445-446). `mrand(1,100) < fall`이면 낙상(:448), `dmg = mrand(5, 15 + fall/10)`(:449, C 정수 나눗셈) |
| 낙상 사망 | 같은 곳 :450-455 | `hpcur ≤ dmg`면 본인 "당신은 죽음이 다가오는것같은 느낌이 듭니다.", hpcur=0, 방 "%M%j 구덩이에 떨어져서 죽었습니다.", `die(ply, ply)`, 이동 끝 |
| 낙상 부상 | 같은 곳 :457-463 | `hpcur −= dmg`, 본인 "당신은 구덩이에 떨어져서 %d 만큼의 상처를 입었습니다", 방 "%M%j 구덩이에 떨어졌습니다.". `XCLIMB`면 이동 끝(추가 문구 없음), `XREPEL`만이면 이동을 이어 간다 |
| `fall_ply` | player.c:1270-1281 | `bonus[dex]*5 + Σ(착용 슬롯 아이템 중 OCLIMB(16, mtype.h:492)) pdice*3` |
| 패거리(18) | command2.c:526-529 | 도착 방 `RFAMIL`(37) ∧ 이동자 ¬`PFAMIL` → "그곳에는 패거리 가입자만 갈 수 있습니다. ". class 면제 없음 |
| 패거리 전용(19) | :530-533 | class < DM(12) ∧ `RONFML`(38) ∧ `daily[DL_EXPND].max ≠ room.special` → "그곳은 당신이 갈수 없는 곳입니다." |
| 결혼(20) | :534-549 | class < DM ∧ `RONMAR`(40) ∧ `daily[DL_MARRI].max ≠ room.special`이면 초대 파일 `invite/invite_<special>`의 이름 10개를 보고(:536-546), 없으면 "그곳은 사유지입니다." |
| 도망 등반 | `flee`(command7.c:42-43) | `(XCLIMB ∨ XDCLIM) ∧ ¬PLEVIT`면 후보 제외. 낙상 없음 — 포트에 이미 있다 |

상수: `XCLIMB` 8·`XREPEL` 9·`XDCLIM` 10(mtype.h:537-539), `RFAMIL` 37·`RONFML` 38·`RONMAR` 40(:338·339·341), `PFAMIL` 55(:400), `DM` 12(:105). 기준 데이터: 등반 출구 3개(방 121 `우물` XREPEL, 방 149 `위` XCLIMB, 방 791 `밑` XDCLIM만), OCLIMB 아이템 8종, `RFAMIL` 방 60·`RONFML` 33·`RONMAR` 107곳. `rooms.json`에는 `special`이 있으나 `RoomNode`에는 아직 없다.

### 1.2 Purpose

#199의 남은 게이트를 모두 강제해 이동 게이트 표에서 stub을 없애고 이슈를 닫는다.

### 1.3 Mergeable Unit Check

| Criterion | 판단 |
|---|---|
| Independently deployable | 예. 게이트 두 종을 강제하고 이벤트 두 개를 더한다. 기존 이벤트·게이트 순서는 그대로다 |
| Independently revertible | 예. 되돌리면 두 단계가 stub으로 돌아갈 뿐 다른 기능은 영향이 없다 |
| Independent of other PRs | 예. 병렬 토픽과는 `PROTOCOL_VERSION`·`events.ts` 유니온 목록만 겹친다 |
| Coupling Rationale | 목표 1(등반)과 2(패거리결혼)는 각각 배포할 수 있으나, 같은 게이트 표·같은 기준 문서 절을 고치고 목표 2가 작아(술어 3개 + 방 필드 1개) 나누면 검증·문서 갱신만 두 번이 된다. 목표 3(술어 통합)은 목표 1이 등반 술어를 새로 만들 때 함께 정리하는 일이라 따로 떼지 않는다 |

## 2. Goals

1. **등반 단계**: 출발 측 게이트(1b~12) 통과 뒤, 은신 유지 단계(14) 앞에서 원본 판정·굴림·피해·사망·문구대로 낙상을 처리한다. `XCLIMB` 낙상은 이동을 멈추고, `XREPEL` 낙상은 피해만 남기고 이동을 이어 간다.
2. **패거리결혼 게이트**: 목적지 측 정원(17) 뒤에 패거리(18)·패거리 전용(19)·결혼(20)을 원본 순서·class 면제·문구대로 거부한다.
3. **몸 조건 술어 통합**: 무소지·성별·비행 판정을 `isTimeBlocked` 선례처럼 boolean 술어로 뽑아 이동 게이트와 도망 `isBodyBlocked`가 함께 쓴다. 등반은 이동(`XCLIMB ∨ XREPEL`, 낙상)과 도망(`XCLIMB ∨ XDCLIM`, 단순 제외)의 판정식이 원본에서 달라 이름이 다른 두 술어로 둔다.
4. **와이어**: 본인 `world:fell`·관찰자 `world:fellObserved`를 더하고 클라이언트가 원본 문구로 그린다. `PROTOCOL_VERSION`을 다음 값으로 올린다; 병렬 토픽과 충돌하면 나중에 병합하는 쪽이 한 번 더 올린다.

## 3. Architecture

### 3.1 등반 단계 (서버)

- `world/climb.ts`(신규, 순수): `fallResistance(dexterity, inventory)` = `bonusOf(dex)*5 + Σ(equipped ∧ OCLIMB) pdice*3`(`bonusOf`는 tryMove.ts:181 선례, `equipped`는 carryState.ts:53). `resolveClimb({exit, flags, hpCurrent, fallResistance}, rng)` → `ClimbOutcome = {kind:'none'} | {kind:'hurt', damage, halts} | {kind:'died'}`. 굴림은 `rng(1,100) < fall` 1회, 낙상이면 `rng(5, 15 + trunc(fall/10))` 1회다. `fall ≤ 1`이어도 원본처럼 굴린다.
- 상수: `XREPEL = 9`는 `moveGates.ts`의 `XCLIMB`·`XDCLIM` 옆(moveGates.ts:40-45), `OCLIMB = 16`은 object flag 비트 절 `world/hexFlags.ts`(:171-213, `ONOTAK = 17` 앞)에 둔다. 출발 측 배열의 `등반` stub(moveGates.ts:357)을 빼고, `MOVE_GATE_ORDER`에는 `등반`을 은신과 같은 비거부 단계로 남긴다.
- `tryMove.ts`: 출발 측 게이트(:281-282) → **등반 단계** → 은신 단계(:285) → 목적지 측 게이트(:288-289). `TryMoveDeps`에 `climbRng`와 `applyFall(actor, outcome)`(기본 no-op, `noopReleaseStealth` 선례 :125)을 더한다. `applyFall`은 `outcome.kind ≠ 'none'`일 때 출발 방 점유 중(leave 방송 前) 1회 불린다. `TryMoveActor`(:60-63)에 `hpCurrent`·`fallResistance`를 더한다. 현재 결과는 `{ok:false; reason; stealth}` 하나라(:132-134) 모든 실패가 `error{rule_rejected}`가 되므로 판별 유니온으로 바꾼다(유일한 호출자 move.ts:104):

  ```ts
  type TryMoveResult =
    | { ok: true;  arrivedRoom: RoomNode; stealth: MoveStealthOutcome; fall: ClimbOutcome }          // none | hurt{halts:false}
    | { ok: false; kind: 'rejected'; reason: string; stealth: MoveStealthOutcome; fall: ClimbOutcome } // 게이트 거부
    | { ok: false; kind: 'fell'; fall: { kind: 'hurt'; damage: number; halts: true } | { kind: 'died' }; stealth: 'not-hidden' }
  ```
  `fell`은 은신을 굴리지 않는다. `XREPEL` 낙상 뒤 목적지 측 거부는 `rejected{fall: hurt}`이고 피해는 남는다(원본 순서).
- **HP 출처·동기화(combatRegistry 계약)**: 세션 중 HP 권위는 `PlayerCombatState.hpCurrent`다(health-pulse 입력 healthPulseWiring.ts:253, 도망 flee.ts:86-87). 핸들러는 라이브 엔트리 조회(move.ts:81) 직후 `combatRegistry.get(id)`를 읽어 `TryMoveActor.hpCurrent`에 싣는다. 엔트리가 없을 때는 등반 판정이 걸리는 출구(`(XCLIMB ∨ XREPEL) ∧ ¬PLEVIT`)로 가는 이동만 라이브 미등록과 같이 `error{internal}`로 격리하고(move.ts:82-84), 그 밖의 이동은 `hpCurrent` 없이 지금처럼 진행한다(기존 이동 경로·테스트에 영향 없음). 어느 경우에도 상태를 새로 만들지 않는다 — 등록·제거는 place/release가 라이브 엔트리와 짝으로 한다(liveWorldWiring.ts:540·553-554, refreshCombatState.ts:21-22).
- `applyFall` 구현(`ws/climbFall.ts` 신규): 같은 id로 전투상태를 다시 얻어 (a) 부상: `state.hpCurrent -= damage` in-place(playerState.ts:20-21 carve-out, healthPulseWiring.ts:266 선례) → 라이브 재조회 → `applyVitals(live.character, state)` 등록·마킹(healthPulseWiring.ts:212-225 선례) → 관찰자 `world:fellObserved{died:false}`. 전투상태를 줄이지 않으면 다음 pulse·전투가 라이브 문서를 덮어 피해가 사라진다. (b) 사망: `state.hpCurrent = 0` → 관찰자 `world:fellObserved{died:true}`. 되쓰기·마킹은 하지 않는다(사망 seam이 부활 문서를 마킹, healthPulseWiring.ts:58-60).
- **낙상 사망 송신 순서(방식 b)**: 핸들러에서 반환 이벤트는 핸들러가 끝난 뒤 송신되므로(router.ts:61-63) 사망 통지를 핸들러 안에서 push하면 반환값 `world:fell`이 뒤에 간다. 그래서 `fell{died}`면 핸들러가 순서대로 ① `sendToCharacter(world:fell{died})` ② `firePlayerDeath(state, 출발 방, now)`(killer 없음, DoT 선례 healthPulseWiring.ts:170) ③ 부활 알림 ④ `inventory:snapshot{death}` ⑤ 사망한 방 `world:room` ⑥ `character:stats`를 실행하고 `undefined`를 반환한다. ②~⑥은 `handleDeath`(healthPulseWiring.ts:160-194)를 `ws/playerDeathNotice.ts`로 뽑은 공용 헬퍼로 두 경로가 함께 쓴다. 출발 방은 `tryMoveDeps.resolveRoom(live.character.currentRoom)`이다(tryMove.ts:82).
- **조립**: `MoveHandlerDeps`(move.ts:26-34)에 `fall: MoveFallDeps`(`liveRegistry` get·register, `combatRegistry` get, `firePlayerDeath`, `sendToCharacter`, `sendToRoom`, 부활 알림 의존, `logger`)를 더한다. `liveWorldWiring.ts`(797줄, moveDeps :592-599는 사망 seam :656보다 앞)는 타입 주석만 `MoveBaseDeps = Omit<MoveHandlerDeps,'fall'>`로 바꾸고 줄을 늘리지 않는다. `ws/moveWiring.ts`(신규, `fleeWiring.ts:14-29` 선례)의 `createMoveDeps(base, attackDeps)`가 `attackDeps`(사망 seam 스프레드, combatCommandDeps.ts:53)에서 같은 인스턴스를 받아 `fall`과 `tryMoveDeps.applyFall`을 채우고, `commandRegistryDeps.ts:60`이 이를 쓴다. `fleeWiring`·`itemUse`·`info`는 base를 그대로 받는다.
- 응답 순서: 부상·중단 `[world:fell, character:stats]`(error 없음), 부상·통과 `[world:fell, character:stats, (world:stealthFailed), world:room]`, 부상 뒤 목적지 거부 `[world:fell, character:stats, (world:stealthFailed), error]`, 사망은 위 ①~⑥ push 후 반환 없음. `character:stats`는 되쓰기 뒤 재조회 문서로 만든다.

### 3.2 패거리결혼 게이트 (서버)

- `RoomNode`에 선택 필드 `special?: number`를 더하고 `loadWorldGraph`가 `raw.special ?? 0`으로 채운다(`lolevel` 선례, 소비자는 `?? 0`).
- `moveGates.ts`: `RFAMIL`·`RONFML`·`RONMAR` 상수, `MOVE_GATE_CLASS.DM = 12`, `MoveGateActor.familyId`(`family?.id ?? 0` = 원본 `daily[DL_EXPND].max`)를 더한다. `PFAMIL`은 합성 flags에서 읽는다. 목적지 측 배열의 `패거리결혼` stub을 `패거리`·`패거리전용`·`결혼` 세 항목으로 바꾼다.
- 결혼 번호와 초대 목록은 포트에 없다. 결혼 번호는 원본 미혼 기본값 0으로 보고, 초대 목록은 원본의 "초대 파일 없음" 갈래로 본다(D4).
- 문구는 모듈 관례대로 끝의 마침표(·공백)를 뺀다: "그곳에는 패거리 가입자만 갈 수 있습니다", "그곳은 당신이 갈수 없는 곳입니다", "그곳은 사유지입니다".

### 3.3 와이어·클라이언트

- `world:fell{outcome: {kind:'hurt', damage:int≥1} | {kind:'died'}}` — 이동하는 본인에게만. `world:fellObserved{actor: occupantRef, died: boolean}` — 출발 방의 본인 뺀 점유자에게, `world:hideObserved`와 같은 투명 필터로. 둘 다 상태 이벤트라 correlationId가 없다.
- `describeEvent.ts`: 본인 "당신은 구덩이에 떨어져서 {damage} 만큼의 상처를 입었습니다"·"당신은 죽음이 다가오는것같은 느낌이 듭니다.", 관찰자 "{name}이(가) 구덩이에 떨어졌습니다."·"{name}이(가) 구덩이에 떨어져서 죽었습니다."(`%M%j` 조사는 `이(가)` 병기 선례).

- **조립 메모(계획에서 확정)**: `createMoveDeps`는 `base.tryMoveDeps`의 `broadcastLeave`·`broadcastJoin`을 묶어 `revival.presence`로 넘긴다(`AttackHandlerDeps.presence`는 `broadcastVisibility`만 가져 넓히지 않는다). `TryMoveDeps`의 `climbRng`·`applyFall`은 `liveWorldWiring.ts` 줄 수를 늘리지 않도록 `MoveBaseDeps`에서 빼고 `createMoveDeps`가 `attackDeps.rng`와 함께 채운다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 등반 위치 | 게이트 배열 밖, 출발 측과 은신 사이의 부수효과 단계 | 원본은 거부가 아니라 피해·사망을 일으키고 은신 굴림보다 앞이다. 은신 단계(#247 D9)와 같은 구조로 게이트 배열의 순수성을 지킨다 |
| D2 낙상 사망 | health-pulse와 같은 사망 seam·통지 순서를 공용 헬퍼로 재사용, killer 없음 | 원본 `die(ply, ply)`는 자기 사망이다. 비전투 사망 경로가 이미 하나 있어 새 경로를 만들면 사망 처리 원자성 보장이 갈린다 |
| D3 중단 응답 | `XCLIMB` 낙상 중단은 `error`를 보내지 않고, `TryMoveResult`에 `kind:'fell'` 갈래를 둔다 | 원본은 낙상 문구 뒤 아무 문구 없이 끝난다. 현재 결과 형태(tryMove.ts:132-134)로는 모든 실패가 `rule_rejected`가 되어 거부 문구를 지어내게 된다 |
| D4 결혼·초대 | 결혼 번호 0, 초대 목록 없음으로 판정 | 포트에 결혼·초대 시스템(E7 #37)이 없다. 원본 미혼 플레이어의 값과 파일 없음 갈래가 곧 이 값이라 판정식은 그대로 두고 입력만 기본값이다. 결과적으로 `special = 0`인 결혼 방은 통과, 그 밖은 DM 미만 거부다 |
| D5 패거리 번호 | `family?.id ?? 0` | `character-flags.md`가 `family: {id}`를 PFAMIL과 `DL_EXPND` 번호로 정했다. 가입 대기(PRDFML) 중 번호는 포트에 없어 0이다 |
| D6 도망 등반 | 바꾸지 않는다 | 원본 도망은 `XCLIMB ∨ XDCLIM` 단순 제외(command7.c:42)이고 포트가 이미 그대로다. 이동의 `XREPEL`·낙상을 도망에 넣으면 원본과 달라진다 |
| D7 술어 통합 범위 | 무소지·성별·비행만 공용 술어, 등반은 두 술어 | 앞의 셋은 판정식이 같고, 등반은 원본에서 플래그 조합이 다르다 |
| D8 XDCLIM 단독 출구 | 이동에서는 등반 단계를 타지 않는다 | 원본 이동 조건은 `XCLIMB ∨ XREPEL`이고 XDCLIM은 난도 가산만 한다(방 791 `밑`은 이동 자유, 도망 후보에서는 제외) |
| D9 PROTOCOL_VERSION | 다음 값으로 올린다 | 서버 이벤트 유니온에 두 갈래가 생긴다 |
| D10 사망 송신 순서 | 방식 (b): `applyFall`은 HP·관찰자 통지만 하고, 핸들러가 `world:fell{died}`를 `sendToCharacter`로 먼저 push한 뒤 사망 seam·통지를 실행하고 `undefined`를 반환 | 반환 이벤트는 핸들러 종료 뒤 송신되어(router.ts:61-63) push된 사망 통지보다 늦다. (a)처럼 반환값으로 `fell`을 보내려면 사망 통지를 핸들러 밖으로 미루는 새 지연 경로가 필요하다. (b)는 핸들러 한 곳만 바꾸고, `firePlayerDeath`가 tryMove가 중단된 뒤에 불려 부활 이동(점유 재배치)이 tryMove의 출발 방 처리와 겹치지 않는다 |
| D11 HP 출처·동기화 | `PlayerCombatState.hpCurrent`를 읽고 낙상 부상도 in-place로 깎은 뒤 `applyVitals`로 라이브 문서에 되쓴다. 전투상태가 없으면 등반 판정이 걸리는 이동만 `error{internal}`, 그 밖의 이동은 영향 없음 | health-pulse가 전투상태를 입력으로 삼고(healthPulseWiring.ts:253) 결과를 전투상태에 먼저 쓴 뒤 문서로 되쓴다(:266, :212-225). 라이브 문서만 깎으면 다음 pulse·전투가 전투상태 값으로 덮어 피해가 사라진다. 전투상태는 place/release가 라이브 엔트리와 짝으로 관리하므로(liveWorldWiring.ts:540·553-554) 없는 것은 불변식 위반이고, 새로 만들지 않는 선례(refreshCombatState.ts:21-22)를 따른다 |
| D12 의존 조립 위치 | `ws/moveWiring.ts`가 `attackDeps`에서 `fall` 의존을 합성, `liveWorldWiring.ts`는 타입 주석만 변경 | `liveWorldWiring.ts`가 797줄로 800줄 상한에 닿았고, moveDeps(:592)가 사망 seam(:656)보다 먼저 만들어진다. 도망 의존 합성(fleeWiring.ts:14-29)과 같은 방식이다 |

## 5. Non-goals

- 원본 `go`(command6.c:76)·`sneak`(command10.c:17) 안의 등반 사본 — 포트에 그 명령이 없다(`movement-rooms.md`).
- 결혼·초대·패거리 가입 명령과 상태 영속화, 패거리 해체 검사(E7 #37).
- 인접 방 엿보기의 `RONMAR`·`RONFML` 차단(command2.c:80) — 봐(대상) 토픽 범위.
- 추종자·몬스터 추격, 원본 주석 처리된 넘어짐 굴림(command2.c:372-384).
- `packages/port`·`data/world` 변경.

## 6. Open Questions

없음. 초안의 두 질문은 다음과 같이 정했다.

- 낙상 피해에 이동 대기·전투 상태 같은 다른 부수효과는 넣지 않는다. 원본(`command2.c:443-465`)에 없다.
- 관찰자 통지(`world:fellObserved`)는 포트 관찰자 통지 관례를 따라 `world:hideObserved`와 같은 수신자 필터(투명 필터 포함)를 쓴다. 원본 `broadcast_rom`에는 투명 필터가 없지만, 같은 방 관찰 이벤트끼리 수신 범위가 달라지는 것을 피한다. 이 차이는 기준 문서의 의도된 차이로 적는다.

## 7. Related Documents

- 원본 `legacy/muhan/src/command2.c:284`(move)·`:443-465`·`:526-549`, `command7.c:19`(flee)·`:42-43`, `player.c:1270`(fall_ply), `mtype.h:105·153-154·338-341·400·492·537-539`, `command11.c:559·636`(패거리 번호)
- `docs/specs/movement-rooms.md`(게이트 표·D-등반 제외·도망 경로), `docs/specs/character-flags.md`(family), `docs/specs/combat.md`(사망 seam), `docs/specs/transport-protocol.md`
- `packages/server/src/world/moveGates.ts`·`tryMove.ts`·`flee.ts`·`worldGraph.ts`, `world/hexFlags.ts`, `ws/handlers/move.ts`·`flee.ts`, `ws/healthPulseWiring.ts`·`refreshCombatState.ts`·`fleeWiring.ts`·`commandRegistryDeps.ts`·`liveWorldWiring.ts`, `ws/router.ts`, `combat/applyVitals.ts`·`playerState.ts`, `packages/shared/src/protocol/events.ts`, `packages/client/src/components/describeEvent.ts`
- GitHub #199, PR #286, PR #292(#288)

## 8. Test Strategy

- 단위(`climb.test.ts`): 등반 출구 조합별 발동(XCLIMB·XREPEL 발동, XDCLIM 단독 미발동, XDCLIM 가산 +50), PLEVIT 면제, `fallResistance`(dex 보너스·OCLIMB 착용품만·미착용 제외), 굴림 경계(`< fall` strict), 피해 범위 `[5, 15 + trunc(fall/10)]`, `hpCurrent ≤ dmg` 사망 경계. 피해 범위는 fast-check property로 고정한다.
- 단위(`moveGates.test.ts`): 패거리(class 면제 없음)·패거리 전용(DM 면제, `familyId = special = 0` 통과)·결혼(`special = 0` 통과, 그 밖 DM 미만 거부) 판정·문구·순서. 단계 이름 순서 테스트 갱신.
- 단위(`tryMove.test.ts`): 등반이 무소지 뒤·은신 앞인지, XCLIMB 낙상 시 은신 굴림 0회, XREPEL 낙상 뒤 목적지 거부에서 피해 유지, `applyFall` 1회 호출 시점(출발 방 점유 중), 결과 갈래(`rejected`·`fell`)와 `fall` 값.
- 회귀(`flee.test.ts`): 술어 통합 뒤 기존 도망 후보 테스트가 그대로 통과한다.
- 핸들러·통합: 응답 순서 4갈래, 관찰자 통지 수신 범위, 낙상 사망 송신 순서 `world:fell{died}` → 부활 알림 → `inventory:snapshot{death}` → `world:room` → `character:stats`와 반환 없음(`healthPulseLiveWorld` 선례), 부상 뒤 전투상태 `hpCurrent`·라이브 문서·마킹 동기화(다음 pulse가 피해를 되돌리지 않음), 전투상태 없을 때 `error{internal}`.
- 프로토콜·클라이언트: 두 이벤트 스키마 테스트, `PROTOCOL_VERSION` 테스트, `describeEvent` 문구 테스트. 로더의 `special` 적재 테스트.
