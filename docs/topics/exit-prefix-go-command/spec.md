# 가·들어가 — 출구 접두·서수 이동 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #350

> **Scope**: 에픽 #206 "명령 어휘 이식"에서 어느 이슈도 맡지 않던 동사 `가`·`들어가`(원본 `go`, `global.c:297-298`)를 옮긴다. 출구를 이름 **접두**와 **서수**로 지목해(`find_ext`) 원본 `go`(`command6.c:76-356`)의 판정 순서·문구대로 이동한다. 서버는 기존 통합 이동 경로(`tryMove`)·출구 해석(`findExit`)·게이트 함수를 재사용하고 `go` 전용 순서·문구·공격 대기 단계만 더한다. 와이어는 명령 `world:go` 하나를 더하고(이벤트 신설 없음) `PROTOCOL_VERSION`을 merge-base develop 값 + 1로 올린다(D13). 기준 문서는 `docs/specs/movement-rooms.md`다.

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:124-125`에 `가`→`go`, `들어가`→`go`가 있고 `interpretCommandLine.ts` `HANDLERS`에는 `go` 행이 없어 passthrough(`debug:echo`)로 간다(`interpretCommandLine.test.ts:87`이 `'사과 가'` → passthrough를 고정). `command-line-verbs.md` §남는 passthrough 동사가 #350에 배정했다.

**지금은 방 고유 이름 출구를 입력란으로 지날 수 없다.** `world:move{direction}`은 출구 이름 정확 일치이고, 입력란의 `move` 동사는 방향어(`동`·`2`·`ㄴ`·`나가` 등, `command2.c:338-345`)만 정규화한다. 기준 데이터(`data/world/rooms.json`, 2341방·출구 5353개)에는 방향어가 아닌 출구 이름이 280종(상위 `거실` 29·`문` 27·`입구` 24·`1번`~`4번` 각 20·`승강기` 16 …) 있고, 이들은 방 패널 버튼(`world:move`)으로만 지날 수 있다. 원본에서는 `<출구> 가`가 그 경로다.

**명령 테이블** (`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`): `{ "가", 30, go }`(:297), `{ "들어가", 30, go }`(:298). 두 동사가 같은 함수다. 파서(`command1.c:505-580`)는 마지막 단어를 동사로, 앞 단어를 인자로 두고, 숫자 조각은 **직전 항목**의 값이 된다 — `문 2 가`는 `str[1]="문"`·`val[1]=2`, `2 문 가`는 `val[0]=2`(동사 값)·`val[1]=1`이다. 포트 토크나이저(`tokenizeCommandLine.ts`)가 같은 규칙을 이미 옮겼다(`ParsedArg.ordinal`·`verbValue`).

#### 1.1.1 출구 해석 `find_ext` (`room.c:736-761`)

출구 목록 순서대로 다음을 **모두** 만족하는 출구를 세어 `val`번째를 돌려준다.

| 조건 | 줄 | `move`(command2.c:347-355)와 비교 |
|---|---|---|
| 이름 접두 일치 `strncmp(ext->name, str, strlen(str)) == 0` | :749 | `move`는 정확 일치 `strcmp` |
| `XNOSEE`가 아니다 | :750 | 같다 |
| 이동자에게 `PDINVI`가 없으면 `XINVIS`도 아니다 | :751 | `move`는 `XINVIS`를 거르지 않는다(정확한 이름이면 투명 출구도 지난다) |
| `XSECRT`는 거르지 않는다 | — | 같다 |
| 서수 `val` — 일치 수가 `val`이 되는 출구 | :752-756 | `move`는 서수가 없다 |

포트 `server/src/world/findExit.ts`가 이 해석을 문 명령용으로 이미 옮겼다(가시성 후보 선별 후 `shared/naming/matchTarget`의 순수 접두·서수 세기). 원본 결함: `val == 0`이면 첫 출구가 접두에 **맞지 않을 때** `match == val`(0 == 0)로 그 출구를 돌려준다(이름·가시성 무관). 포트는 와이어가 서수 1..99만 받으므로 도달하지 않는다(§3.7 차이 표).

데이터 관찰: 앞 출구가 뒤 출구 이름으로 시작하는 방은 1곳(782 `남서,북동,남`)이다 — `남 가`는 `남서`로 간다(원본 그대로). 투명 출구(`XINVIS`)는 26개(예: 15 `로손`, 179 `사당문`, 353 `입구`)로, `PDINVI`가 없으면 `가`로 지목되지 않는다.

#### 1.1.2 오라클 판정 표 — `go`(command6.c:76-356)와 `move`(command2.c:284-627)

번호는 `go`의 실행 순서다. 문구는 원문 그대로(끝 `\n` 제외)이고, `move` 열은 같은 단계의 원본 문구와 순서 차이다.

| # | 단계 | `go` 줄 | `go` 문구(실패 시) | `move` 대응(줄·문구) |
|---|---|---|---|---|
| 1 | 인자 없음 `cmnd->num < 2` | :94-97 | "어디로 가고 싶으세요?" | 없음(동사 자체가 방향) |
| 2 | 출구 해석 `find_ext(str[1], val[1])` | :99-105 | "그런 출구는 없습니다." | :347-360 정확 일치 — "길이 막혀 있습니다." |
| 3 | 침묵 `PSILNC` | :107-110 | "당신은 움직일 수가 없습니다." | :362-365 "당신은 움직일수 없습니다." |
| 4 | 전투 `ply_is_attacking` | :112-115 | "싸우는 중에는 이동할 수 없습니다." | :367-370 같은 문구 |
| 5 | 잠김 `XLOCKD` | :117-120 | "그 출구는 잠겨 있습니다." | :386-389 "문이 잠겨 있습니다." |
| 6 | 닫힘 `XCLOSD` | :121-124 | "그 출구는 닫혀 있습니다." | :390-393 "문이 닫혀 있습니다." |
| 7 | 비행 `XFLYSP` && !`PFLYSP` | :126-129 | "그곳에는 날아서만 갈 수 있습니다." | :395-398 "그 쪽으로는 날아서 가야 될것 같군요." |
| 8 | 밤 전용 `XNGHTO` && `6 < t < 20` | :131-135 | "그 출구는 밤에만 갈 수 있습니다." | :400-404 "그 출구는 밤에만 열려 있습니다." |
| 9 | 낮 전용 `XDAYON` && (`t < 6` ∨ `t > 20`) | :137-140 | "그 출구로는 낮에만 갈 수 있습니다." | :406-409 "그 출구는 밤에는 닫혀 있습니다." |
| 10 | 경비 `XPGUAR` + 방 `MPGUAR`(투명이면 `MDINVI` 몬스터만, class < SUB_DM) | :142-157 | "%M%j 당신의 길을 막습니다." | :411-426 같은 문구 |
| 11 | 무소지 `XNAKED` && `weight_ply` | :159-162 | "뭘 가지고는 들어갈 수 없습니다." | :438-441 "뭘 가지고는 들어갈수 없습니다." — **move는 성별 뒤** |
| 12 | 여성 전용 `XFEMAL` && `PMALES` | :164-167 | "여성만 들어갈 수 있습니다. 여탕인가~~" | :428-431 "여성만 들어갈수 있습니다. 여탕인가~~" |
| 13 | 남성 전용 `XMALES` && !`PMALES` | :169-172 | "남성만 들어갈 수 있습니다." | :433-436 "남성만 들어갈수 있습니다." |
| 14 | 등반 낙상 `XCLIMB`∨`XREPEL` && !`PLEVIT` — 사망 / 부상(XCLIMB면 중단) | :174-202 | 본인 "당신은 구덩이에 떨어져서 %d 만큼의 상처를 입었습니다."(마침표 있음), 관찰 "%M이 구덩이에 떨어졌습니다."·"%M이 구덩이에 떨어져서 죽었습니다." | :443-465 본인 문구 마침표 없음, 관찰 `%M%j` |
| 14' | 부상 뒤 `hpcur < 1` 재사망 검사 | :195-198 | (도달 불가 — 사망 분기가 `hpcur <= dmg`를 먼저 잡아 부상 뒤 hp ≥ 1) | 없음 |
| 15 | **공격 대기** `t < LT(LT_ATTCK)` | :204-210 | `please_wait(i − t)` | **없음**(move의 대기 검사 :306-322는 주석 처리) |
| 16 | 은신 유지 굴림(자객·도둑·>무적 + `PHIDDN`), 실패 시 해제, 자격 없으면 해제 | :212-237 | "당신은 은신술을 사용하는데 실패하였습니다." | :467-492 같다 |
| 17 | 추적 기록 `RPTRAK` 아니면 `track = ext->name` | :239-240 | — | :495-496 `track = tempstr` |
| 18 | 도착 방 로드 실패(dangling) | :245-249 | "그 방향의 지도가 없습니다." | :501-505 "그쪽으로 지도가 없습니다. 신에게 연락해 주세요." |
| 19 | 레벨 하한 `lolevel > level` && class < INVINCIBLE | :253-257 | "레벨 %d 이상이어야 그 곳으로 갈 수 있습니다."(`lolevel`) | :509-513 같다 |
| 20 | 레벨 상한 `level > hilevel` && `hilevel` && class < CARETAKER | :258-263 | "그곳으로 갈려면 레벨 %d이하여야만 합니다."(**`hilevel+1`**) | :514-519 같은 문구, 값 `hilevel` |
| 21 | 정원 `RONEPL`/`RTWOPL`/`RTHREE` | :264-268 | "그 방에 있는 사용자가 너무 많습니다." | :520-524 같다 |
| 22 | 패거리 `RFAMIL` && !`PFAMIL` | :269-272 | "그곳에는 패거리 가입자만 갈 수 있습니다." | :525-528 끝에 공백 하나 더 |
| 23 | 패거리 전용 `RONFML`(class < DM) | :273-276 | "그곳은 당신이 갈 수 없는 곳입니다." | :529-532 "그곳은 당신이 갈수 없는 곳입니다." |
| 24 | 결혼 `RONMAR`(class < DM, 초대 파일) | :277-291 | "그곳은 사유지입니다." | :533-549 같다(go는 `goto` 전에 `fclose` 누락) |
| 25 | 출발 방송(`PDMINV` 아니면) | :294-303 | "%M이 %s쪽으로 갔습니다."(`ext->name`. `위`·`밑`·`밖` 분기가 있으나 두 갈래 문구가 같다) | :555-562 같은 문구(`tempstr`) |
| 26 | 재배치 | :305-306 | — | :564-565 |
| 27 | 추종자 재귀 `go(fol, cmnd)`·`MDMFOL` 몬스터 동행 | :308-319 | "%M%j 방황하다 %s쪽으로 갔습니다." | :573-583 `move(fol, cmnd)`, `MDMFOL`은 출발 방 검사 있음 |
| 28 | 적대 `MFOLLO` 몬스터 추격(`mrand(1,50) > 10 − dex + mdex`면 안 따라옴) | :321-352 | "%M%j 당신을 따라옵니다." | :585-623 문턱 15, 투명 이동자 제외 분기, `MPERMT` `die_perm_crt` |
| 29 | 함정 `check_traps` | :354 | — | :626 |

`move`에만 있는 단계: `login_time` 보정(:553). 두 함수 모두 실명·어둠은 이동을 막지 않는다(실명은 은신 굴림 상한 20%만, :215-216). `MBLOCK` 가로막기(:225-234)는 전투 중 이동 차단(4) 뒤라 도달하지 않는다(`character-flags.md`).

#### 1.1.3 포트 현황 (develop f2246ba9, `PROTOCOL_VERSION` 53)

- **와이어**: `world:move{direction: string(1..32), id?}`(`protocol/commands.ts:327-330`) — 정확 일치. 문 명령 `world:door{exit(접두, 빈 문자열 허용), exitOrdinal?}`가 `find_ext`를 쓴다. 이동 확장 명령(`world:recall`·`world:prepare`·`world:push`)은 `protocol/movementCommands.ts`(42줄)에 있고 `world:push`는 "인자 없음 = 필드 생략"을 쓴다.
- **서버 이동 경로**: `ws/handlers/move.ts`(323줄) `createMoveHandler` → `world/tryMove.ts`(410줄) `tryMove(deps, actor, selector, mode)` — (1) 출발 방 → (2) `findMoveExit` 정확 일치 + `XNOSEE` 제외 → (3) 도착 방 → (4) 출발 측 게이트(`moveGates.ts` 1b dangling·침묵·전투·잠김·닫힘·비행·시간·경비·성별·무소지) → (4b) 등반 낙상 → (5) 은신 유지 → (6) 목적지 측 게이트(레벨·정원·패거리·패거리 전용·결혼) → (7) `relocateOccupant`. `TryMoveMode`에 `'named'`이 이미 있으나 부르는 명령이 없다. 게이트 문구는 `move` 원문에서 끝 마침표를 뺀 것이다(`moveGates.ts` 머리말). dangling은 맨 앞(1b, known-divergence).
- **출구 해석**: `world/findExit.ts` `findExit(room, query, ordinal, observerFlags)` — §1.1.1 그대로. 문 명령만 쓴다.
- **공격 대기**: 원본 `LT(LT_ATTCK)` ≡ 전투상태 `nextAttackAt`(`world/quitGate.ts` OQ1 대조). 대기 문구 `pleaseWaitMessage`는 `ws/castGates.ts:172`(ws 계층 — world는 import하지 않는다, `quitGate`·`trapPrepare` 선례).
- **포트에 없는 것**(이동과 같다): 추종자·그룹 이동, 적대 몬스터 추격, 추적 기록(`RPTRAK`), 함정 발동(도착 `trapPrepare` 해제만 있음), `PDMINV`.
- **클라이언트**: `interpretMovementCommand.ts`(65줄)가 `return_square`·`prepare`·`special`·`move`를 맡는다. 인자 지목 헬퍼 `toArgNameForm`(32자 절단·서수 1..99 판정)이 `argForms.ts`에 있다.

### 1.2 Purpose

입력란 `<출구> 가`·`<출구> 들어가`·`<출구> <서수> 가`가 원본 `go`의 출구 해석·판정 순서·문구로 동작하게 해 방 고유 이름 출구(문·입구·승강기 등)를 텍스트로 지날 수 있게 한다. 방향 이동(`world:move`)과 문 명령의 동작은 바꾸지 않는다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

목표는 서버 판정(G1)·와이어(G2)·입력란 해석(G3) 셋이다. 셋은 한 의존 사슬이다 — 서버·와이어만 병합하면 `world:go`를 보내는 경로가 없고(버튼을 두지 않는다, §5), 입력란만 병합하면 보낼 명령이 없다. 따로 병합하면 검증(원본 대조 표·실소켓)을 두 번 해야 한다. 프로토콜 번호도 한 번만 올린다. 그래서 한 PR로 둔다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 이 토픽만 병합해도 동작한다(새 명령·새 동사 행, 기존 경로 동작 불변) |
| 독립 되돌림 | 되돌리면 `가`가 다시 passthrough가 되고 다른 기능은 영향 없다 |
| 다른 PR과 독립 | room-bulletin-boards(구현 중)와 파일 자리가 겹치지 않는다(§3.6). 프로토콜 번호만 병합 순서로 갈린다(D13) |

## 2. Goals

- **G1 서버 `go` 판정**: `world:go`를 원본 `go` 순서(§1.1.2 1~16, 18~26, 29의 이식 범위)와 문구로 처리한다. 출구는 `findExit`(접두·서수·가시성)로 해석하고, 무소지가 성별보다 앞이며, 등반 뒤 공격 대기 단계가 있다. 성공·거부·낙상 응답은 `world:move`와 같은 이벤트다.
- **G2 와이어**: 명령 `world:go{exit?, exitOrdinal?, id?}` 하나를 더하고 `PROTOCOL_VERSION`을 merge-base + 1로 올린다. 이벤트는 더하지 않는다.
- **G3 입력란**: `HANDLERS`에 `go`를 더해 `가`·`들어가`의 첫 인자를 `exit`·`exitOrdinal`로 싣는다. 와이어 밖 서수만 로컬 거부한다.
- **검증 가능 완료 기준**: 원본 줄 번호를 단 문구·순서 표 테스트가 §1.1.2 이식 행 전부를 덮고, 기존 `move`·`tryMove`·`moveGates` 테스트 파일 diff가 0이고 통과하며, 입력란 property 테스트에서 `가`·`들어가` 줄이 `bad_payload` 없는 프레임이나 로컬 거부만 만들고, 실소켓 통합 테스트 1개가 접두·서수 이동과 관찰자 `world:presence`를 확인한다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 변경 |
|---|---|---|
| `goCommandSchema` | `shared/src/protocol/movementCommands.ts` | 새 스키마(+약 25줄). 머리말에 `go` 규칙 추가 |
| union 등록 | `shared/src/protocol/commands.ts` | 새 import 1줄(:19 바로 뒤) + 주석 1줄 + variant 1줄(`pushCommandSchema,` 바로 뒤) |
| export | `shared/src/protocol/index.ts` | `./movementCommands.js` export 블록 바로 뒤 새 export 블록(기존 줄 무변경) |
| `PROTOCOL_VERSION` | `shared/src/protocol/version.ts` | merge-base + 1, 이력 주석 |
| `GO_DEPARTURE_GATES`·`GO_DESTINATION_GATES`·`GO_TEXT` | 새 `server/src/world/goGates.ts`(< 200) | 기존 게이트 함수(`moveGates.ts` export)를 **감싸 문구만 바꾼다**(판정은 원 함수). 무소지를 성별 앞에 둔다 |
| `tryMove` 분리 | `server/src/world/tryMove.ts` | 출구가 정해진 뒤 단계(3~7)를 export 함수로 떼고 이동 프로필(게이트 묶음·출구 없음 문구·선택적 대기 단계)을 받는다. `tryMove`는 `move` 기본 프로필로 그 함수를 부른다(동작 불변) |
| `createGoHandler` | 새 `server/src/ws/handlers/go.ts`(< 250) | `world:go` 핸들러. deps는 `MoveHandlerDeps` 그대로 |
| 응답 조립 재사용 | `server/src/ws/handlers/move.ts` | 이동자 조립·응답 조립·낙상 사망 통지를 export하고 명령 의존을 `commandId`로 좁힌다(동작 불변) |
| 라우터 | `server/src/ws/router.ts` | import 1줄, `if (deps?.move !== undefined)` 블록 안에 `world:go` 등록 1줄 |
| 입력란 | `client/src/commandLine/interpretMovementCommand.ts`·`interpretCommandLine.ts` | `go` 갈래와 `HANDLERS` 행 1줄(`['move', …]` 바로 뒤) |

`moveGates.ts`·`findExit.ts`·`climb.ts`·`stealth.ts`·`commandRegistryDeps.ts`·`liveWorldWiring.ts`·`plugin.ts`·`events.ts`·`describeEvent.ts`는 바꾸지 않는다(§3.6).

### 3.2 와이어 계약 (프로토콜 merge-base + 1)

```ts
// protocol/movementCommands.ts
export const goCommandSchema = z
  .strictObject({
    type: z.literal('world:go'),
    exit: targetOrdinalPayloadSchema.shape.target.optional(),     // 1..COMMAND_TARGET_MAX(32), 출구 이름 접두
    exitOrdinal: targetOrdinalPayloadSchema.shape.ordinal,         // 1..99, 생략 = 1
    id: z.string().optional(),
  })
  .refine((c) => c.exitOrdinal === undefined || c.exit !== undefined, {
    path: ['exitOrdinal'],
    message: 'exitOrdinal은 exit가 있을 때만 허용한다',
  })
