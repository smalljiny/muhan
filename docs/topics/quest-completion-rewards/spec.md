# 임무 완료 기록과 보상 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #396

> **Scope**: 캐릭터에 완료한 임무를 저장하고, 임무 물건 줍기(단일·`모두`)·교환 보상·몬스터 대화 주기를 원본대로 연다. 완료할 때 경험치와 마법 영역 숙련을 주고, 정보 화면에 임무 줄을 잇는다. 몬스터 처치 임무와 무기 숙련 분배는 후속으로 뺀다.

## 1. Overview

### 1.1 Background

원본은 캐릭터마다 완료 비트 128개(`char quests[16]`, `legacy/muhan/src/mstruct.h:198`)를 둔다. 번호가 붙은 물건을 처음 얻거나 번호가 붙은 몬스터를 처치하면 비트를 세우고 `quest_exp`(`global.c:110-127`) 경험치를 준다. 같은 번호는 한 번만 준다. 포트에는 이 기록이 없어 줍기·교환·대화 주기를 포트 전용 문구로 거부하고, 정보 화면의 임무 줄은 "없습니다"로 고정했다.

이하 원본 인용은 모두 `legacy/muhan/src/<파일>:<줄>`이고 파일 이름만 적는다.

#### 1.1.1 새로 열 갈래

앞 판정이 이긴다. "완료"는 물건의 임무 번호가 이미 기록된 상태다.

| # | 갈래 | 원본 위치 | 임무 판정의 자리 | 완료면 | 완료가 아니면 |
|---|---|---|---|---|---|
| Q1 | 단일 줍기 | `command2.c:778-804` | 무게·개수(:772) 뒤 | 거부, 물건은 바닥에 남음 | 바닥에서 제거 → "줍습니다" → 기록·경험치 → 소지품 추가 |
| Q2 | `모두` 줍기 | `command2.c:958-980` | 항목마다 무게(:953) 뒤 | 그 항목을 "무거움"으로 세고 건너뜀 | 항목마다 기록·경험치. 목록 문구("줍습니다")보다 먼저 출력 |
| Q3 | 교환 보상 | `command10.c:758-785` | 보상 생성 뒤, 내놓은 물건을 빼기 전 | 거부, 내놓은 물건 유지 | 소지품 교체 → 대사·관찰자 통지 → 기록·경험치 |
| Q4 | 대화 주기 | `command8.c:988-1003` | 인챈트 굴림, 무게·개수(:982) 뒤 | 거부 | 기록·경험치 → 소지품 추가 → "줍니다" |
| Q5 | 정보 화면 | `command4.c:377-380` | — | 1번부터 끊기지 않고 완료한 개수를 보여 준다. 중간 번호가 비면 거기서 멈춘다 | |

원문 문구(플레이어에게 그대로 보이는 문자열, `N`은 경험치):

| 갈래 | 거부 | 완료 |
|---|---|---|
| Q1 | `당신은 그것을 주울수 없습니다. 이미 당신은 임무를 완수하였습니다..` | `임무를 완수하였습니다. 버리지 마십시요!.` `버리면 다시는 주울 수가 없습니다.` `당신은 경험치 N를 받았습니다.` |
| Q2 | 기존 "너무 무거워" 문구(D8) | `임무를 완수하였습니다! 버리지 마십시요!.` `버리면 다시 주울 수 없습니다.` `당신은 경험치 N 을 받았습니다.` |
| Q3 | `당신은 이미 임무를 완수했습니다.` | `임무를 완수했습니다! 버리지 마십시요!` `당신은 버리면 그걸 다시 주울 수 없습니다.` `당신은 경험치 N 를 얻었습니다.` |
| Q4 | `당신은 그것을 가질 수 없습니다. 당신은 이미 이 임무를 달성했습니다.` | `임무 달성!  그것을 버리지 마십시요.` `당신은 경험치 N를 얻었습니다.` |
| Q5 | `당신은 현재 달성한 임무가 없습니다.`(0일 때) | `당신은 현재 임무 N까지 달성하였습니다.` |

Q1 거부의 마침표 둘은 원본 서식(`"… %s."`에 마침표로 끝나는 문장을 넣음)의 결과이고, Q4의 `!` 뒤 공백 둘도 원문이다.

