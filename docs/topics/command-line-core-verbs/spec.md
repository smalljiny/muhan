# 입력란 핵심 동사 해석 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #342

> **Scope**: 명령 입력란(`CommandInput`)에 친 줄 가운데, 서버 와이어 명령이 이미 있는데도 해석 핸들러 표(`HANDLERS`)에 항목이 없어 `passthrough`(`debug:echo`)로 끝나던 동사 아홉 개 — 이동(방향어·방 고유 출구어)·공격·주문·배워/연마·수련·도망·숨어/숨겨·잠력격발·소지품 — 를 원본 판정대로 기존 와이어 명령으로 보낸다. 클라이언트만 바뀌고 서버·와이어·`PROTOCOL_VERSION`은 그대로다(D15). 건강·점수·정보는 원본 출력에 클라이언트가 모르는 값이 많아 새 와이어와 서버 투영이 필요하므로 후속 토픽으로 뗀다(D1·D12). 남는 passthrough 동사 목록은 §5에 두고 기준 문서에 옮긴다(D16).

## 1. Overview

### 1.1 Background

입력란 해석은 `App.tsx:88-104` `runCommandLine` → `interpretCommandLine`(`commandLine/interpretCommandLine.ts:104-116`)이다. 토크나이저가 마지막 단어를 동사(`str[0]`), 앞 단어를 인자(`str[1]…`), 숫자 조각을 직전 항목의 서수(`val`)로 나누고(`tokenizeCommandLine.ts`, 원본 `command1.c:505-580`), `resolveVerbEntry`가 오라클 명령표(`oracleVerbTable.ts`, 원본 `global.c:203-557`)에서 정확 일치 우선·첫 접두 일치로 원본 함수 이름(handler)을 고른다(원본 `process_cmd`, `command1.c:589-634`). handler가 `HANDLERS`(`interpretCommandLine.ts:33-88`)에 없으면 passthrough다. 입력란 제출은 해석 전에 줄임말 대기열(`useCommandQueue`, `App.tsx:105-114`)을 거친다.

아래 동사는 handler가 표에 없어 passthrough로 끝난다. 버튼 경로는 이미 같은 와이어 명령을 보낸다(`transport/wsClient.ts:335-412`).

| 동사 (global.c 줄) | handler (원본 위치) | 기존 와이어 명령 | 버튼 경로 |
|---|---|---|---|
| 방향어·출구어 45항목 (:204-248) | `move` (`command2.c:284-`) | `world:move{direction}` | `RoomPanel` 출구 버튼(`onMove(exitName)`) |
| 공격·공·쳐·때려 (:285-288) | `attack` (`command5.c:36-87`) | `combat:attack{target, ordinal?}` | `RoomPanel` 몬스터 행 `공격`(`instanceId`) |
| 주문 (:307) | `cast` (`magic1.c:23-115`) | `progress:cast{spell, target?, ordinal?}` | `CastForm`(`instanceId`·`characterId`·자기) |
| 배워·연마 (:308-309) | `study` (`magic1.c:259-342`) | `progress:study{target, ordinal?}` | 없음 |
| 수련 (:317) | `train` (`command7.c:529-`) | `progress:train` | `ActionBar` `수련` |
| 도망·도 (:305-306) | `flee` (`command7.c:19-`) | `combat:flee` | `ActionBar` `도망` |
| 숨겨·숨어 (:292-293) | `hide` (`command5.c:741-835`) | `world:hide` | `ActionBar` `숨어` |
| 잠력격발 (:389) | `up_dmg` (`command9.c:202-`) | `combat:upDmg` | `ActionBar` `잠력격발` |
| 소지품 (:261) | `inventory` (`command2.c:1193-`) | `inventory:list` | `ActionBar` `소지품` |
| 건강·점수 (:274-275) | `health` (`command4.c:30-107`) | 없음 | 없음 |
| 정보 (:276) | `info`·`info_2` (`command4.c:234-384`) | 없음 | 없음 |

이슈 본문은 주문의 와이어를 `magic:cast`로 적었으나 그것은 결과 이벤트이고 명령은 `progress:cast`다(`shared/src/protocol/commands.ts:623-639`).

#### 1.1.1 원본 판정 표

인자 위치는 원본 `cmnd->str[i]`·`val[i]`이다. 실제 입력은 SOV라 `str[1]`이 동사 앞 첫 단어다(`<대상> 공격`).