export type GoCommand = z.infer<typeof goCommandSchema>
```

- `exit` 생략 = 원본 인자 없음(§1.1.2 1) — 서버가 "어디로 가고 싶으세요?"로 거부한다(`world:push` 선례).
- 결과는 `world:move`와 같다: 성공 `world:room`(상태 이벤트), 거부 `error{rule_rejected, message, correlationId: id}`, 낙상 `world:fell`·`character:stats`, 은신 실패 `world:stealthFailed`. 관찰자는 `world:presence`(`moved-out`·`moved-in`, `direction` = 출구 전체 이름)와 낙상 `world:fellObserved`. 새 이벤트가 없다.
- 하위 비호환: 판별 union variant 추가로 구버전 서버가 `world:go`를 거부한다 — 버전을 올려 핸드셰이크에서 막는다.

### 3.3 서버 흐름 (`ws/handlers/go.ts` → `tryMove` 분리 함수)

**핸들러 사전 단계** (거부되면 아무 상태도 바뀌지 않는다)

1. `command.type !== 'world:go'`이면 undefined(방어 narrow).
2. 라이브 엔트리 없음 → `error{internal}`(이동 핸들러와 같다).
3. `exit` 없음 → `rule_rejected` "어디로 가고 싶으세요?"(:94-97).
4. 출발 방 = 라이브 문서 `currentRoom`. 이동 시각 `now`로 `composeCharacterFlags`를 1회 합성한다.
5. `findExit(출발 방, exit, exitOrdinal ?? 1, flags)` — 출발 방이 없거나 출구가 없으면 "그런 출구는 없습니다."(:99-105). `PDINVI`는 합성 flags에서 읽는다(투명 감지 주문 효과 포함).
6. 전투상태가 없고 해석한 출구가 등반 판정 출구(`isClimbRollRequired`)면 `error{internal}` 격리(이동 핸들러 P3와 같다).

**이동 단계** — `tryMove`에서 뗀 출구 확정 뒤 함수에 `go` 프로필을 넘긴다.

| 순서 | 단계 | `go` 프로필 | `move` 기본 프로필(현행) |
|---|---|---|---|
| 1b | dangling | "그 방향의 지도가 없습니다." | "그쪽으로 지도가 없습니다" |
| 2 | 침묵 | "당신은 움직일 수가 없습니다." | 현행 |
| 3 | 전투 | "싸우는 중에는 이동할 수 없습니다." | 현행 |
| 4·5 | 잠김·닫힘 | "그 출구는 잠겨 있습니다."·"그 출구는 닫혀 있습니다." | 현행 |
| 6 | 비행 | "그곳에는 날아서만 갈 수 있습니다." | 현행 |
| 7·8 | 시간 | "그 출구는 밤에만 갈 수 있습니다."·"그 출구로는 낮에만 갈 수 있습니다." | 현행 |
| 9 | 경비 | "`<몬스터>`이(가) 당신의 길을 막습니다." | 현행 |
| 10 | **무소지** | "뭘 가지고는 들어갈 수 없습니다." | 성별 뒤 |
| 11 | **성별** | "여성만 들어갈 수 있습니다. 여탕인가~~"·"남성만 들어갈 수 있습니다." | 무소지 앞 |
| 13 | 등반 낙상 | 현행 단계 그대로(`world:fell` 재사용, D12) | 현행 |
| 13b | **공격 대기** | `now < nextAttackAt`이면 거부 `please_wait(ceil(nextAttackAt − now))`. 전투상태가 없으면 0(통과) | 없음 |
| 14 | 은신 유지 | 현행 | 현행 |
| 15·16 | 레벨 | 하한 "레벨 `<lolevel>` 이상이어야 그 곳으로 갈 수 있습니다." / 상한 "그곳으로 갈려면 레벨 `<hilevel+1>`이하여야만 합니다." | 현행(`hilevel`) |
| 17~20 | 정원·패거리·패거리 전용·결혼 | "그 방에 있는 사용자가 너무 많습니다."·"그곳에는 패거리 가입자만 갈 수 있습니다."·"그곳은 당신이 갈 수 없는 곳입니다."·"그곳은 사유지입니다." | 현행 |
| 21 | 재배치 | `relocateOccupant(..., { mode: 'named', exit })` | `'directional'` |

- `goGates.ts`의 각 항목은 `moveGates.ts`의 기존 게이트 함수를 호출하고, 거부면 같은 입력으로 `go` 문구를 만든다(시간은 `isTimeBlocked`, 성별은 `isFemaleOnlyBlocked`·`isMaleOnlyBlocked`, 레벨은 하한·상한 조건, 경비는 같은 차단 몬스터 탐색으로 갈래를 고른다). 판정식은 원 함수 하나뿐이라 두 명령의 조건이 갈라지지 않는다.
- 13b 대기 단계는 원본처럼 등반 낙상 **뒤**, 은신 굴림 **앞**이다. 그래서 `XREPEL` 부상 뒤 대기 거부면 피해는 남고 은신은 굴리지 않는다(`stealth: 'not-hidden'`). 대기 문구는 world 계층이 만들지 않는다 — 프로필이 남은 초와 문구 함수를 받고, 핸들러가 `pleaseWaitMessage`로 문구 함수를 넘긴다(`quitGate` 선례).
- 응답 조립은 `move.ts`에서 export한 함수를 그대로 쓴다: 낙상 부상 `[world:fell, character:stats]` → (`world:stealthFailed`) → `world:room`·`error`. 낙상 사망은 `world:fell{died}` push 후 사망 통지, 반환 없음. 성공 시 `currentRoom` 갱신 → 도착 `trapPrepare` 해제 → 마킹 순서도 같다.

### 3.4 입력란 해석 (`interpretMovementCommand.ts`)

`MovementHandler`에 `'go'`를 더한다. `go` 갈래:

| 입력 | 토크나이즈 | 결과 |
|---|---|---|
| `가`·`들어가` | args [] | `{ type: 'world:go' }` → 서버 "어디로 가고 싶으세요?" |
| `문 가` | [{문, 1}] | `{ type: 'world:go', exit: '문' }` |
| `문 2 들어가` | [{문, 2}] | `{ ..., exit: '문', exitOrdinal: 2 }` |
| `2 문 가` | verbValue 2, [{문, 1}] | `{ ..., exit: '문' }` (원본도 `val[1] = 1`) |
| `문 0 가`·`문 100 가`·`문 -1 가` | 서수 범위 밖 | 로컬 거부 "그런 출구는 없습니다." |
| `문 열쇠 가` | 둘째 인자 | 버린다(원본은 `str[1]`·`val[1]`만 읽는다) |
| 33자 이상 첫 인자 | — | `truncateTarget`으로 32자에 자른다 |

`MOVEMENT_LOCAL_REJECT`에 `goExitNotFound: '그런 출구는 없습니다.'`(command6.c:103)를 더한다. 방향어 정규화(`normalizeMove`)는 `go`에 적용하지 않는다 — 원본 `go`는 `str[1]`을 그대로 `find_ext`에 넘긴다(`ㄴ 가`는 이름이 `ㄴ`으로 시작하는 출구를 찾는다).

### 3.5 서버 프로필 분리의 경계

- `tryMove(deps, actor, selector, mode)`의 시그니처와 결과 유니온(`TryMoveResult`)은 그대로다. 13b 거부는 기존 `kind: 'rejected'` 갈래에 `reason`·`fall`(굴렸으면 그 결과)·`stealth: 'not-hidden'`으로 싣는다.
- `move` 기본 프로필은 현행 `evaluateDepartureGates`·`evaluateDestinationGates`·`'길이 막혀 있습니다'`이고 대기 단계가 없다. 기존 `tryMove.test.ts`·`tryMove.climb.test.ts`·`moveGates*.test.ts`·`handlers/move*.test.ts`는 diff 0으로 통과해야 한다.
- `findMoveExit`(정확 일치)는 그대로 두고 `move` 경로만 쓴다.

### 3.6 파일 상한·병행 토픽

**병행 토픽 room-bulletin-boards**(구현 중, `PROTOCOL_VERSION` 54 예정)는 공유 파일에서 **3a 우편 항목 바로 뒤**를 쓴다. 이 토픽은 이동 항목 자리를 쓴다 — 항목 추가만 하고 기존 줄을 바꾸거나 지우지 않는다.

| 파일 | 이 토픽 자리 | room-bulletin-boards 자리 |
|---|---|---|
| `protocol/commands.ts` | import: `import { prepareCommandSchema, pushCommandSchema, recallCommandSchema } …` 줄 바로 뒤 새 줄. union: `pushCommandSchema,` 바로 뒤 주석 1줄 + `goCommandSchema,` | `mailCommands.*` 뒤 |
| `protocol/index.ts` | `} from './movementCommands.js'` export 블록 바로 뒤 새 블록 | 파일 끝 |
| `protocol/version.ts` | 상수와 이력 주석(번호는 D13) | 같은 상수 — 나중 병합 쪽이 다시 매긴다 |
| `ws/router.ts` | import: `createMoveHandler` import 줄 바로 뒤. 등록: `registry.set('world:move', …)` 줄 바로 뒤 | mail import·필드·블록 뒤 |
| `commandLine/interpretCommandLine.ts` | `HANDLERS`의 `['move', …]` 행 바로 뒤 1행(import 무변경 — 같은 `interpretMovementCommand`) | `['postdelete', …]` 뒤 |
| `events.ts`·`errorLifetime.ts`·`combatLogFilter.ts`·`describeEvent.ts`·`commandRegistryDeps.ts`·`liveWorldWiring*.ts` | **무변경**(새 이벤트·deps 없음) | 변경 |

**동결 파일(diff 0)**: `server/src/ws/plugin.ts`(748), `ws/assembleDeathSeams.ts`, `ws/fsm/sessionFsm.ts`, `ws/commandRegistryDeps.ts`, `ws/liveWorldWiring.ts`, `ws/liveWorldWiringBundle.ts`, `ws/moveWiring.ts`, `world/moveGates.ts`, `world/findExit.ts`, `world/climb.ts`, `world/stealth.ts`, `world/presence.ts`, `ws/presenceBroadcaster.ts`, `ws/castGates.ts`, `shared/src/protocol/events.ts`, `client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`argForms.ts`, `client/src/components/describeEvent.ts`·`RoomPanel.tsx`, `client/src/transport/errorLifetime.ts`·`wsClient.ts`, `client/src/components/combatLogFilter.ts`, 기존 테스트 `server/src/world/tryMove*.test.ts`·`moveGates*.test.ts`·`server/src/ws/handlers/move*.test.ts`, `legacy/muhan`, `data/world`, `packages/port`.

