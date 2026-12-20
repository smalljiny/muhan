# 이동 확장 명령(귀환·경계·눌러) 연결 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #206 (partial)

> **Scope**: 에픽 #206 "명령 어휘 이식"의 **이동 확장** 줄에 있는 세 명령 `귀환`(별칭 `귀`)·`경계`·`눌러`(별칭 `밀어`)를 라이브 세션에 연결한다. 귀환은 광장(1001)으로 출구 없이 옮기는 재배치와 도력(MP) 박탈·관찰자 통지를, 경계는 함정 경계 상태(원본 PPREPA)와 대기시간(LT_PREPA)·이동 도착 때의 해제를, 눌러는 원본 `special_cmd` 경로의 인자 검사·물건 지목·거부 문구를 다룬다. 와이어 명령·이벤트(`PROTOCOL_VERSION` 45 예정), 캐릭터 문서 필드 하나, 방 노드의 함정 번호 적재, 웹 클라이언트 입력 해석과 표시를 포함한다. 함정 발동(`check_traps`), 조합 자물쇠 동작(`combo_box`), 패거리 귀환(PFRTUN), 그룹 게이트는 범위 밖이다(§5).

## 1. Overview

### 1.1 Background

**세 동사가 passthrough로 떨어진다.** 웹 클라이언트 동사 표(`packages/client/src/commandLine/oracleVerbTable.ts`)에 `경계`→`prepare`(:173), `귀환`·`귀`→`return_square`(:187-188), `눌러`·`밀어`→`special`(:374-375)이 원본 순서대로 있지만, 해석 핸들러 표(`commandLine/interpretCommandLine.ts:21-57`)에 세 handler가 없어 `debug:echo`로 간다. `clientCommandSchema`(`packages/shared/src/protocol/commands.ts`)에도 대응 variant가 없다.

**명령 테이블** (`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`):

| 동사 | 줄 | cmdno | 함수 |
|---|---|---|---|
| `경계` | :346 | 66 | `prepare` (`command9.c:439-472`) |
| `귀환`·`귀` | :365-366 | 81 | `return_square` (`command1.c:766-818`) |
| `눌러`·`밀어` | :555-556 | -2 | 함수 없음 — `process_cmd`(`command1.c:625-626`)가 음수 cmdno를 `special_cmd(ply, 2, cmnd)`로 보낸다(`special1.c:91-117`). 2는 `SP_COMBO`(`mtype.h:554`) |

주문 표에도 `귀환`(`global.c:593`, `SRECAL` → `recall`)이 있지만 시전 명령의 주문 이름이라 이 토픽의 명령과 다른 경로다(§5).

#### 1.1.1 오라클 판정 표