| handler | 원본 판정 (줄) | 인자를 읽는가 |
|---|---|---|
| `move` | `str = cmnd->str[0]`(:302) — **입력한 동사 문자열 그대로**(접두로 고른 표 항목이 아니다). `str[0]=='2'`·PUA`＂`(c9a5)·`ㄴ`→`남`, `4`·c9ac·`ㅅ`→`서`, `6`·c9a6·`ㄷ`→`동`, `8`·c9aa·`ㅂ`→`북`, `3`·c9a9·`ㅁ`→`밑`, `9`·c9ae·`ㅇ`→`위`, `나가`→`밖`, 그 밖은 그대로(:338-345). 대각 줄임(`ㅂㄷ`·`24` 등) 정규화는 주석 처리돼 있다(:328-337). 출구 이름 정확 일치·XNOSEE 제외로 찾고 없으면 "길이 막혀 있습니다."(:347-359), 이어 PSILNC·전투·잠김… | 아니오(인자 무시) |
| `attack` | class 0 "당신은 전투가 금지된 직업을 갖고 있습니다."(:51) → 대기(:54-56) → `num < 2 \|\| PBLIND` "누구를 공격하시려구요?"(:59-60) → 전투 중(:66) → 몬스터 `find_crt(str[1], val[1])`, 없으면 사람(자기·2바이트 미만 제외) "그런건 여기 없습니다."(:71-80) | `str[1]`·`val[1]` |
| `cast` | `num < 2` "어떤 주술을 펼치실겁니까?"(:33-34) → 실명·벙어리 → 주문 이름 `str[1]` 정확·접두 일치(:49-70) → … → 주문 함수. 공격 주문은 `num == 2`면 자기 대상(:894), 아니면 `find_crt(str[2], val[2])` 몬스터→사람, 없으면 "그런 것은 여기에 존재하지 않습니다."(:1025-1036). `val[1]`(주문 이름 서수)은 읽지 않는다 | `str[1]`, `str[2]`·`val[2]` |
| `study` | `num < 2` "무엇을 연마하실려고요?"(:268-269) → 실명 → 소지품 `find_obj(str[1], val[1])`, 없거나 `val[1]==0`이면 착용 슬롯 탐색 → 없으면 "그런 것을 소지하고 있지 않습니다."(:292-296) → 비법서·레벨·성향·클래스 → 성공 문구(:330-333) | `str[1]`·`val[1]` |
| `train` | 초인 거부(:540) → 실명 → 잠력격발 해제 → 훈련방·조건 판정 | 아니오 |
| `flee` | 대기(PFEARS 예외) → 출구 후보 → 비전투 "누구에게서 도망가시려구요?"(:69-70) → 굴림 | 아니오 |
| `hide` | 대기·간격 설정 → `num == 1`이면 자기 은신(:765-796), 아니면 방 바닥 물건 `find_obj(str[1], val[1])`을 숨김("그런것은 여기 없어요." :803, 이하 :806-832) | `num == 1`만 판정 |
| `up_dmg` | 클래스(:212) → 사용 중 → 대기(20분) → 굴림 | 아니오 |
| `inventory` | 실명(:1205) → "소지품:" 목록(:1215-) | 아니오 |
| `health` | 실명(:44) → 이름·칭호·레벨, 은신·중독·최면·벙어리·질병 표지, 체력·도력, 방어력(`100-armor`), 목표치(또는 초인 향상치), 돈, 묘사(`description`) "당신은 %s서 있습니다."(:106) | 아니오 |
| `info` | 이름·칭호, 레벨·종족, 직업·성향(PCHAOS·alignment), 누적 접속 시간(`lasttime[LT_HOURS].interval`), 능력치 5, 체력·경험치·필요 경험치, 도력·돈, 방어력·소지 무게·소지 개수, 무기 숙련 5종(`profic`), 주술 계열 4종(`mprofic`) → "[엔터]를 누르세요…" 페이지 넘김(:305) → `info_2`: 아는 주문 정렬 목록, 현재 주문 효과 14종, 달성 임무 수(:336-382) | 아니오 |

#### 1.1.2 포트 현황

| 필요 | 포트 지점 | 메모 |
|---|---|---|
| 인자 헬퍼 | `argForms.ts` `toArgNameForm`(32자 절단·서수 1~99 판정·서수 1 생략), `truncateTarget` | 그대로 쓴다 |
| 로컬 거부 선례 | `interpretMeleeSkillCommand.ts`(인자 없음·서수 범위 밖만), `interpretItemUseCommand.ts`(주문 대상 서수 범위 밖 → `magic1.c:1036` 문구), `interpretTeachCommand.ts` | #264 D6·#272 P6 관례 — 와이어가 받지 못하는 형태만 로컬에서 원문으로 거부, 나머지 판정은 서버 |
| 이동 서버 | `world/tryMove.ts` `findMoveExit`(정확 일치·XNOSEE 제외), 없으면 `'길이 막혀 있습니다'`(:227-233), 이어 PSILNC·전투 게이트(`moveGates.ts`) | `world:move` 주석: 방향 별칭 해석은 클라이언트 책임(`commands.ts:321-323`) |
| 이동 확장 해석 | `interpretMovementCommand.ts`(귀환·경계·눌러, 43줄) | `move`를 같은 모듈에 더한다(D2) |
| 연마 결과 표시 | `progress:studied`는 `describeEvent`에 갈래가 없어 `JSON.stringify` 폴백으로 그려진다(`describeEvent.ts:263`). 버튼이 없어 지금은 드러나지 않았다 | D11 |
| 건강·정보용 상태 | 클라이언트 `character:stats`(`events.ts:673-683`)는 hp·mp·경험치·레벨·능력치·돈뿐이다. 칭호 표는 shared(`naming/characterLabels.ts` `levelTitle`)에 있다 | 실명·은신·최면·방어력·종족·직업·성향·무게·숙련·주문 목록·현재 효과가 클라이언트에 없다. 묘사·누적 접속 시간·임무 비트·무기 숙련 배열은 캐릭터 스키마(`shared/src/schema/character.ts`)에도 없다 → D12 |