**꺼내기에는 임무 판정이 없다.** 컨테이너에서 꺼내는 단일 갈래(`command2.c:858-897`)와 `모두` 갈래(`get_all_obj`, `command2.c:1040-1145`)는 임무 번호를 보지 않고, 기록도 경험치도 주지 않는다. 이슈 논의에서 꺼내기로 불린 `command2.c:958`은 `모두` 줍기다. 포트의 꺼내기도 이미 같으므로 바꾸지 않는다.

`add_prof`(`command10.c:376-398`)는 받은 경험치를 9로 나눈 몫을 무기 숙련 5종과 마법 영역 4종에 각각 더한다. Q1~Q4가 모두 부른다.

#### 1.1.2 이미 이식했거나 이번에 바꾸지 않는 갈래

| 갈래 | 원본 위치 | 임무 물건 처리 | 포트 |
|---|---|---|---|
| 단일 버리기(내용물 포함) | `command2.c:1305`·`:1316` | 거부(DM 미만) | 이식됨 |
| 넣기 / `모두` 넣기 | `command2.c:1399` / `:1621` | 거부 / 건너뜀(DM 미만) | 이식됨 |
| `모두` 버리기 | `object.c:21`·`:27`, `command2.c:1531` | 하나라도 있으면 전체 거부 | 이식됨 |
| 태우기 | `command2.c:1729` | 거부 | 이식됨 |
| 주기(내용물 포함) | `command8.c:86`·`:99` | 거부 | 이식됨 |
| 은행 `모두` 보관 | `bank.c:426` | 건너뜀(DM 미만) | 이식됨 |
| 단일 은행 보관, 팔기 | — | 원본에 임무 판정이 없다 | 바꾸지 않음 |
| 훔치기 | `command6.c:833-847` | 성공률 0 | 이식됨 |
| 입어·무장 소각과 레벨 면제, 쥐어 거부 | `command3.c:80`·`:91`·`:98`·`:891`·`:895` 등 | 면제 / 거부 | 이식됨 |
| 사망 때 장비 유지 | `creature.c:473`·`:482` | 떨어뜨리지 않음 | 이식됨 |
| 전송 주문 | `magic7.c:688`·`:700` | 거부 | 주문 자체가 미이식 |
| 몬스터 처치 임무 | `creature.c:598-608` | 처치 완료 기록 | 후속(D3) |

#### 1.1.3 데이터

`data/world/objects.json` 709개 중 임무 번호가 있는 물건은 12개다. 번호는 1~8, 10~12이고 9번 물건은 없다.

| 번호 | 물건(템플릿) | 경험치 | 이번에 열리는 길 |
|---|---|---|---|
| 1 | 타버린 두루마기(61) | 120 | 없음. 계석치무(300)가 지니지만 교역 몬스터라 처치해도 떨어뜨리지 않는다. 원본은 계석치무 처치로 완료한다 |
| 2 | 빛나는 막대(88) | 500 | 없음(보관함 안에만 있음) |
| 3 | 비밀 문서(401) | 1000 | 없음(보관함 안에만 있음) |
| 4 | 만능열쇠(311) | 1000 | 우물요괴(53, 방 169)가 떨어뜨린 것을 줍기 |
| 5 | 낙석비전(334) | 5000 | 선녀(332, 방 292)에게 나무꾼 도끼(312) 교환 |
| 6 | 권풍술전서(337) | 8000 | 백학도인 대화 |
| 7 | 은둔비서(82) | 10000 | 사당귀신(50, 방 190)이 떨어뜨린 것을 줍기 |
| 8 | 흑검(346) | 20000 | 흑검성주 대화 |
| 10 | 파라오의 보물(528, 금화 종류) | 80000 | 없음(배치·소지 0건) |
| 11 | 독수리 목걸이(606) | 100000 | 제갈공명(617, 방 5013)에게 여포의 단도(609) 교환 |
| 11 | 암흑 방패(607) | 100000 | 동탁(618, 방 5028)에게 조운의 투구(608) 교환 |
| 12 | 약병(585) | 200000 | 루이스 도지슨(786, 방 6182)에게 캡슐(584) 교환. 캡슐은 새러 하딩(785)의 교환 보상이다(연쇄 교환) |