**귀환** — `return_square` (`command1.c:766-818`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | :777-780 | `ply_is_attacking`(:820-836 — 방 안 몬스터 중 하나라도 적대 목록에 이 플레이어가 있음) | "당신은 싸우고 있는 중입니다!!" 끝 |
| 2 | :782-785 | 현재 방 번호 == 1001 | "당신은 이미 광장에 와 있습니다!" 끝 |
| 3 | :787-796 | 그룹 소속(따르는 대상이 있거나 따르는 사람이 있음) | "먼저 그룹에서 나오세요." 끝 |
| 4 | :798-804 | `level > 20 && class < INVINCIBLE` | "당신이 귀환하려하자 흑암의 세력이 당신의 도력을 뺏습니다.\n", `mpcur = 0`, 계속 |
| 5 | :807 | — | 본인 "당신이 \"귀환!\"이라고 외치자 이상한 힘에 의해 어딘가로 빨려들어갑니다." |
| 6 | :808 | PDMINV 아님 | 출발 방(본인 제외) "\n%m님이 갑자기 사라집니다!" |
| 7 | :810-815 | — | `del_ply_rom` → PFRTUN 아니면 1001, 맞으면 `3300 + daily[DL_EXPND].max`(패거리 번호) 로드 → `add_ply_rom` |
| 8 | `room.c:37-40`(add_ply_rom) | PDMINV·PHIDDN 둘 다 아님 | 도착 방(본인 제외) "\n%M%j 도착하였습니다." |
| 9 | `room.c:42-46`(add_ply_rom) | — | 상주 몬스터·아이템 채우기, `check_exits`(문 재닫힘), 본인에게 `display_rom` |
| 10 | :816 | PDMINV 아님 | 도착 방(본인 제외) "\n%m님이 갑자기 자욱한 연기와 함께 나타났습니다!" |

귀환 메모:
- 은신(PHIDDN)·투명(PINVIS)을 풀지 않는다. 방송 6·10은 PDMINV만 보고 PHIDDN은 보지 않는다 — 숨은 사람도 이름이 알려진다. 8은 PHIDDN이면 억제한다.
- `%m`은 `crt_str(…, CAP)`(`io.c:663-664`)라 "님"을 붙이지 않고 문구가 "님이"를 쓴다. 투명 행위자는 PDINVI가 없는 수신자에게 "누군가"로 보인다(`misc.c:138-140`, `io.c:614-615`).
- 이동 게이트(레벨·인원·전용방·시간 등)와 `check_traps`를 타지 않는다. 대기시간·비용이 없다. 1001 로드 실패를 검사하지 않는다.
- 경험치 감소는 주석 처리돼 있다(:801-803).
- PFRTUN(58, "패거리귀환 설정")은 `설정 패거리귀환`(`command5.c:943-948`, PFAMIL일 때만)이 켜고 `해제 패거리귀환`(`command5.c:1056-1059`)이 끈다. 1001에 있으면 패거리원도 2에서 막힌다.

**경계** — `prepare` (`command9.c:439-472`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | :448-451 | PPREPA(24) 켜짐 | "당신은 이미 함정들을 주의하고 있습니다." 끝 |
| 2 | :453-459 | `t < LT(LT_PREPA)` (`lasttime[20]` ltime+interval) | `please_wait(남은 초)` 끝 |
| 3 | :461-462 | — | `ltime = t`, `interval = (class == DM) ? 0 : 15` |
| 4 | :464-466 | — | 본인 "당신은 이제부터 함정이 있나 살펴보며 갑니다.", 방(본인 제외) "\n%M이 함정을 조심하며 갑니다." |
| 5 | :467-469 | — | PPREPA 켬, PBLIND면 곧바로 끔 |

경계 메모:
- 실명이어도 대기시간을 쓰고 두 문구가 모두 나간 뒤 플래그만 남지 않는다.
- PPREPA를 읽는 곳은 `check_traps`(`room.c:772-`)뿐이다(그 밖은 DM 상태 표시 `dm2.c:370`). `check_traps`는 방에 함정이 없으면(`trap == 0`) PPREPA를 끄고(:781-783), 함정 1·2·3·6·7이면 민첩 굴림 앞에서(:793-797), 4·5면 지능 굴림 앞에서(:804-809) 성공·실패와 무관하게 끈다. 그 밖의 함정 번호는 `default: return`(:814-815)이라 끄지 않는다.
- `check_traps`를 부르는 곳은 이동(`command2.c:626`)·가(`command6.c:354`)·도망(`command7.c:131`)·`command10.c:231`(명령 테이블에서 주석 처리된 은신술 `sneak`, `global.c:351`)이다. 귀환·사망·물약 이동은 부르지 않는다.
- 원본은 플래그와 `lasttime`을 플레이어 파일에 저장하고, 로그인 때 모든 `lasttime`의 ltime을 접속하지 않은 시간만큼 민다(`player.c:121-125`).

**눌러·밀어** — `special_cmd(ply, SP_COMBO, cmnd)` (`special1.c:91-117`) → `special_obj` (`special1.c:24-84`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | special1.c:101-104 | 인자 없음(`cmnd->num < 2`) | "무얼 누릅니까?\n" 끝 |
| 2 | special1.c:37-58 | 지목: 미착용 소지품(`find_obj`, PDINVI 아니면 OINVIS 제외) → 1단 실패 또는 서수 0이면 착용 슬롯(`EQUAL`만, 가시성 게이트 없음) → 방 바닥(`find_obj`) | — |
| 3 | special1.c:60-63 | 못 찾음 | "그같은 물건이 없습니다.\n" 끝 |
| 4 | special1.c:65-66 → :109-112 | `obj->special != SP_COMBO` | "무얼 하려고 하는데요?.\n" 끝 |
| 5 | special1.c:77-78 | SP_COMBO | `combo_box`(`special1.c:124-174`) |

`combo_box` 요약(이식하지 않는다, D1): 단추 숫자 `sdice`를 세션 버퍼 `tempstr[3]`에 붙이고(`ndice == 1`이거나 70바이트 초과면 새로 시작), 길이가 정답(`use_output`) 이상이 되면 틀리면 20~40 피해(HP < 1이면 사망)·버퍼 비움, 맞으면 `pdice`번째 출구(루프가 `i < pdice` 동안만 돌아 0·1은 첫 출구)의 XLOCKD·XCLOSD를 끄고 ltime을 갱신한다. "Click."과 "%M이 %i를 눌렀습니다." 관찰 통지를 낸다.

눌러 메모: 은신·투명을 풀지 않는다. 4까지의 경로는 관찰자 통지가 없다. `special1.c`가 빌드본이다(`Makefile:20` `special1.o`, `sp.c`는 빌드에서 빠진 옛 사본).

#### 1.1.2 데이터 사실 (`data/world`, `legacy/muhan/rooms`)

- **SP_COMBO 물건은 템플릿에만 있고 인스턴스가 없다.** `objects.json`의 `special == 2`는 30종(233-240·262-265·408-415·421-425·433-436·469, 색 단추·고리·석상)이다. `rooms.json`의 바닥 아이템(중첩 포함)과 `creatures.json`의 `carry`에 이 30종은 0개다. 원본 방 파일의 `perm_obj[10]`(구조체 오프셋 336, 219방 320슬롯이 설정됨)에도 0개다. 포트는 `perm_obj`를 적재하지 않는다(`packages/port/parseRoom.js`가 `perm_mon`까지만 읽는다). 즉 원본 as-shipped에서도 포트에서도 눌러는 1·3·4 거부로만 끝난다. 30종 데이터와 분석은 `docs/notes/game-analysis-20260625/a11-special-objects.md` §2.3.
- **함정 방은 32곳이다.** `trap` 값 분포: 1(구덩이) 17, 2 4, 3 5, 5 1, 7 4, 49 1(`3601 혼돈의 땅 입구` — 정의 없는 값, `check_traps`에서 PPREPA를 끄지 않는다). 포트 `RoomNode`에는 `trap`이 없고(`packages/shared/src/worldGraph.ts:258`, `packages/server/src/world/worldGraph.ts:82-85`) 함정 발동도 이식되지 않았다(`docs/specs/movement-rooms.md:339`).
- **광장 1001**이 있다(`lolevel`·`hilevel` 0, `trap` 0). 패거리 귀환 대상 3301-3315는 있고 3316은 없다(PFRTUN 미이식이라 이 토픽에서 쓰지 않는다).

#### 1.1.3 포트 현황

- **출구 없는 재배치가 있다.** `relocateOccupant(deps, source, target, actor, { exitless: true })`(`world/tryMove.ts:292-327`)가 leave 방송(`exited`) → 점유 제거 → `onRoomLeft` → 점유 추가 → join 방송(`entered`, announce는 PDMINV·PHIDDN 억제 — `world/presence.ts:66-81`) → `onRoomEntered`(활성화·상주 리스폰·문 재닫힘) 순서를 지킨다. 초인의 돌(`ws/handlers/itemUseSpecialPotion.ts:160-195`)이 선례다. `entered` announce 문구 "님이 도착하였습니다."는 원본 귀환 8단계와 같다(`client/src/transport/presence.ts:30-32`).
- **전투 판정**: `isFightingInRoom(room, characterId)`(`world/moveGates.ts:161-166`)가 `ply_is_attacking`이다.
- **그룹·따라 명령이 없다.** 그룹 상태가 포트에 없어 귀환 3단계는 도달하지 않는다.
- **PFRTUN 표현이 없다.** 캐릭터 문서에 `family`(PFAMIL, `schema/character.ts:167-170`)는 있지만 패거리귀환 설정은 없다. 옵션 키는 `wimpy` 하나다(`ws/handlers/options.ts`).
- **숨어(#247)가 플래그+대기 명령의 선례다** — `ws/handlers/hide.ts`(본인 `world:hid`, 관찰자 `world:hideObserved`, 투명 행위자는 비감지 관찰자 생략 D13). 대기는 비영속 저장소(`ws/hideCooldowns.ts`)이고 세션 종결 때 `liveWorldWiring.ts:528`이 지운다. 잠력격발(#249)은 효과와 대기를 영속 필드 하나(`upDmg: {until, readyAt}`)에 담고 `character/timerShift.ts`가 오프라인 시간만큼 민다.
- **물건 지목**: `resolveCarriedObject`(`items/carriedTargetResolver.ts:241-`, 미착용 → 착용 2단, 원본 `if(!obj_ptr || !val)` 그대로)와 `resolveRoomItem`(`world/roomTargetResolvers.ts:265-268`, OINVIS 게이트)이 눌러 2단계와 같은 규칙이다.
- **도력 반영**: 세션 중 hp·mp의 기준 상태(authoritative)는 전투상태다. 결과 문서 확정은 `commitRefreshedCharacter`(`ws/commitRefreshedCharacter.ts`)가 재조립 → 전투상태 hp·mp 동기 → register → 마킹을 한다.
- **명령 deps 조립**: 문·상점·은행은 `ws/commandRegistryDeps.ts`의 `assemble*`가 라이브 월드 묶음의 기존 인스턴스(`moveDeps`·`attackDeps`·`castDeps`·`itemDeps`)를 참조 그대로 싣는다. `ws/liveWorldWiring.ts`(767줄)와 `ws/fsm/sessionFsm.ts`(817줄)는 다른 토픽(server-module-size-split)이 나눌 예정이다.
- `PROTOCOL_VERSION`은 develop 43이고(`shared/src/protocol/version.ts:7`), 병행 토픽 #310(pvp-spell-debuff-opening)이 44를 쓴다.

### 1.2 Purpose

- 세 동사(별칭 포함 다섯 동사)가 원본 판정 순서와 원문 문구대로 동작하게 한다.
- 귀환은 이동·도망·초인의 돌과 같은 재배치 경로로 방 점유·presence·활성 집합을 바꾸고, 관찰자에게 원본 두 문구를 원본 순서로 보낸다.
- 경계 상태와 대기시간이 재접속을 넘어 원본처럼 남고, 이동·도망 도착에서 원본과 같은 조건으로 꺼지게 한다. 함정 발동 토픽이 이 상태를 그대로 읽을 수 있게 한다.
- 눌러는 도달 가능한 경로(거부 셋)를 원본대로 내고, 도달 불가 분기(조합 자물쇠)는 데이터가 바뀌면 테스트와 로그로 드러나게 한다.

### 1.3 결합 근거 (Mergeable Unit Check)

목표(§2)는 명령별로 나뉘고 각각 독립 배포가 가능하다. 분할 신호("목표 3개 이상이 각각 독립 배포 가능")에 걸리지만 한 토픽으로 둔다.

- **이슈가 한 줄로 묶었다.** #206 본문의 "이동 확장 — 귀환·경계·눌러"가 하위 토픽 하나다.
- **와이어 버전이 한 번만 바뀐다.** 나누면 `PROTOCOL_VERSION`을 세 번 올리고, 병행 토픽 #310과의 재번호 충돌도 세 번 겪는다.
- **세 명령 모두 작다.** 눌러는 거부 셋과 지목뿐이고 이벤트가 없다. 경계는 숨어 선례의 축소판이다. 공유 파일(`router.ts`·`commandRegistryDeps.ts`·`interpretCommandLine.ts`·`describeEvent.ts`·`errorLifetime.ts`·`combatLogFilter.ts`)을 세 번 고치는 비용이 명령 하나의 구현보다 크다.

리뷰에서 크다고 판정되면 자를 자리: Story를 G1(귀환) → G2(경계, 방 `trap` 적재 포함) → G3(눌러) 순서로 두고, 각 묶음이 자기 와이어 variant만 더하게 한다. 이때 앞 묶음 PR이 버전을 올리고 뒤 묶음은 같은 버전 안에서 variant를 더하지 않는다(새 PR이면 다시 +1).

| Criterion | 판정 |
|---|---|
| Independently deployable | 예 — 새 명령을 더하고, 기존 이동·도망은 경계 해제 한 단계만 늘어난다 |
| Independently revertible | 예 — 되돌리면 세 동사가 passthrough로 돌아간다. 캐릭터 필드는 optional이라 남은 문서 값은 무시된다 |
| Independent of other PRs | 예 — #310과는 버전 번호·공유 파일만 겹친다(§3.9) |
| Coupling Rationale | 위 세 항목 |

## 2. Goals

1. **G1 귀환.** `world:recall` 명령이 원본 판정 1·2·4·5~10을 따른다. 전투 중·이미 광장이면 원문으로 거부하고, 레벨 21 이상 비무적은 도력을 0으로 만든 뒤, 출구 없는 재배치로 1001에 옮긴다. 관찰자는 출발 방에서 "사라집니다", 도착 방에서 "도착하였습니다"(presence)와 "연기와 함께 나타났습니다"를 원본 순서로 받는다. 본인은 결과 문구와 도착 방 `world:room`을 받는다.
2. **G2 경계.** `world:prepare` 명령이 원본 판정 1~5를 따른다. 경계 상태와 다음 시도 가능 시각을 캐릭터 문서에 영속하고, 이동·도망 도착 방의 함정 번호가 0 또는 1~7이면 상태를 끈다. 방 노드에 `trap`을 싣는다.
3. **G3 눌러.** `world:push` 명령이 원본 판정 1~4를 원문으로 거부한다. SP_COMBO 물건을 지목하면 조합 자물쇠 대신 `error{internal}`과 로그로 격리한다(도달 불가, D1).
4. **G4 와이어와 클라이언트.** 명령 3개·이벤트 4개를 더하고 `PROTOCOL_VERSION`을 올린다(45 예정, D11). 클라이언트는 다섯 동사를 해석해 송신하고 원문으로 표시한다.
5. **G5 테스트와 문서.** 판정 순서 단위 테스트, 실제 `data/world` 통합 테스트(귀환 관찰자 두 방, 도력 박탈, 경계 해제와 3601 유지, SP_COMBO 인스턴스 0개 고정), 경계 상태 property 테스트를 더한다. `movement-rooms.md`·`character-flags.md`·`transport-protocol.md`를 고친다.

## 3. Architecture

### 3.1 구성 요소

```
client  interpretMovementCommand ──world:recall / world:prepare / world:push──▶ router
                                                                                 │
             ┌───────────────────────────────────────┬───────────────────────────┼────────────────────────┐
             ▼                                       ▼                           ▼
   createRecallHandler (ws/handlers/recall.ts)   createPrepareHandler          createPushHandler
     judgeRecall (world/recall.ts)                 (ws/handlers/prepare.ts)      (ws/handlers/push.ts)
     → 도력 박탈 commitRefreshedCharacter          judgePrepare·applyPrepare     resolveCarriedObject
     → recallObserved(vanished) → relocateOccupant  (world/trapPrepare.ts)       → resolveRoomItem
       {exitless} → recallObserved(appeared)       → prepareObserved             → 거부 문구 / SP_COMBO 격리
     → markCharacterDirty → world:room
                                                   이동·도망 도착: clearPrepareOnArrival(character, room)
                                                   (handlers/move.ts 성공 경로, handlers/flee.ts persistChange)
```

| 파일 | 패키지 | 역할 |
|---|---|---|
| `protocol/movementCommands.ts` (신규) | shared | `world:recall`·`world:prepare`·`world:push` variant(bankCommands.ts 선례) |
| `protocol/movementEvents.ts` (신규) | shared | `world:recalled`·`world:recallObserved`·`world:prepared`·`world:prepareObserved` 스키마(doorEvents.ts 선례) |
| `protocol/commands.ts`·`events.ts`·`index.ts`·`version.ts` | shared | union 등록 한 줄씩, export, 버전 |
| `schema/character.ts` | shared | `trapPrepare` 필드(D7) |
| `worldGraph.ts` | shared | `RoomNode.trap?: number` |
| `world/worldGraph.ts` | server | rooms.json `trap` → `RoomNode.trap`(키가 없으면 0) |
| `world/recall.ts` (신규) | server | `RECALL_ROOM_ID = 1001`, 순수 판정 `judgeRecall`(전투 → 광장 → 박탈 여부), 원문 `RECALL_MESSAGES` |
| `world/trapPrepare.ts` (신규) | server | `judgePrepare`(이미 경계 → 대기), `prepareInterval(class)`, `clearsPrepareOnArrival(trap)`, 원문 `PREPARE_MESSAGES` |
| `character/trapPrepare.ts` (신규) | server | `isPrepareActive`·`setTrapPrepare`·`clearPrepareOnArrival` 불변 갱신 |
| `character/timerShift.ts` | server | `trapPrepare.readyAt` 오프라인 이동 |
| `world/markCharacterDirty.ts` | server | `trapPrepare` 객체 1단 복사(`upDmg` 선례) |
| `ws/handlers/recall.ts` (신규) | server | `createRecallHandler` |
| `ws/handlers/prepare.ts` (신규) | server | `createPrepareHandler` |
| `ws/handlers/push.ts` (신규) | server | `createPushHandler`, 원문 `PUSH_MESSAGES` |
| `ws/handlers/movementObservers.ts` (신규) | server | 귀환·경계 관찰자 통지(투명 행위자 생략, `actorObservedForFlags` 선례) |
| `ws/movementCommandDeps.ts` (신규) | server | `RecallHandlerDeps`·`PrepareHandlerDeps`·`PushHandlerDeps`, `assembleRecallDeps`·`assemblePrepareDeps`·`assemblePushDeps` |
| `ws/router.ts` | server | `GameCommandDeps`에 `recall`·`prepare`·`push` 필드와 등록 세 블록 |
| `ws/commandRegistryDeps.ts` | server | `assemble*` 세 줄 |
| `ws/handlers/move.ts`·`ws/handlers/flee.ts` | server | 도착 문서에 `clearPrepareOnArrival` 한 단계 |
| `commandLine/interpretMovementCommand.ts` (신규)·`interpretCommandLine.ts` | client | `return_square`·`prepare`·`special` 해석 |
| `components/describeMovementEvent.ts` (신규)·`describeEvent.ts` | client | 원문 표시 |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | client | 새 이벤트 네 개 항목 |

`ws/liveWorldWiring.ts`·`ws/fsm/sessionFsm.ts`는 바꾸지 않는다(D12). 새 deps는 `CommandDepsWiring`이 이미 고르는 필드(`moveDeps`·`attackDeps`·`castDeps`·`itemDeps`)만으로 조립한다.

### 3.2 와이어 계약 (프로토콜 v45 예정)

```ts
// 명령
{ type: 'world:recall', id?: string }
{ type: 'world:prepare', id?: string }
{ type: 'world:push', target?: string /* max COMMAND_TARGET_MAX */, ordinal?: number /* 1..99, target이 있을 때만 */, id?: string }

// 이벤트 (상태 이벤트 — correlationId 없음. 거부는 모두 error{rule_rejected, 원문}이 id를 반향한다)
{ type: 'world:recalled', mpDrained: boolean }                                        // 본인
{ type: 'world:recallObserved', actor: OccupantRef, phase: 'vanished' | 'appeared' }  // 관찰자
{ type: 'world:prepared' }                                                            // 본인
{ type: 'world:prepareObserved', actor: OccupantRef }                                 // 관찰자
```

- `world:push`의 `target` 생략은 원본 "인자 없음"이다. 서버가 "무얼 누릅니까?"로 거부한다(문 명령의 빈 `exit` 선례 대신 생략을 쓴다 — 빈 문자열을 지목으로 받을 이유가 없다).
- 관찰자 이벤트의 `actor`는 항상 `OccupantRef`다. 투명 행위자를 보지 못하는 관찰자에게는 이벤트를 보내지 않는다(D5).
- 귀환 성공의 방 이동은 기존 `world:presence`(`exited`·`entered`)와 `world:room`이 맡는다. 새 presence 변화 종류를 만들지 않는다(D4).

### 3.3 귀환 흐름 (`ws/handlers/recall.ts`)

1. `now`를 1회 읽고 라이브 엔트리·출발 방을 해석한다. 없으면 `error{internal}`.
2. `judgeRecall({ fighting: isFightingInRoom(source, id), roomId, level, class })` — 전투 → "당신은 싸우고 있는 중입니다!!", 광장 → "당신은 이미 광장에 와 있습니다!"를 `error{rule_rejected}`로 돌려준다. 그룹 단계는 두지 않는다(D3).
3. 목적지 `resolveRoom(1001)`. 없으면 `error{internal}`(상태 변화 없음, D15).
4. 박탈(`level > 20 && class < INVINCIBLE`)이면 라이브 엔트리를 다시 읽어 전투상태 hp·mp를 얹고(`applyVitals`) `mpCurrent: 0`으로 바꾼 문서를 `commitRefreshedCharacter`로 확정한다(D6).
5. 출발 방 관찰자에게 `world:recallObserved{vanished}` — 행위자 flags에 PDMINV가 있으면 보내지 않는다(D5).
6. `relocateOccupant(tryMoveDeps, source, plaza, actor, { exitless: true })` — 출발 방 `exited`(무음), 도착 방 `entered`(announce는 PDMINV·PHIDDN 억제), 활성화·상주 리스폰·문 재닫힘 훅.
7. 도착 방 관찰자에게 `world:recallObserved{appeared}`(5와 같은 억제).
8. 라이브 엔트리를 다시 읽어 `currentRoom = 1001`인 새 문서를 register·마킹한다(재배치 훅이 엔트리를 교체했을 수 있다 — 도망 `persistChange` 선례).
9. 반환 `[world:recalled{mpDrained}, (박탈이면) character:stats, world:room(projectRoomView — 시야 게이트 #129 포함)]`.

은신·투명은 풀지 않는다. `trapPrepare`는 건드리지 않는다(원본 귀환은 `check_traps`를 부르지 않는다).

### 3.4 경계 흐름 (`ws/handlers/prepare.ts`)과 해제

1. `now` 1회 → 라이브 엔트리·방 해석(없으면 `error{internal}`, 대기 소모 없음).
2. `judgePrepare(trapPrepare, now)` — `active`면 "당신은 이미 함정들을 주의하고 있습니다.", `now < readyAt`이면 `pleaseWaitMessage(readyAt - now)`(`ws/castGates.ts:172`)를 `error{rule_rejected}`로.
3. flags 1회 합성(`composeCharacterFlags`) → `trapPrepare = { active: !PBLIND, readyAt: now + prepareInterval(class) }`(DM 0, 그 밖 15) → register·마킹.
4. 관찰자 `world:prepareObserved`(투명 행위자 생략). PDMINV 억제는 없다(원본 :465가 보지 않는다).
5. 반환 `[world:prepared]`.

**해제**(`clearPrepareOnArrival(character, arrivedRoom)`): `trapPrepare?.active`이고 `clearsPrepareOnArrival(room.trap ?? 0)`(0 또는 1~7)이면 `active: false`로 바꾼 새 문서를 돌려준다. 호출 지점은 원본 `check_traps` 호출 지점 중 포트에 있는 둘이다.
- 이동 성공(`handlers/move.ts` (6) — `currentRoom` 갱신과 같은 문서, 마킹 전). 등반 부상으로 멈춘 경우와 거부는 도착이 아니라 부르지 않는다.
- 도망 통과(`handlers/flee.ts` `persistChange`의 `currentRoom` 반영과 같은 문서). 되돌아옴(bounced)은 부르지 않는다.

`readyAt`은 해제와 무관하게 남는다. 함정 발동 굴림은 없다(§5).

### 3.5 눌러 흐름 (`ws/handlers/push.ts`)

1. `target` 없음 → "무얼 누릅니까?".
2. 라이브 엔트리·방 해석, flags 합성. `resolveCarriedObject(inventory, target, flags, ordinal)` → 없으면 `resolveRoomItem(room, target, flags, ordinal)`.
3. 못 찾음 → "그같은 물건이 없습니다.".
4. `special !== SP_COMBO(2)` → "무얼 하려고 하는데요?.".
5. SP_COMBO → 로그(`characterId`·물건 이름·`objnum`) + `error{internal}`(D1).

문구 끝 `\n`은 싣지 않는다(기존 원문 상수 관례). 은신·투명 해제와 관찰자 통지가 없다.

### 3.6 클라이언트

- `interpretMovementCommand(handler, parsed)`: `return_square` → `world:recall`, `prepare` → `world:prepare`(두 명령 모두 인자를 버린다 — 원본이 `cmnd`를 읽지 않는다), `special` → 첫 인자가 없으면 `{type:'world:push'}`, 있으면 `toArgNameForm`으로 `target`·`ordinal`. 서수가 와이어 범위 밖이면 "그같은 물건이 없습니다."로 로컬 거부한다(문 명령 P6 선례). 셋째 이후 인자는 버린다.
- 표시(`describeMovementEvent.ts`):
  - `world:recalled` — `mpDrained`면 "당신이 귀환하려하자 흑암의 세력이 당신의 도력을 뺏습니다." 다음에 공백 하나로 "당신이 \"귀환!\"이라고 외치자 이상한 힘에 의해 어딘가로 빨려들어갑니다."(로그 한 행, `world:hid` 선례).
  - `world:recallObserved` — `vanished` "<이름>님이 갑자기 사라집니다!", `appeared` "<이름>님이 갑자기 자욱한 연기와 함께 나타났습니다!".
  - `world:prepared` — "당신은 이제부터 함정이 있나 살펴보며 갑니다."
  - `world:prepareObserved` — "<이름>님이 함정을 조심하며 갑니다."(`%M`은 "님"을 붙인다).
- `errorLifetime.ts`: 본인 결과 두 개는 `true`(직전 오류 해제), 관찰자 두 개는 `false`. `combatLogFilter.ts`: 네 개 모두 `false`.
- 버튼·폼은 더하지 않는다(D13).

### 3.7 저장

- 귀환: `currentRoom` 변경을 새 문서로 1회 마킹한다(`liveSessionLifecycleAdapter.ts:64`가 요구하는 비이동 `currentRoom` 변이의 자기 마킹). 박탈은 `commitRefreshedCharacter`가 별도로 1회 마킹한다.
- 경계: `trapPrepare` optional 필드. `schemaVersion`을 올리지 않고 backfill하지 않는다(키 부재 = 꺼짐·대기 없음, `hidden` D2 선례). 끄기는 `active: false` 대입이다(flush는 `$set`만 쓴다 — `hidden` D3 선례). `markCharacterDirty`가 객체를 1단 복사하고 `timerShift`가 `readyAt`을 민다.
- 눌러: 저장 영향 없음.

### 3.8 바꾸지 않는 것

- `world/tryMove.ts`(`relocateOccupant` 시그니처·presence 문맥), `world/presence.ts`, `ws/presenceBroadcaster.ts`, `world/moveGates.ts`.
- `ws/liveWorldWiring.ts`, `ws/fsm/sessionFsm.ts`, `ws/hideCooldowns.ts`.
- `legacy/muhan`, `data/world`, `packages/port`(`trap`은 이미 rooms.json에 있다).
- 주문 `귀환`(SRECAL)의 seam(`magic/instantEffects.ts:224`).

### 3.9 병행 토픽과 겹치는 곳·위험

`git -C ../muhan.worktrees/pvp-spell-debuff-opening diff --name-only origin/develop...HEAD`(#310, 2026-12-21 기준)와 이 토픽의 변경 예정 파일이 겹치는 곳:

| 파일 | #310 변경 | 이 토픽 변경 | 처리 |
|---|---|---|---|
| `packages/shared/src/protocol/version.ts`·`version.test.ts` | 43 → 44 | → 45 | D11 재번호 규칙. 나중에 병합하는 쪽이 develop+1로 고친다 |
| `packages/shared/src/protocol/events.ts` | pvp 마법 이벤트 import·union | movement 이벤트 import·union 한 줄씩 | 줄 단위 충돌만 예상. 별도 파일에 스키마를 두어 충돌 폭을 줄인다 |
| `packages/shared/src/protocol/index.ts`·`index.test.ts` | export·버전 단언 | export·버전 단언 | 같음 |
| `packages/client/src/components/describeEvent.ts` | pvp 마법 문구 위임 | movement 문구 위임 한 줄 | 같음 |
| `packages/client/src/components/combatLogFilter.ts`·`.test.ts` | 새 이벤트 항목 | 새 이벤트 항목 | 같음 |
| `packages/client/src/transport/errorLifetime.ts`·`.test.ts` | 새 이벤트 항목 | 새 이벤트 항목 | 같음 |
| `docs/specs/transport-protocol.md` | v44 절 | v45 절 | 버전 절 순서만 맞춘다 |
| `docs/specs/character-flags.md` | 변경 | `trapPrepare` 행 | 다른 절이면 충돌 없음 |

간접 의존: `ws/castGates.ts`(#310이 수정)에서 `pleaseWaitMessage`를 import만 한다 — 시그니처가 바뀌면 경계 핸들러가 깨진다(#310 diff에서 바뀌지 않음을 확인했다 — §6 OQ1). `ws/handlers/combatHandlerDeps.ts`(#310 수정)의 `AttackHandlerDeps`에서 `sendToRoom`·`liveRegistry`·`combatRegistry`를 고른다 — 필드 이름이 바뀌면 `movementCommandDeps.ts` 조립이 깨진다. #310은 이 파일의 JSDoc 한 줄만 바꿨다(§6 OQ1).

구현 메모(리뷰 노트): `ws/handlers/move.ts`의 `deps.liveRegistry`는 `Pick<LiveCharacterRegistry, 'get'>`이고 성공 경로가 `currentRoom`을 그 자리에서 고친다. `clearPrepareOnArrival`이 새 `Character`를 돌려주므로 `MoveHandlerDeps['liveRegistry']`에 `'register'`를 더하거나 기존 `register` 경로를 써서 반영하고, `liveWorldWiring.ts`는 바꾸지 않는다(D12). 귀환 재배치 뒤 라이브 엔트리 재조회가 `undefined`이면 `flee.ts` `persistChange`처럼 `error{internal}`로 막는다.

그 밖의 위험:
- **`handlers/move.ts`·`handlers/flee.ts`는 이동·도망의 핵심 경로다.** 해제 단계는 도착 문서 조립에 한 단계를 더할 뿐이고 이벤트 순서·마킹 횟수를 바꾸지 않는다. 기존 이동·도망 테스트 전부가 회귀 가드다.
- **와이어 이름 `world:push`**는 동작(조합 자물쇠가 출구를 연다)을 기준으로 `world:`에 둔다. 조합 자물쇠를 이식하는 토픽이 결과 이벤트를 같은 네임스페이스에 더한다.

### 3.10 테스트 전략

**server 단위**
- `world/recall.test.ts`: 판정 순서 — 전투이면서 1001이면 전투 문구, 1001이면 광장 문구, 레벨 20은 박탈 없음·21은 박탈, class 8(INVINCIBLE 미만) 박탈·9 이상 박탈 없음.
- `world/trapPrepare.test.ts`: 이미 경계면 대기 중이어도 경계 문구가 먼저, `now == readyAt` 통과·`now < readyAt` 대기 문구(1초 "1초만"), DM 간격 0, `clearsPrepareOnArrival` 0·1·5·7 참, 8·49 거짓.
- `character/trapPrepare.test.ts`·`timerShift.test.ts`·`markCharacterDirty.test.ts`: 불변 갱신, 키 부재·`null` 보존, `readyAt` 이동, 별칭 없음.
- `handlers/recall.test.ts`: 응답 순서(`world:recalled` → stats → `world:room`), 관찰자 이벤트 순서(출발 방 vanished → presence exited → 도착 방 presence entered → appeared), PDMINV면 두 관찰 이벤트 없음·presence는 있음, 투명 행위자는 비감지 관찰자에게 관찰 이벤트 없음·감지 관찰자에게 있음, 은신 행위자는 관찰 이벤트 있음(presence entered는 기존 규칙대로 없음), 거부 경로에서 점유·문서·마킹 불변, 1001 미해석 internal, 박탈 시 전투상태 mp 0과 문서 mp 0 일치, 은신·`trapPrepare` 불변.
- `handlers/prepare.test.ts`: 성공 시 `active`·`readyAt`, 실명이면 `active: false`인데 `readyAt`·두 이벤트는 있음, 거부 시 문서 불변, 관찰자 투명 생략.
- `handlers/push.test.ts`: 인자 없음·미해석·비 SP_COMBO(SP_MAPSC 물건 포함)·SP_COMBO internal+로그, 지목 순서(소지품이 바닥보다 먼저, 착용품 2단, OINVIS 바닥 물건은 PDINVI 없으면 미해석).
- `handlers/move.test.ts`·`flee.runFlee.test.ts` 추가: 경계 중 함정 0 방 도착이면 꺼짐, 3601형(trap 49) 방이면 유지, 거부·등반 부상·되돌아옴이면 유지, 마킹 횟수 불변.

**server property** (fast-check, `docs/specs/property-testing.md` 규약)
- 무작위 `trapPrepare`·`now`·class·실명·`trap`에서: 경계 성공 뒤 `readyAt >= now`이고 실명이면 `active`가 거짓이다. `clearPrepareOnArrival`은 `readyAt`을 바꾸지 않고 `active`를 켜지 않는다.

**server 통합** (라이브 월드 묶음, 실제 `data/world`)
- 두 캐릭터: A가 다른 방에서 귀환, 출발 방의 B와 1001의 C가 각각 vanished·presence와 presence·appeared를 받고, A의 다음 `world:room.roomId === 1001`, 저장 대기열 문서 `currentRoom === 1001`.
- 레벨 21 캐릭터 귀환 → `character:stats.mpCurrent === 0`, 재접속 hydrate 뒤에도 0.
- 몬스터와 전투 중 귀환 → 거부, 방 불변.
- 경계 → 함정 없는 인접 방으로 이동 → 다시 경계가 성공(대기시간이 지난 뒤). 3601로 이동한 경우 "이미" 거부.
- 실데이터 고정: `objects.json`의 SP_COMBO 30종, `rooms.json` 바닥(중첩 포함)·`creatures.json` carry의 SP_COMBO 인스턴스 0개(초인의 돌 pdice 6 실데이터 고정 선례). 0이 아니게 되면 D1을 다시 연다.

**shared**
- 명령 스키마: `world:push`의 `ordinal`만 있는 입력 거부, `target` 상한, 나머지 둘의 strict. 이벤트 스키마 네 개 수락·거부. `PROTOCOL_VERSION === 45`(D11 재번호 시 갱신).

**client**
- `interpretMovementCommand.test.ts`: `귀`·`귀환 아무거나`는 인자 없는 `world:recall`, `경계`, `눌러`(인자 없음), `눌러 단추 2`, `밀어 단추 0`·`단추 100` 로컬 거부, `oracleVerbTable` 접두 해석과의 결합(`interpretCommandLine.test.ts`).
- `describeMovementEvent.test.ts`: 원문 문구(따옴표·느낌표·마침표 포함).

**가드**: `wc -l < packages/server/src/ws/liveWorldWiring.ts` == 767, `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts legacy/muhan data/world packages/port` 빈 출력.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 눌러의 조합 자물쇠 | 이식하지 않는다. 인자·지목·비 SP_COMBO 거부까지만 옮기고, SP_COMBO를 지목하면 `error{internal}` + 로그로 격리한다. 실데이터 테스트가 인스턴스 0개를 고정한다 | SP_COMBO 인스턴스가 원본 as-shipped(`perm_obj` 포함)와 포트 어디에도 없다(§1.1.2). `combo_box`는 세션 버퍼·HP 피해와 사망·출구 잠금 해제를 함께 건드려 도달 불가 코드치고 크다. 특수 물약 pdice 6(데이터 0개라 미이식, 실데이터 테스트 고정) 선례를 따른다. 조용한 무시 대신 internal로 두어 데이터가 바뀌면 바로 드러난다 |
| D2 귀환 목적지 | 항상 1001이다. PFRTUN 분기(`3300 + 패거리 번호`)는 `설정·해제 패거리귀환`을 연결하는 토픽(#206 계정·환경 명령)이 writer와 함께 넣는다 | 포트에 PFRTUN 표현과 writer가 없어 분기가 도달하지 않는다. writer 없이 필드만 만들면 테스트가 픽스처로만 가능하다(#129 D1 판단과 같다) |
| D3 그룹 게이트 | 판정 단계를 두지 않고 `world/recall.ts` 주석에 원본 단계와 이유를 적는다. 그룹(`따라`·`그룹`)을 이식하는 토픽이 이 자리에 넣는다 | 포트에 그룹 상태가 없다. 항상 거짓인 술어를 두면 그룹 토픽이 이 자리를 놓쳐도 테스트가 통과한다 |
| D4 귀환 이동과 관찰 문구 | 재배치는 `relocateOccupant` 출구 없는 문맥(초인의 돌 선례)이다. 원본 6·10단계 문구는 새 관찰 이벤트 `world:recallObserved{vanished\|appeared}`로 보내고, presence에 새 변화 종류를 만들지 않는다 | presence 스키마는 점유자 목록 갱신의 단일 경로이고 변화 종류를 늘리면 클라이언트 목록 로직·은신 수신 규칙을 함께 고쳐야 한다. 원본도 목록 변화(add/del_ply_rom의 "도착하였습니다")와 귀환 문구를 따로 낸다. `exited`·`entered` 조합은 이미 출구 없는 재배치의 의미로 쓰인다 |
| D5 관찰 통지 가시성 | 귀환 두 문구는 PDMINV면 보내지 않는다. 경계 문구는 PDMINV를 보지 않는다. 투명 행위자는 감지(PDINVI)가 없는 관찰자에게 보내지 않는다. 은신 행위자는 원본처럼 보낸다 | 원본 판정 그대로다(`command1.c:808,816`, `command9.c:465`). PDMINV는 presence announce와 같은 방송 억제 범주이고 목록 필터가 아니라 #129 D1(목록 필터 보류)과 충돌하지 않는다. 투명 생략은 #247 D13·#272 D10 선례(원본 "누군가" 마스킹 대신 노출만 막음), 은신 노출은 #247 D3(원본 우선) 선례다 |
| D6 도력 박탈 반영 | 재배치 전에 전투상태 hp·mp를 얹은 문서의 `mpCurrent`를 0으로 바꿔 `commitRefreshedCharacter`로 확정하고 `character:stats`를 보낸다 | 세션 중 mp의 기준 상태는 전투상태라 문서만 바꾸면 다음 flush가 옛 mp로 덮는다. 원본 순서(박탈 문구 → 귀환 문구 → 이동)를 지킨다 |
| D7 경계 상태 영속 | 캐릭터 문서 optional 필드 `trapPrepare: { active: boolean, readyAt: int } \| null`에 플래그와 대기를 함께 담고, `timerShift`가 `readyAt`을 민다. 비영속 대기 저장소를 쓰지 않는다 | 원본은 PPREPA와 `lasttime`을 저장하고 로그인 때 민다(`player.c:121-125`) — 경계 상태는 재접속을 넘어 남아야 원본과 같다. 효과·대기를 한 엔트리에 담는 것은 `upDmg` 선례다. 숨어식 비영속 저장소(#247 D4)는 세션 종결 정리를 `liveWorldWiring.ts`에 더해야 해 D12와 맞지 않는다 |
| D8 경계 해제 지점 | 원본 `check_traps`의 PPREPA 해제 규칙만 이동 성공·도망 통과 도착에 이식한다(도착 방 `trap`이 0 또는 1~7이면 끔). 방 노드에 `trap`을 싣는다. 귀환·초인의 돌·부활은 끄지 않는다 | 해제하지 않으면 한 번 경계한 뒤 영구히 "이미 주의하고 있습니다"가 되어 원본과 관찰 가능하게 달라진다. 원본 `check_traps` 호출 지점과 정의 없는 값(49)의 비해제까지 맞춘다. `trap` 적재는 rooms.json에 값이 있어 변환기 변경이 없고, 함정 발동 토픽의 입력이 된다 |
| D9 PPREPA 합성 | `composeCharacterFlags`(P-flag hex)에 PPREPA를 넣지 않는다 | 읽는 소비자가 없다(함정 발동 미이식, DM 상태 표시 미이식). 함정 토픽이 필요하면 `trapPrepare.active`에서 합성을 더한다 |
| D10 와이어 형태 | 명령 3개(`world:recall`·`world:prepare`·`world:push`)와 이벤트 4개를 `movementCommands.ts`·`movementEvents.ts`에 두고 union에 한 줄씩 등록한다. 거부는 모두 `error{rule_rejected, 원문}`이다. 눌러는 성공 이벤트가 없다 | `commands.ts`(702줄)·`events.ts`(723줄)가 상한(800)에 가깝다(bankCommands·doorEvents 선례). 숨어(`world:hide` + `world:hid`/`world:hideObserved`)와 같은 명령·본인·관찰자 구조다. 눌러의 도달 가능한 결과는 거부뿐이다(D1) |
| D11 프로토콜 번호 | 45를 예정한다. 규칙: 병합 직전 develop의 `PROTOCOL_VERSION` + 1. #310(44)과 이 토픽 중 **나중에 병합하는 쪽**이 develop을 병합한 뒤 자기 값을 develop+1로 고친다(`version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` 버전 절·shared 스키마 테스트의 단언) | 새 명령·이벤트를 모르는 클라이언트를 핸드셰이크에서 막는다. #129·#310 병합 때 쓴 숫자 충돌 해소 방식과 같다 |
| D12 조립 위치 | 새 deps는 `ws/movementCommandDeps.ts`의 `assemble*`가 `CommandDepsWiring`의 기존 인스턴스(`moveDeps.tryMoveDeps`·`attackDeps`·`castDeps`·`itemDeps`)를 참조 그대로 실어 만들고, `commandRegistryDeps.ts`가 부른다. `liveWorldWiring.ts`·`sessionFsm.ts`는 바꾸지 않는다 | 두 파일은 server-module-size-split이 나눌 예정이고 `liveWorldWiring.ts`는 상한 800에 가깝다. 문·상점·은행 선례이고, 새 원재료(굴림·저장소)가 없어 조립이 참조 복사로 끝난다(불변식 #3) |
| D13 클라이언트 입력 | 명령 입력란 해석만 더하고 버튼·폼은 더하지 않는다 | 문·은행·상점 선례다. 세 명령 모두 인자가 없거나 지목 하나라 입력란으로 충분하다 |
| D14 눌러 지목 규칙 | `resolveCarriedObject`(미착용 → 착용) 뒤 `resolveRoomItem`을 쓴다. 서수가 와이어 범위 밖이면 클라이언트가 "그같은 물건이 없습니다."로 로컬 거부한다 | 원본 `special_obj` 지목(`special1.c:37-58`)이 연구(`study`)의 2단 탐색 + 방 바닥과 같다. 서수 로컬 거부는 #264 D6·#272 P6 선례다 |
| D15 귀환 목적지 미해석 | 1001이 그래프에 없으면 어떤 상태도 바꾸기 전에 `error{internal}`을 돌려준다 | 원본은 로드 실패를 검사하지 않아 정의되지 않은 동작이다. 조립 오류로 보고 격리한다 |
| D16 경계와 실명 | 실명이면 대기를 쓰고 두 문구를 내되 `active`를 켜지 않는다 | 원본 순서(:461-469)가 그렇다. 실명 상태는 `composeCharacterFlags`의 PBLIND로 판정한다 |

## 5. Non-goals

- **함정 발동** — `check_traps`의 굴림·구덩이 낙하·독침·낙석·도력 손상·주문 상실·알몸·경보(`room.c:772-`). 32개 함정 방의 동작이며 별도 토픽이다. 이 토픽은 PPREPA 해제 규칙만 옮긴다(D8).
- **조합 자물쇠** — `combo_box`(D1). 상주 아이템(`perm_obj`) 적재나 DM 생성으로 SP_COMBO 인스턴스가 생길 때 다시 연다.
- **패거리 귀환** — PFRTUN, `설정·해제 패거리귀환`(D2).
- **그룹 게이트** — `따라`·`그룹` 이식 토픽(D3).
- **DM 투명 목록 필터와 writer** — PDMINV 켜는 명령. 이 토픽은 원본 방송 억제 판정만 쓴다(D5).
- **주문 귀환(SRECAL)** — 시전 경로의 `recall` 즉발 효과(`magic/instantEffects.ts:224` seam). 효과가 다르면(목적지·비용) 그 토픽이 이 핸들러와 공유 여부를 정한다.
- **경계의 은신술(`sneak`) 해제 지점** — 원본 명령 테이블에서 주석 처리돼 도달하지 않는다.
- **DM 상태 표시의 "Prepared"** — `dm2.c:370`, 관리 명령 트랙(A13).

## 6. Open Questions

1. **OQ1 #310의 `pleaseWaitMessage`·`AttackHandlerDeps` 변경 여부 — 해소.** #310 브랜치(PR #318, head e49ad9d9) diff를 확인했다. `ws/castGates.ts`에서 `pleaseWaitMessage`는 바뀌지 않았고, `ws/handlers/combatHandlerDeps.ts`는 JSDoc 한 줄만 바뀌었다(필드 변경 없음). 이 토픽이 쓰는 export는 그대로다.
2. **OQ2 `world:recalled`를 두 행으로 그릴지.** 원본은 박탈 문구 끝에 `\n`이 있고 귀환 문구는 줄바꿈 없이 이어진다. 로그 한 행(`world:hid` 선례)으로 잇는지, 박탈 문구를 별도 행으로 둘지는 클라이언트 표시 관례 확인 뒤 계획에서 정한다. 와이어 형태는 같다.
3. **OQ3 3316 패거리 방 부재.** MAXFAMILY 16인데 3316 방이 없다. 원본 패거리 16의 귀환은 로드 실패가 된다. PFRTUN 토픽(D2)에 넘길 사실로 적어 둔다 — 이 토픽 결정에는 영향이 없다.

## 7. Related Documents

- 이슈: #206 (E14 명령 어휘 이식 — 이동 확장 줄), #310 (병행, 프로토콜 44)
- `docs/specs/movement-rooms.md` — 이동·도망·재배치, 도망 후 함정 미이식(:339)
- `docs/specs/character-flags.md` — 성격 플래그·`upDmg` 영속 필드, 합성 계층
- `docs/specs/world-view.md` — `projectRoomView`·`RoomViewSources`·시야 게이트(#129)
- `docs/specs/door-commands.md` — 문 상태(조합 자물쇠 이식 때 출구 잠금 해제 경로)
- `docs/specs/transport-protocol.md` — 와이어 버전 이력
- `docs/specs/property-testing.md` — property 테스트 규약
- `docs/notes/game-analysis-20260625/a11-special-objects.md` §2.1·§2.3 — SP_COMBO 디스패치·필드 오버로드
- `docs/notes/game-analysis-20260625/a4-movement-rooms.md` — 원본 이동·함정 분석
- 선례 스펙: `git show 4e3d11eb:docs/topics/room-view-visibility-filter/spec.md`, `git show 464c0e3:docs/topics/bank-command-wiring/spec.md`
- 원본: `legacy/muhan/src/command1.c:589-636,766-836`, `command9.c:439-472`, `special1.c:24-174`, `room.c:21-73,772-815`, `global.c:346,365-366,555-556,593`, `player.c:121-125`, `command5.c:943-948,1056-1059`