### 1.2 Purpose

입력란에 동사를 치면 버튼과 같은 와이어 명령이 나가 같은 서버 핸들러를 타고 같은 결과가 보이게 한다. 클라이언트가 로컬로 끝내는 것은 와이어가 받지 못하는 입력(필수 인자 없음·서수 범위 밖)뿐이고, 그때도 원본 문구를 쓴다. 줄임말 조각(`북;북;동`)도 같은 경로를 타므로 이동·전투 묶음이 줄임말로 동작한다.

### 1.3 분할 결과 (Mergeable Unit Check)

이슈 #342의 두 갈래 — (가) 와이어가 있는 동사 아홉 개의 해석, (나) 건강·정보 — 는 혼자 배포할 수 있고 변경 계층이 다르다. (가)는 클라이언트 순수 모듈과 표 행만, (나)는 새 와이어(프로토콜 번호 증가)·서버 투영·캐릭터 스키마에 없는 값의 처리 결정이 필요하다. 그래서 (가)만 이 토픽에 두고 (나)를 후속 토픽으로 뗀다(D1).

| 기준 | 판정 |
|---|---|
| Independently deployable | 예 — 클라이언트만 바뀐다. 건강·정보는 passthrough 그대로 |
| Independently revertible | 예 — 되돌리면 해당 동사가 passthrough로 돌아갈 뿐 서버·저장에 흔적이 없다 |
| Independent of other PRs | 예 — 병행 post-office-mail과 공유 파일(`interpretCommandLine.ts`)은 행 추가뿐이다(D13) |
| Coupling Rationale | 해당 없음 — 목표 셋(G1~G3)은 같은 진입점 표에 행을 더하는 한 흐름이다 |

## 2. Goals

1. **G1 이동.** `move` handler로 풀리는 입력(방향어·숫자·자모·PUA·방 고유 출구어 45항목과 그 접두)을 원본 정규화(D3)를 거친 `world:move{direction}`으로 보낸다. 로컬 거부는 없다.
2. **G2 인자 있는 동사.** 공격(D4)·주문(D5)·배워/연마(D6)를 SOV 인자 해석으로 `combat:attack`·`progress:cast`·`progress:study`로 보낸다. 필수 인자 없음·서수 범위 밖만 원문으로 로컬 거부한다(D9).
3. **G3 인자 없는 동사.** 수련·도망·잠력격발·소지품(D7)과 인자 없는 숨어/숨겨(D8)를 `progress:train`·`combat:flee`·`combat:upDmg`·`inventory:list`·`world:hide`로 보낸다. 연마 성공 이벤트가 원문 문장으로 보이게 한다(D11).

## 3. Architecture

### 3.1 구성 요소

줄 수 기준은 develop `c2f310c6`의 `wc -l`이다.

| 파일 (새 = 새 파일) | 기준 줄 | 변경 | 역할 |
|---|---|---|---|
| `packages/client/src/commandLine/interpretMovementCommand.ts` | 43 | +45 이하 | `MovementHandler`에 `'move'`, `interpretMove(verb)` — 정규화 표(D3)와 `world:move` 생성. 원본 PUA 4바이트 항목은 `oracleVerbTable.ts`와 같은 코드 포인트(`\uE9A5＂` 등)로 적고 줄마다 원본 바이트 주석 |
| 새 `client/src/commandLine/interpretCoreVerbCommand.ts` | — | 150 이하 | `attack`·`cast`·`study`·`train`·`flee`·`hide`·`up_dmg`·`inventory` 해석, 로컬 거부 문구 표 `CORE_VERB_LOCAL_REJECT`(항목마다 `// <파일>:<줄>`) |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 116 | +11 이하 | import 1줄, `HANDLERS` 9행(D13 위치), 머리 주석 1줄 |
| `packages/client/src/components/describeTeachEvent.ts` | 35 | +10 이하 | `progress:studied` 갈래(D11), 머리 주석을 "전수·연마"로 |
| 새 `client/src/commandLine/interpretCommandLine.move.test.ts` | — | 400 미만 | 이동 표 테스트(§3.4) |
| 새 `client/src/commandLine/interpretCoreVerbCommand.test.ts` | — | 400 미만 | 동사별 원본 줄 번호 표 테스트 |
| 새 `client/src/commandLine/interpretCommandLine.coreVerbs.property.test.ts` | — | 400 미만 | fast-check property |
| 새 `client/src/App.coreVerbs.test.tsx` | — | 400 미만 | 입력란 송신 프레임 = 버튼 송신 프레임, 줄임말 조각 |
| `packages/client/src/commandLine/interpretCommandLine.test.ts` | 107 | 행 교체만 | passthrough 표의 `'주문'`·`'화염 주문'`·`'북'` 세 행을 여전히 passthrough인 입력(`'건강'`·`'정보'`·`'문 가'`)으로 바꾼다(D17) |
| `packages/client/src/commandLine/interpretCommandLine.property.test.ts` | 142 | +3 이하 | 허용 거부 문구 집합에 `CORE_VERB_LOCAL_REJECT`를 더한다(D17) |
| `packages/client/src/components/describeTeachEvent.test.ts` | 94 | 행 추가만 | `progress:studied` 문장 |
| 새 `docs/specs/command-line-verbs.md` | — | 300 이하 | 동사별 매핑·로컬 거부 표·원본과의 차이·남는 passthrough 목록(D16) |
| `docs/specs/items-equipment.md` | 608 | +2 이하 | §명령 입력란 모듈 표에 두 모듈 행과 링크 |

