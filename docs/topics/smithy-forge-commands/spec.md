# 제련·무기만들기 — 대장간 무기 제작 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #345

> **Scope**: 이슈 #345 "대장간 명령 — 제련·무기만들기" 전체다. **`제련`(원본 `forge`, `command7.c:669-692` + 대화 `select_arm` `:700-861`)과 `무기만들기`(원본 `newforge`, `:871-901` + 대화 `select_newarm` `:913-1103`)** 를 옮긴다. 두 명령은 대장간 방(RFORGE 35)에서 무기 종류·재료·담금질 횟수·이름을 차례로 묻고, 확인하면 템플릿 900~904(무명도·검·봉·창·궁)를 복사해 주사위·사용회수·플래그·이름을 바꾼 새 무기를 주고 금화를 뺀다. 무기만들기는 방 611(안개도시 대장간)에서만 되고 재료·값이 다르다. 원본의 줄 입력 대화(PREADI)는 우편·게시판과 같은 composer 갈래로 옮긴다 — 서버 허락 이벤트 `forge:composing`이 갈래를 열고, 확인 줄에서 확정 명령 `forge:make` 하나를 보낸다(D2·D3). 서버는 대화 상태를 갖지 않고 확정 때 시작 게이트를 다시 본다(D4). 생성·차감은 상점 사·몬스터 상점 구입과 같은 `applyBuy`("새 물건 먼저, 금화 차감 꼬리")로 영속한다(D7). 무작위·대기 시간·재료 물건 소비·레벨 제한이 원본에 없다(§1.1.1). `PROTOCOL_VERSION`은 브랜치 merge-base develop 값 + 1이다(D12). 기준 문서는 새 `docs/specs/smithy-forge.md`다(D14).

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:195-196`에 `제련`→`forge`, `무기만들기`→`newforge`가 있고 `packages/client/src/commandLine/interpretCommandLine.ts`의 `HANDLERS`에 두 handler 행이 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md:135` 남는 passthrough 표가 두 handler를 #345에 배정했다. 서버 핸들러·와이어 명령이 없다.

**명령 테이블**(`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`): `{ "제련", 85, forge }`(:373), `{ "무기만들기", 85, newforge }`(:374). 두 동사가 **같은 명령 번호 85**를 쓴다. 두 함수 모두 `cmnd` 인자를 읽지 않는다(`제련 아무거나`도 같은 대화를 연다).

**실데이터**(`data/world/rooms.json` 2341방, `data/world/objects.json` 709개):

- RFORGE(35, `mtype.h:336` "무기 제련소") 방은 **두 개**다 — 611 "안개도시 대장간"(출구 남→612 창고, 밖→610 입구; 몬스터 `대장장이`)과 1042 "대장간"(출구 밖→1050 동쪽 상가 3층; 몬스터 `마무무`). 제련은 두 방, 무기만들기는 611만 된다. 원본은 방의 몬스터를 보지 않는다(문구의 "주인"은 고정 문구다).
- 템플릿 900~904는 모두 `ndice 4`·`pdice 3`·`adjustment 10`·`weight 5`·`value 100000`·`shotsmax/shotscur 1`·`wearflag 20`·`flags 0000000000020000`(ONSHAT 41만)이고 `sdice`는 0(도·궁)·1(검·봉·창)이다. 이름은 무명도·무명검·무명봉·무명창·무명궁, type은 0~4(SHARP·THRUST·BLUNT·POLE·MISSILE), `keys`는 비어 있다. `sdice`는 재료 단계에서 늘 덮어쓴다.

#### 1.1.1 원본 판정 표 — 진입(`forge` :669-692, `newforge` :871-901)

| # | 단계 | 줄 | 원문 |
|---|---|---|---|
| E1 | `!F_ISSET(rom_ptr, RFORGE)` | 제련 :683-686, 무기만들기 :887-890 | "여기는 대장간이 아닙니다." |
| E2 | 무기만들기만 `rom_ptr->rom_num != 611` (E1 뒤) | :892-895 | "여기서는 무기를 만들 수가 없습니다." |
| E3 | `F_SET(PNOBRD)` → 대화 1단계 → `F_CLR(PNOBRD)` | :688-690·:898-900 | — (첫 질문 출력 동안만 켜졌다 꺼져 실질 효과 없음) |

- 직업·레벨·성향·은신·실명·전투 검사가 없다. 은신(PHIDDN)도 풀지 않는다.
- 주석 처리된 "버그로 잠시 사용중지합니다"(:680·:884)는 비활성이다.

#### 1.1.2 원본 판정 표 — 대화(`select_arm` :700-861, `select_newarm` :913-1103)

각 단계의 입력은 PREADI 줄 입력이다(명령 파서를 타지 않는다). 잘못된 입력은 같은 단계를 다시 묻고, 확인 단계 말고는 빠져나갈 길이 없다.

| # | 단계 | 줄(제련 / 무기만들기) | 판정 | 원문 |
|---|---|---|---|---|
| D1 | 종류 질문 | :714 / :929 | — | "어떤 종류의 무기를 원하십니까?\n1. 도 2. 검 3. 봉 4. 창 5. 궁 ?\n:" |
| D2 | 종류 입력 | :721-731 / :937-948 | `str[0]`이 `'1'..'5'`면 `load_obj(900 + n - 1)`, 아니면 재질문. 템플릿 적재 실패는 "Error (%d)"를 찍고 대화 상태를 그대로 둔 채 반환 | "하나를 선택하시오: " |
| D3 | 재료 질문 | :734-735 / :953-954 | — | 제련 "타격치에 영향을 주는 재료를 선택하십시요.\n1.강 철 오만냥 2.귀금속 이십만냥 3.금강석 삼십만냥\n:" · 무기만들기 "…\n1.에메랄드 100만냥 2.티타늄 200만냥  3.일루션 300만냥\n:" |
| D4 | 재료 입력 | :740-769 / :962-989 | `low(str[0])`로 1·2·3, 아니면 재질문. 제련 3(금강석)은 `class == CLERIC ‖ PALADIN ‖ MAGE`면 거부 후 재질문(:751-756) | "당신은 이런 무기를 사용할 능력이 없습니다.\n" + "다른재료를 선택하십시요\n" |
| D5 | 담금질 질문 | :771-773 / :992-994 | — | "훌륭한  무기는  담금질로 내구력이  향상됩니다.\n몇번의  담금질을 원합니까?\n" + 제련 "1. 100번 오만냥 2. 200번 이십만냥  3. 300번 오십만냥\n4. 400번 백만냥 5. 500번 이백만냥\n" · 무기만들기 "1. 100번  백만냥 2. 300번  2백만냥 3. 500번  3백만냥\n4. 700번 4백만냥 5. 900번 5백만냥\n" |
| D6 | 담금질 입력 | :780-808 / :1003-1036 | 1~5 → `shotsmax = shotscur = 100·n`, 아니면 재질문 | "하나를 선택하시오: " |
| D7 | 이름 질문 | :811-813 / :1042-1044 | — | "당신의 무기의 이름을 지으십시요.\n나중에 이름을 고칠수 없으니 조심해서 지으셔야 합니다\n: " |
| D8 | 이름 입력 — 괄호 → 긴 이름 → 짧은 이름 순 | :819-831 / :1053-1066 | `(`·`)` 포함 / `strlen > 20` / `strlen < 3`(EUC-KR 바이트) → 재질문. 통과면 `strncpy(name, str, 20)` | "이름에는 괄호가 들어갈수 없습니다.\n이름을 다시 넣으십시요:" · "입력된 이름이 너무  깁니다.\n이름을 다시 넣으십시요(3자이상 20자이하): " · "입력된 이름이 너무  짧습니다.\n이름을 다시 넣으십시요(3자이상 20자이하): " |
| D9 | 확인 질문 | :833-834 / :1070-1071 | — | "모든것에 만족하십니까? (예/아니오)\n: " |
| D10 | 확인 — `strncmp(str, "예", 2)`(첫 글자가 `예`) 아님 | :852-855 / :1095-1098 | 물건 해제, 상태 불변 | "무기 제련을 취소하였습니다." |
| D11 | 확인 — 금화 `gold < sum` | :842-846 / :1083-1087 | 물건 해제, 상태 불변 | "당신은 그 조건의 무기를  만들 만한 돈이 없습니다.\n주인이 당신에게 \"외상은 안되요~\"라고 말합니다." |
| D12 | 확인 — 성공: `add_obj_crt` → 본인 문구 → 방 문구(본인 제외) → `gold -= sum` | :847-850 / :1088-1093 | 무게·개수 검사 없음 | 본인 "주인이 당신에게 새로 제작된 무기를 건네줍니다." · 방 "%M이   무기를  제련하였습니다."(두 명령 같은 문구) |