**기존 파일 상한**(B = 브랜치 merge-base 값, develop f2246ba9 참고값):

| 파일 | 참고 B | 상한 |
|---|---|---|
| `protocol/commands.ts` | 690 | B + 3 |
| `protocol/index.ts` | 240 | B + 4 |
| `protocol/version.ts` | 40 | B + 4 |
| `protocol/movementCommands.ts` | 42 | < 100 |
| `ws/router.ts` | 466 | B + 2 |
| `ws/handlers/move.ts` | 323 | B + 10 |
| `world/tryMove.ts` | 410 | B + 60 (< 480) |
| `commandLine/interpretCommandLine.ts` | 136 | B + 1 |
| `commandLine/interpretMovementCommand.ts` | 65 | < 120 |
| `client/.../interpretCommandLine.test.ts` | — | `'사과 가'` passthrough 단언 1건만 바꾼다(D11) |
| `docs/specs/movement-rooms.md` | 448 | B + 45 |
| `docs/specs/command-line-verbs.md` | 147 | B + 6 |
| `docs/specs/transport-protocol.md` | 905 | B + 3 |
| `docs/specs/live-world-foundation.md` | 234 | B + 1 |

**새 파일은 모두 400줄 미만**: `world/goGates.ts`(< 200), `ws/handlers/go.ts`(< 250), 테스트 각 < 400.