### 3.2 해석 흐름

`interpretCommandLine`의 판정 순서(반복 `!` → 말하기 → 감정표현 → 줄임말 → 채팅 → `HANDLERS`)는 바꾸지 않는다. 새 행은 `HANDLERS` 조회 단계에서만 걸린다.

| handler | 인자 | 결과 |
|---|---|---|
| `move` | 무시 | `world:move{direction: normalizeMove(parsed.verb)}` (D3) |
| `attack` | 0 | reject `attackMissingTarget` |
| `attack` | 1+ (첫 인자만) | 서수 범위 안 → `combat:attack{target, ordinal?}`, 밖 → reject `attackNotFound` |
| `cast` | 0 | reject `castMissingSpell` |
| `cast` | 1 | `progress:cast{spell}` (대상 필드 없음 = 자기·주문별 생략 규칙, `CastForm`의 자기 대상과 같은 프레임) |
| `cast` | 2+ (둘째까지) | 대상 서수 범위 안 → `progress:cast{spell, target, ordinal?}`, 밖 → reject `castTargetNotFound` |
| `study` | 0 | reject `studyMissingTarget` |
| `study` | 1+ (첫 인자만) | 서수 범위 안 → `progress:study{target, ordinal?}`, 밖 → reject `studyNotCarried` |
| `train`·`flee`·`up_dmg`·`inventory` | 무시 | `progress:train`·`combat:flee`·`combat:upDmg`·`inventory:list` |
| `hide` | 0 | `world:hide` |
| `hide` | 1+ | passthrough (D8) |

주문 이름은 `truncateTarget`(32자, `spellNameFieldSchema` 상한)으로 자르고 서수는 버린다. 대상·지목은 `toArgNameForm`을 쓴다. `verbValue`(동사 바로 뒤 숫자)는 어느 동사도 읽지 않는다.

### 3.3 로컬 거부 문구 표 (`CORE_VERB_LOCAL_REJECT`)

문구는 원문에서 앞뒤 `\n`만 뺀다.

| 키 | 문구 | 원본 |
|---|---|---|
| `attackMissingTarget` | 누구를 공격하시려구요? | `command5.c:60` |
| `attackNotFound` | 그런건 여기 없습니다. | `command5.c:80` |
| `castMissingSpell` | 어떤 주술을 펼치실겁니까? | `magic1.c:34` |
| `castTargetNotFound` | 그런 것은 여기에 존재하지 않습니다. | `magic1.c:1036` |
| `studyMissingTarget` | 무엇을 연마하실려고요? | `magic1.c:269` |
| `studyNotCarried` | 그런 것을 소지하고 있지 않습니다. | `magic1.c:296` |

### 3.4 테스트 전략

- **원본 줄 번호 표 테스트**: 각 행에 `// <파일>:<줄>` 주석을 단다.
  - 이동: `ORACLE_VERB_TABLE`의 `move` 45항목 전부를 입력으로 돌려, 정규화 대상 19항목(`2`·`ㄴ`·PUA 6종·`ㅅ`·`4`·… ·`나가`)은 대응 방향, 나머지는 입력 그대로(`광장`·`ㅂㄷ`·`북동`·`밖` 등)를 기대값으로 대조한다(`command2.c:338-345`, `global.c:204-248`). 접두 입력 `수`·`반`·`광`·`나`는 `resolveVerb`가 `move`를 고르는지 확인한 뒤 `direction`이 입력 그대로(`'수'` 등)인지 본다(`command2.c:302`). 정확 일치 우선: `수련`은 `progress:train`이다(표에서 `수련장`이 앞서도). 인자가 있어도(`빨리 북`) 같은 명령이다.
  - 공격·주문·배워/연마: §3.2 표의 모든 행(인자 0·1·2+, 서수 0·1·2·99·100·-1·초과 안전 정수), 동사 변형 전부(`공격`·`공`·`쳐`·`때려`·`배워`·`연마`), 접두 `때`·`배`·`연`.
  - 인자 없는 동사: 인자 0개·여러 개 모두 같은 명령. `숨어`·`숨겨` 인자 0 → `world:hide`, 인자 1+ → passthrough(`command5.c:765`).
  - 연마 문장: `progress:studied` → `magic1.c:330` 첫 문장(§D11).