**재료·담금질 표**(D4·D6, 템플릿 기본 `ndice 4`·`pdice 3`에 덮어쓴다):

| 명령 | 재료 | 주사위 변경 | 플래그 | 값 |
|---|---|---|---|---|
| 제련 | 1 강철 | `sdice 3` → 4d3+3 | — | 50,000 |
| 제련 | 2 귀금속 | `sdice 4` → 4d4+3 | — | 200,000 |
| 제련 | 3 금강석 | `sdice 5` → 4d5+3 | OCLSEL·OASSNO·OBARBO·OFIGHO·ORNGRO·OTHIEO(31·32·33·35·38·39 — 자객·권법가·검사·포졸·도둑만 무장 — 불제자·도술사·무사 제외) | 300,000 |
| 무기만들기 | 1 에메랄드 | `ndice 4, sdice 5, pdice 5` → 4d5+5 | OENCHA(14) | 1,000,000 |
| 무기만들기 | 2 티타늄 | `ndice 5, sdice 5, pdice 5` → 5d5+5 | OENCHA | 2,000,000 |
| 무기만들기 | 3 일루션 | `ndice 6, sdice 5, pdice 5` → 6d5+5 | OENCHA | 3,000,000 |

| 명령 | 담금질 n | 사용회수(`shotsmax = shotscur`) | 값 |
|---|---|---|---|
| 제련 | 1~5 | 100·n | 50,000 / 200,000 / 500,000 / 1,000,000 / 2,000,000 |
| 무기만들기 | 1~5 | 100·n | 1,000,000 / 2,000,000 / 3,000,000 / 4,000,000 / 5,000,000 |

- **무기만들기 담금질 메뉴는 코드와 다르다.** 메뉴는 100·300·500·700·900번이라고 쓰지만 코드(:1006-1029)는 100·200·300·400·500을 넣는다(값은 메뉴와 같다). 이 토픽은 문구와 수치를 각각 원본 그대로 둔다(D9).
- 합계는 제련 100,000~2,300,000냥, 무기만들기 2,000,000~8,000,000냥이다. 재료 물건은 없다 — "재료"는 메뉴 이름이고 금화만 쓴다.
- 금화 검사는 확인 단계에만 있다(D11). 앞 단계에서 금화가 모자라도 끝까지 묻는다.
- 무작위(성공·실패 확률)·대기 시간·경험치가 없다. 금강석 직업 검사가 유일한 직업 조건이고 무기만들기에는 직업 조건이 없다.
- 그 밖의 필드(이름 말고 `description`·`value 100000`·`adjustment 10`·`weight 5`·ONSHAT·`wearflag`)는 템플릿 그대로다(`load_obj`는 단순 복사 — `files2.c:470-525`, 인챈트 굴림 없음).
- 대화 상태는 fd 슬롯 전역(`forge1[fd]`·`forge2[fd]`, 두 함수가 같은 저장소를 쓴다)과 해제 전 `malloc` 물건이다. PREADI 동안 다른 명령을 받지 않는다.

#### 1.1.3 포트 현황 (develop 2812e34a, `PROTOCOL_VERSION` 58)

| 재사용 대상 | 위치 | 쓰임 |
|---|---|---|
| 소유 문서 v2(자기기술) — 이름·주사위·사용회수·flags가 인스턴스 필드 | `packages/shared/src/schema/object.ts` `objectSchemaV2`·`objectPropertiesSchema` | 생성 물건 그대로 저장(**스키마 변경 없음**, D8) |
| 템플릿 인덱스·인스턴스화(`load_obj`) | `packages/server/src/items/objectTemplate.ts` `ObjectTemplateIndex`·`instantiateObjectTemplate`, 조립 `wiring.objectTemplates`(몬스터 상점이 쓴다) | D2 템플릿 900~904 |
| 생성·차감 영속 | `packages/server/src/ws/handlers/shopTrade.ts` `applyBuy`(register → `markObjectDirty(새 문서)` → `markCharacterDirtyRelocating`, 옵션 `transition`·`source`), `packages/server/src/items/flagTransitions.ts` `purchaseTransition`(항등) | D12 성공, D7 |
| 몬스터 상점 구입 선례(템플릿 → 새 물건 → 금화 → `applyBuy` → 관찰 → 본인 결과) | `packages/server/src/ws/handlers/merchantCommand.ts` `runBuy`, `packages/server/src/ws/merchantDeps.ts` | 핸들러 모양 |
| 방 플래그 판정 | `packages/server/src/world/door.ts` `hasFlag(room.flags, bit)`, 상수 `packages/server/src/world/roomFlags.ts`(**RFORGE 없음**) | E1 |
| 직업·플래그 상수 | `packages/server/src/combat/constants.ts`(ASSASSIN 1·BARBARIAN 2·CLERIC 3·FIGHTER 4·MAGE 5·PALADIN 6·RANGER 7·THIEF 8), `packages/server/src/items/flags.ts`(OCLSEL 31·OENCHA 14, 직업 비트는 `OCLSEL + class`), `packages/server/src/world/hexFlags.ts` `F_SET` | D4 금강석·무기만들기 플래그 |
| 관찰 통지 | `packages/server/src/ws/observerBroadcast.ts` `actorObservedFor`(본인 제외·투명 행위자를 못 보는 관찰자 건너뜀) | D12 방 문구 |
| 줄 입력 대화 | `packages/client/src/commandLine/composer.ts`(`COMPOSER_START_TABLE`·`COMPOSER_BRANCHES`, 갈래 `composerMail.ts`·`composerBoard.ts`), `useComposer.ts`(effect `send`·`notice`, `hint`·`prompt`) | D1~D10 |
| 원본 바이트 폭·금지 문자 | `packages/shared/src/naming/legacyByteWidth.ts` `legacyByteWidth`, `packages/shared/src/protocol/chatText.ts` `stripForbiddenChatChars`·`containsForbiddenChatChars` | D8 이름 |
| 허락 → 확정 무상태 선례 | `mail:compose`→`mail:composing`→`mail:send`, `board:compose`→`board:composing`→`board:post`(확정이 시작 게이트를 다시 탄다) | D2·D4 |

### 1.2 Purpose

입력란 `제련`·`무기만들기`가 원본의 진입 게이트와 다섯 단계 대화(종류·재료·담금질·이름·확인)를 원본 문구로 진행하고, 확인하면 원본과 같은 능력치의 무기가 소지품에 들어오고 금화가 빠지게 한다. 생성 물건과 차감 금화가 라이브와 저장소 모두에서 맞고, 취소·금화 부족·게이트 거부는 상태를 바꾸지 않는다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