- 11번은 물건이 둘이다. 하나로 완료하면 다른 하나는 교환할 수 없다(원본 동작).
- 방에 놓인 임무 물건 133개 중 바닥에 바로 놓인 것은 없다. 132개는 컨테이너 안, 1개는 계석치무의 소지품이다. 컨테이너에서 꺼낸 물건은 1.1.1대로 완료로 치지 않는다.
- 임무 번호가 있는 몬스터는 변환된 데이터에 표시가 없다. 변환기(`packages/port/templates.js` `readCreature`)가 그 칸을 내보내지 않기 때문이다. 원본 바이너리에는 템플릿 6종(97 타타르의 몸=9, 254 지룡 라작=13, 300 계석치무=1, 301 마홍=2, 326 미친개귀신=1, 350 바보=7)이 있고, 이 가운데 방에 배치된 것은 300(방 1001·1901)과 254(방 8102)다.

### 1.2 Purpose

막혀 있던 임무 보상을 원본대로 한 번씩만 받게 하고, 그 기록을 저장해 재접속·재시작 뒤에도 중복 지급되지 않게 한다.

### 1.3 Mergeable Unit Check

| Criterion | 판단 |
|---|---|
| 독립 배포 | 예. 이 스펙만 병합해도 줍기·교환·대화·정보가 완결된다 |
| 독립 되돌림 | 예. 저장 필드를 모르는 빌드는 엄격한 스키마가 문서를 거부하므로, 서버를 내린 뒤 `db.characters.updateMany({}, {$unset: {completedQuests: ''}})`를 실행하고 되돌린다 |
| 다른 PR과 독립 | 패거리 가입 토픽(PROTOCOL 76)이 먼저 병합된다. 귀환·저주 해제 주문 토픽(#405)과는 병합 순서가 상관없다(§3.8) |

**결합 근거**: 세 획득 갈래가 같은 기록을 읽고 쓴다. 하나만 열면 11번처럼 번호를 나눠 쓰는 물건이나 다른 길로 얻은 같은 물건에서 중복 지급이 생기므로 기록과 세 갈래를 함께 연다. 정보 줄은 같은 필드를 읽는 작은 변경이라 함께 둔다.

## 2. Goals

- **G1 기록**: 완료한 임무 번호가 캐릭터 문서에 저장되고, 저장 뒤 다시 접속해도 남는다.
- **G2 획득**: Q1~Q4가 1.1.1의 판정 순서와 문구로 동작한다. 같은 캐릭터가 같은 번호의 경험치를 두 번 받지 않는다.
- **G3 보상**: 완료할 때 `quest_exp` 표의 경험치를 받고, 마법 영역 4종이 각각 `floor(경험치/9)`만큼 오른다. 스탯 패널이 같은 응답에서 새 경험치를 보여 준다.
- **G4 정보**: 정보 화면이 Q5대로 임무 줄을 그린다.
- **G5 #395 리뷰 정리**: `packages/server/src/items/trade.realData.test.ts`의 실데이터 검사가 몬스터 소지품도 펼치고, 중복 단언을 없앤다.

## 3. Architecture

### 3.1 구성 요소

| 모듈 | 신규/변경 | 역할 |
|---|---|---|
| `shared/src/schema/character.ts` | 변경 | 선택 필드 `completedQuests` |
| `shared/src/protocol/questEvents.ts` | 신규 | `quest:completed` 스키마, 묶음 `QUEST_EVENT_SCHEMAS`, 완료 문구 `QUEST_TEXT` |
| `shared/src/protocol/infoSheetEvents.ts` | 변경 | 정보 결과에 `questProgress` |
| `shared/src/protocol/tradeCommands.ts`·`talkCommands.ts` | 변경 | `questReward`·`questItem` 문구를 원문으로 교체(키 이름 유지) |
| `server/src/quest/questExp.ts` | 신규 | 경험치 표 128칸 |
| `server/src/quest/quests.ts` | 신규 | 순수 함수 `isQuestCompleted`·`completeQuest`·`questProgress` |
| `server/src/ws/handlers/questCommit.ts` | 신규 | 완료를 라이브 문서에 확정하는 공용 단계(§3.3) |
| `server/src/items/get.ts`·`all.ts`·`trade.ts`, `server/src/talk/talkActions.ts` | 변경 | 순수 판정에 완료 여부 입력 |
| `server/src/ws/handlers/get.ts`·`getAll.ts`·`trade.ts`·`talk.ts`·`infoSheetCommand.ts` | 변경 | 완료 확정과 응답 |
| `server/src/ws/tradeDeps.ts`·`talkDeps.ts` | 변경 | 부족한 의존만 추가(§3.3) |
| `client/src/components/describeQuestEvent.ts` | 신규 | `quest:completed` 한 행 문구 |
| `client/src/components/describeStatusSheet.ts` | 변경 | 고정 임무 줄을 진행 수로 교체 |

### 3.2 저장과 순수 규칙

- `completedQuests: z.array(z.int().min(1).max(128)).max(128).optional()`. 키가 없으면 완료한 임무가 없다. 쓰는 쪽이 오름차순·중복 없음을 지키고, 스키마는 순서를 검사하지 않는다(D1).
- `isQuestCompleted(character, questnum)`: 기록에 있거나 번호가 128을 넘으면 `true`다(D9).
- `completeQuest(character, questnum)`: 번호를 더하고, 경험치를 더하고, `realm` 네 칸에 `floor(경험치/9)`를 더한 **새 문서**와 지급 경험치를 돌려준다. 이미 완료했으면 던진다(호출 전에 판정하는 것이 계약이다).
- `questProgress(character)`: 1번부터 끊기지 않고 완료한 개수(0~128).
- 임무 물건 여부는 기존 관례대로 `questnum > 0`이다.
- `snapshotCharacter`(`server/src/world/markCharacterDirty.ts`)는 배열을 얕은 복사하는 목록에 `completedQuests`를 더한다.

### 3.3 확정 단계

판정부터 표시까지 한 동기 구간에서 하고 중간에 `await`를 두지 않는다. 순서는 다음과 같다.

1. **준비(실패 가능, 상태 변경 없음)**: 소유 문서를 만들고 검증한다. 등록된 전투상태가 있으면 `applyVitals`로 현재 체력·도력을 얹은 문서에 `completeQuest`를 적용한다. 응답용 `character:stats`를 만든다.
2. **라이브 반영**: 바닥 제거(줍기)와 `liveRegistry.register({...live, character, inventory})` 한 번.
3. **저장 표시**: 새 물건 `markObjectDirty` → 캐릭터 `markCharacterDirtyRelocating` → (교환) 내놓은 물건 `markObjectDeleted`.
4. **전투상태 재조립**: `refreshCombatState`로 바뀐 마법 영역을 반영한다.

3의 순서는 D5, 4가 마지막인 이유는 D6이다. 임무가 아닌 물건의 흐름과 표시 순서는 지금과 같다.

의존 추가: `tradeDeps`는 `combatRegistry`·`markCharacterDirtyRelocating`, `talkDeps`는 `markCharacterDirtyRelocating`, `GetHandlerDeps` 타입과 `getAll.ts`의 부분집합 `GetAllDeps`는 둘 다. 모두 이미 만들어진 인스턴스를 참조로 넘긴다.

### 3.4 갈래별 처리

| 갈래 | 판정 변경 | 본인 응답 순서(임무 완료 때) |
|---|---|---|
| 단일 줍기 | `judgeFloorItem`의 임무 거부를 새 결과 `quest-done`으로 바꾼다. `type > 14`의 `not-yet`은 그대로다 | `item:got` → `inventory:added` → `quest:completed` → `character:stats` → `world:room` |
| 단일 줍기(금화 종류) | 금액 범위 검사보다 먼저 완료 여부를 본다 | `item:gotGold` → `quest:completed` → `character:stats` → `world:room` |
| `모두` 줍기 | 순회 중 완료 번호를 누적해 같은 회차의 같은 번호 둘째 물건도 완료로 본다. 완료 항목은 `tooHeavy`로 센다 | `quest:completed`(항목마다) → `item:gotAll` → `inventory:added`… → `character:stats` 한 번 → `world:room` → (있으면) 무거움 거부 |
| 교환 | `quest-reward`는 완료했을 때만 낸다 | `inventory:removed` → `inventory:added` → `item:traded` → `quest:completed` → `character:stats` |
| 대화 주기 | `quest-item`은 완료했을 때만 낸다 | `inventory:added` → `talk:replied` → `quest:completed` → `character:stats` |

- `모두` 줍기에서 소유 문서 변환에 실패해 빠진 항목은 완료로 기록하지 않는다. 기록은 실제로 줍는 항목만으로 만든다.
- 대화 주기의 추가 이벤트는 기존 `trailing` 자리에 싣는다. 관찰자 통지는 네 갈래 모두 지금과 같고, 임무 완료는 관찰자에게 알리지 않는다(원본도 본인에게만 출력한다).
- 거부는 상태를 바꾸지 않고 저장 표시도 하지 않는다. 줍기·교환 거부는 `error{rule_rejected}`, 대화 거부는 기존 `giveRefused{reason: 'questItem'}`이다.

### 3.5 와이어

| 변경 | 모양 |
|---|---|
| 새 이벤트 | `quest:completed { source: 'get' \| 'getAll' \| 'trade' \| 'talk', experience: int ≥ 0 }` |
| 정보 결과 필드 | `info:result{action:'info'}`에 필수 `questProgress: int 0..128` |

새 명령은 없다. 문구는 서버가 보내지 않고 클라이언트가 `QUEST_TEXT[source]`로 그린다. 갈래별 원문 문장을 한 행에 공백으로 잇는다(교환·대화 표시와 같은 방식).

`PROTOCOL_VERSION`은 **병합 시점의 develop + 1**이다. 늦게 병합되는 쪽이 develop을 병합한 뒤 번호를 다시 매긴다. 이때 `version.ts`의 이력, `version.test.ts`, `index.test.ts`, `docs/specs/transport-protocol.md`를 함께 고치고, 먼저 병합된 쪽의 이력 단락은 그대로 둔다.

### 3.6 클라이언트

- `describeEvent.ts`는 `describeQuestEvent`에 위임만 한다.
- 전수 표: `combatLogFilter.ts`는 `false`, `errorLifetime.ts`는 `true`(본인 요청의 성공), `streamChannel.ts`는 기본값인 게임 채널이다.
- 정보 화면은 `questProgress`가 0이면 "없습니다", 아니면 "임무 N까지"를 그린다.

### 3.7 원본과의 알려진 차이

| 항목 | 원본 | 포트 |
|---|---|---|
| 무기 숙련 분배 | 5종에 몫을 더함 | 더하지 않음(D4) |
| 1번 임무 | 계석치무 처치로 완료 | 처치 임무가 후속이라 완료할 길이 없다. 그래서 실데이터로만 플레이하면 정보 줄이 계속 "없습니다"다(D3) |
| 대화 주기 문구 순서 | 응답 → 임무 완료 → "줍니다" | 응답과 "줍니다"가 한 이벤트라 임무 완료가 뒤에 온다 |
| 단일 줍기 마침표·띄어쓰기 | 1.1.1 원문 | 같음(고치지 않는다) |
| 정보 줄 반복 상한 | 없음(128을 넘어 읽을 수 있음) | 128에서 멈춤 |

### 3.8 공유 파일과 줄 수

| 파일 | 줄 수(develop / 패거리 브랜치) | 이 토픽의 변경 |
|---|---|---|
| `shared/src/protocol/events.ts` | 800 / 797 | import 1줄과 펼침 1줄만. 패거리 병합 뒤에 넣는다 |
| `shared/src/protocol/commands.ts` | 788 / 790 | 바꾸지 않음 |
| `client/src/components/describeEvent.ts` | 757 / 760 | 위임 3줄 이내 |
| `server/src/ws/router.ts` | 606 / 611 | 바꾸지 않음 |

- 파일은 800줄을 넘기지 않고, 새 파일은 400줄 미만으로 둔다.
- `talkCast.ts`·`monsterCast.ts`는 #405가 맡으므로 고치지 않는다. 이 토픽은 `talk.ts`의 `give`만 바꾼다.
- `ws/assembleDeathSeams.ts`와 `packages/port`, `data/world`도 바꾸지 않는다(D3).

### 3.9 테스트 전략

**새 테스트**

- 순수 규칙: 표 128칸의 원본 대조(1~20번 개별 값, 21~128번은 125), 완료 기록의 정렬·중복 없음, 영역 몫 버림, 진행 수의 중간 빈칸, 127·128·129번 경계. 속성 테스트로 "임의 순서로 완료해도 경험치 합은 번호 집합의 합과 같다"를 본다.
- 판정: Q1~Q4마다 앞 판정(무게 등)을 통과한 입력으로 완료/미완료를 가른다. `모두` 줍기는 같은 번호 물건 둘, 완료 항목만 있을 때, 변환 실패가 섞일 때를 본다.
- 확정: 표시 순서(§3.3), 전투 중 체력이 옛 값으로 되돌아가지 않음, 영역 증가가 전투상태에 반영됨, 거부 때 상태·표시 불변.
- 실데이터: 1.1.3 표의 번호와 템플릿, 11번 물건 둘, 교환 네 곳과 대화 두 곳.
- 실소켓 통합: 교환 완료 → 연결 종료와 저장 → 재접속 → 같은 교환 거부. 대화 주기와 줍기는 한 번씩.

**깨질 가드와 정확 일치 테스트**

| 파일 | 고칠 내용 |
|---|---|
| `server/src/world/markCharacterDirty.test.ts` `EXPECTED_KEYS` | `completedQuests` 추가, 배열 복사 확인 |
| `server/src/ws/reconnectRevert.testutil.ts` `SNAPSHOT_KEYS` | 시드에 필드를 넣지 않으면 그대로다. 넣을 때만 고친다 |
| `server/src/ws/tradeDeps.test.ts`·`talkDeps.test.ts` 키 목록 | 새 의존 추가 |
| `shared/src/protocol/tradeWire.test.ts:46`, `talkCommands.test.ts:89` | 교체한 문구 |
| `shared/src/protocol/infoSheetEvents.test.ts`, `titleDescriptionEvents.test.ts`, `server/src/ws/handlers/infoCommand.sheet.test.ts`, `client/src/components/describeStatusSheet.test.ts`·`describeStatusSheet.title.test.ts` | `questProgress` 픽스처와 임무 줄 |
| `client`의 `combatLogFilter.test.ts`·`errorLifetime.test.ts`·`streamChannel.test.ts` | 새 이벤트 |
| `server/src/items/get.test.ts`, `get.object.test.ts`, `all.test.ts`, `trade.test.ts`, `server/src/talk/talkActions.test.ts`, `talkActions.property.test.ts` | 임무 거부 단언을 완료/미완료로 나눔 |
| `server/src/ws/handlers/get.rejections.test.ts`, `getAll.test.ts`, `trade.test.ts`, `talk.actions.test.ts` | 같음 |
| `server/src/ws/tradeLiveWorld.integration.test.ts`, `talkLiveWorld.integration.test.ts`, `monsterInventoryDrop.integration.test.ts` | 임무 물건이 이제 들어온다 |

**G5**: `trade.realData.test.ts`의 `placedItems`(:29)에 `room.creatures[].inventory`를 더하고, 마지막 테스트의 `findTradeSlot([objnum], …)` 단언(:65)을 지운다. 현재 몬스터 소지품까지 펼쳐도 거부가 없다는 이슈의 확인을 이 테스트가 고정한다.

### 3.10 기준 문서

새 문서 `docs/specs/quests.md`에 1.1의 표와 결정을 옮긴다. 다음 문서는 그 문서를 가리키도록 고친다: `item-trade.md`(D3와 범위 밖 절에 #396 연결), `items-equipment.md`(줍기 9행, #222 D5, `모두` 줍기), `monster-talk.md`(G6, D11), `info-commands.md`(정보 줄, H-D5), `economy.md`(교환 항목), `persistence.md`(필드 표), `save-policy.md`(마킹 순서 표), `transport-protocol.md`, `glossary.md`(임무·임무 물건).

### 3.11 예상 분해

7개 Story: ① 저장 필드·경험치 표·순수 규칙 ② 와이어와 클라이언트 표시 ③ 공용 확정 단계와 단일 줍기 ④ `모두` 줍기 ⑤ 교환과 G5 ⑥ 대화 주기와 정보 줄 ⑦ 실소켓 통합과 기준 문서.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 저장 모양 | 완료 번호 배열을 선택 필드로 더한다. 스키마 버전과 backfill은 그대로다 | 비트 문자열보다 읽기 쉽고 최대 128개라 크기 문제가 없다. 순서를 스키마로 강제하면 손으로 고친 문서가 접속을 막을 수 있어 쓰는 쪽이 지킨다 |
| D2 꺼내기 | 바꾸지 않는다 | 원본에 판정이 없다(1.1.1). 보관함의 임무 물건은 원본에서도 완료로 치지 않는다 |
| D3 처치 임무 | 후속 이슈로 뺀다. 이번에는 알려진 차이로 적는다 | 변환기 수정, 월드 데이터 재생성, 라이브 몬스터 필드, 사망 처리의 본인 송신이 필요해 한 PR 크기를 넘는다. 원본은 처치자가 아니라 적 목록의 마지막 사람에게 주고(`creature.c:280-291`·`:319`) 그 사람이 접속해 있지 않으면 널 포인터를 넘기므로, 받을 사람도 따로 정해야 한다. 저장 필드는 그대로 쓸 수 있다 |
| D4 `add_prof` | 마법 영역 4종만 올린다. 나누는 수는 9를 유지한다 | `realm`은 저장 필드가 있고 무기 숙련은 없다. 전투와 정보 화면도 무기 숙련을 0으로 본다. 무기 숙련이 생기면 나머지 몫을 잇는다 |
| D5 저장 표시 순서 | 새 물건 → 캐릭터(꼬리 이동) → 내놓은 물건 | 캐릭터만 저장된 채 중단되면 물건을 영영 다시 얻을 수 없다. 캐릭터가 이미 대기 중이면 일반 표시는 앞자리를 유지하므로 꼬리 이동을 쓴다. 반대로 물건만 저장된 채 중단되면 한 번 더 받을 수 있지만, 저장 정책의 "유실보다 복제" 원칙을 따른다 |
| D6 전투상태 재조립을 마지막에 | 저장 표시 뒤에 부른다 | 재조립이 실패해도 라이브와 저장 대상이 어긋나지 않는다. 영역 값만 다음 재조립까지 늦는다 |
| D7 임무 금화(10번) | 원본대로 완료면 거부하고, 아니면 금화와 완료를 함께 준다 | 같은 갈래라 비용이 작고, 데이터가 생겼을 때 거듭 줍는 구멍을 남기지 않는다. 지금 얻을 길은 없다 |
| D8 `모두` 줍기의 완료 항목 | "너무 무거워" 문구로 알린다 | 원본이 같은 계수에 더한다(`command2.c:958-962`) |
| D9 128을 넘는 번호 | 완료한 것으로 보고 거부한다 | 원본은 표 밖을 읽는다. 데이터의 최대는 12라 닿지 않지만 거부가 안전한 쪽이다 |
| D10 거부 문구 | 포트 전용 문구를 원문으로 바꾸고 오타·띄어쓰기를 고치지 않는다 | as-shipped 정책이다. 키 이름과 와이어 사유는 그대로라 변경이 작다 |
| D11 완료 통지 | 이벤트 하나에 `source`를 싣는다 | 갈래마다 원문이 다르다. 기존 이벤트 넷에 필드를 더하는 것보다 계약 변경이 적고 `모두` 줍기의 여러 건도 담는다 |
| D12 정보 값 | 서버가 진행 수만 보낸다 | 화면에 필요한 값은 하나이고 완료 목록은 드러낼 이유가 없다 |

## 5. Non-goals

- 몬스터 처치 임무(D3)와 무기 숙련 저장·분배(D4). 각각 후속 이슈로 연결한다.
- `lower_prof`(사망·도주 등의 숙련 감소).
- 완료 기록을 지우거나 다시 받는 기능, 관리자 명령, 임무 목록 화면.
- 1.1.2의 금지 갈래 변경, 전송 주문 이식.
- 월드 데이터 수정. 얻을 길이 없는 임무 물건을 새로 배치하지 않는다.
- 임무 완료 전에 이미 가진 임무 물건의 소급 완료.

## 6. Open Questions

없다. 검토한 질문은 모두 §4에서 정했다.

## 7. Related Documents

- `docs/specs/item-trade.md`, `docs/specs/monster-talk.md`, `docs/specs/items-equipment.md`, `docs/specs/info-commands.md`
- `docs/specs/save-policy.md`, `docs/specs/persistence.md`, `docs/specs/transport-protocol.md`
- 이슈 #396, #395(교환), #222(줍기), #347(대화), #405(나란히 진행하는 주문 토픽)
