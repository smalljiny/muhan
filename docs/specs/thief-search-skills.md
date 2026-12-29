# 도둑·탐색 기술 — 검색·추적·엿봐·훔쳐 (search-track-skills, peek-steal-skills)

입력란 `검색`·`찾아`와 `추적`을 원본 `search`(`legacy/muhan/src/command5.c:549-641`)와 `track`(`legacy/muhan/src/command4.c:881-930`)의 판정 순서·확률·대기·문구대로 처리하는 기준 문서(#344 일부). 검색은 숨은 출구·바닥 아이템·사람·몬스터를 후보마다 한 번씩 굴려 찾은 것을 **본인에게 한 번 출력**하고 어떤 상태도 남기지 않는다. 추적은 방에 남은 마지막 퇴장 출구 이름(`RoomNode.track`)을 읽는다. 이 흔적은 방향 이동·가·도망이 원본과 같은 시점에 출발 방에 기록한다. 같은 이슈의 `엿봐`·`훔쳐`는 `peek-steal-skills`가 더한 §엿봐·훔쳐 절이 담당한다.

## 개요

| 구성 요소 | 위치 |
|---|---|
| 명령 스키마 `world:search`·`world:track` | `packages/shared/src/protocol/searchTrackCommands.ts` |
| 이벤트 스키마 `world:searched`·`world:searchObserved`·`world:tracked`·`world:trackObserved` | `packages/shared/src/protocol/searchTrackEvents.ts` |
| 방 흔적 필드 `RoomNode.track?` | `packages/shared/src/worldGraph.ts`(라이브 가변·비영속), 로더 `packages/server/src/world/worldGraph.ts` |
| 방 비트 `RPTRAK = 18` | `packages/server/src/world/roomFlags.ts`(`mtype.h:319` "Permanent tracks in room") |
| 순수 규칙 | `packages/server/src/world/searchTrack.ts` — `searchChance`·`searchInterval`·`collectSearchFinds`·`canTrack`·`trackInterval`·`trackChance`·`recordTrack`, 거부 원문 `SEARCH_TRACK_TEXT`, 클래스 로컬 사본 `SEARCH_TRACK_CLASS` |
| deps 조립 | `packages/server/src/ws/searchTrackDeps.ts` `assembleSearchTrackDeps(castDeps)` |
| 핸들러 | `packages/server/src/ws/handlers/search.ts` `createSearchHandler`·`packages/server/src/ws/handlers/track.ts` `createTrackHandler` |
| 관찰자 통지 | `packages/server/src/ws/searchTrackObservers.ts` `notifySearchTrackObservers`(두 핸들러 공용) |
| 등록 | `packages/server/src/ws/router.ts` `searchTrack?` 필드 하나로 두 명령, `packages/server/src/ws/commandRegistryDeps.ts` 조립 1줄 |
| 흔적 기록 | `packages/server/src/world/tryMove.ts` `moveThroughExit`, `packages/server/src/ws/handlers/flee.ts` `runFlee` |
| 입력란 | `packages/client/src/commandLine/interpretSearchTrackCommand.ts`, `interpretCommandLine.ts` `HANDLERS` 2행 |
| 표시 | `packages/client/src/components/describeSearchTrackEvent.ts`, `describeEvent.ts` 분기 |

클래스 값(`mtype.h:100-105`): RANGER(포졸) 7, THIEF(도둑) 8, INVINCIBLE 9, CARETAKER 10, SUB_DM 11, DM 12. 원본 `bonus[]`는 `shared` `bonusOf`이고, `c(x) = trunc((x+3)/4)`는 C 정수 나눗셈이다. 신앙심·민첩은 `effectiveStatsAt(character, now)`의 유효 능력치를 쓴다.

## 원본 판정 표

### 검색 — `search`(command5.c:549-641)

인자를 읽지 않고, 직업 제한도 없다.

| # | 단계 | 줄 | 원문·식 |
|---|---|---|---|
| 1 | `chance = min(15 + 5*bonus[신앙] + c(level)*2, 90)` | :563-564 | — |
| 2 | 포졸이면 `chance = 100`(상한 뒤에 적용). 포졸 가산식은 주석 처리된 죽은 코드다 | :565-569 | — |
| 3 | 실명(PBLIND)이면 `min(chance, 20)` — 포졸도 20 | :570-571 | — |
| 4 | `class >= CARETAKER`면 `chance = 100`(실명 검사 뒤라 실명이어도 100). INVINCIBLE은 식대로다 | :572-573 | — |
| 5 | 대기 LT_SERCH가 남았으면 거부. **은신 해제 전**이라 대기 거부면 은신이 유지된다 | :575-581 | "1초만 기다리세요." / "N초동안 기다리세요." |
| 6 | 은신 해제 | :583 | — |
| 7 | 대기 기록. 포졸 3초, 그 밖 7초(CARETAKER 이상도 7) | :585-589 | — |
| 8 | 출구: `XSECRT`이면 굴리고, 성공이며 `(!XINVIS \|\| PDINVI) && !XNOSEE`이면 찾는다 | :591-600 | "출구를 찾았습니다: <이름>." |
| 9 | 바닥 아이템(1단만): `OHIDDN`이면 굴리고, 성공이며 `!OINVIS \|\| PDINVI`이면 찾는다 | :602-610 | "당신은 <이름>을/를 찾았습니다." |
| 10 | 사람: 본인 제외, `PHIDDN && !PDMINV`이면 굴리고, 성공이며 `!PINVIS \|\| PDINVI`이면 찾는다 | :612-621 | "당신은 숨어있는 <이름>을/를 찾아내었습니다."(`님` 없음, 원본 `%S`) |
| 11 | 몬스터: `MHIDDN`이면 굴리고, 성공이며 `!MINVIS \|\| PDINVI`이면 찾는다 | :623-631 | 사람과 같은 형식 |
| 12 | 본인을 뺀 방 전원에게 알린다 | :633 | "<이름>님이 주변을 샅샅이 뒤져봅니다." |
| 13 | 하나라도 찾았으면 방에 한 줄 더, 못 찾았으면 본인에게 | :635-639 | "그(그녀)가 뭘 발견한것 같군요!" / "당신은 아무것도 찾지 못했습니다." |

- **굴림은 가시성 검사보다 먼저다.** `XSECRT`·`OHIDDN`·사람 `PHIDDN && !PDMINV`·`MHIDDN` 후보마다 굴림 1회를 늘 쓴다. XNOSEE 비밀 출구는 굴림을 쓰고 결과에서 늘 빠지며, XINVIS 비밀 출구는 PDINVI가 없으면 굴림을 쓰고 빠진다(원본 `&&` 단락 평가 순서).
- **찾은 결과는 출력뿐이다.** 어느 대상의 플래그도 바꾸지 않는다. 숨은 출구는 계속 방 목록에 나오지 않고, 숨은 사람의 은신도 풀리지 않으며, 찾아진 사람에게 따로 알리지 않는다.
- 13행의 `그`/`그녀`는 원본 `MMALES`(12) 검사이고, 플레이어 비트 `PMALES`와 번호가 같아 플레이어 성별을 따른다.

### 추적 — `track`(command4.c:881-930)

인자를 읽지 않는다.

| # | 단계 | 줄 | 원문·식 |
|---|---|---|---|
| 1 | `class != RANGER && class < INVINCIBLE`이면 거부 | :890-893 | "포졸만 쓸수 있는 명령입니다." |
| 2 | 은신 해제 — 검색과 반대로 **대기 검사 전**이라 대기 거부여도 은신이 풀린다 | :895 | — |
| 3 | 대기 LT_TRACK이 남았으면 거부 | :897-903 | 대기 문구 |
| 4 | 대기 기록 `5 - bonus[민첩]`. 민첩 보너스가 5 이상이면 0 이하라 다음 시도에 대기가 없다 | :905-906 | — |
| 5 | 실명이면 거부(대기 기록·은신 해제는 남는다) | :908-911 | "당신은 눈이 멀어 있습니다. 도저히 추적을 할 수 없습니다." |
| 6 | `chance = 25 + (bonus[민첩] + c(level))*5`. 상한도 클래스별 100도 없다 | :912 | — |
| 7 | 굴림 `> chance`면 실패 | :914-917 | "추적 실패!" |
| 8 | 흔적이 비었으면 | :919-922 | "아무런 흔적이 남아있지 않습니다." |
| 9 | 성공: 본인 출력, 방(본인 제외)에 알림 | :924-926 | "<방향>쪽으로 흔적이 나 있습니다." · "<이름>님이 적이 지나간 흔적을 찾았습니다." |

## 흔적 기록

흔적은 원본 방 구조체의 `char track[80]`(`mstruct.h:150`)이다. 세 곳이 **출발 방**에 **나간 출구 이름**을 덮어쓰며, 출발 방이 `RPTRAK`이면 쓰지 않는다(`recordTrack`).

| 경로 | 포트 위치 | 시점 | 원본 |
|---|---|---|---|
| 방향·이름 이동, 가·들어가 | `tryMove.ts` `moveThroughExit` | (5) 은신 단계(`runStealthStep`) 뒤, (6) 목적지 게이트(`profile.evaluateDestination`) 앞. 출발 측 거부·낙상 멈춤·공격 대기 거부는 기록하지 않고, 목적지 측 거부(레벨·정원·패거리·결혼)는 기록한 뒤에 일어난다 | command2.c:495-496, command6.c:239-240 |
| 도망 | `ws/handlers/flee.ts` `runFlee` | 은신 해제(`releaseStealth`) 뒤, 도착 판정(`checkFleeArrival`) 앞. `fled`·`bounced`는 기록하고 `failed`·`not-fighting`은 기록하지 않는다 | command7.c:102-103 |
| 귀환·초인의 돌·밀어 등 출구 없는 재배치 | `relocateOccupant` 직접 호출부 | 기록하지 않는다(원본에도 없다). `relocateOccupant` 자체에도 넣지 않는다 — 도망은 되돌아옴까지 포함해 그보다 앞에서 써야 한다 | — |

- **로더**: `toRoomNode`가 `track: raw.track ?? ''`로 채운다. 기준 데이터 `data/world/rooms.json`은 변환기 `packages/port/parseRoom.js`가 방 레코드 오프셋 104에서 추출한 값을 싣는다. 방 2341개 중 2136개에 흔적이 있고(가장 흔한 값 `북`·`서`·`동`·`남`), 50번 방은 `서`다. `RPTRAK` 방 31개(8034, 8070~8108 대역)는 모두 빈 값이라 추적이 늘 "흔적 없음"이다.
- **선택 필드**: `RoomNode.track`은 리터럴 픽스처 호환을 위해 선택 필드다(`trap` 선례). 소비자는 `room.track ?? ''`로 읽는다.
- **비영속**: 포트는 방을 저장하지 않으므로 재시작하면 기준 데이터 값으로 돌아간다.
- **변환 무변경**: `world:room`·`projectRoomView`에 흔적을 싣지 않는다.
- 몬스터 이동·귀환·순간이동은 원본처럼 흔적을 쓰지 않는다. `sneak`(command10.c:170-171)은 원본 명령 표에서 주석 처리돼 실행되지 않는다.

## 서버 흐름

### deps

`assembleSearchTrackDeps(castDeps)`는 시전 deps의 `liveRegistry`·`resolveRoom`·`now`·`rng`·`releaseStealth`·`sendToRoom`·`resolveCharacterName`·`resolveActorFlags`·`logger`를 참조 그대로 싣고, `createHideCooldowns()`를 두 번 불러 LT_SERCH(`searchCooldowns`)·LT_TRACK(`trackCooldowns`) 저장소를 만든다(`assembleDoorDeps` 선례). 조립은 `plugin.ts`가 명령 레지스트리를 만들 때 프로세스당 1회라 두 저장소는 모든 연결이 공유한다. 세션 종결 `release`로 지우지 않으므로 재접속 뒤에도 대기가 남는다(원본 `lasttime` 영속에 가깝다). 저장소는 캐릭터마다 숫자 하나만 두고 항목을 지우는 단계가 없다. 그래서 저장소마다 항목 수의 상계는 서버가 켜져 있는 동안 그 명령을 쓴 캐릭터 수다. 굴림은 시전 deps `rng(1, 100)`(프로덕션 `defaultCombatRng`)이다.

### `world:search`(`handlers/search.ts`)

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | 라이브 엔트리·방 해석(없으면 `error{internal}`, 부수효과 없음). `now` 1회, `composeCharacterFlags` 1회 | — |
| 1 | `searchChance({class, level, pietyBonus, blind})` — 순수 계산 | :563-573 |
| 2 | `searchCooldowns.remaining > 0`이면 `error{rule_rejected, pleaseWaitMessage}`. 은신 유지, 굴림 0회 | :575-581 |
| 3 | `releaseStealth` | :583 |
| 4 | `searchCooldowns.consume(searchInterval(class))` | :585-589 |
| 5 | `collectSearchFinds` — 출구 → 바닥 아이템 → 사람(`orderOccupants` 순서, 방 뷰와 같다) → 몬스터(`hpcur > 0`만) | :591-631 |
| 6 | 관찰자 `world:searchObserved{actor, found: finds.length > 0, actorMale}` | :633-637 |
| 7 | 본인 `[world:searched{finds}]`(빈 배열 가능) | :639 |

- 이름이 해석되지 않는 점유자 id는 라이브에 없는 id라 합성 flags가 비어 후보가 아니다. 그래서 `orderOccupants`가 빼도 굴림 수와 결과가 같다.
- PDINVI·실명·투명 판정 flags는 은신 해제 전에 합성한 값이다. 해제는 PHIDDN만 바꾸므로 결과가 같다.

### `world:track`(`handlers/track.ts`)

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | 라이브 엔트리·방 해석, `now` 1회 | — |
| 1 | `!canTrack(class)`이면 `error{rule_rejected, "포졸만 쓸수 있는 명령입니다."}`. 은신 해제·대기 기록 없음 | :890-893 |
| 2 | `releaseStealth` | :895 |
| 3 | `trackCooldowns.remaining > 0`이면 `pleaseWaitMessage`로 거부(은신은 이미 풀렸다) | :897-903 |
| 4 | `trackCooldowns.consume(trackInterval(dexBonus))` | :905-906 |
| 5 | 해제 뒤 엔트리로 합성한 flags에 PBLIND가 있으면 실명 거부(대기 기록·은신 해제는 남는다) | :908-911 |
| 6 | `rng(1,100) > trackChance({level, dexBonus})`이면 `[world:tracked{outcome:'failed', direction:null}]` | :912-917 |
| 7 | `(room.track ?? '') === ''`이면 `[world:tracked{outcome:'none', direction:null}]` | :919-922 |
| 8 | 관찰자 `world:trackObserved{actor}` 뒤 본인 `[world:tracked{outcome:'found', direction}]` | :924-926 |

### 관찰자

두 핸들러는 `notifySearchTrackObservers`(`ws/searchTrackObservers.ts`)를 함께 쓴다. 본인을 뺀 방 전원(숨은 사람·실명인 사람 포함)에게 보낸다. 행위자가 투명(PINVIS)하면 `actorObservedForFlags`로 PDINVI 없는 관찰자를 건너뛴다(`world:hideObserved` 선례). 행위자 이름을 해석하지 못하면 보내지 않고, 송신 예외는 `isolateCall`로 격리한다. 추적의 실패·흔적 없음에는 관찰 이벤트가 없다.

## 와이어

`PROTOCOL_VERSION` 59(병합 직전 develop 58 + 1 — item-burn-appraise가 58을 먼저 가져가 develop을 병합한 뒤 다시 매겼다). 판별 union에 variant를 더하므로 구버전은 새 메시지를 거부한다.

```ts
world:search{ id? }  ·  world:track{ id? }              // strictObject, 인자 없음(world:hide 선례)
world:searched{ finds: { kind: 'exit'|'item'|'player'|'creature', name: string(min 1) }[] }   // 본인, 원본 출력 순서
world:searchObserved{ actor: occupantRef, found: boolean, actorMale: boolean }               // 관찰자
world:tracked{ outcome: 'failed'|'none'|'found', direction: string(min 1) | null }          // 본인, refine: found ⇔ direction !== null
world:trackObserved{ actor: occupantRef }                                                   // 관찰자, 성공 때만
```

- 네 이벤트는 상태 이벤트라 `correlationId`를 싣지 않는다. 굴림 전 거부(대기·직업·실명)는 `error{rule_rejected, 원문, correlationId: id}`다.
- `finds[].name`은 서버가 정한 표시 이름이다(출구·아이템·몬스터는 `name`, 사람은 캐릭터 이름). 찾은 사람의 characterId는 싣지 않는다 — 원본도 이름만 출력하고, 이 이벤트로 지목 경로를 열지 않는다.
- `actorMale`은 `character.gender === 1`(`MOVE_GATE_MALE`)이면 true다. 미설정이면 false라 `그녀`가 된다.
- 분류 표: `world:searched`·`world:tracked`는 본인 조작 결과라 transient 오류를 해제한다(`errorLifetime` true), 관찰 이벤트 둘은 false. `combatLogFilter`는 넷 모두 false다.

## 입력란·표시

- **입력란**: 동사 표(`oracleVerbTable.ts`)의 `검색`·`찾아` → `search`, `추적` → `track`을 `HANDLERS`의 `['hide', …]` 바로 뒤 두 행이 받는다. 원본이 인자를 읽지 않으므로 인자는 버린다(`철수 검색` → `world:search`). 로컬 거부는 없다.
- **표시**(`describeSearchTrackEvent.ts`): 조사는 [이름의 받침으로 고르고](transport-shell.md#이름-뒤-조사), 관찰자 행위자는 원본 `%M`이라 `<이름>님이`다.

| 이벤트 | 문구 |
|---|---|
| `world:searched` | 빈 finds → `당신은 아무것도 찾지 못했습니다.` 아니면 항목마다 한 줄을 `\n`으로 잇는다. exit `출구를 찾았습니다: <이름>.` / item `당신은 <이름>을/를 찾았습니다.` / player·creature `당신은 숨어있는 <이름>을/를 찾아내었습니다.` |
| `world:searchObserved` | `<이름>님이 주변을 샅샅이 뒤져봅니다.` + found면 `\n<그\|그녀>가 뭘 발견한것 같군요!` |
| `world:tracked` | failed `추적 실패!` / none `아무런 흔적이 남아있지 않습니다.` / found `<방향>쪽으로 흔적이 나 있습니다.` |
| `world:trackObserved` | `<이름>님이 적이 지나간 흔적을 찾았습니다.` |

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 대기 영속 | `lasttime`을 캐릭터 파일에 저장 | 라이브 메모리. 재접속 뒤에도 남지만 재시작하면 사라진다 |
| 흔적 영속 | 방 파일에 저장 | 라이브 메모리. 재시작하면 기준 데이터 값으로 돌아간다 |
| 투명 행위자 관찰 | 모두에게 보내고 PDINVI 없는 사람에게는 `누군가` | PDINVI 없는 관찰자는 건너뛴다 |
| 아이템 이름 표지 | `obj_str`이 감지 플래그 표지를 붙일 수 있다 | 이름만 |
| 출력 줄 | 찾을 때마다 `print` 한 줄 | 한 이벤트의 `finds`를 로그 항목 하나에 줄바꿈으로 잇는다 |
| 사망 대기 몬스터 | 목록에 없다 | `hpcur <= 0` 개체는 굴리지 않는다(방 뷰 필터와 같다) |
| DM 투명(`PDMINV`) 관찰 | `crt_str`이 가린다 | 기존 관찰자 가시성 규칙(DM 트랙 몫). 검색 후보 제외는 원본대로 |

## 검증

- 원본 줄 번호를 단 표 테스트: `world/searchTrack.test.ts`(확률·대기·직업·원문·후보 규칙), `components/describeSearchTrackEvent.test.ts`(문구).
- 굴림 property `world/searchTrack.property.test.ts`: 굴림 수 = 후보 수, 결과 = 굴림 성공·가시 후보 그대로(후보 순서의 부분열), chance ≥ 100이면 보이는 후보 전부·≤ 0이면 빈 배열, 방 불변, `recordTrack`의 RPTRAK 보존.
- 흔적 기록: `world/tryMove.track.test.ts`, `ws/handlers/flee.track.test.ts`, 로더 `world/worldGraph.track.test.ts`.
- 핸들러·등록: `ws/handlers/search.test.ts`·`track.test.ts`·`ws/searchTrackDeps.test.ts`·`ws/router.searchTrack.test.ts`.
- 실소켓 통합 `ws/searchTrackSocket.integration.test.ts`: 50번 방에서 숨은 돈주머니 검색 → 재검색 대기 거부 → 흔적 `서` 추적 → 다른 사람이 `동`으로 나간 뒤 재추적 `동`을 본인·관찰자 양쪽으로 확인한다. 하네스 시계가 고정이라 재추적은 민첩 보너스 5(추적 대기 0초)로 같은 시각에 한다.

## 엿봐·훔쳐

입력란 `엿봐`와 `훔쳐`를 원본 `peek`(`legacy/muhan/src/command4.c:940-1028`)과 `steal`(`legacy/muhan/src/command6.c:723-884`)의 판정 순서·확률·대기·문구대로 처리한다(#344 나머지, 토픽 `peek-steal-skills`). 엿봐는 같은 방 몬스터·사람 하나를 지목해 그 미착용 소지품 목록을 보고, 들키면 대상과 방에 알린다. 훔쳐는 같은 방 몬스터·사람의 미착용 소지품 하나를 지목해 굴림에 성공하면 자기 소지품으로 옮기고, 실패하면 대상·방에 알리며 몬스터는 적대를 등록한다. 사람 대상 훔쳐는 PvP 공용 게이트(`combat/pvp.ts` `checkPvpGate`)가 아니라 원본 훔쳐 고유의 안전지대·선악 검사를 쓴다. 주문 `추적`(`magictrack`)은 주문 체계 몫이고 동사 `추적`과 별개다. 클래스 값은 THIEF(도둑) 8, INVINCIBLE 9, CARETAKER 10, SUB_DM 11, DM 12(`mtype.h:94-105`)이고 `c(x) = trunc((x+3)/4)`다.

### 구성 요소

| 구성 요소 | 위치 |
|---|---|
| 명령 `world:peek`·`world:steal`, 이벤트 6종 | `packages/shared/src/protocol/peekStealCommands.ts`·`peekStealEvents.ts` |
| 상수 `MUNSTL = 15`(`mtype.h:426`) | `packages/server/src/world/hexFlags.ts` — `MPURIT` 바로 뒤 |
| 순수 규칙 | `packages/server/src/world/peekSteal.ts` — `canPeekOrSteal`·`peekChance`·`peekNoticeChance`·`isPeekProtected`·`listPeekItems`·`resolveCreatureItem`·`stealCreatureGate`·`stealPlayerGate`·`stealChance`·`targetIsMale`·`stealTransition`(항등), 원문 `PEEK_STEAL_TEXT`, 클래스 로컬 사본 `PEEK_STEAL_CLASS`, `PEEK_WAIT_SEC`·`STEAL_WAIT_SEC` = 5 |
| deps 조립 | `packages/server/src/ws/peekStealDeps.ts` `assemblePeekStealDeps(castDeps, itemDeps)` — `createHideCooldowns()` 둘(`peekCooldowns`·`stealCooldowns`) |
| 공용 대상 헬퍼 | `packages/server/src/ws/handlers/peekStealTarget.ts` — `resolveRoomTarget`(몬스터 → 사람), `targetFlagsOf`·`targetStatsOf`·`isMaleTarget`, `displayNameOf` |
| 핸들러 | `ws/handlers/peek.ts` `createPeekHandler`, `steal.ts` `createStealHandler`(판정), `stealCommit.ts` `commitStealFromCreature`·`commitStealFromPlayer`·`commitStealFailure`(이동·통지) |
| 등록 | `ws/router.ts` `peekSteal?` 필드 하나로 두 명령, `ws/commandRegistryDeps.ts` 조립 1줄 |
| 입력란·표시 | `packages/client/src/commandLine/interpretPeekStealCommand.ts`(`HANDLERS` 2행), `components/describePeekStealEvent.ts`(`describeEvent.ts` 분기) |
| 이벤트 분류 | `packages/client/src/transport/errorLifetime.ts`·`components/combatLogFilter.ts` 6행씩 |

`world/peekSteal.ts`는 `combat/`을 import하지 않는다(D12 선례, 테스트가 `combat/constants.ts`와 같음을 단언). `items/flags.ts`의 `isPersonalBound`(ONEWEV)는 import하고 `registerEnemy`는 핸들러가 import한다.

### 원본 판정 표 — 엿봐 `peek`(command4.c:940-1028, 입력 `<대상> 엿봐`)

| # | 단계 | 줄 | 원문·식 |
|---|---|---|---|
| P1 | 인자 없음 | :954-957 | "누구의 소지품을 보려구요?" |
| P2 | `class != THIEF && class < INVINCIBLE`이면 거부 | :959-962 | "당신 직업으로는 다른사람의 소지품을 볼 수 없습니다." |
| P3 | 실명(PBLIND)이면 거부 | :964-969 | "당신은 눈이 멀어 있습니다!" |
| P4 | 방 몬스터 → 없으면 방 사람(`find_crt`). **본인 제외가 없다** | :971-983 | "그런 사람 없어요!" |
| P5·P6 | 대기 LT_PEEKS가 남았으면 거부(`please_wait`), 아니면 대기 5초 기록(굴림·보호 검사 **전**) | :985-994 | `please_wait` |
| P7 | 대상 flags의 `MUNSTL(15) \|\| MTRADE(37) \|\| MPURIT(36)` && `class < DM`이면 거부 | :996-999 | "당신은 다른사람의 소지품을 볼 수 없습니다.\n다른사람이 당신보고 도둑이라고 생각할 것입니다." |
| P8 | `chance = 25 + c(level)*10 - c(대상 level)*5`, 음수면 0, `class >= CARETAKER`면 100. 굴림 `> chance`면 실패 | :1001-1007 | "실패하였습니다!" |
| P9 | `chance2 = min(90, 15 + c(level)*5)`. **굴림을 먼저 하고** `> chance2 && class < CARETAKER`이면 들킨다 — 대상에게 한 줄, 행위자·대상을 뺀 방 전원에게 한 줄 | :1009-1016 | 대상 "%s님이 당신의 소지품을 슬쩍 엿봅니다."(행위자 이름 원문) / 방 "%M이 %M의 소지품을 슬쩍 엿봅니다." |
| P10 | 대상 `first_obj`(미착용 소지품)를 `list_obj`로 나열. 대명사는 대상 비트 12(`PMALES`=`MMALES`) | :1018-1024 | "그(그녀)의 소지품: <목록>" / "그(그녀)는 아무것도 들고 있지 않습니다." |

- 은신(PHIDDN)·투명(PINVIS)을 풀지 않는다. 들켜도(P9) 행위자는 목록을 본다. 들킴 판정 굴림은 CARETAKER 이상에서도 소비된다(`&&` 왼쪽이 굴림). `list_obj`(object.c:174-223)는 OHIDDN·OSCENE을 늘, OINVIS를 행위자가 PDINVI가 없을 때 뺀다.

### 원본 판정 표 — 훔쳐 `steal`(command6.c:723-884, 입력 `<물건> <대상> 훔쳐`)

| # | 단계 | 줄 | 원문·식 |
|---|---|---|---|
| S1·S2 | 아이템 인자 없음 / 대상 인자 없음 | :737-745 | "무엇을 훔치려구요?" / "누구한테서 훔치려구요?" |
| S3 | `class != THIEF && class < INVINCIBLE`이면 거부 | :747-750 | "도둑만 훔칠수 있습니다." |
| S4 | 은신 해제 — **대기 검사 전**이라 대기 거부여도 풀린다 | :752 | — |
| S5 | 대기 LT_STEAL이 남았으면 거부 | :754-760 | `please_wait` |
| S6 | 투명이면 해제하고 본인·방에 알린다(대기 통과 뒤) | :762-767 | "당신의 모습이 서서히 드러납니다." / "%M의 모습이 서서히 드러납니다." |
| S7 | 대기 기록 5초 | :769-770 | — |
| S8 | 방 몬스터 → 없으면 방 사람. 사람이 없거나 **본인**이거나 **행위자가 실명**이면 거부 | :772-785 | "그런건 여기 없습니다." |
| S9·S10 | 몬스터: MUNKIL이면 거부 / 행위자가 이미 그 몬스터의 적이면 거부 | :788-797 | "당신은 그(그녀)를 해칠수 없습니다." / "그(그녀)는 싸우는 중이 아닙니다." |
| S11 | 사람: 방이 RNOKIL이면 거부 | :800-803 | "이 방에서는 훔칠 수 없습니다." |
| S12 | 사람: 행위자가 PCHAOS가 아니고 `class < SUB_DM`이면 거부 | :805-808 | "당신은 선해서 훔칠 수 없습니다." |
| S13 | 사람: 대상이 PCHAOS가 아니고 행위자 `class < SUB_DM`이면 거부 | :810-813 | "그 사용자는 선해서 보호받고 있습니다." |
| S14 | 실명이면 거부(사람 대상은 S8에서 걸러져 몬스터 대상만 닿는다) | :815-818 | "당신은 눈이 멀어 훔칠 수 없습니다." |
| S15 | 대상 미착용 소지품에서 `find_obj`(OINVIS는 PDINVI만, OHIDDN은 보지 않음) | :819-826 | "그(그녀)는 그런 물건을 갖고 있지 않습니다." |
| S16 | 확률(아래 표) | :828-850 | — |
| S17 | 굴림 `<= chance`면 성공: 대상에게서 빼 행위자에게 넣고 두 사람을 저장 | :854-866 | "훔쳤습니다." |
| S18 | 실패: 본인 한 줄(몬스터면 둘째 줄), 행위자·대상을 뺀 방 전원에게 한 줄, 사람 대상에게 한 줄, 몬스터면 적대 등록 | :868-880 | "실패하였습니다." + "\n그가 당신을 공격합니다."(몬스터) / 방 "%M이 %M에게서 물건을 훔치려고 합니다." / 대상 "%M이 당신에게서 %1i%j 훔치려고 합니다." |

| S16 줄(줄 순서대로 덮어쓴다) | 식 |
|---|---|
| `command6.c:828` | `chance = (class == THIEF ? 4 : 3) * c(level)` |
| `command6.c:830` | `chance += bonus[dex] * 3` |
| `command6.c:831` | `if (대상 level > level) chance -= 15 * (c(대상 level) - c(level))` |
| `command6.c:833` | `if (obj.questnum) chance = 0` |
| `command6.c:834` | `chance = min(chance, 65)` — 하한 없음, 음수면 늘 실패 |
| `command6.c:836` | `if (obj.questnum \|\| 대상 MUNSTL) chance = 0` |
| `command6.c:839` | `if (class == DM) chance = 100` |
| `command6.c:842` | `if (대상 class == DM) chance = 0` |
| `command6.c:843` | `if (obj ONEWEV) chance = 0` — DM도 0 |
| `command6.c:844` | `if (obj.questnum && class < DM) chance = 0` |
| `command6.c:845` | `for (내용물 한 단계) if ((questnum \|\| ONEWEV) && class < DM) chance = 0`(:845-850) |

- DM은 최상위 임무 아이템도 100으로 훔친다(:836의 0을 :839가 덮고 :844는 DM을 건너뛴다). 최상위 ONEWEV는 DM도 0이다. 무게·개수 한도 검사가 없고(`add_obj_crt` 직행) 성공은 대상·방에 알리지 않는다. 성향·경험치 변화가 없고 사람 대상 성공의 LT_PLYKL은 원본 어디서도 읽지 않아 옮기지 않는다.

### 원본 헬퍼와 플래그 번호 겹침

| 헬퍼 | 위치 | 이 기능에서의 의미 |
|---|---|---|
| `find_crt` | creature.c:29-60 | 이름 접두·서수, MINVIS는 PDINVI만. **MHIDDN·PHIDDN 검사 없음** — 숨은 몬스터·사람도 지목된다. 포트 `resolveRoomCreature`·`resolveRoomPlayer` |
| `find_obj` | object.c:134-161 | OINVIS는 PDINVI만, OHIDDN을 보지 않는다. 포트 `resolveUnwornObject`(사람)·`resolveCreatureItem`(몬스터) |
| `is_enm_crt`·`add_enm_crt`·`broadcast_rom2` | creature.c:235-250·70-99, io.c:1027-1043 | 포트 `creature.enemies.includes`·`registerEnemy`, `broadcastToObservers`(`alsoExclude`·`subjectIds`) |

원본은 대상이 사람이어도 몬스터 비트 이름으로 검사한다. 번호가 같은 사람 비트가 대신 읽히고 포트는 이를 그대로 재현한다. 그래서 방한진이나 수생술이 걸린 사람은 엿봐로 볼 수 없다(P7 문구로 거부).

| 원본 검사 | 비트 | 사람 대상일 때 실제로 읽히는 비트 | 포트 생산자 |
|---|---|---|---|
| P7 `MUNSTL` | 15 | `PEAVES`(엿듣기) | 없음 — 늘 꺼짐 |
| P7 `MPURIT` | 36 | `PRCOLD`(방한진) | `projectResistFlags`(저항 주문) |
| P7 `MTRADE` | 37 | `PBRWAT`(수생술) | `projectBuffFlags`(수생술) |
| P10·S9·S10·S15 `PMALES`/`MMALES` | 12 | 성별 | 사람은 `character.gender === 1`, 몬스터는 `creature.flags` 비트 12 |
| S16 `MUNSTL` | 15 | `PEAVES` | 없음 — 늘 꺼짐 |

### 서버 흐름 — `world:peek`(`handlers/peek.ts`)

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | `now` 1회, 라이브·방 해석(없으면 `error{internal}`, 부수효과 없음). 행위자 flags `composeCharacterFlags` 1회 | — |
| 1 | `!canPeekOrSteal(class)` → `error{rule_rejected, P2 문구}`. flags PBLIND → P3 문구 | :959-969 |
| 2 | `resolveRoomTarget`: 몬스터 → 사람(본인 허용) → 없으면 P4 문구. 대상 라이브 엔트리가 없으면 `error{internal}`(대기 기록 전) | :971-983 |
| 3 | `peekCooldowns.remaining > 0` → `pleaseWaitMessage`, 아니면 `consume(now, PEEK_WAIT_SEC)` | :985-994 |
| 4 | 대상 flags로 `isPeekProtected` → P7 문구 | :996-999 |
| 5 | `rng(1,100) > peekChance` → `[world:peeked{outcome:'failed'}]` | :1001-1007 |
| 6 | `rng(1,100)`을 **늘** 굴리고 `> peekNoticeChance(level) && class < CARETAKER`면 들킴: 사람 대상에게 `world:peekNoticed{actor}`(대상이 본인이면 본인 응답에 싣는다), 행위자·대상을 뺀 방에 `world:peekObserved` | :1009-1016 |
| 7 | 본인 `world:peeked{outcome:'seen', targetMale, items: listPeekItems(대상 미착용 소지품, flags)}` | :1018-1024 |

사람 대상 소지품은 대상 라이브 엔트리 `inventory` 중 `equipped === false`, 몬스터는 `creature.inventory`이며 소지 순서 그대로다. `targetMale`은 사람 `character.gender === 1`, 몬스터 `MMALES`다.

### 서버 흐름 — `world:steal`(`handlers/steal.ts` 판정 → `stealCommit.ts` 처리)

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | `now` 1회, 라이브·방 해석. `!canPeekOrSteal(class)` → S3 문구(부수효과 없음) | :747-750 |
| 1 | `releaseStealth(id)` | :752 |
| 2 | `stealCooldowns.remaining > 0` → `pleaseWaitMessage`(은신은 이미 풀렸고 투명은 유지) | :754-760 |
| 3 | `releaseInvisibility(id, 'skill')` → 활성 투명이었으면 응답 선두 `world:unveiled{cause:'skill'}`. 이후 모든 응답(거부 포함)에 선두를 붙인다. 이어 `stealCooldowns.consume(now, STEAL_WAIT_SEC)` | :762-770 |
| 4 | 해제 뒤 엔트리로 flags 재합성. `resolveRoomTarget` → 없음·본인·PBLIND면 S8 문구. 사람 대상 라이브 엔트리가 없으면 `error{internal}`(대기는 이미 기록됨) | :772-785 |
| 5a 몬스터 | `stealCreatureGate`: MUNKIL → S9, `creature.enemies.includes(id)` → S10 | :787-798 |
| 5b 사람 | `stealPlayerGate`: RNOKIL → S11, 행위자 비PCHAOS && `class < SUB_DM` → S12, 대상 비PCHAOS && 행위자 `class < SUB_DM` → S13 | :799-814 |
| 6 | flags PBLIND → S14. 아이템 해석: 사람은 `resolveUnwornObject`, 몬스터는 `resolveCreatureItem` → 없으면 S15 문구 | :815-826 |
| 7 | `stealChance` → `rng(1,100) <= chance`면 성공, 아니면 실패(아래 처리 순서) | :828-880 |

- `stealChance`는 민첩 보너스를 변환된 `dexBonus` 값으로 받는다(`bonus[dex]` 변환은 핸들러). S16의 `대상 class == DM`은 몬스터 `creature.class`·사람 `character.class` 둘 다 본다. `대상 MUNSTL`은 몬스터 `creature.flags`, 사람은 `resolveActorFlags(대상)`의 비트 15(늘 꺼짐)다. `questnum`은 `> 0`만 임무로 본다(줘·드롭·은행 관례).

### 처리·영속 순서(`stealCommit.ts`)

- **성공 — 몬스터 대상**: (1) 새 `_id = newObjectId()`, `toOwnedObject(item, thiefId, _id, stealTransition)`. `ok: false`면 로그를 남기고 `error{internal}` — 몬스터 소지품·인벤·마킹 그대로다(굴림·대기·해제는 이미 끝났다). (2) 한 동기 블록: `creature.inventory`에서 그 인스턴스를 참조로 찾아 **in-place splice**(라이브 가변 필드 — 객체 교체는 전투·적대 목록 참조를 끊는다) → 행위자 `register(insertByInventoryOrder)` → `markObjectDirty(새 문서)` 1회. (3) 본인 `[선두?, world:stole{outcome:'stolen', victimKind:'creature', itemName}, inventory:added{item, index}]`.
- **성공 — 사람 대상**: (1) 교체 문서 `{...object, owner:{type:'character', id: thiefId}}`를 `isStorableObject`로 검증(실패 → `error{internal}`, 상태 그대로). (2) 한 동기 블록: 대상 `register(withoutObject)` → 행위자 `register(insertByInventoryOrder)` → `markObjectDirty(교체 문서)` 1회(`item-give.md` D7과 같다). (3) 대상에게 `inventory:removed{ids:[object._id]}`만 보낸다(문구 없음, `isolateCall`로 격리). (4) 본인 응답은 몬스터와 같고 `victimKind:'player'`다.
- **영속**: 두 갈래 모두 objects 문서 한 건의 write 1회다. 캐릭터 문서는 소지품을 저장하지 않는다(인벤은 `object.owner`에서 파생). 몬스터 갈래는 새 문서라 중단되면 아이템이 몬스터(비영속, 재시작 때 재생성)에서도 행위자에게서도 사라질 뿐 복제가 없다. 사람 갈래는 한 문서의 owner 교체라 저장소에 중간 상태가 없다. 툼스톤·캐릭터 마킹·`markCharacterDirtyRelocating`이 없다. 은신·투명 해제의 캐릭터 마킹은 별개다.
- **실패(S18)**: 몬스터면 `registerEnemy(creature, thiefId)`(다음 몬스터 틱이 공격한다). 사람 대상에게 `world:stealNoticed{actor, itemName}`(격리 송신). 행위자·대상을 뺀 방에 `world:stealObserved{actor, victimName, victimKind}`(`broadcastToObservers`, 사람이면 `alsoExclude`·`subjectIds`로 대상 제외·가시성 필터). 본인 `[선두?, world:stole{outcome:'failed', victimKind, itemName}]`.
- 성향·경험치는 바꾸지 않는다. LT_PLYKL(`mrand(7,10)`일)은 옮기지 않고 그 굴림도 하지 않는다.

### 와이어 요약

```ts
world:peek{ target, ordinal?, id? }                                  // strictObject, 이름·서수는 targetOrdinalPayloadSchema 출처
world:steal{ target, ordinal?, victim, victimOrdinal?, id? }         // 훔칠 물건 + 대상
world:peeked{ outcome: 'failed'|'seen', targetMale: boolean|null, items: string(min 1)[] }   // refine: failed ⇔ targetMale === null, failed ⇒ items 빈 배열
world:peekNoticed{ actor: occupantRef }                              // 들킴 — 사람 대상에게
world:peekObserved{ actor: occupantRef, targetName: string(min 1), targetKind: 'player'|'creature' }
world:stole{ outcome: 'stolen'|'failed', victimKind: 'player'|'creature', itemName: string(min 1) }
world:stealNoticed{ actor: occupantRef, itemName: string(min 1) }   // 실패 — 사람 대상에게
world:stealObserved{ actor: occupantRef, victimName: string(min 1), victimKind: 'player'|'creature' }
```

- 굴림 전 거부(P2~P7, S3·S5·S8~S15)는 `error{rule_rejected, 원문, correlationId: id}`, 굴림까지 간 결과는 `correlationId` 없는 상태 이벤트다(D3 경계). `targetName`·`victimName`은 서버가 정한 표시 이름이고 `님`·조사는 클라이언트가 붙인다. 투명 해제는 기존 `world:unveiled{cause:'skill'}`, 소지품 델타는 기존 `inventory:added`·`inventory:removed`를 쓴다.
- 분류 표: `CLEARS_TRANSIENT_ERROR`는 `world:peeked`·`world:stole` true, 나머지 넷 false. `COMBAT_LOG_TYPES`는 여섯 모두 false. 프로토콜 번호는 `transport-protocol.md`가 담당한다.

### 입력란·표시

입력란(`interpretPeekStealCommand.ts`)은 SOV(마지막 단어가 동사)이고 두 인자 모두 `toArgNameForm`으로 32자 절단·서수 1 생략이다. 이름 뒤 숫자가 서수다(`주정뱅이 2 엿봐`, `소주 2 주정뱅이 3 훔쳐`). 로컬 거부 문구는 상수 `PEEK_STEAL_LOCAL_REJECT`에 있다.

| 입력 | 결과 |
|---|---|
| `엿봐` 인자 0개 / 서수 범위 밖 | 로컬 거부 "누구의 소지품을 보려구요?"(P1) / "그런 사람 없어요!" |
| `<대상> 엿봐` | `world:peek{target, ordinal?}`. 둘째 이후 인자는 버린다 |
| `훔쳐` 인자 0개 / 1개 | 로컬 거부 "무엇을 훔치려구요?"(S1) / "누구한테서 훔치려구요?"(S2) |
| `훔쳐` 대상·아이템 서수 범위 밖 | 로컬 거부 "그런건 여기 없습니다." |
| `<물건> <대상> 훔쳐` | `world:steal{target, ordinal?, victim, victimOrdinal?}`. 셋째 이후 인자는 버린다 |

`모두`·`모든X`는 이름으로 그대로 보낸다(원본에 전체 지목이 없다). 로컬 거부는 원본에서 직업 검사보다 앞서는 인자 부족(P1·S1·S2)과 와이어가 받지 못하는 서수뿐이다. 표시(`describePeekStealEvent.ts`)는 `<행위자>`가 `<이름>님`, 사람 대상은 `<이름>님`, 몬스터는 이름 그대로(원본 `%M`)이고 조사는 이름의 받침으로 고른다.

| 이벤트 | 문구 |
|---|---|
| `world:peeked` failed | `실패하였습니다!` |
| `world:peeked` seen | items가 있으면 `<그\|그녀>의 소지품: <이름>, <이름>`, 없으면 `<그\|그녀>는 아무것도 들고 있지 않습니다.` |
| `world:peekNoticed` / `world:peekObserved` | `<이름>님이 당신의 소지품을 슬쩍 엿봅니다.` / `<행위자>이 <대상>의 소지품을 슬쩍 엿봅니다.` |
| `world:stole` | stolen `훔쳤습니다.` / failed 사람 `실패하였습니다.`, 몬스터 `실패하였습니다.\n그가 당신을 공격합니다.` |
| `world:stealNoticed` / `world:stealObserved` | `<이름>님이 당신에게서 <물건>을/를 훔치려고 합니다.` / `<행위자>이 <대상>에게서 물건을 훔치려고 합니다.` |

`<행위자>이`는 `<이름>님이`가 된다. 몬스터 실패의 `그가`는 원본대로 성별과 무관하다.

### 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 즉시 저장 | 성공 때 두 사람 `savegame_nomsg` | write-behind `markObjectDirty` 1회 |
| LT_PLYKL·경험치·성향·무게·개수 한도 | LT_PLYKL 7~10일. 나머지는 변화·검사 없음 | LT_PLYKL은 옮기지 않음(굴림도 없음). 나머지는 원본 그대로 |
| 대기 영속 | `lasttime` 저장 | 라이브 메모리. 재접속 뒤 남고 재시작하면 사라진다 |
| 엿봐 목록·투명 행위자 관찰 | `(xN)` 묶음·PDMAGI 강화치 표지, 관찰은 모두에게(PDINVI 없으면 `누군가`) | 이름만, PDINVI 없는 관찰자 생략 |
| 서수 0·음수·100 이상 | `find_*` 실패 문구(훔쳐는 은신·투명 해제·대기 기록 뒤) | 클라이언트 로컬 거부라 은신·투명 해제·대기 설정이 일어나지 않는다. 아이템 서수는 대명사 대신 "그런건 여기 없습니다." |
| 인자 절단·음수 `questnum` | 20바이트, 0이 아니면 임무 | 32자(UTF-16), `> 0`만 임무 |
| 몬스터 실패 적대 | RNOKIL을 보지 않고 `add_enm_crt` | 방이 RNOKIL이어도 `registerEnemy`만 부른다 |
| `peekChance` 상한·사망 대기 몬스터 | 100 초과 가능, 사망 대기 몬스터는 목록에 없다 | 100으로 자른다(판정 결과 같다), 리졸버에 `hpcur` 게이트가 없어 지목될 수 있다 |

### 엿봐·훔쳐 검증

- 원본 줄 번호를 단 표 테스트: `world/peekSteal.test.ts`(P2·P7~P9 식·경계, P10, S3, S9~S13 순서, S16 식 모든 줄, `PEEK_STEAL_CLASS`·원문, 겹침 표 다섯 행), `ws/handlers/peek.test.ts`·`steal.test.ts`(단계 순서·부수효과·통지), `ws/handlers/stealCommit.test.ts`(성공 두 갈래·실패·변환 실패 무변경), `components/describePeekStealEvent.test.ts`·`commandLine/interpretPeekStealCommand.test.ts`(문구·입력 표).
- 마킹 순서 `ws/handlers/stealMarkOrder.test.ts`(실 `DirtyTracker`로 두 갈래 모두 objects 문서 write 1회, 캐릭터 마킹 없음 — 해제 마킹 제외). property: `world/peekSteal.property.test.ts`(확률 범위·`listPeekItems` 부분열), `ws/handlers/peek.property.test.ts`·`steal.property.test.ts`(소지품 보존·응답 스키마 통과), `commandLine/interpretPeekStealCommand.property.test.ts`(로컬 거부 아니면 `clientCommandSchema` 통과). 와이어·등록: `protocol/peekStealCommands.test.ts`·`peekStealEvents.test.ts`, `ws/peekStealDeps.test.ts`·`ws/router.peekSteal.test.ts`.
- 실소켓 통합 `ws/peekStealSocket.integration.test.ts`: 실 Mongo 하네스로 64번 방 `주정뱅이`의 `소주`를 엿봐 → 재엿봐 대기 거부 → 다른 도둑의 훔쳐 실패(`world:stole{failed}`, 몬스터 `enemies`에 그 도둑) → 훔쳐 성공(`inventory:added`, 몬스터 소지품 0, flush 뒤 새 objects 문서 owner). 사람 대상은 두 도둑(성향 chaos)의 성공(대상 `inventory:removed`·owner 교체)과 실패(대상 `world:stealNoticed`·관찰자 `world:stealObserved`), 엿봐 들킴(대상 `world:peekNoticed`)을 확인한다. 하네스 시계가 고정이라 대기 재시도는 다른 캐릭터로 한다.

## 유효한 결정

| # | 결정 | 근거 |
|---|---|---|
| D1 | 검색·찾아·추적과 흔적 기록만 다루고 엿봐·훔쳐는 후속 토픽으로 넘긴다 | 탐색 둘은 대상 지목·아이템 이동이 없다. 훔쳐는 줘의 owner 교체를 재사용해야 한다 |
| D2 | 명령은 인자 없는 `world:search{id?}`·`world:track{id?}` | 원본이 인자를 읽지 않는다. 결과 모양이 달라 action 하나로 묶을 이점이 없다 |
| D3 | 굴림까지 간 결과는 상태 이벤트, 굴림 전 거부는 `error{rule_rejected}` | `world:hid`·`world:doorResult` 경계를 따른다. 원본 13행의 방 알림 두 줄은 관찰 이벤트 하나로 합친다 |
| D4 | 원문을 그대로 쓰고 관찰자는 `<이름>님`, 찾은 사람은 `님` 없이, 조사는 이름의 받침으로 고른다 | 원본 `%M`·`%S` 구분 그대로 |
| D5 | 판정 순서를 원본 줄 순서대로 — 두 명령의 은신 해제 위치가 다르다 | 대기 거부 때 은신이 풀리는지, 실명 거부에도 대기가 차는지가 관찰 가능한 차이다 |
| D6 | 대기 저장소는 `createHideCooldowns()` 두 개, 레지스트리 조립당 1회, `release`로 지우지 않는다 | `pickCooldowns` 선례. 원본은 `lasttime`을 영속한다. `liveWorldWiring.ts`를 고치지 않는다 |
| D7 | 시전 deps `rng(1,100)`로 후보마다 가시성 검사 전에 1회 굴린다 | 원본 `&&` 단락 평가 순서. 통합 테스트가 `scriptedCombatRng`로 고정한다 |
| D8 | 검색 결과는 일회성 출력 — 플래그·방 표시·플레이어별 발견 상태를 두지 않는다 | 원본은 어떤 비트도 세우지 않는다. 숨은 출구·아이템은 이름으로 이미 쓸 수 있다 |
| D9 | `RoomNode.track`을 라이브 가변 필드로 두고 로더가 기준 데이터로 채운다. 영속하지 않는다 | 원본도 방 파일에서 로드한다. 출구 `ltime`과 같은 라이브 필드 관례 |
| D10 | 기록 지점은 `moveThroughExit` 은신 단계 뒤·목적지 게이트 앞과 `runFlee` 은신 해제 뒤·도착 판정 앞 | 원본 세 곳과 같은 위치. 목적지 거부·되돌아옴에도 흔적이 남는다 |
| D11 | 관찰자는 본인을 뺀 방 전원, 투명 행위자면 PDINVI 없는 관찰자 생략, 찾아진 사람에게 별도 통지 없음 | `world:hideObserved` 선례. `누군가` 문구는 새 이름 가림 규칙이 필요하다 |
| D12 | 순수 규칙은 `world/searchTrack.ts`에 클래스 로컬 사본으로, 라우터 `searchTrack?` 필드 하나로 두 명령 등록 | `world/`는 `combat/`을 import하지 않는다(`stealth.ts`·`door.ts`). 필요한 seam이 모두 시전 deps에 있다 |
| D13 | `PROTOCOL_VERSION`은 병합 직전 develop 값 + 1. 앞서면 develop을 병합한 뒤 다시 매긴다 | 줘·태워와 같은 규칙. 이 토픽은 58로 시작해 태워·감정(58) 병합 뒤 59가 됐다 |
| D14 | 공유 파일에는 숨어(`world:hide`) 항목 바로 뒤에 더하기만 하고, 아이템 파일과 정보 유니온(`info:*`)은 건드리지 않는다 | 병행 아이템 토픽(줘·태워·감정)과 겹치는 줄이 없다 |
| D15 | 이슈 #344의 기준 문서는 이 문서 하나이고, 후속 도둑 토픽이 엿봐·훔쳐 절을 더한다 | 이슈 하나에 기준 문서 하나 |
| D16 | `HANDLERS`의 `['hide', …]` 바로 뒤에 두 행, 인자는 버린다 | 원본이 인자를 읽지 않는다. 숨어와 달리 인자 분기가 없다 |
| D17 | 골든 fixture 없이 원본 줄 번호 표 테스트·굴림 property·흔적 기록 테스트·실소켓 통합으로 동작을 고정한다 | 새 식은 정수 산술 몇 줄뿐이라 분포를 대조할 대상이 없다 |
| D18 | 대기 저장소에 상한이나 정리 단계를 두지 않고 상계만 문서에 적는다 | 캐릭터마다 숫자 하나라 작고, 숨어·줍기 대기도 같은 저장소를 쓴다. 여기만 정리하면 규칙이 갈린다 |
| D19 | `trackInterval`의 음수(민첩 보너스 6·7)는 그대로 둔다. 남은 시간의 하한 0은 `HideCooldowns.remaining`이 맡고 이 값은 화면 표시에 쓰지 않는다 | 원본 식 `5 - bonus[민첩]`(command4.c:906)이고 표 테스트가 음수를 고정한다 |

| # | 결정 | 근거 |
|---|---|---|
| PS1 | 엿봐·훔쳐를 한 토픽으로 묶는다 | 같은 대상 해석·클래스 게이트·순수 모듈·deps·기준 문서 절을 쓴다. 나누면 번호·공유 파일 삽입·라우터 묶음이 두 번 생긴다 |
| PS2 | 명령은 `world:peek{target, ordinal?, id?}`·`world:steal{target, ordinal?, victim, victimOrdinal?, id?}`, 새 `peekStealCommands.ts`. 굴림 전 거부는 `error{rule_rejected, 원문}`, 굴림까지 간 결과는 상태 이벤트 | 숨어·검색·추적과 같은 `world:` 계열(D3 경계). 줘의 `recipient`처럼 둘째 지목에 역할 이름을 붙인다 |
| PS3 | 이벤트는 시점별 6종(본인·대상·관찰자 × 2). 투명 해제는 `world:unveiled{cause:'skill'}`, 소지품 델타는 기존 `inventory:*` | 줘의 `given`·`received`·`giveObserved` 선례. `'skill'` 문구가 S6 원문과 같다 |
| PS4 | 대상은 몬스터 → 사람 순서로 시전 deps 리졸버를 쓴다. 엿봐는 본인도 지목되고 훔쳐는 본인·실명이면 S8. 숨은 몬스터·사람도 지목된다. 몬스터 아이템은 `resolveCreatureItem`(OINVIS 선필터, OHIDDN 무시) | 원본 `find_crt`·`find_obj` 순서와 게이트. `roomTargetResolvers.ts`를 고치지 않으려 몬스터 소지품 해석은 새 모듈에 둔다 |
| PS5 | 판정은 순수 함수로 원본 식을 옮기고 시전 deps `rng(1,100)`을 쓴다. 엿봐는 굴림 2회(둘째는 늘), 훔쳐는 1회. 대기 기록·은신/투명 해제 위치는 원본 줄 순서. 대기 저장소는 `createHideCooldowns()` 둘을 레지스트리 조립당 1회 만들고 `release`로 지우지 않는다 | 대기 거부 때 은신 해제 여부, 들킴 굴림 소비가 관찰 가능한 차이다(D6·D7 선례) |
| PS6 | P7·S16의 몬스터 비트 검사를 사람 대상의 합성 flags에 그대로 적용한다 — 방한진·수생술이 걸린 사람은 엿볼 수 없다. `MUNSTL = 15`를 `world/hexFlags.ts`에 더하고 비트 15는 계속 생산자가 없다 | 원본 as-shipped. 표 테스트가 겹침 표 다섯 행을 고정해 의도를 남긴다 |
| PS7 | 사람 대상 훔쳐는 `checkPvpGate` 대신 `stealPlayerGate`(RNOKIL → 행위자 PCHAOS → 대상 PCHAOS, 둘 다 `class < SUB_DM`만)를 둔다. 몬스터는 MUNKIL·적 목록만. 엿봐에는 PvP 게이트가 없다 | 원본 훔쳐는 대련장 예외·패거리 전쟁·레벨 조건이 없고 SUB_DM이 선악을 우회하며 문구가 다르다 |
| PS8 | 아이템 이동: 몬스터는 `toOwnedObject(…, stealTransition = 항등)` 새 문서 → in-place splice → 행위자 register → `markObjectDirty` 1회, 사람은 owner 교체 → 두 엔트리 register → `markObjectDirty` 1회. 무게·개수 검사 없음. LT_PLYKL은 옮기지 않고 `mrand(7,10)` 굴림도 하지 않는다 | 문서 한 건 write라 복제 창이 없다(`item-give.md` D7, 줍기 선례). 몬스터 소지품은 라이브 가변 필드라 in-place다. LT_PLYKL은 원본에 읽는 곳이 없다 |
| PS9 | 엿봐 들킴: 사람 대상에게 행위자 이름을 늘 싣고(원본 `%s` 원문), 관찰자는 행위자·대상 제외, 투명 행위자면 PDINVI 없는 관찰자 생략, 사람 대상이면 `subjectIds`로 대상 이름 가림. 훔쳐 성공은 사람 대상에게 `inventory:removed`만. 실패는 대상·관찰자 통지 | 원본 P9의 `%s`는 `crt_str`을 거치지 않는다. 성공 무통지는 원본 그대로이고 델타는 소지품 동기화에 필요하다 |
| PS10 | 입력란은 `HANDLERS`의 `['track', …]` 바로 뒤 2행. 로컬 거부는 인자 부족(P1·S1·S2)과 와이어가 못 받는 서수뿐. 엿봐 목록은 이름만(같은 이름 묶음·강화치 표지 없음) | 줘 입력란 선례. 은행 `보관물`·검색 결과 선례 |
| PS11 | 몬스터 실패는 `registerEnemy`만 부르고 방이 RNOKIL이어도 그대로 둔다. 골든 fixture 없이 원본 줄 번호 표·property·마킹 순서·실소켓 통합으로 고정한다 | 원본 몬스터 분기는 RNOKIL을 보지 않는다. 검증은 D17과 같다 |
| PS12 | `PROTOCOL_VERSION`은 병합 직전 develop 값 + 1이고 번호는 `transport-protocol.md`가 담당한다. 이 문서에는 쓰지 않는다 | D13과 같은 규칙. 병행 토픽과 번호를 다투면 나중에 병합하는 쪽이 다시 매긴다 |