이 스펙은 이슈 #345 전체를 한 토픽으로 둔다. 목표는 넷(G1 제련, G2 무기만들기, G3 와이어, G4 입력란·대화·표시)이지만 G1·G2는 독립 배포 단위가 아니다 — 두 명령은 같은 대화 단계·같은 composer 갈래·같은 확정 명령·같은 생성 경로를 쓰고 다른 것은 방 611 게이트와 재료·담금질 표 한 장뿐이다. 나누면 와이어(`forge:*` 명령·이벤트)·composer 갈래·프로토콜 번호 상향·실소켓 하네스를 두 번 만들거나, 첫 토픽이 두 번째 토픽용 `variant`를 미리 넣어야 한다. G3·G4는 G1·G2 없이 동작하지 않는 의존 사슬이다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 이 토픽만 병합해도 동작한다(새 명령 2·이벤트 3, composer 갈래 하나, 동사 행 둘. 기존 경로 동작 불변) |
| 독립 되돌림 | 되돌리면 `제련`·`무기만들기`가 다시 passthrough가 되고 다른 기능은 영향 없다. 이미 만든 무기는 일반 소유 문서(v2)라 되돌림과 무관하게 남고 정상 동작한다 |
| 다른 PR과 독립 | search-track-skills(#344 일부)·#347 안내·공동체와 코드 삽입 자리가 겹치지 않는다(§3.6). 겹치는 것은 프로토콜 번호(D12)와 `command-line-verbs.md` 남는 표, 그리고 #347이 투표(`vote_cmnd`, PREADI)를 composer로 옮길 경우의 `composer.ts` 한 줄 유니온 두 줄뿐이고 나중에 병합하는 쪽이 양쪽 항목을 보존해 해소한다 |

## 2. Goals

- **G1 제련**: `forge:open{variant:'forge'}`가 §1.1.1 E1을, `forge:make{variant:'forge', …}`가 E1·D4 금강석 직업·D11·D12를 원본 순서·문구로 판정하고, 성공이면 §1.1.2 표의 제련 행대로 만든 무기를 넣고 금화를 뺀다.
- **G2 무기만들기**: 같은 두 명령의 `variant:'newforge'`가 E1→E2와 무기만들기 표(OENCHA, 담금질 수치는 코드 값)를 따른다.
- **G3 와이어**: 명령 `forge:open`·`forge:make`, 이벤트 `forge:composing`·`forge:made`·`forge:observed`를 새 파일에 두고 `PROTOCOL_VERSION`을 merge-base + 1로 올린다.
- **G4 입력란·대화·표시**: `HANDLERS`에 `forge`·`newforge`를 더하고, composer `forge` 갈래가 D1~D10을 원본 문구로 묻고 확인 줄에서 `forge:make` 하나를 보낸다. 세 이벤트 문구를 그린다.
- **검증 가능 완료 기준**: 원본 줄 번호를 단 판정·문구·재료/담금질 표 테스트가 §1.1.1 E1~E2와 §1.1.2 D1~D12를 두 명령 모두 덮고, composer 표 테스트가 모든 단계 전이(재질문 포함)를 덮고, property 셋(입력란 임의 인자 → `forge:open` 성공 파싱, composer 임의 줄 수열 → 보낸 명령이 있으면 정확히 하나이고 `clientCommandSchema.safeParse` 성공 — `bad_payload` 없음, 핸들러 임의 금화·직업·선택 → 성공이면 금화 차이가 표의 합계와 같고 소지품이 정확히 하나 늘며 거부면 엔트리가 참조까지 그대로)이 통과하고, 실데이터 테스트가 RFORGE 방이 {611, 1042}이고 두 명령의 150개 조합(종류 5 × 재료 3 × 담금질 5 × 2)이 모두 `objectSchema`를 통과함을 고정하고, 마킹 순서 테스트가 D7을, 실소켓 통합 테스트가 본인·관찰자 이벤트와 저장 뒤 문서·금화를 확인하며, 동결 파일 diff가 0이다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 변경 |
|---|---|---|
| `forgeOpenCommandSchema`·`forgeMakeCommandSchema`, `FORGE_TEXT`(원문 문구 표), `FORGE_NAME_MIN_BYTES`(3)·`FORGE_NAME_MAX_BYTES`(20), `forgeNameProblem(name)`(`'paren'`·`'long'`·`'short'`·`null`) | 새 `packages/shared/src/protocol/forgeCommands.ts`(< 150) | 새 스키마·문구·이름 규칙. 머리말에 대화·확정 규칙 |
| `forgeComposingEventSchema`·`forgeMadeEventSchema`·`forgeObservedEventSchema` | 새 `packages/shared/src/protocol/forgeEvents.ts`(< 70) | 새 스키마. 머리말에 응답 순서 |
| union 등록·export·버전 | `packages/shared/src/protocol/commands.ts`·`events.ts`·`index.ts`·`version.ts` | import·variant 추가, export 블록 2개, merge-base + 1과 이력 주석(§3.6) |
| 방 플래그 상수 | `packages/server/src/world/roomFlags.ts` | `RFORGE = 35` 추가 |
| 순수 판정·제작 | 새 `packages/server/src/items/forge.ts`(< 180) | `FORGE_RECIPES`(재료·담금질 표, 줄 번호 주석), `FORGE_TEMPLATE_BASE = 900`, `NEWFORGE_ROOM_ID = 611`, `judgeForgeRoom(room, variant)`(E1·E2), `isForgeClassBarred(cls, variant)`(D4), `forgeCost(variant, material, temper)`, `craftForgedItem(item, variant, choice, name)`(주사위·사용회수·플래그·이름 덮어쓰기, 새 객체) |
| deps 조립 | 새 `packages/server/src/ws/forgeDeps.ts`(< 70) | `assembleForgeDeps(castDeps, itemDeps, objectTemplates)` — 참조 그대로(`assembleMerchantDeps` 선례) |
| 핸들러 | 새 `packages/server/src/ws/handlers/forge.ts`(< 220) | `createForgeHandler(deps)` — `forge:open`·`forge:make` 두 타입을 한 팩토리가 가른다 |
| 생성 경로 | `packages/server/src/ws/handlers/shopTrade.ts` | `BuySource`에 `'forge'`, `BUY_CONVERT_FAILURE_MESSAGES`에 1행(D7) |
| 등록 | `packages/server/src/ws/router.ts`·`packages/server/src/ws/commandRegistryDeps.ts` | `forge?` 필드·등록 블록(두 타입), 조립 1줄 |
| 입력란 | 새 `packages/client/src/commandLine/interpretForgeCommand.ts`(< 40), `packages/client/src/commandLine/interpretCommandLine.ts` | 인자를 버리고 `forge:open{variant}`. `HANDLERS` 2행 |
| composer 갈래 | 새 `packages/client/src/commandLine/composerForge.ts`(< 200), `packages/client/src/commandLine/composer.ts` | `ForgeComposerState`·`startForgeComposer`·`forgeComposerBranch`. `ComposerState`·`ComposerStartType` 유니온, 두 표에 1행씩, 머리 주석 1줄 |
| 표시 | 새 `packages/client/src/components/describeForgeEvent.ts`(< 60), `packages/client/src/components/describeEvent.ts` | 세 이벤트 문구, 위임 분기 |
| 이벤트 분류 표 | `packages/client/src/transport/errorLifetime.ts`·`packages/client/src/components/combatLogFilter.ts` | `Record<ServerEvent['type'], boolean>` 3행씩. `CLEARS_TRANSIENT_ERROR`: `forge:composing` true·`forge:made` true·`forge:observed` false. `COMBAT_LOG_TYPES`: 셋 다 false |

`App.tsx`·`useComposer.ts`·`EventLog.tsx`는 바꾸지 않는다 — composer 훅은 갈래 표를 일반적으로 읽고, 이 토픽의 문구는 모두 한 행이다(D10).

### 3.2 와이어 계약 (프로토콜 merge-base + 1)

```ts
// packages/shared/src/protocol/forgeCommands.ts
forgeVariantSchema = z.enum(['forge', 'newforge'])          // 제련(forge) · 무기만들기(newforge)

forgeOpenCommandSchema = z.strictObject({                     // 대화 시작 — 진입 게이트만
  type: z.literal('forge:open'),
  variant: forgeVariantSchema,
  id: z.string().optional(),
})

forgeMakeCommandSchema = z.strictObject({                     // 확정 — 대화의 네 답을 한 번에
  type: z.literal('forge:make'),
  variant: forgeVariantSchema,
  kind: z.int().min(1).max(5),                                // D2 — 템플릿 900 + kind - 1
  material: z.int().min(1).max(3),                            // D4
  temper: z.int().min(1).max(5),                              // D6
  name: z.string().refine((n) => forgeNameProblem(n) === null && !containsForbiddenChatChars(n)),  // D8
  id: z.string().optional(),
})

// packages/shared/src/protocol/forgeEvents.ts
forgeComposingEventSchema = z.strictObject({                  // 본인 — composer forge 갈래를 연다
  type: z.literal('forge:composing'),
  variant: forgeVariantSchema,
  classBarred: z.boolean(),                                   // 제련이고 직업이 CLERIC(불제자)·PALADIN(무사)·MAGE(도술사)면 true(D4 금강석), 무기만들기는 늘 false
})
forgeMadeEventSchema = z.strictObject({ type: z.literal('forge:made') })   // 본인 — "주인이 당신에게 …"
forgeObservedEventSchema = z.strictObject({                   // 같은 방 관찰자(본인 제외)
  type: z.literal('forge:observed'),
  actor: z.strictObject(occupantRefShape),                    // item:incinerateObserved 선례
})
```

- 세 이벤트는 상태 이벤트라 correlationId를 싣지 않는다. 거부는 `error{rule_rejected, 원문, correlationId: id}`다.
- 선택지는 원본 메뉴 번호(1부터)를 그대로 싣는다 — 서버 표(`FORGE_RECIPES`)와 클라이언트 입력이 같은 번호를 쓰고, 재료 이름은 명령마다 달라 enum으로 묶을 공통 어휘가 없다.
- 이름 규칙(`forgeNameProblem`)은 shared에 하나만 두고 composer(재질문)와 스키마(거부)가 같이 쓴다. 금지 문자는 composer가 지운 뒤 판정하므로 스키마 거부(`bad_payload`)는 조작된 프레임에서만 난다.
- 하위 비호환: 판별 union variant 추가로 구버전이 거부한다 — 버전을 올려 핸드셰이크에서 막는다.

### 3.3 서버 흐름

**deps**(`assembleForgeDeps`): 시전 deps의 `liveRegistry`·`resolveRoom`·`now`·`sendToRoom`·`resolveCharacterName`·`resolveActorFlags`·`logger`, 아이템 명령 deps의 `markObjectDirty`·`markObjectDeleted`·`markCharacterDirty`·`markCharacterDirtyRelocating`·`newObjectId`, 그리고 `objectTemplates`를 **참조 그대로** 싣는다. 새로 만드는 저장소가 없다(대기·무작위가 없다). `rng`·`releaseStealth`는 싣지 않는다.

**`forge:open`** — 상태를 바꾸지 않는다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | narrow → `resolveLiveScope`(라이브·방 없으면 `error{internal}`) | — |
| 1 | `judgeForgeRoom(room, variant)` — `!hasFlag(room.flags, RFORGE)` → "여기는 대장간이 아닙니다." | :683-686·:887-890 |
| 2 | 무기만들기이고 `room.roomId !== 611` → "여기서는 무기를 만들 수가 없습니다." | :892-895 |
| 3 | 본인 반환 `forge:composing{variant, classBarred: isForgeClassBarred(class, variant)}` | :714·:929 |

**`forge:make`** — 거부는 원문 `error{rule_rejected}` 1건이고 상태를 바꾸지 않는다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | narrow → `now = deps.now()` → `resolveLiveScope` | — |
| 1~2 | `forge:open` 1~2단계와 같은 판정·문구(확정이 시작 게이트를 다시 탄다, D4) | :683·:887·:892 |
| 3 | 제련·재료 3·`isForgeClassBarred` → "당신은 이런 무기를 사용할 능력이 없습니다." | :751-752 |
| 4 | `objectTemplates.get(900 + kind - 1)` 없음 → 로그 + `error{internal}`(데이터 오류) | :722-725·:939-942 |
| 5 | `cost = forgeCost(variant, material, temper)`; `gold < cost` → "당신은 그 조건의 무기를  만들 만한 돈이 없습니다. 주인이 당신에게 \"외상은 안되요~\"라고 말합니다." | :842-846·:1083-1087 |
| 6 | `item = craftForgedItem(instantiateObjectTemplate(template, 'forge:<objnum>'), variant, {material, temper}, name)` | :743-832·:964-1068 |
| 7 | `applyBuy(deps, live, {stockItem: item, goldAfter: gold - cost}, now, id, {transition: purchaseTransition, source: 'forge'})` — register → `markObjectDirty(새 문서)` → `markCharacterDirtyRelocating`. 변환 실패면 그 `error{internal}`을 그대로 돌려준다 | :847·:850 |
| 8 | 관찰자 `forge:observed{actor}` — `actorObservedFor`로 본인 제외·투명 행위자를 못 보는 관찰자 건너뜀. 전송은 격리(`isolateCall`)하고 행위자 이름이 해석되지 않으면 생략(`sendItemObservers` 관례) | :849·:1091 |
| 9 | 본인 반환 `[inventory:added{item, index}, character:stats, forge:made]` | :848·:1090 |

- `craftForgedItem`은 새 객체를 만든다. 제련: `sdice` ← 3·4·5, 재료 3이면 `flags`에 OCLSEL·`OCLSEL + ASSASSIN/BARBARIAN/FIGHTER/RANGER/THIEF`를 `F_SET`. 무기만들기: `ndice` ← 4·5·6, `sdice` ← 5, `pdice` ← 5, `flags`에 OENCHA. 둘 다 `shotsmax = shotscur = 100 × temper`, `name` ← 입력 이름. 나머지는 템플릿 값이다.
- 금화 차감은 검사를 통과한 뒤라 음수가 되지 않는다. 무게·개수 검사는 하지 않는다(원본 `add_obj_crt` 직행, D6).
- 은신을 풀지 않고 `world:room`을 보내지 않는다(바닥·점유자 불변).

### 3.4 입력란·composer

**입력란**(`interpretForgeCommand.ts`): `제련 [아무거나]` → `forge:open{variant:'forge'}`, `무기만들기 [아무거나]` → `forge:open{variant:'newforge'}`. 인자는 모두 버리고 로컬 거부가 없다(원본 두 함수가 `cmnd`를 읽지 않는다).

**composer `forge` 갈래**(`composerForge.ts`) — 상태 `{kind:'forge', variant, classBarred, stage, weaponKind?, material?, temper?, name?}`(갈래 판별자 `kind`와 겹치지 않게 무기 종류는 `weaponKind`). 시작은 `forge:composing`(`COMPOSER_START_TABLE` 1행). 단계 질문은 `hint`(입력란 옆 상태 문구, 단계가 바뀔 때까지 남는다)로, 재질문·거부·취소 문구는 `notice`로 낸다. 자리표시는 모든 단계에서 `": "`다(원본 `:` 프롬프트).

| 단계 | 입력 줄 | effect | 다음 | 원본 |
|---|---|---|---|---|
| (시작) | `forge:composing` 수신 | hint = `''`(종류 질문은 `forge:composing` 이벤트 로그에만, D10) | `kind` | :714·:929 |
| `kind` | 첫 글자 `1`~`5` | hint = 재료 질문(명령별) | `material` | :721·:937 |
| `kind` | 그 밖(빈 줄 포함) | notice "하나를 선택하시오:" | `kind` | :728·:945 |
| `material` | `3`이고 `variant === 'forge' && classBarred` | notice "당신은 이런 무기를 사용할 능력이 없습니다. 다른재료를 선택하십시요" | `material` | :751-756 |
| `material` | 첫 글자 `1`~`3` | hint = 담금질 질문(명령별) | `temper` | :742-764·:964-983 |
| `material` | 그 밖 | notice "하나를 선택하시오:" | `material` | :766·:985 |
| `temper` | 첫 글자 `1`~`5` | hint = 이름 질문 | `name` | :781-804·:1005-1031 |
| `temper` | 그 밖 | notice "하나를 선택하시오:" | `temper` | :806·:1034 |
| `name` | `stripForbiddenChatChars` 뒤 `(`·`)` 포함 | notice "이름에는 괄호가 들어갈수 없습니다. 이름을 다시 넣으십시요:" | `name` | :819-821 |
| `name` | 폭 > 20 | notice "입력된 이름이 너무  깁니다. 이름을 다시 넣으십시요(3자이상 20자이하):" | `name` | :823-825 |
| `name` | 폭 < 3 | notice "입력된 이름이 너무  짧습니다. 이름을 다시 넣으십시요(3자이상 20자이하):" | `name` | :827-830 |
| `name` | 통과 | hint = 확인 질문 | `confirm` | :832-834 |
| `confirm` | `예`로 시작 | send `forge:make{variant, kind, material, temper, name}` | idle | :841·:1082 |
| `confirm` | 그 밖(빈 줄 포함) | notice "무기 제련을 취소하였습니다." | idle | :853·:1096 |

- 숫자 판정은 원본처럼 첫 글자만 본다(`2번`은 2, ` 2`는 재질문). 이름은 금지 문자를 지운 값을 앞뒤 공백까지 그대로 쓴다(원본은 줄 원문, 금지 문자 제거는 우편·게시판 composer 선례). 폭은 `legacyByteWidth`(ASCII 1, 그 밖 2)로 잰다 — 한글 2~10자, ASCII 3~20자.
- 금화가 모자라도 composer는 확인까지 진행하고 서버가 D11 문구로 거부한다(원본 순서). 거부 때 초안은 되살리지 않는다(우편 OQ4 규칙).
- 공통 규칙(새 시작 이벤트가 진행 중 갈래를 덮는다, 연결·단계·캐릭터 변화 때 초기화, 활성 중 줄은 별칭·대기열·해석을 거치지 않는다)은 `useComposer`가 그대로 적용한다.

### 3.5 표시 문구

원문의 앞뒤 줄바꿈과 끝 공백은 버리고, 문구 안의 줄바꿈은 공백 하나로 잇는다(D10). 원문 안의 겹친 공백(`너무  깁니다`, `%M이   무기를  제련하였습니다`)은 상수에 그대로 둔다.

| 이벤트·자리 | 문구 |
|---|---|
| `forge:composing`(이벤트 로그) | `어떤 종류의 무기를 원하십니까? 1. 도 2. 검 3. 봉 4. 창 5. 궁 ?` |
| hint — 종류 | `stage === 'kind'`에서 `composerForge.hint(state)`는 빈 문자열을 돌려준다 — 종류 질문은 `forge:composing` 수신 때 이벤트 로그에만 한 번 나온다(D10) |
| hint — 재료(제련) | `타격치에 영향을 주는 재료를 선택하십시요. 1.강 철 오만냥 2.귀금속 이십만냥 3.금강석 삼십만냥` |
| hint — 재료(무기만들기) | `타격치에 영향을 주는 재료를 선택하십시요. 1.에메랄드 100만냥 2.티타늄 200만냥  3.일루션 300만냥` |
| hint — 담금질(제련) | `훌륭한  무기는  담금질로 내구력이  향상됩니다. 몇번의  담금질을 원합니까? 1. 100번 오만냥 2. 200번 이십만냥  3. 300번 오십만냥 4. 400번 백만냥 5. 500번 이백만냥` |
| hint — 담금질(무기만들기) | `… 1. 100번  백만냥 2. 300번  2백만냥 3. 500번  3백만냥 4. 700번 4백만냥 5. 900번 5백만냥`(메뉴 원문, D9) |
| hint — 이름 | `당신의 무기의 이름을 지으십시요. 나중에 이름을 고칠수 없으니 조심해서 지으셔야 합니다` |
| hint — 확인 | `모든것에 만족하십니까? (예/아니오)` |
| `forge:made` | `주인이 당신에게 새로 제작된 무기를 건네줍니다.` |
| `forge:observed` | `<이름>님이   무기를  제련하였습니다.`(원본 `%M이` — 고정 조사 `이`, 사람 이름에 `님`) |

`inventory:added`·`character:stats`는 기존 표시를 쓴다.

### 3.6 파일 상한·병행 토픽

**병행 토픽**:
- **search-track-skills**(#344 일부, 브랜치 `feature/search-track-skills` 166fd5b6 — develop 2812e34a 병합 완료, `PROTOCOL_VERSION` 59로 재번호, 구현 중). 공유 파일에서 쓰는 자리: `commands.ts` import `itemIncinerateCommandSchema` 줄 바로 뒤·union `world:hide` 항목 바로 뒤, `events.ts` import `incinerateEvents` 줄 바로 뒤·union `world:hideObserved` 블록 뒤, `index.ts` 36행 부근 새 블록, `router.ts` `GiveHandlerDeps` import 뒤·`hide?` 필드 뒤·`world:hide` 등록 뒤, `commandRegistryDeps.ts` `createMoveDeps` import 뒤·`hide:` 줄 부근, `roomFlags.ts` `RHEALR` 뒤(`RPTRAK`), `errorLifetime.ts` 96·156행 부근, `combatLogFilter.ts` 77행 부근.
- **#347 안내·공동체**(대화·투표·환영·도움말·사용자정보, 스펙 작성 중). 정보·채팅 쪽 자리를 쓴다. 원본 `vote`(`command11.c:184-392`)가 PREADI 대화라 composer 갈래를 더할 수 있다 — 그러면 `composer.ts`의 한 줄 유니온 두 줄(`ComposerState`·`ComposerStartType`)이 양쪽에서 바뀐다. 나중에 병합하는 쪽이 develop을 병합하며 두 항목을 모두 보존한다(version.ts 재번호와 같은 처리). 표 행(`COMPOSER_START_TABLE`·`COMPOSER_BRANCHES`)은 이 토픽이 `board` 행 바로 뒤를 쓰므로 #347은 다른 자리(예: `mail` 행 앞)를 쓴다.

이 토픽은 아래 자리에 항목 추가만 한다 — 기존 줄을 바꾸거나 지우지 않는다(D13, 표에 "수정"으로 적은 줄 제외). 모든 자리는 #344 삽입 지점과 변경되지 않은 줄 둘 이상으로 떨어져 있다.

| 파일 | 이 토픽 자리 |
|---|---|
| `packages/shared/src/protocol/commands.ts` | import: `import { goCommandSchema } from './movementCommands.js'` 바로 뒤 1줄. union: `itemIncinerateCommandSchema,` 바로 뒤 주석 1줄 + 2줄 |
| `packages/shared/src/protocol/events.ts` | import: `import * as boardEvents from './boardEvents.js'` 바로 뒤 1줄. union: `incinerateEvents.itemIncinerateObservedEventSchema,` 바로 뒤 주석 1줄 + 3줄 |
| `packages/shared/src/protocol/index.ts` | `} from './incinerateEvents.js'` 블록 바로 뒤 새 블록 2개 |
| `packages/shared/src/protocol/version.ts` | 상수(수정 1줄)·이력 주석(번호는 D12) |
| `packages/server/src/world/roomFlags.ts` | `export const RPMEXT = 32` 바로 뒤 빈 줄 + 주석 1줄 + 1줄 |
| `packages/server/src/ws/handlers/shopTrade.ts` | `BuySource` 한 줄 유니온에 `'forge'`(수정 1줄), `BUY_CONVERT_FAILURE_MESSAGES` `merchant:` 행 바로 뒤 1행 |
| `packages/server/src/ws/router.ts` | import: `import type { IncinerateHandlerDeps } from './incinerateDeps.js'` 바로 뒤 2줄. 필드: `incinerate?` 필드 바로 뒤 주석 + 필드. 등록: `item:incinerate` 등록 블록 바로 뒤 새 `if (deps?.forge …)` 블록(두 타입) |
| `packages/server/src/ws/commandRegistryDeps.ts` | import: `import { assembleIncinerateDeps } from './incinerateDeps.js'` 바로 뒤. 조립: `incinerate: assembleIncinerateDeps(…)` 줄 바로 뒤 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import: `import { interpretIncinerateCommand } from './interpretIncinerateCommand.js'` 바로 뒤. `HANDLERS`: `['burn', interpretIncinerateCommand],` 바로 뒤 2행 |
| `packages/client/src/commandLine/composer.ts` | 머리 주석 끝 1줄, import `composerBoard.js` 블록 뒤 import 1블록·type 재노출 1줄, `ComposerState`·`ComposerStartType` 유니온(수정 2줄), `COMPOSER_START_TABLE`·`COMPOSER_BRANCHES`의 `board` 행 바로 뒤 1행씩 |
| `packages/client/src/components/describeEvent.ts` | import: `import { describeIncinerateEvent } from './describeIncinerateEvent'` 바로 뒤. 분기: `if (incinerateText !== undefined) return incinerateText` 바로 뒤 2줄 |
| `packages/client/src/transport/errorLifetime.ts`·`packages/client/src/components/combatLogFilter.ts` | `'item:incinerateObserved'` 행 바로 뒤 주석 1줄 + 3행 |

**동결 파일(diff 0)**: `packages/server/src/ws/plugin.ts`(748), `packages/server/src/ws/liveWorldWiring.ts`, `packages/server/src/ws/liveWorldWiringBundle.ts`, `packages/server/src/ws/itemCommandDeps.ts`, `packages/server/src/ws/observerBroadcast.ts`, `packages/server/src/ws/merchantDeps.ts`, `packages/server/src/ws/handlers/merchantCommand.ts`, `packages/server/src/items/objectTemplate.ts`, `packages/server/src/items/toOwnedObject.ts`, `packages/server/src/items/flagTransitions.ts`, `packages/server/src/items/flags.ts`, `packages/server/src/combat/constants.ts`, `packages/server/src/world/hexFlags.ts`, `packages/server/src/world/door.ts`, `packages/shared/src/schema/object.ts`, `packages/shared/src/naming/legacyByteWidth.ts`, `packages/shared/src/protocol/chatText.ts`, `packages/client/src/App.tsx`, `packages/client/src/commandLine/useComposer.ts`·`composerMail.ts`·`composerBoard.ts`, `packages/client/src/components/EventLog.tsx`·`CommandInput.tsx`, `packages/client/src/transport/wsClient.ts`, `packages/client/src/commandLine/oracleVerbTable.ts`.

기존 테스트 파일 수정은 버전 숫자 단언(`version.test.ts`·`index.test.ts`), 이벤트 타입을 망라하는 기존 표 테스트(`errorLifetime.test.ts`·`combatLogFilter.test.ts`)에 새 행을 더하는 것, `composer.test.ts:286-287`의 두 표 키 목록 단언에 `forge:composing`·`forge`를 더하는 것만 허용하고, 수정한 파일과 사유를 PR 본문에 적는다(#349 선례).

버전 숫자는 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`에만 둔다. 다른 문서·코드 주석·새 기준 문서에 `(vNN)` 같은 번호 표기를 쓰지 않는다(#369).

**기존 파일 상한**(B = 브랜치 merge-base 값, develop 2812e34a 참고값. search-track-skills가 먼저 병합되면 B가 그만큼 늘어난다):

| 파일 | 참고 B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 721 | B + 4 |
| `packages/shared/src/protocol/events.ts` | 736 | B + 5 |
| `packages/shared/src/protocol/index.ts` | 293 | B + 20 |
| `packages/shared/src/protocol/version.ts` | 59 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | 13·129 | 버전 숫자 단언만 |
| `packages/server/src/world/roomFlags.ts` | 84 | B + 3 |
| `packages/server/src/ws/handlers/shopTrade.ts` | 240 | B + 1 |
| `packages/server/src/ws/router.ts` | 496 | B + 9 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 129 | B + 2 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 151 | B + 3 |
| `packages/client/src/commandLine/composer.ts` | 104 | B + 11 |
| `packages/client/src/commandLine/composer.test.ts` | 329 | B + 0(두 줄 수정) |
| `packages/client/src/components/describeEvent.ts` | 715 | B + 3 |
| `packages/client/src/transport/errorLifetime.ts` | 250 | B + 4 |
| `packages/client/src/components/combatLogFilter.ts` | 169 | B + 4 |
| `packages/client/src/transport/errorLifetime.test.ts`·`combatLogFilter.test.ts` | 224·568 | 새 행만 |
| `docs/specs/command-line-verbs.md` | 182 | B + 2 |
| `docs/specs/transport-protocol.md` | 921 | B + 4 |
| `docs/specs/save-policy.md` | 325 | B + 1 |
| `docs/specs/mail.md` | 256 | B + 1 |

**새 파일은 모두 400줄 미만**(테스트 포함): §3.1의 개별 상한, 각 테스트 파일 < 400, 실소켓 통합 < 350, 새 기준 문서 `docs/specs/smithy-forge.md` < 300.

### 3.7 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 대화 상태 위치 | 서버 fd 슬롯(`forge1[fd]`·`forge2[fd]`)과 `malloc` 물건. PREADI 동안 다른 명령을 받지 않는다 | 클라이언트 composer. 서버는 무상태이고 확정 때 시작 게이트를 다시 본다(D2·D4). 행동 막대·방 패널 버튼은 composer를 거치지 않아 대화 중 이동할 수 있고, 그러면 확정이 "여기는 대장간이 아닙니다."로 거부된다 |
| 게이트 재검사 | 방 게이트는 진입 때 한 번, 직업은 재료 단계에서 한 번 | 확정(`forge:make`)이 방·611·직업을 다시 본다. 직업 거부 문구는 첫 문장만("다른재료를 선택하십시요"는 대화가 끝난 뒤라 뺀다) |
| 줄바꿈 | 문구마다 `\n` | 한 행에 공백 하나로 잇는다(D10) |
| 단계 질문 출력 | 매 단계 화면 출력 | 첫 질문은 이벤트 로그(`forge:composing`), 나머지는 입력란 hint. 재질문·취소는 notice |
| 이름 폭 | `strlen`(EUC-KR 바이트) | `legacyByteWidth`(ASCII 1, 그 밖 2). 금지 문자(`chatText.ts`)는 지운 뒤 판정(D8) |
| 템플릿 없음 | "Error (%d)"를 찍고 대화 상태가 남는다 | 확정 때 로그 + `error{internal}`(데이터 오류) |
| 즉시 반영 | 라이브 구조체 직접 변경, 주기 저장 | write-behind, 새 문서 먼저·금화 차감 꼬리(D7) |
| 투명 행위자 관찰 | 못 보는 사람에게 `누군가` | 투명 행위자를 못 보는 관찰자는 건너뛴다 |
| 이름 표시 | `%M`(볼 수 있는 투명 사람 `(*)`) | `님`만, `(*)` 표지 없음 |
| PNOBRD | 첫 질문 동안 켰다 끈다 | 옮기지 않는다(실질 효과 없음) |

### 3.8 테스트 전략

- **원본 대조 표 테스트**
  - `packages/shared/src/protocol/forgeCommands.test.ts`: `FORGE_TEXT` 행마다 `// command7.c:<줄>` 주석과 리터럴 기대값, `Object.keys` 개수 단언. `forgeNameProblem` — 괄호가 길이보다 먼저(`((((((((((((((((((((((` → `paren`), 경계 폭 2·3·20·21(ASCII와 한글 `가나`(4)·`가`(2)·한글 10자(20)·11자(22)), 공백만 3칸 통과.
  - `packages/server/src/items/forge.test.ts`: `FORGE_RECIPES` 행마다 `// command7.c:<줄>`. 15칸(두 명령 × 재료 3 + 담금질 5 × 2 — 표 §1.1.2 두 장) 리터럴. `forgeCost` 경계(제련 100,000·2,300,000, 무기만들기 2,000,000·8,000,000). 무기만들기 담금질 2 → `shotsmax 200`(메뉴 300번과 다름, D9). `craftForgedItem` — 제련 재료 3의 flags 비트가 정확히 {31,32,33,35,38,39} ∪ 템플릿(41), 무기만들기는 템플릿 ∪ {14}, 입력 객체 불변. `isForgeClassBarred` — class 3·5·6만 true(제련), 무기만들기는 0~15 전부 false. `judgeForgeRoom` — RFORGE 없음 → 대장간 아님 문구(두 명령), RFORGE + 1042 → 제련 통과·무기만들기 거부, RFORGE + 611 → 둘 다 통과, RFORGE 없는 611 → 대장간 아님(E1이 E2보다 먼저).
- **실데이터** `packages/server/src/items/forge.realData.test.ts`: `data/world/rooms.json`에서 RFORGE 방이 정확히 {611, 1042}, `objects.json` 템플릿 900~904가 type 0~4·`ndice 4`·`pdice 3`·ONSHAT. 두 명령 150조합의 `craftForgedItem` 결과를 `toOwnedObject`로 바꾼 문서가 `objectSchema`를 통과한다.
- **composer** 새 `packages/client/src/commandLine/composerForge.test.ts`: §3.4 표 전 행(두 명령), `classBarred` false면 재료 3 통과, `2번`·` 2`, 이름 금지 문자 제거 뒤 판정, `예`·`예스` 확정·`아니오`·빈 줄 취소, 확정 명령 필드. `composerForge.property.test.ts`(fast-check): `forge:composing` 뒤 임의 줄 수열에서 send effect는 많아야 하나이고 마지막 effect이며 그 명령이 `clientCommandSchema.safeParse`에 성공한다(`bad_payload` 없음). 금지 문자·괄호·긴 줄을 섞은 이름 생성기를 쓴다.
- **입력란** 새 `packages/client/src/commandLine/interpretForgeCommand.test.ts`: `제련`·`무기만들기`·인자 있는 줄 → `forge:open{variant}`, 로컬 거부 없음. property: 임의 인자 + 동사 줄은 늘 `forge:open`이고 safeParse 성공.
- **스키마** 새 `packages/shared/src/protocol/forgeWire.test.ts`: kind 0·6, material 0·4, temper 0·6, 이름 괄호·2바이트·21바이트·금지 문자 거부, 알 수 없는 키 거부, union 소속(`incinerateWire.test.ts` 선례).
- **핸들러** 새 `packages/server/src/ws/handlers/forge.test.ts`(`merchantCommand` 테스트 유틸 모양, 템플릿 인덱스 주입): 단계 순서(방 → 611 → 직업 → 템플릿 → 금화), 금화 = 합계면 통과·합계 − 1이면 거부, 응답 순서 §3.3 9단계, 관찰자 이벤트와 투명 행위자 건너뜀, 거부 시 register·마킹·전송 0회, 은신 유지.
- **마킹 순서** 새 `packages/server/src/ws/handlers/forgeMarkOrder.test.ts`(`shopMarkOrder.test.ts` 모양): `markObjectDirty(새 문서)`가 `markCharacterDirtyRelocating`보다 먼저, 앞 명령이 캐릭터 키를 대기시켜도 캐릭터가 꼬리로 간다.
- **보존 property** 새 `packages/server/src/ws/handlers/forge.property.test.ts`: 임의 금화·직업·방(611·1042·일반)·선택에 대해 성공이면 금화 차이 = `forgeCost`, 소지품이 새 `_id` 하나만 늘고 다른 항목은 참조 그대로, 새 문서의 주사위·사용회수·flags·이름이 표와 같다. 거부면 엔트리 참조 불변·마킹 0회.
- **표시** 새 `packages/client/src/components/describeForgeEvent.test.ts`: §3.5 이벤트 세 칸 리터럴(겹친 공백 보존).
- **App** 새 `packages/client/src/App.forge.test.tsx`(< 300, `App.mail.test.tsx` 모양): `제련` 입력 → `forge:open` 송신, `forge:composing` 수신 뒤 다섯 줄이 명령 대기열을 거치지 않고 `forge:make` 하나로 나가며 hint가 단계마다 바뀐다.
- **등록·조립** 새 `packages/server/src/ws/router.forge.test.ts`·`forgeDeps.test.ts`: `forge` 묶음이 있을 때만 두 타입 등록, 조립이 받은 인스턴스를 참조 그대로 싣는다.
- **실소켓 통합 1개** 새 `packages/server/src/ws/forgeLiveWorld.integration.test.ts`(< 350, `merchantLiveWorld.integration.test.ts` 모양, 템플릿 900~904 주입): 방 611(RFORGE)에 X(검사, 금화 충분)·Z(관찰자). X `forge:open{newforge}` → `forge:composing{newforge, classBarred:false}`. `forge:make{newforge, kind:2, material:3, temper:5, name:'용검'}` → X `inventory:added`·`character:stats`·`forge:made`, Z `forge:observed`. 저장 flush 뒤 objects 문서가 `ndice 6, sdice 5, pdice 5, shotsmax 500`, OENCHA, 이름 `용검`이고 캐릭터 금화 −8,000,000. 방 1042의 `forge:open{newforge}` → "여기서는 무기를 만들 수가 없습니다.", 일반 방 → "여기는 대장간이 아닙니다.", 금화 부족 → 외상 문구, 불제자 X′의 `forge:make{forge, material:3}` → 직업 문구.
- **회귀**: 동결 테스트 파일 diff 0 + 통과, `interpretCommandLine*.test.ts` 통과(`제련` passthrough 단언 없음 확인).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | 이슈 #345 전체(`제련`·`무기만들기`)를 한 토픽으로. 나누지 않는다 | 두 명령은 대화·composer 갈래·확정 명령·생성 경로가 같고 표 한 장과 방 611 게이트만 다르다. 나누면 와이어·하네스를 두 번 만든다(§1.3) |
| D2 대화 이식 방식 | composer 갈래: `forge:open` → `forge:composing`(허락) → 클라이언트가 네 답을 모아 확인 줄에서 `forge:make` 하나. 서버는 대화 상태를 갖지 않는다 | 원본 PREADI 줄 입력의 포트 선례가 우편·게시판 composer다(mail D6). 서버 다단 상태(세션 `prompt/reply`)는 끊김·재접속 정리를 새로 지어야 한다. 무상태 확정이라 반쪽 물건이 생기지 않는다 |
| D3 와이어 | 명령 `forge:open{variant}`·`forge:make{variant, kind, material, temper, name}`, 이벤트 `forge:composing{variant, classBarred}`·`forge:made`·`forge:observed{actor}`를 새 파일 둘에. 새 도메인 `forge:` | 원본에 지목·인자가 없어 이름 지목 페이로드가 필요 없다. 두 명령은 같은 단계라 `variant` 하나로 가른다. 도메인은 `mail:`·`board:`처럼 기능 단위다. 새 파일은 `commands.ts`·`events.ts` 상한 때문이다 |
| D4 확정 재검사 | `forge:make`가 방(E1)·611(E2)·제련 금강석 직업을 다시 본다. 직업 거부 문구는 첫 문장만 | 무상태 확정은 조작 프레임과 대화 중 이동·직업전환을 막아야 한다(게시판 D5 "시작과 같은 게이트를 다시 탄다"). 대화가 끝난 뒤라 "다른재료를 선택하십시요"는 맞지 않는다 |
| D5 classBarred 전달 | `forge:composing`에 `classBarred`를 실어 composer가 재료 단계에서 원본처럼 재질문한다 | 원본은 재료 단계에서 거부하고 같은 단계를 다시 묻는다. 클라이언트에 직업 판정 표를 두지 않고 서버 판정 결과만 받는다 |
| D6 무게·개수 | 검사하지 않는다 | 원본이 `add_obj_crt`로 바로 넣는다(:847·:1088). 한 개에 10만 냥 이상이라 남용 여지가 작고, 원본 이식 원칙을 따른다 |
| D7 영속·원자성 | `applyBuy`를 `{transition: purchaseTransition, source: 'forge'}`로 재사용 — register → `markObjectDirty(새 문서)` → `markCharacterDirtyRelocating`(금화 차감 꼬리). 트랜잭션 없음. `shopTrade.ts`는 `BuySource`에 `'forge'`와 로그 문구 1행만 더한다 | 상점 사·몬스터 상점 구입과 같은 "더하는 쪽 먼저"(save-policy #224 D8). 중단 창은 "물건은 저장, 금화는 남음"(복제 쪽)이다. 같은 등록·마킹 코드를 복제하지 않는다. 원본 플래그를 바꾸지 않는 `purchaseTransition`이 `load_obj` 복사와 맞다 |
| D8 생성 물건 스키마 | 소유 문서 v2에 그대로 담는다 — 이름·`ndice`·`sdice`·`pdice`·`shotsmax`·`shotscur`·`flags`가 인스턴스 필드다. `objnum`은 저장하지 않는다 — `toOwnedObject`(`packages/server/src/items/toOwnedObject.ts`)는 `objnum`을 설정하지 않으며, 상점·몬스터 상점 선례와 같이 생략한다(출처 템플릿 900~904는 이름·주사위로 구별된다). 스키마 변경 없음 | 원본이 바꾸는 필드가 모두 `objectPropertiesSchema`에 있다. 실데이터 150조합 테스트로 고정한다 |
| D9 담금질 메뉴·수치 | 무기만들기 메뉴 문구는 원문(100·300·500·700·900번), 수치는 코드(100·200·300·400·500) 그대로 | 원본 동작은 코드다. 문구를 고치면 원문 대조가 깨지고 수치를 고치면 원본보다 강한 무기가 된다. 기준 문서에 차이를 적는다 |
| D10 문구·표시 | 원문 그대로, 앞뒤 줄바꿈·끝 공백만 버리고 안쪽 줄바꿈은 공백 하나로 잇는다. 겹친 공백은 보존. 첫 질문은 이벤트 로그, 이후 단계 질문은 composer `hint`, 재질문·취소는 `notice`. 관찰자는 `<이름>님이` | `EventLog`의 pre-wrap 집합을 건드리지 않는다(태워 D4 한 행 연결 선례). hint는 단계가 끝날 때까지 남아 메뉴를 다시 볼 수 있다. notice(오류 배너)는 게시판 composer 안내 선례다 |
| D11 무작위·대기 없음 | rng·벽시계·대기 저장소를 싣지 않는다 | 원본에 성공·실패 확률, 대기, 경험치가 없다 |
| D12 와이어 번호 | `PROTOCOL_VERSION` = 브랜치 merge-base의 develop 값 + 1(`BASE_V + 1`). 이 문서 시점 develop 58, search-track-skills가 59를 쓰므로 그쪽이 먼저 병합되면 60. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다. 고칠 곳: `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` | 우편 D11·게시판 D14·줘·태워 D14와 같은 규칙. 숫자는 이 네 곳에만 둔다(#369) |
| D13 병행 토픽 경계 | §3.6 자리만 쓰고 기존 줄을 바꾸거나 지우지 않는다(표의 수정 줄 제외). 동결 파일 diff 0 | #344 삽입 지점과 변경되지 않은 줄 둘 이상으로 떨어진 자리다. `composer.ts` 유니온 두 줄은 #347 투표가 composer를 쓰면 피할 수 없어 나중 병합 쪽이 양쪽 보존으로 해소한다 |
| D14 문서 | 새 기준 문서 `docs/specs/smithy-forge.md`(판정·대화 표, 재료·담금질 표, 흐름, 마킹, 알려진 차이, 결정). `command-line-verbs.md` 매핑 2행·남는 표 #345 행 제거, `transport-protocol.md` 명령 1줄·bump 이력, `save-policy.md` 마킹 순서 표 `상점 사·몬스터 상점 구입` 행 뒤 1행, `mail.md` §composer 계약에 갈래 목록 1줄 | 두 명령의 원본 표가 기존 문서 어디에도 맞지 않는다(`items-equipment.md` 610·`shop-commands.md`는 상점 판정 문서). composer 갈래 목록은 우편 문서가 소유한다 |
| D15 골든 fixture 없음 | 원본 줄 번호 표 테스트·실데이터 150조합·보존 property·마킹 순서·실소켓 통합으로 고정한다 | 수식이 덧셈 하나(합계)뿐이고 입력이 메뉴 번호라 표 테스트로 충분하다 |

## 5. Non-goals

- **이름 바꾸기·명명(`chg_name`, OCNAME)** — #346. 제련 이름은 원본처럼 이후 고칠 수 없다.
- **대장장이 몬스터 대화·존재 검사** — 원본이 몬스터를 보지 않는다.
- **원본 쿼크 보정** — 무기만들기 담금질 메뉴·수치 불일치, 무게·개수 미검사, 금화 검사가 확인 단계에만 있는 순서, 빠져나갈 길이 확인 단계뿐인 대화는 원본 그대로 옮긴다.
- **대화 중 다른 명령 차단** — 버튼 경로는 composer를 거치지 않는다(우편·게시판과 같다). 확정 재검사로 결과만 지킨다(D4).
- **UI 폼·버튼** — 입력란 대화만. 메뉴 선택 UI는 #62와 함께 정한다.
- **DM 투명(`PDMINV`)·`(*)` 표지** — 이름 표시 공통 규칙의 몫.

## 6. Open Questions

없음 — 대화 이식(D2), 확정 재검사(D4), 무게 검사(D6), 영속 순서(D7), 스키마(D8), 메뉴·수치 불일치(D9), 문구 위치(D10)를 결정으로 닫았다.

## 7. Related Documents

- 기준 문서(신설): `docs/specs/smithy-forge.md`
- `docs/specs/mail.md`(§composer 계약·OQ4·OQ6), `docs/specs/bulletin-boards.md`(게시판 갈래·확정 재검사 D5), `docs/specs/save-policy.md`(#224 D8 마킹 순서), `docs/specs/shop-commands.md`(사 `applyBuy`), `docs/specs/item-burn-appraise.md`(관찰 이벤트·문구 연결 선례), `docs/specs/items-equipment.md`(OCLSEL 무장 게이트), `docs/specs/command-line-verbs.md`(남는 passthrough 표), `docs/specs/transport-protocol.md`
- 병행 토픽: 브랜치 `feature/search-track-skills`(#344 일부), 이슈 #347(안내·공동체)
- 원본: `legacy/muhan/src/command7.c:662-1103`(forge·select_arm·newforge·select_newarm), `global.c:373-374`, `files2.c:470-525`(load_obj), `mtype.h:94-101·336·348·374·490·507-517`
