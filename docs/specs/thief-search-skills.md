# 검색·추적 — 탐색 기술 (search-track-skills)

입력란 `검색`·`찾아`와 `추적`을 원본 `search`(`legacy/muhan/src/command5.c:549-641`)와 `track`(`legacy/muhan/src/command4.c:881-930`)의 판정 순서·확률·대기·문구대로 처리하는 기준 문서(#344 일부). 검색은 숨은 출구·바닥 물건·사람·몬스터를 후보마다 한 번씩 굴려 찾은 것을 **본인에게 한 번 출력**하고 어떤 상태도 남기지 않는다. 추적은 방에 남은 마지막 퇴장 출구 이름(`RoomNode.track`)을 읽는다. 이 흔적은 방향 이동·가·도망이 원본과 같은 시점에 출발 방에 기록한다. 같은 이슈의 `엿봐`·`훔쳐`는 후속 토픽 `thief-peek-steal-skills`가 이 문서에 절을 더한다(§후속 자리).

## 개요

| 구성 요소 | 위치 |
|---|---|
| 명령 스키마 `world:search`·`world:track` | `packages/shared/src/protocol/searchTrackCommands.ts` |
| 이벤트 스키마 `world:searched`·`world:searchObserved`·`world:tracked`·`world:trackObserved` | `packages/shared/src/protocol/searchTrackEvents.ts` |
| 방 흔적 필드 `RoomNode.track?` | `packages/shared/src/worldGraph.ts`(라이브 가변·비영속), 로더 `packages/server/src/world/worldGraph.ts` |
| 방 비트 `RPTRAK = 18` | `packages/server/src/world/roomFlags.ts`(`mtype.h:319` "Permanent tracks in room") |
| 순수 규칙 | `packages/server/src/world/searchTrack.ts` — `searchChance`·`searchInterval`·`collectSearchFinds`·`canTrack`·`trackInterval`·`trackChance`·`recordTrack`, 거부 원문 `SEARCH_TRACK_TEXT`, 클래스 로컬 사본 `SEARCH_TRACK_CLASS` |
| deps 조립 | `packages/server/src/ws/searchTrackDeps.ts` `assembleSearchTrackDeps(castDeps)` |
| 핸들러 | `packages/server/src/ws/handlers/search.ts` `createSearchHandler`(관찰자 공용 헬퍼 `notifySearchTrackObservers` 포함)·`packages/server/src/ws/handlers/track.ts` `createTrackHandler` |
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
| 9 | 바닥 물건(1단만): `OHIDDN`이면 굴리고, 성공이며 `!OINVIS \|\| PDINVI`이면 찾는다 | :602-610 | "당신은 <이름>을(를) 찾았습니다." |
| 10 | 사람: 본인 제외, `PHIDDN && !PDMINV`이면 굴리고, 성공이며 `!PINVIS \|\| PDINVI`이면 찾는다 | :612-621 | "당신은 숨어있는 <이름>을(를) 찾아내었습니다."(`님` 없음, 원본 `%S`) |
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
- **투영 무변경**: `world:room`·`projectRoomView`에 흔적을 싣지 않는다.
- 몬스터 이동·귀환·순간이동은 원본처럼 흔적을 쓰지 않는다. `sneak`(command10.c:170-171)은 원본 명령 표에서 주석 처리돼 실행되지 않는다.

## 서버 흐름

### deps

`assembleSearchTrackDeps(castDeps)`는 시전 deps의 `liveRegistry`·`resolveRoom`·`now`·`rng`·`releaseStealth`·`sendToRoom`·`resolveCharacterName`·`resolveActorFlags`·`logger`를 참조 그대로 싣고, `createHideCooldowns()`를 두 번 불러 LT_SERCH(`searchCooldowns`)·LT_TRACK(`trackCooldowns`) 저장소를 만든다(`assembleDoorDeps` 선례). 조립은 `plugin.ts`가 명령 레지스트리를 만들 때 프로세스당 1회라 두 저장소는 모든 연결이 공유한다. 세션 종결 `release`로 지우지 않으므로 재접속 뒤에도 대기가 남는다(원본 `lasttime` 영속에 가깝다). 굴림은 시전 deps `rng(1, 100)`(프로덕션 `defaultCombatRng`)이다.

### `world:search`(`handlers/search.ts`)

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | 라이브 엔트리·방 해석(없으면 `error{internal}`, 부수효과 없음). `now` 1회, `composeCharacterFlags` 1회 | — |
| 1 | `searchChance({class, level, pietyBonus, blind})` — 순수 계산 | :563-573 |
| 2 | `searchCooldowns.remaining > 0`이면 `error{rule_rejected, pleaseWaitMessage}`. 은신 유지, 굴림 0회 | :575-581 |
| 3 | `releaseStealth` | :583 |
| 4 | `searchCooldowns.consume(searchInterval(class))` | :585-589 |
| 5 | `collectSearchFinds` — 출구 → 바닥 물건 → 사람(`orderOccupants` 순서, 방 뷰와 같다) → 몬스터(`hpcur > 0`만) | :591-631 |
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

두 핸들러는 `notifySearchTrackObservers`(`handlers/search.ts`)를 함께 쓴다. 본인을 뺀 방 전원(숨은 사람·실명인 사람 포함)에게 보낸다. 행위자가 투명(PINVIS)하면 `actorObservedForFlags`로 PDINVI 없는 관찰자를 건너뛴다(`world:hideObserved` 선례). 행위자 이름을 해석하지 못하면 보내지 않고, 송신 예외는 `isolateCall`로 격리한다. 추적의 실패·흔적 없음에는 관찰 이벤트가 없다.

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
- `finds[].name`은 서버가 정한 표시 이름이다(출구·물건·몬스터는 `name`, 사람은 캐릭터 이름). 찾은 사람의 characterId는 싣지 않는다 — 원본도 이름만 출력하고, 이 이벤트로 지목 경로를 열지 않는다.
- `actorMale`은 `character.gender === 1`(`MOVE_GATE_MALE`)이면 true다. 미설정이면 false라 `그녀`가 된다.
- 분류 표: `world:searched`·`world:tracked`는 본인 조작 결과라 transient 오류를 해제한다(`errorLifetime` true), 관찰 이벤트 둘은 false. `combatLogFilter`는 넷 모두 false다.

## 입력란·표시

- **입력란**: 동사 표(`oracleVerbTable.ts`)의 `검색`·`찾아` → `search`, `추적` → `track`을 `HANDLERS`의 `['hide', …]` 바로 뒤 두 행이 받는다. 원본이 인자를 읽지 않으므로 인자는 버린다(`철수 검색` → `world:search`). 로컬 거부는 없다.
- **표시**(`describeSearchTrackEvent.ts`): 조사는 `을(를)`로 병기하고, 관찰자 행위자는 원본 `%M`이라 `<이름>님이`다.

| 이벤트 | 문구 |
|---|---|
| `world:searched` | 빈 finds → `당신은 아무것도 찾지 못했습니다.` 아니면 항목마다 한 줄을 `\n`으로 잇는다. exit `출구를 찾았습니다: <이름>.` / item `당신은 <이름>을(를) 찾았습니다.` / player·creature `당신은 숨어있는 <이름>을(를) 찾아내었습니다.` |
| `world:searchObserved` | `<이름>님이 주변을 샅샅이 뒤져봅니다.` + found면 `\n<그\|그녀>가 뭘 발견한것 같군요!` |
| `world:tracked` | failed `추적 실패!` / none `아무런 흔적이 남아있지 않습니다.` / found `<방향>쪽으로 흔적이 나 있습니다.` |
| `world:trackObserved` | `<이름>님이 적이 지나간 흔적을 찾았습니다.` |

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 대기 영속 | `lasttime`을 캐릭터 파일에 저장 | 라이브 메모리. 재접속 뒤에도 남지만 재시작하면 사라진다 |
| 흔적 영속 | 방 파일에 저장 | 라이브 메모리. 재시작하면 기준 데이터 값으로 돌아간다 |
| 투명 행위자 관찰 | 모두에게 보내고 PDINVI 없는 사람에게는 `누군가` | PDINVI 없는 관찰자는 건너뛴다 |
| 물건 이름 표지 | `obj_str`이 감지 플래그 표지를 붙일 수 있다 | 이름만 |
| 출력 줄 | 찾을 때마다 `print` 한 줄 | 한 이벤트의 `finds`를 로그 항목 하나에 줄바꿈으로 잇는다 |
| 사망 대기 몬스터 | 목록에 없다 | `hpcur <= 0` 개체는 굴리지 않는다(방 뷰 필터와 같다) |
| DM 투명(`PDMINV`) 관찰 | `crt_str`이 가린다 | 기존 관찰자 가시성 규칙(DM 트랙 몫). 검색 후보 제외는 원본대로 |

## 검증

- 원본 줄 번호를 단 표 테스트: `world/searchTrack.test.ts`(확률·대기·직업·원문·후보 규칙), `components/describeSearchTrackEvent.test.ts`(문구).
- 굴림 property `world/searchTrack.property.test.ts`: 굴림 수 = 후보 수, 결과 = 굴림 성공·가시 후보 그대로(후보 순서의 부분열), chance ≥ 100이면 보이는 후보 전부·≤ 0이면 빈 배열, 방 불변, `recordTrack`의 RPTRAK 보존.
- 흔적 기록: `world/tryMove.track.test.ts`, `ws/handlers/flee.track.test.ts`, 로더 `world/worldGraph.track.test.ts`.
- 핸들러·등록: `ws/handlers/search.test.ts`·`track.test.ts`·`ws/searchTrackDeps.test.ts`·`ws/router.searchTrack.test.ts`.
- 실소켓 통합 `ws/searchTrackSocket.integration.test.ts`: 50번 방에서 숨은 돈주머니 검색 → 재검색 대기 거부 → 흔적 `서` 추적 → 다른 사람이 `동`으로 나간 뒤 재추적 `동`을 본인·관찰자 양쪽으로 확인한다. 하네스 시계가 고정이라 재추적은 민첩 보너스 5(추적 대기 0초)로 같은 시각에 한다.

## 후속 자리

`엿봐`(command4.c:940-1028)·`훔쳐`(command6.c:723-883)는 후속 토픽 `thief-peek-steal-skills`가 이 문서에 절을 더한다. 둘은 같은 방 사람·몬스터를 지목하고 대상 소지품을 해석한다. 훔쳐는 물건 이동에 줘의 owner 교체 경로를 재사용하고, 몬스터 소지품(라이브 `ItemInstance`)을 objects 문서로 바꾸는 방식을 정해야 한다. 원본 단계 요약은 토픽 스펙의 Non-goals를 이어받는다. `주문 추적`(`magictrack`)은 주문 체계 몫이고 동사 `추적`과 별개다.

## 유효한 결정

| # | 결정 | 근거 |
|---|---|---|
| D1 | 검색·찾아·추적과 흔적 기록만 다루고 엿봐·훔쳐는 후속 토픽으로 넘긴다 | 탐색 둘은 대상 지목·물건 이동이 없다. 훔쳐는 줘의 owner 교체를 재사용해야 한다 |
| D2 | 명령은 인자 없는 `world:search{id?}`·`world:track{id?}` | 원본이 인자를 읽지 않는다. 결과 모양이 달라 action 하나로 묶을 이점이 없다 |
| D3 | 굴림까지 간 결과는 상태 이벤트, 굴림 전 거부는 `error{rule_rejected}` | `world:hid`·`world:doorResult` 경계를 따른다. 원본 13행의 방 알림 두 줄은 관찰 이벤트 하나로 합친다 |
| D4 | 원문을 그대로 쓰고 관찰자는 `<이름>님`, 찾은 사람은 `님` 없이, 조사는 `을(를)` 병기 | 원본 `%M`·`%S` 구분 그대로. 병기는 기존 관례 |
| D5 | 판정 순서를 원본 줄 순서대로 — 두 명령의 은신 해제 위치가 다르다 | 대기 거부 때 은신이 풀리는지, 실명 거부에도 대기가 차는지가 관찰 가능한 차이다 |
| D6 | 대기 저장소는 `createHideCooldowns()` 두 개, 레지스트리 조립당 1회, `release`로 지우지 않는다 | `pickCooldowns` 선례. 원본은 `lasttime`을 영속한다. `liveWorldWiring.ts`를 고치지 않는다 |
| D7 | 시전 deps `rng(1,100)`로 후보마다 가시성 검사 전에 1회 굴린다 | 원본 `&&` 단락 평가 순서. 통합 테스트가 `scriptedCombatRng`로 고정한다 |
| D8 | 검색 결과는 일회성 출력 — 플래그·방 표시·플레이어별 발견 상태를 두지 않는다 | 원본은 어떤 비트도 세우지 않는다. 숨은 출구·물건은 이름으로 이미 쓸 수 있다 |
| D9 | `RoomNode.track`을 라이브 가변 필드로 두고 로더가 기준 데이터로 채운다. 영속하지 않는다 | 원본도 방 파일에서 적재한다. 출구 `ltime`과 같은 라이브 필드 관례 |
| D10 | 기록 지점은 `moveThroughExit` 은신 단계 뒤·목적지 게이트 앞과 `runFlee` 은신 해제 뒤·도착 판정 앞 | 원본 세 곳과 같은 위치. 목적지 거부·되돌아옴에도 흔적이 남는다 |
| D11 | 관찰자는 본인을 뺀 방 전원, 투명 행위자면 PDINVI 없는 관찰자 생략, 찾아진 사람에게 별도 통지 없음 | `world:hideObserved` 선례. `누군가` 문구는 새 이름 가림 규칙이 필요하다 |
| D12 | 순수 규칙은 `world/searchTrack.ts`에 클래스 로컬 사본으로, 라우터 `searchTrack?` 필드 하나로 두 명령 등록 | `world/`는 `combat/`을 import하지 않는다(`stealth.ts`·`door.ts`). 필요한 seam이 모두 시전 deps에 있다 |
| D13 | `PROTOCOL_VERSION`은 병합 직전 develop 값 + 1. 앞서면 develop을 병합한 뒤 다시 매긴다 | 줘·태워와 같은 규칙. 이 토픽은 58로 시작해 태워·감정(58) 병합 뒤 59가 됐다 |
| D14 | 공유 파일에는 숨어(`world:hide`) 항목 바로 뒤에 더하기만 하고, 물건 파일과 정보 유니온(`info:*`)은 건드리지 않는다 | 병행 물건 토픽(줘·태워·감정)과 겹치는 줄이 없다 |
| D15 | 이슈 #344의 기준 문서는 이 문서 하나이고, 후속 도둑 토픽이 엿봐·훔쳐 절을 더한다 | 이슈 하나에 기준 문서 하나 |
| D16 | `HANDLERS`의 `['hide', …]` 바로 뒤에 두 행, 인자는 버린다 | 원본이 인자를 읽지 않는다. 숨어와 달리 인자 분기가 없다 |
| D17 | 골든 fixture 없이 원본 줄 번호 표 테스트·굴림 property·흔적 기록 테스트·실소켓 통합으로 동작을 고정한다 | 새 식은 정수 산술 몇 줄뿐이라 분포를 대조할 대상이 없다 |