- **로컬 거부 경계**(다층 guard 원칙): 서수 범위 밖 거부는 인자가 있는 입력에서, 인자 없음 거부는 인자 0개 입력에서 확인한다. 서버가 판정할 입력(존재하지 않는 대상 이름, 모르는 주문 이름, 출구가 없는 방향, 비전투 도망)은 로컬 거부가 아니라 명령으로 나가는지 본다.
- **property**(fast-check): 핵심 동사(`move` 항목 전부와 G2·G3 동사 변형)에 한글·ASCII·숫자·`#`·`-`·긴 문자열·이모지 단어 0~6개를 붙인 문장에서 (1) 던지지 않는다, (2) `command`는 늘 `clientCommandSchema.safeParse` 성공 — 서버가 같은 스키마로 검증하므로 정상 입력에서 `bad_payload`가 나지 않는다, (3) `reject` 문구는 `CORE_VERB_LOCAL_REJECT` 값 안에 있다, (4) `move` 결과의 `direction`은 1~32자다.
- **App 수준**: 입력란 `북` 제출 프레임이 `RoomPanel` `북` 버튼 프레임과 같다. `소지품`·`수련`·`도망`·`숨어`·`잠력격발` 제출 프레임이 각 `ActionBar` 버튼 프레임과 같다. `화염 주문`이 `CastForm` 자기 대상 프레임과 같다. 줄임말 `가자`=`북;동`이 `world:move` 두 프레임을 간격 두고 보낸다.
- 서버·shared 테스트는 바뀌지 않는다(D15).

### 3.5 바꾸지 않는 것