### 3.7 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 서수 0 | `val == 0`이고 첫 출구가 접두에 안 맞으면 그 첫 출구로 간다(`room.c:752`, 이름·가시성 무관) | 와이어가 1..99만 받아 클라이언트가 "그런 출구는 없습니다."로 로컬 거부(#264 D6·#272 P6 선례) |
| 인자 절단 | `str[]` 20바이트(EUC-KR 한글 10자) | 32자(UTF-16)로 자른다(기존 지목 규칙) |
| dangling 순서 | 은신 굴림 뒤(:245-249) | 출발 측 1b(이동과 같은 known-divergence) |
| 등반 본인 문구 | `go`는 끝 마침표가 있다(:190), 관찰 문구는 `%M이` | `world:fell`·`world:fellObserved`와 클라이언트 표시를 그대로 쓴다(마침표 없음·`이(가)`, D12) |
| 게이트 문구 마침표 | 원문 | `go` 문구는 마침표를 보존한다(문 명령·도망 선례). `move` 문구는 현행(마침표 없음) 그대로 |
| `%M%j` 조사 | 조사 선택 | `이(가)` 병기(기존 경비 문구 관례) |
| 추종자·몬스터 추격·추적 기록·함정·`PDMINV` | :239-240, :308-352, :354 | 이식하지 않는다(이동 경로에도 없다). 도착 `trapPrepare` 해제만 이동과 같이 한다 |
| 결혼 초대 파일 `fclose` 누락 | :285 | 해당 없음(초대 시스템 없음, 결혼 번호 0 — 이동 게이트와 같다) |