`packages/shared/**`(와이어·`version.ts` 포함), `packages/server/**`, `oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`argForms.ts`·`expandAlias.ts`·`commandQueue.ts`·`useCommandQueue.ts`, `App.tsx`·`components/CommandInput.tsx`·`transport/wsClient.ts`, 버튼 컴포넌트(`ActionBar.tsx`·`RoomPanel.tsx`·`CastForm.tsx`·`InventoryPanel.tsx`), `components/describeEvent.ts`, 다른 `interpret*Command.ts`, `legacy/muhan`, `data/world`, `packages/port`. 허용 목록(§3.1) 밖 기존 테스트 파일은 diff 0이다.

## 4. Decisions

| Item | Decision | Rationale |
|---|---|---|
| D1 범위와 분할 | 와이어가 있는 동사 아홉 개(이동·공격·주문·배워/연마·수련·도망·숨어/숨겨·잠력격발·소지품)만 이 토픽에 둔다. 건강·점수·정보는 후속 토픽으로 떼고 그때까지 passthrough로 둔다 | §1.3. 두 갈래는 각각 혼자 배포되고, 건강·정보는 새 와이어(프로토콜 번호 증가)·서버 투영·스키마에 없는 값 처리를 함께 정해야 한다(D12). 묶으면 클라이언트 표 행 추가가 와이어 변경의 리뷰·병합 일정에 묶인다 |
| D2 모듈 배치 | `move`는 기존 `interpretMovementCommand.ts`에 더하고, 나머지 여덟 handler는 새 `interpretCoreVerbCommand.ts` 하나에 둔다 | `move`는 이동 확장(귀환·경계·눌러)과 같은 이동 계열이고 그 파일이 43줄이라 여유가 있다. 나머지는 각 50줄 남짓의 얇은 매핑이라 handler별 파일로 쪼개면 import만 늘어난다. 두 파일 모두 400줄 미만이다 |
| D3 이동 정규화 | 입력한 동사(`parsed.verb`, 접두로 고른 표 항목이 아니라 입력 그대로)를 `command2.c:338-345` 순서로 바꾼다(숫자 `2`·`4`·`6`·`8`·`3`·`9`만 첫 글자 판정 `str[0]==`, 자모·PUA·`나가`는 정확 일치 `strcmp` — 그래야 대각 줄임 `ㅂㄷ`·`ㅂㅅ`·`ㄴㄷ`·`ㄴㅅ`이 그대로 남는다): `2`·PUA c9a5·`ㄴ`→`남`, `4`·c9ac·`ㅅ`→`서`, `6`·c9a6·`ㄷ`→`동`, `8`·c9aa·`ㅂ`→`북`, `3`·c9a9·`ㅁ`→`밑`, `9`·c9ae·`ㅇ`→`위`, `나가`→`밖`, 그 밖은 그대로. 대각 줄임(`ㅂㄷ`·`ㄴㅅ` 등)은 바꾸지 않는다. 인자는 버린다. 로컬 거부는 없다 | 원본 `move`는 `str[0]`을 읽는다(:302) — `수`(접두로 `수련장` 항목)를 치면 `수`로 출구를 찾아 "길이 막혀 있습니다."가 난다. 대각 정규화는 원본에서 주석 처리돼 있어 `ㅂㄷ`은 그 이름의 출구가 없으면 막힌다. `world:move`는 방향 별칭 해석을 클라이언트 몫으로 정했다(`commands.ts:321-323`). `move`로 풀리는 입력은 표 항목(최대 5자)의 접두라 늘 1~32자 안이므로 와이어 거부가 없고, 출구 없음·PSILNC·전투 판정은 서버가 원본 순서로 한다(`tryMove.ts`). 첫 글자 판정은 `move`로 풀리는 입력 중 숫자로 시작하는 것이 `2`·`4`·`6`·`8`·`3`·`9` 단독뿐이라 정확 일치와 결과가 같지만 원본 형태를 그대로 옮긴다 |
| D4 공격 | 첫 인자를 `toArgNameForm`으로 `combat:attack{target, ordinal?}`에 싣는다. 둘째 이후 인자는 버린다. 인자 없음 → "누구를 공격하시려구요?", 서수 범위 밖 → "그런건 여기 없습니다." | 원본은 `str[1]`·`val[1]`만 읽는다(:71-80). 와이어는 `target`·`instanceId` 중 정확히 하나를 요구하므로(`commands.ts:469-482`) 인자 없음을 보낼 수 없다. 몬스터→사람 2단 해석·자기·2바이트 미만 판정·PvP 게이트는 서버가 원본 순서로 한다(`ws/handlers/attack.ts:84-103`) |
| D5 주문 | 첫 인자 = 주문 이름(32자로 자르고 서수 버림), 둘째 인자 = 대상(`toArgNameForm`), 셋째 이후 버림. 대상이 없으면 대상 필드 없이 보낸다. 주문 이름 없음 → "어떤 주술을 펼치실겁니까?", 대상 서수 범위 밖 → "그런 것은 여기에 존재하지 않습니다." | 원본 `cast`는 `str[1]`로 주문을 찾고(:49-70) 주문 함수가 `num == 2`면 자기, 아니면 `str[2]`·`val[2]`로 대상을 찾는다(:894, :1025-1036). 대상 필드 없는 프레임은 `CastForm` 자기 대상과 같고 서버의 주문별 생략 규칙을 탄다(`commands.ts:611-620`). 대상 서수 문구는 클라이언트가 주문 종류를 모르므로 공격 주문 문구를 쓴다 — 아이템 사용 선례(`interpretItemUseCommand.ts` `castTargetNotFound`)와 같다 |
| D6 배워·연마 | 첫 인자를 `progress:study{target, ordinal?}`에 싣는다. 인자 없음 → "무엇을 연마하실려고요?", 서수 범위 밖 → "그런 것을 소지하고 있지 않습니다." | 원본 `study`는 `str[1]`·`val[1]`만 읽는다(:268-296). 와이어 `target`은 필수다(`commands.ts:439-443`). 소지품→착용 2단 탐색·실명·비법서 판정은 서버(`ws/handlers/study.ts`) 몫이다 |
| D7 인자 없는 동사 | 수련·도망·잠력격발·소지품은 인자를 버리고 각 명령을 보낸다. 로컬 거부는 없다 | 원본 네 함수는 `cmnd` 인자를 읽지 않는다. 와이어도 인자가 없다(`progress:train`·`combat:flee`·`combat:upDmg`·`inventory:list`). 초인 수련 금지·비전투 도망·클래스 자격·실명은 서버가 판정한다 — `ActionBar` 버튼과 같은 프레임이다 |
| D8 숨어·숨겨 | 인자가 없으면 `world:hide`, 인자가 있으면 passthrough | 원본은 `num == 1`일 때만 자기 은신이고 인자가 있으면 방 바닥 물건을 숨긴다(:765, :798-832). 물건 숨기기는 이식되지 않았고(`world:hide`는 인자 없음, transport-protocol "물건 숨기기는 옮기지 않았다") 인자 있는 입력을 자기 은신으로 보내면 원본과 다른 행동이 난다. passthrough는 지금 동작을 유지하고, 물건 숨기기를 이식할 때 이 갈래만 바꾼다 |
| D9 로컬 거부 경계 | 로컬 거부는 두 경우뿐이다: (가) 와이어가 필수로 요구하는 인자가 없을 때(공격 대상·주문 이름·연마 대상), (나) 서수가 와이어 범위 1~99 밖일 때. 그 밖(대상·주문 미해석, 출구 없음, 실명, 대기, 클래스, 전투 여부)은 전부 서버가 판정한다. 문구는 §3.3 표 하나에 둔다. 알려진 차이: 원본은 공격에서 class 0·대기를, 주문에서 실명·벙어리·주문 이름 판정을 인자 판정보다 먼저(또는 대상 판정보다 먼저) 보므로 그 상태의 사용자에게 원본은 다른 문구를 낸다 | #264 D6·#272 P6 관례이고 melee-attack-skills D12와 같은 종류의 차이다. 와이어가 받지 못하는 형태를 보내면 `bad_payload`가 나므로 보내지 않고 원본의 해당 지목 실패 문구로 대신한다 |
| D10 지목 방식 | 입력란은 이름+서수(`target`·`ordinal`)로, 버튼은 개체 id(`instanceId`·`characterId`)로 지목한다. 같은 와이어 타입·같은 서버 핸들러를 탄다 | 입력란에는 개체 id가 없다. 이름 지목은 서버의 원본 접두·서수 해석을 그대로 탄다(기습·전수 입력란 선례). 이름 지목은 원본처럼 같은 방 사람도 공격·주문 대상으로 잡는다 — 몬스터 버튼에는 없는 경로이고 PvP 게이트는 서버가 본다 |
| D11 연마 성공 표시 | `describeTeachEvent`에 `progress:studied` 갈래를 더해 원문 첫 문장(`magic1.c:330`, `%s` = `spellName`, `\n` 조각은 공백 하나로 잇기)을 그린다. 둘째 문장 "연마를 마치자 %I의 형체에 화염이 휩싸이며…"(:332)는 그리지 않는다 | 입력란이 연마의 유일한 경로가 되므로 결과가 JSON 덤프로 보이면 안 된다(지금 `describeEvent.ts:263` 폴백). 둘째 문장은 비법서 이름이 필요한데 이벤트는 `consumedObjectId`만 싣고, 이름을 실으려면 와이어를 바꿔야 해 D15와 충돌한다. `describeEvent.ts`(699줄)는 병행 토픽이 바꾸므로 전수 모듈에 둔다(같은 progress 계열 결과 문장) |
| D12 건강·정보 | 새 와이어가 필요하다 — 후속 토픽에서 `info:query`에 `action:'health'`·`'info'`를 더하고 `info:result`에 대응 variant를 둬 서버가 투영한다(info 하위 토픽의 action 확장 규칙, `commands.ts` 정보 명령 주석). 이 토픽은 두 handler를 `HANDLERS`에 넣지 않는다 | 원본 출력(§1.1.1)에 클라이언트가 모르는 값이 많다: 실명·은신·중독·최면·벙어리·질병 표지, 방어력, 종족·직업·성향, 소지 무게·개수, 주술 계열 숙련, 아는 주문 목록, 현재 주문 효과. `character:stats`만으로 그릴 수 있는 것은 체력·도력·경험치·레벨·능력치·돈(과 shared 칭호 표)뿐이다. 묘사(`description`)·누적 접속 시간(`LT_HOURS.interval`)·임무 비트·무기 숙련 5종은 캐릭터 스키마에 없어 표시 생략·대체 값 같은 결정이 따로 필요하고, `info`의 페이지 넘김(`info_2`, 엔터 대기)을 웹에서 어떻게 할지도 정해야 한다 |
| D13 병행 토픽 경계 | `interpretCommandLine.ts`에는 import 1줄(알파벳 순 자리 `interpretChatCommand` 블록 뒤)과 `HANDLERS`의 `['kick', …]` 행 바로 뒤 9행만 더한다. 함수 본문은 바꾸지 않는다. `CommandInput.tsx`·`App.tsx`·`describeEvent.ts`는 바꾸지 않는다 | post-office-mail(구현 중)은 `HANDLERS`의 `['ignore', …]` 행(표 끝) 뒤에 3행, import 1줄(`interpretItemUseCommand` 뒤 자리), `CommandInput.tsx`·`App.tsx`(composer)·`describeEvent.ts`를 바꾼다(그 계획 공통 지침·T7.4·T9.x). 인접 행을 피하면 텍스트 충돌이 없고, 어느 쪽이 먼저 병합돼도 다른 쪽은 develop 병합만으로 해소된다. 이 토픽은 와이어를 바꾸지 않아 프로토콜 재번호에도 끼지 않는다 |
| D14 줄임말 대기열·composer와의 관계 | 새 동사도 다른 동사처럼 입력란 → `useCommandQueue` → `runCommandLine` → `interpretCommandLine`을 탄다. 대기열·줄임말 해석은 바꾸지 않는다 | 원본은 `alias_cmd`가 `process_cmd`보다 먼저다(`command1.c:469`) — 이름이 `북`·`ㅂ`인 줄임말은 이동보다 이긴다(포트 command-aliases D9와 같다). 줄임말 조각 `북;북;동`은 조각마다 `world:move`가 100ms 간격으로 나간다(command-aliases D12). post-office-mail의 composer가 활성인 동안 입력란 줄은 별칭·대기열·해석을 거치지 않으므로(그 스펙 D6) `북`을 쳐도 편지 줄이 된다 — 원본 줄 편집 모드와 같다. 행동 막대·방 패널 버튼은 대기열을 거치지 않는다(지금과 같다) |
| D15 와이어·서버 무변경 | shared·server를 바꾸지 않는다. `PROTOCOL_VERSION`은 그대로다 | 아홉 동사의 와이어 명령과 서버 판정은 이미 있고 버튼이 쓰고 있다. 클라이언트만 배포해도 동작하고 되돌림도 클라이언트만이다 |
| D16 기준 문서 | 새 `docs/specs/command-line-verbs.md`에 동사별 매핑(§3.2)·로컬 거부 표(§3.3)·원본과의 차이(D3·D8·D9·D11)·남는 passthrough 목록과 배정 이슈(§5)를 둔다. `items-equipment.md` §명령 입력란에는 모듈 표 행과 링크만 더한다 | `items-equipment.md`는 아이템 중심 문서이고 이미 608줄이다. 남는 passthrough 목록은 #206 진행 대조에 쓰이므로 한 곳에 둔다(이슈 할 일 "남는 passthrough 동사 목록을 문서로 남긴다") |
| D17 기존 테스트 수정 | 허용 목록: `interpretCommandLine.test.ts`의 passthrough 표 세 행(`'주문'`·`'화염 주문'`·`'북'`)을 여전히 passthrough인 입력으로 교체, `interpretCommandLine.property.test.ts`의 허용 거부 문구 판정에 `CORE_VERB_LOCAL_REJECT` 추가, `describeTeachEvent.test.ts` 행 추가. 그 밖 기존 테스트는 diff 0 | 세 행은 이 토픽이 의도해서 바꾸는 동작을 passthrough로 고정하고 있다. 전체 문자열 property(`fc.fullUnicodeString`)는 한 글자 입력 `공`·`쳐`에서 새 거부 문구를 낼 수 있어 허용 집합에 없으면 드물게 실패한다 |

## 5. Non-goals

- **건강·점수·정보** — #349(D12).
- **물건 숨기기**(`<물건> 숨겨`) — 이식되지 않은 원본 분기, passthrough 유지(D8).
- **가·들어가(`go`)** — 방 고유 출구로 들어가는 명령. 원본 `go`(`command6.c:76-`)는 `find_ext` 접두·서수 일치와 별도 문구("어디로 가고 싶으세요?"·"그런 출구는 없습니다."·"당신은 움직일 수가 없습니다." 등)를 써서 `world:move`(정확 일치·`move` 문구)로 옮기면 판정·문구가 달라진다. 서버 변경이 필요하다 — #350.
- **진입점·대기열 동작 변경** — `!` 반복, 말하기 줄, 모르는 동사의 원본 문구("이런 명령어는 없네요."), 대기열 간격은 그대로다.
- **버튼 경로 변경**, 서버 판정·문구 변경(예: 서버 공격 미해석 문구 `'그런 것이 여기에 없습니다'`와 원본 "그런건 여기 없습니다."의 차이), 와이어 변경.
- **남는 passthrough 동사** — 이 토픽 뒤에도 `HANDLERS`에 없는 handler(`global.c` 활성 항목 기준, 채팅·감정표현·줄임말은 별도 진입 갈래라 제외):

| 배정 | handler (동사) |
|---|---|
| #343 물건 명령 | `give`(줘), `trade`(교환), `burn`(태워·소각), `info_obj`(감정) |
| #344 도둑·탐색 | `steal`(훔쳐), `peek`(엿봐), `search`(검색·찾아), `track`(추적) |
| #345 대장간 | `forge`(제련), `newforge`(무기만들기) |
| #346 성장·개인 설정 | `buy_states`(향상), `change_class`(직업전환), `chg_name`(명명), `set_title`(칭호), `clear_title`(칭호삭제), `description`(묘사), `memo`(메모), `moon_set`(기억) |
| #347 안내·공동체 | `talk`(대화), `vote`(투표), `welcome`(환영), `help`(도움말·?), `pfinger`(사용자정보) |
| #348 직업 스킬 | `magic_stop`(혈도봉쇄), `poison_mon`(독살포), `turn`(방혼술), `absorb`(흡성대법) |
| #37 E7 — post-office-mail(구현 중) | `postsend`(편지보내기), `postread`(편지받기), `postdelete`(편지삭제) |
| #37 E7 — room-bulletin-boards | `writeboard`(써), `del_board`(글삭제), `look_board`(게시판) |
| #37 E7 — 토픽 4 family-marriage-follow | `family`·`out_family`·`fm_out`·`family_talk`·`family_who`·`family_member`·`family_news`·`list_family`·`boss_family`(패거리 계열·가입허가), `call_war`(선전포고), `marriage`(결혼), `divorce`(이혼), `invite`(초대), `m_send`(사랑말), `follow`(따라), `lose`(내보내), `group`(그룹·무리), `gtalk`(그룹말·무리말·=) |
| #349 건강·점수·정보(D12) | `health`(건강·점수), `info`(정보) |
| #350 가·들어가 · #351 입력란 말하기 | `go`(가·들어가) · `say`(`말`·`"` 동사 — 말하기 줄은 진입점에서 passthrough) |
| DM·빌더 명령 트랙 | `*`로 시작하는 `dm_*` 계열 전부, `notepad`, `list_act`, `list_enm`, `list_charm` |

## 6. Open Questions

초안의 세 질문은 이슈 배정으로 정리했다 — 건강·점수·정보는 #349로 떼어 이 토픽이 #342를 닫는다(D1·D12). `가`·`들어가`(go)는 #350, 명령 입력란 말하기는 #351(#62 범위)로 등록했고 둘 다 이 토픽의 비목표다(§5). 남은 미결 질문은 없다.

## 7. Related Documents

- 기준 문서: `docs/specs/items-equipment.md`(§명령 입력란), `docs/specs/command-aliases.md`(대기열·D9·D12), `docs/specs/class-skills.md`(직업 전투 기술 입력란 D12 선례), `docs/specs/movement-rooms.md`(`tryMove`·출구 탐색), `docs/specs/magic.md`·`docs/specs/magic-progression.md`(주문·연마), `docs/specs/combat.md`, `docs/specs/up-damage.md`, `docs/specs/info-commands.md`(`info:query` action 확장 선례), `docs/specs/transport-protocol.md`
- 병행 토픽: `docs/topics/post-office-mail/spec.md`(D6 composer), `docs/topics/post-office-mail/implementation-plan.md`(공유 파일 경계, T7.4·T9.x)
- 원본: `legacy/muhan/src/global.c:203-557`, `command1.c:415-634`, `command2.c:284-360,1193-`, `command4.c:30-107,234-384`, `command5.c:36-87,741-835`, `command6.c:76-`, `command7.c:19-75,529-`, `command9.c:202-`, `magic1.c:23-115,259-342,820-1040`
- 이슈: #206, #342, #343~#348, #37