### 3.8 테스트 전략

- **원본 대조 표 테스트** `world/goGates.test.ts`: `GO_TEXT` 행마다 `// command6.c:<줄>` 주석과 리터럴 기대값(§1.1.2 1~13·18~24 문구 — 4번 전투 문구는 `move`와 마침표가 달라 포함, 15번 공격 대기는 핸들러가 `pleaseWaitMessage`로 조립하므로 `tryMove.go.test.ts`·핸들러 테스트에서 다룬다). `Object.keys(GO_TEXT)` 개수 단언. 게이트 이름 순서 단언 — `go` 출발 측이 `[dangling, 침묵, 전투, XLOCKD, XCLOSD, 비행, 시간, 경비, 무소지, 성별]`, 목적지 측은 `move`와 같다. 상한 문구가 `hilevel + 1`인지(방 `hilevel` 10, 레벨 11 → "레벨 11이하").
- **조건 동치 property**(fast-check): 임의 출구 flags·이동자·방에 대해 `go` 게이트 묶음의 통과/거부 여부가 같은 단계 `move` 게이트와 일치한다(문구만 다르다). 순서 차이(무소지·성별 동시 해당) 사례는 예시 테스트로 따로 고정.
- **`tryMove` 분리 테스트** `world/tryMove.go.test.ts`: 13b 대기 — 대기 중이면 거부, `XREPEL` 부상 + 대기 거부면 `fall.hurt`가 남고 `stealth: 'not-hidden'`이며 은신 rng를 부르지 않는다. 대기 끝 시각과 같으면 통과(`t < i`만 거부). `XCLIMB` 부상은 대기 단계에 닿지 않는다. 재배치 ctx `mode: 'named'`.
- **출구 해석 경계**(`ws/handlers/go.test.ts`): 접두(`무` → `문`), 앞선 긴 이름 우선(실데이터 방 782 `남` → `남서`), 서수(`문` 2번째), 서수가 보이는 출구만 센다(앞의 `XINVIS`·`XNOSEE` 출구는 서수를 밀지 않는다), `XINVIS`는 `PDINVI`가 있을 때만, `XSECRT`는 지목된다, 일치 없음·출발 방 없음 → "그런 출구는 없습니다.", `exit` 없음 → "어디로 가고 싶으세요?". 핸들러 단계 순서: 출구 없음이 침묵보다 앞(원본 :99 → :107). 전투상태 없음 + 등반 출구 → `internal`. 응답 순서는 `move` 응답 표와 같다.
- **입력란** `interpretMovementCommand.test.ts`·새 `interpretCommandLine.go.test.ts`: §3.4 표 전 행, `가`·`들어가` 같은 결과. `interpretCommandLine.test.ts:87` `'사과 가'`는 `{kind:'command', command:{type:'world:go', exit:'사과'}}`로 바꾼다.
- **property(bad_payload 없음)** 새 `interpretCommandLine.go.property.test.ts`: 임의 인자 줄 + `가`/`들어가`의 결과가 로컬 거부이거나 `clientCommandSchema.safeParse` 성공이다(`coreVerbs.property` 선례).
- **스키마** `protocol/movementCommands.test.ts`(또는 새 `commands.go.test.ts`): 빈 `exit`·33자·`exitOrdinal` 0·100·`exit` 없는 `exitOrdinal`·알 수 없는 키 거부, 최소형 `{type:'world:go'}` 통과.
- **실소켓 통합 1개** 새 `ws/goLiveWorld.integration.test.ts`(< 300, `doorLiveWorld.integration.test.ts` 모양): 방 A에 출구 `문`(→B)·`문짝`(→C)을 둔 그래프에서 이동자 X·관찰자 Y. `world:go{exit:'문', exitOrdinal:2}` → X가 `world:room` C를 받고 Y가 `world:presence{moved-out, direction:'문짝'}`을 받는다. 잠긴 `문`에 `world:go{exit:'문', id}` → `error{rule_rejected, '그 출구는 잠겨 있습니다.', correlationId}`.
- **회귀**: 기존 이동 테스트 파일 diff 0 + 통과(§3.5), 클라이언트 `interpretCommandLine.move.test.ts` 통과.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | `가`·`들어가`(원본 `go` 하나)의 출구 해석·판정·문구·응답. 추종자·적대 몬스터 추격·추적 기록·함정 발동·`PDMINV`는 옮기지 않는다 | 이동(`move`) 이식도 같은 범위를 뺐다(`movement-rooms.md` §제약사항). `go`만 넣으면 두 이동 명령이 갈라진다 |
| D2 와이어: 새 명령 | `world:move`에 모드·서수를 더하지 않고 `world:go{exit?, exitOrdinal?, id?}`를 `movementCommands.ts`에 둔다 | `world:move.direction`은 "정확 일치, named mode를 와이어에 노출하지 않는다"(`live-world-foundation.md` D-B)가 계약이고 `min(1)`이라 원본 인자 없음을 실을 수 없다. 모드 필드를 더하면 방 패널 버튼·별칭 경로가 쓰는 명령의 의미가 필드 하나로 갈리고, 같은 핸들러가 두 판정 순서·문구 표를 분기해야 한다. 별도 variant는 `move` 핸들러·테스트를 건드리지 않고, 어느 쪽이든 union 변경이라 버전 상향은 같다 |
| D3 인자 없음 | `exit` 생략으로 보내고 서버가 "어디로 가고 싶으세요?"(:95)로 거부한다. `exitOrdinal`은 `exit`가 있을 때만(refine) | `world:push` 선례(같은 파일)다. 문구·순서를 서버 판정 표 한 곳에 둔다. 원본도 인자 검사가 가장 먼저라 로컬·서버 어느 쪽이든 순서 차이가 없다 |
| D4 출구 해석 | 기존 `findExit`를 그대로 쓴다(접두·서수, `XNOSEE` 제외, `PDINVI` 없으면 `XINVIS` 제외, `XSECRT` 허용). 관찰자 flags는 이동 시각 합성 flags | 문 명령과 같은 원본 함수(`find_ext`)라 두 경로가 같은 출구를 고른다. 새 해석 코드를 만들지 않는다 |
| D5 판정 순서 | §3.3 표 — 원본 `go` 순서. 무소지가 성별 앞, 등반 뒤 공격 대기(13b). dangling은 이동처럼 1b에 둔다 | 완료 기준이 "원본 판정"이다. dangling 1b는 기존 이동의 확정된 재정렬이고 같은 서버 경로를 공유하므로 따른다(§3.7) |
| D6 문구 | `go` 원문 그대로, 끝 마침표 보존, `%M%j`는 `이(가)` 병기. 레벨 상한 문구의 `hilevel + 1`도 원본대로 | 완료 기준이 "원본 문구"다. 마침표 보존은 문 명령(`doorGates.ts`)·도망 `bounced` 선례다. `+1`은 원문 결함이지만 표시만 다르고 판정은 같아 원문을 따른다(방 2곳만 해당) |
| D7 게이트 재사용 | 새 `goGates.ts`가 `moveGates.ts`의 export 게이트 함수를 감싸 거부 문구만 `go` 문구로 바꾼 두 배열을 둔다. `moveGates.ts`는 diff 0 | 판정식이 한 벌이라 이동·`go`의 조건이 갈라지지 않는다. `moveGates.ts`(485줄)와 그 테스트를 건드리지 않는다. 게이트별 문구 인자를 넣는 방식은 기존 20개 게이트·테스트를 모두 바꾼다 |
| D8 `tryMove` 분리 | `tryMove` 3~7단계를 출구 확정 뒤 export 함수로 떼고 프로필(출발·목적지 게이트 평가, 출구 없음 문구, 선택 대기 단계, presence mode)을 받는다. `tryMove`는 `move` 기본 프로필로 위임해 시그니처·결과·동작이 그대로다 | 원본의 4중 복제를 하나로 합친 통합 경로(`movement-rooms.md`)를 유지한다. 등반·은신·재배치·도착 해제를 복제하면 두 벌이 갈라진다 |
| D9 공격 대기 | 13b에서 전투상태 `nextAttackAt`과 `now`를 비교해 `now < nextAttackAt`이면 `please_wait(ceil(nextAttackAt − now))`. 전투상태가 없으면 0. 문구 함수는 핸들러가 `pleaseWaitMessage`로 넘긴다 | `LT(LT_ATTCK)` ≡ `nextAttackAt`은 `quitGate` OQ1에서 대조했다. world 계층은 ws를 import하지 않는다(`quitGate`·`trapPrepare` 선례). 방향 이동에는 이 검사가 없다(원본 주석 처리) |
| D10 핸들러·deps | 새 `ws/handlers/go.ts` `createGoHandler(deps: MoveHandlerDeps)`를 라우터의 `move` 블록에 등록한다. `move.ts`의 이동자 조립·응답 조립·낙상 사망 통지를 export하고 명령 인자를 `commandId`로 좁힌다 | 레지스트리·tryMove seam·낙상·마킹·시계가 모두 이동 deps에 있어 `commandRegistryDeps.ts`·`liveWorldWiring.ts`·`plugin.ts`를 고치지 않는다. 응답 순서(낙상 → 은신 실패 → 방·거부)를 한 곳에서 유지한다 |
| D11 입력란 | `HANDLERS`에 `['go', (p) => interpretMovementCommand('go', p)]`를 `['move', …]` 바로 뒤에 둔다. 첫 인자만 `exit`·`exitOrdinal`로 싣고, 서수 범위 밖만 "그런 출구는 없습니다."로 로컬 거부, 둘째 이후 인자·동사 값은 버린다. 방향어 정규화를 하지 않는다. `'사과 가'` passthrough 단언은 새 결과로 바꾼다 | 원본은 `str[1]`·`val[1]`만 읽는다. 로컬 거부 경계는 #264 D6·#272 P6·command-line-verbs 선례(와이어가 받지 못하는 형태만). 기존 단언은 #350 미이식을 고정한 것이라 이 토픽이 뒤집는다 |
| D12 응답·이벤트 | 새 이벤트를 두지 않는다. 성공·거부·낙상·은신 실패는 `world:move`와 같은 이벤트, presence는 `mode: 'named'`로 같은 `moved-out`·`moved-in`. `go` 등반 본인 문구의 마침표 차이는 표시 차이로 받아들인다 | 원본 관찰 문구 "%M이 %s쪽으로 갔습니다."가 두 명령에서 같다. 이벤트를 늘리면 `events.ts`·`errorLifetime.ts`·`combatLogFilter.ts`·`describeEvent.ts`(병행 토픽 공유)를 바꿔야 한다. 낙상 문구 차이는 마침표 하나다 |
| D13 와이어 번호 | `PROTOCOL_VERSION` = 브랜치 merge-base의 develop 값 + 1(이 문서 시점 develop 53 → 54 예정). 병합 직전 develop이 앞서 있으면(room-bulletin-boards가 먼저 병합) develop을 병합한 뒤 develop 값 + 1로 다시 매긴다. 고칠 곳: `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`movement-rooms.md` | 우편 D11·대기 공유 기술 D15와 같은 규칙. 완료 기준은 숫자 대신 `BASE_V + 1` 계산식으로 대조한다 |
| D14 병행 토픽 경계 | §3.6 자리만 쓰고 기존 줄을 바꾸거나 지우지 않는다(다만 `interpretMovementCommand.ts`의 `MovementHandler` 유니온 줄·`switch`는 이 토픽 소유 파일이라 고친다). 동결 파일 diff 0 | room-bulletin-boards가 3a 우편 항목 뒤를 쓰므로 이동 항목 자리는 충돌하지 않는다. 상한 근접 파일(`plugin.ts` 748·`transport-protocol.md` 905)을 늘리지 않는다 |
| D15 문서 | 기준 문서 `movement-rooms.md`에 "가·들어가 (`world:go`)" 절(판정 표·프로필·대기 단계), 컴포넌트 배치 표 2행, §제약사항 원본 차이, Decisions 행을 더하고 "원본 `go`·`sneak` 안의 등반 사본은 없다" 줄을 고친다. `command-line-verbs.md`는 남는 passthrough 표의 #350 행을 지우고 매핑을 더한다. `transport-protocol.md`는 명령 1줄·bump 이력만. `live-world-foundation.md:60`의 "named mode를 와이어에 노출하지 않는다"에 `world:go` 예외 1문장 | 이동 경로·게이트·출구 해석의 단일 출처가 `movement-rooms.md`다. `transport-protocol.md`는 800줄을 넘어 링크·이력만 둔다 |
| D16 골든 fixture 없음 | 원본 줄 번호 표 테스트·조건 동치 property·실소켓 통합으로 고정한다 | 새 식이 없고(대기 비교 하나) 판정식은 기존 게이트 함수를 그대로 쓴다 |

## 5. Non-goals

- **방 패널 출구 버튼의 전환** — 버튼은 출구 전체 이름을 아는 `world:move`(정확 일치)를 계속 쓴다. `world:go`는 입력란 전용이다.
- **`world:move` 변경** — 방향 이동의 해석(정확 일치·`XINVIS` 통행)·문구·순서·대기 없음은 그대로다. 투명 출구를 방향어로 지나는 현행 동작도 바꾸지 않는다.
- **추종자·그룹 이동, 적대 몬스터 추격, 추적(`RPTRAK`) 기록, 함정 발동, DM 투명(`PDMINV`)** — 이동 경로 전체의 후속 몫(family-marriage-follow·#344 추적·함정 토픽·DM 트랙).
- **원본 결함 재현** — 서수 0의 첫 출구 이동, 부상 뒤 `hpcur < 1` 재사망(도달 불가), 결혼 초대 파일 `fclose` 누락.
- **동사 표·토크나이저 변경** — `가`·`들어가` 행은 이미 있다. 동사 접두 해석(`str_compare`)도 그대로다.

## 6. Open Questions

없음 — 와이어 형태(D2·D3), 문구 마침표(D6), 낙상 문구 차이(D12), 서수 0(§3.7)을 결정으로 닫았다.

## 7. Related Documents

- 기준 문서: `docs/specs/movement-rooms.md`(tryMove·게이트·`findExit`·등반·은신), `docs/specs/door-commands.md`(`find_ext` 출구 지목·문구 마침표 선례), `docs/specs/command-line-verbs.md`(입력란 동사·로컬 거부 경계·남는 passthrough 표), `docs/specs/live-world-foundation.md`(`world:move` 계약 D-B), `docs/specs/transport-protocol.md`, `docs/specs/character-flags.md`(PDINVI·MBLOCK 미이식), `docs/specs/items-equipment.md`(§텍스트 입력 — 토크나이저)
- 병행 토픽: `docs/topics/room-bulletin-boards/implementation-plan.md`(공유 파일 자리·`PROTOCOL_VERSION` 54 예정)
- 포트 코드: `packages/server/src/world/tryMove.ts`, `world/moveGates.ts`, `world/findExit.ts`, `world/quitGate.ts`(LT_ATTCK ≡ `nextAttackAt`), `ws/handlers/move.ts`, `ws/castGates.ts:172`(`pleaseWaitMessage`), `ws/router.ts:227-229`, `packages/client/src/commandLine/interpretMovementCommand.ts`, `interpretCommandLine.ts`, `oracleVerbTable.ts:124-125`, `tokenizeCommandLine.ts`, `argForms.ts`, `packages/shared/src/protocol/movementCommands.ts`
- 원본(EUC-KR): `legacy/muhan/src/command6.c:76-356`(go), `room.c:736-761`(find_ext), `command2.c:284-627`(move), `command1.c:505-580`(parse), `global.c:297-298`
- 이슈: #350, #206, #342(command-line-core-verbs)
