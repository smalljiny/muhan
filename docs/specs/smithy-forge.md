# 제련·무기만들기 — 대장간 무기 제작 (smithy-forge)

입력란 `제련`·`무기만들기`를 원본 `forge`(`legacy/muhan/src/command7.c:669-692`, 대화 `select_arm` `:700-861`)와 `newforge`(`:871-901`, 대화 `select_newarm` `:913-1103`)의 판정 순서·문구대로 처리하는 기준 문서(#345). 두 명령은 대장간 방(RFORGE 35)에서 무기 종류·재료·담금질 횟수·이름을 차례로 묻고, 확인하면 템플릿 900~904(무명도·무명검·무명봉·무명창·무명궁)를 복사해 주사위·사용 횟수·플래그·이름을 바꾼 새 무기를 주고 금화를 뺀다. 무기만들기는 방 611(안개도시 대장간)에서만 되고 재료·값이 다르다. 원본의 줄 입력 대화(PREADI)는 composer 갈래가 맡고, 서버는 대화 상태 없이 확정 명령 하나만 판정한다.

## 개요

| 구성 요소 | 위치 |
|---|---|
| 와이어 명령 `forge:open`·`forge:make`, 원문 문구 표 `FORGE_TEXT`, 이름 규칙 `forgeNameProblem`·`FORGE_NAME_MIN_BYTES`(3)·`FORGE_NAME_MAX_BYTES`(20) | `packages/shared/src/protocol/forgeCommands.ts` |
| 와이어 이벤트 `forge:composing`·`forge:made`·`forge:observed` | `packages/shared/src/protocol/forgeEvents.ts` |
| 방 플래그 `RFORGE`(35, `mtype.h:336` "무기 제련소") | `packages/server/src/world/roomFlags.ts` |
| 순수 판정·제작 `FORGE_RECIPES`·`FORGE_TEMPLATE_BASE`(900)·`NEWFORGE_ROOM_ID`(611)·`judgeForgeRoom`·`isForgeClassBarred`·`forgeCost`·`craftForgedItem` | `packages/server/src/items/forge.ts` |
| deps 조립 `assembleForgeDeps(castDeps, itemDeps, objectTemplates)` | `packages/server/src/ws/forgeDeps.ts` |
| 핸들러 `createForgeHandler` — `forge:open`·`forge:make`를 한 팩토리가 가른다 | `packages/server/src/ws/handlers/forge.ts` |
| 생성 경로 — `applyBuy`의 `BuySource` `'forge'` | `packages/server/src/ws/handlers/shopTrade.ts` |
| 등록 | `router.ts`의 `forge?` 묶음(있을 때만 두 타입 등록), `commandRegistryDeps.ts`의 조립 1줄 |
| 입력란 해석 `interpretForgeCommand(variant)` | `packages/client/src/commandLine/interpretForgeCommand.ts` |
| composer 갈래 `startForgeComposer`·`forgeComposerBranch` | `packages/client/src/commandLine/composerForge.ts`(상태 `ForgeComposerState`는 `composerState.ts`, 표 등록은 `composer.ts`) |
| 표시 문구 `describeForgeEvent` | `packages/client/src/components/describeForgeEvent.ts` |

## 원본 판정 표

### 진입 — `forge`(:669-692)·`newforge`(:871-901)

| # | 단계 | 줄 | 원문 |
|---|---|---|---|
| E1 | 방에 RFORGE 없음 | 제련 :683-686, 무기만들기 :887-890 | "여기는 대장간이 아닙니다." |
| E2 | 무기만들기만, 방 번호가 611이 아님(E1 뒤) | :892-895 | "여기서는 무기를 만들 수가 없습니다." |
| E3 | PNOBRD를 첫 질문 동안 켰다 끈다 | :688-690·:898-900 | 옮기지 않는다(실질 효과 없음) |

직업·레벨·성향·은신·실명·전투 검사가 없고 은신도 풀지 않는다. 원본은 방의 몬스터(대장장이·마무무)를 보지 않는다 — 문구의 "주인"은 고정 문구다. 실데이터의 RFORGE 방은 611 "안개도시 대장간"과 1042 "대장간" 두 곳이다. 두 동사는 `cmnd` 인자를 읽지 않는다.

### 대화 — `select_arm`(:700-861)·`select_newarm`(:913-1103)

| # | 단계 | 줄(제련 / 무기만들기) | 판정 |
|---|---|---|---|
| D1 | 종류 질문 | :714 / :929 | — |
| D2 | 종류 입력 | :721-731 / :937-948 | 첫 글자 `1`~`5`면 템플릿 `900 + n - 1`, 아니면 "하나를 선택하시오:" 재질문 |
| D3 | 재료 질문 | :734-735 / :953-954 | — |
| D4 | 재료 입력 | :740-769 / :962-989 | 첫 글자 1·2·3, 아니면 재질문. 제련 3(금강석)은 불제자·무사·도술사면 "당신은 이런 무기를 사용할 능력이 없습니다. 다른재료를 선택하십시요" 뒤 재질문(:751-756) |
| D5 | 담금질 질문 | :771-773 / :992-994 | — |
| D6 | 담금질 입력 | :780-808 / :1003-1036 | 1~5 → `shotsmax = shotscur = 100·n`, 아니면 재질문 |
| D7 | 이름 질문 | :811-813 / :1042-1044 | — |
| D8 | 이름 입력 — 괄호 → 긴 이름 → 짧은 이름 순 | :819-831 / :1053-1066 | `(`·`)` 포함 / 폭 > 20 / 폭 < 3(EUC-KR 바이트) → 재질문 |
| D9 | 확인 질문 | :833-834 / :1070-1071 | — |
| D10 | 확인 — 첫 글자가 `예`가 아님 | :852-855 / :1095-1098 | "무기 제련을 취소하였습니다.", 상태 불변 |
| D11 | 확인 — 금화 < 합계 | :842-846 / :1083-1087 | 외상 문구, 상태 불변 |
| D12 | 확인 — 성공 | :847-850 / :1088-1093 | 소지품에 넣고 본인·방 문구, 금화 차감. 무게·개수 검사 없음 |

### 재료·담금질 표

템플릿 900~904는 모두 `ndice 4`·`pdice 3`·`adjustment 10`·`weight 5`·`value 100000`·`shotsmax/shotscur 1`·`wearflag 20`·ONSHAT(41)이고 type은 0~4(도·검·봉·창·궁)다. 재료 단계가 아래 값을 덮어쓴다.

| 명령 | 재료 | 주사위 | 플래그 | 값 |
|---|---|---|---|---|
| 제련 | 1 강철 | `sdice 3` → 4d3+3 | — | 50,000 |
| 제련 | 2 귀금속 | `sdice 4` → 4d4+3 | — | 200,000 |
| 제련 | 3 금강석 | `sdice 5` → 4d5+3 | OCLSEL과 자객·권법가·검사·포졸·도둑 무장 비트(31·32·33·35·38·39) | 300,000 |
| 무기만들기 | 1 에메랄드 | `ndice 4, sdice 5, pdice 5` → 4d5+5 | OENCHA(14) | 1,000,000 |
| 무기만들기 | 2 티타늄 | `ndice 5, sdice 5, pdice 5` → 5d5+5 | OENCHA | 2,000,000 |
| 무기만들기 | 3 일루션 | `ndice 6, sdice 5, pdice 5` → 6d5+5 | OENCHA | 3,000,000 |

| 명령 | 담금질 n | 사용 횟수 | 값 |
|---|---|---|---|
| 제련 | 1~5 | 100·n | 50,000 / 200,000 / 500,000 / 1,000,000 / 2,000,000 |
| 무기만들기 | 1~5 | 100·n | 1,000,000 / 2,000,000 / 3,000,000 / 4,000,000 / 5,000,000 |

- 합계는 제련 100,000~2,300,000냥, 무기만들기 2,000,000~8,000,000냥이다. "재료"는 메뉴 이름일 뿐 아이템을 소비하지 않는다.
- 무기만들기 담금질 메뉴는 100·300·500·700·900번이라고 쓰지만 코드(:1005-1032)는 100~500을 넣는다. 문구와 수치를 각각 원본 그대로 둔다(결정 D9).
- 무작위·대기 시간·경험치가 없다. 금강석 직업 검사가 유일한 직업 조건이다.

## 와이어

- 명령 `forge:open{variant: 'forge'|'newforge', id?}` — 대화 시작. 진입 게이트만 본다.
- 명령 `forge:make{variant, kind: 1..5, material: 1..3, temper: 1..5, name, id?}` — 확정. 선택지는 원본 메뉴 번호(1부터)다. `name`은 스키마가 `forgeNameProblem(name) === null`이고 금지 문자(`chatText.ts`)가 없을 때만 받는다 — composer가 금지 문자를 지운 뒤 판정하므로 이 거부(`bad_payload`)는 조작된 프레임에서만 난다. 이어진 결합 문자는 스키마가 막지 않고, 서버가 저장하기 전에 `stripForbiddenChatChars`로 셋까지만 남긴다(#304).
- 이벤트 `forge:composing{variant, classBarred}` — 본인. composer `forge` 갈래를 연다. `classBarred`는 제련이고 직업이 불제자·무사·도술사일 때 true, 무기만들기는 늘 false다.
- 이벤트 `forge:made` — 본인 제작 결과. `forge:observed{actor}` — 같은 방 관찰자(본인 제외). `actor`는 `occupantRefShape`다.
- 세 이벤트는 상태 이벤트라 `correlationId`가 없다. 거부는 `error{rule_rejected, 원문, correlationId: id}`다. `forge:composing`·`forge:made`는 transient 오류를 해제하고 `forge:observed`는 해제하지 않는다. 셋 다 전투 탭 대상이 아니다.
- 판별 union variant를 더해 구버전이 거부하므로 프로토콜 번호를 올렸다(번호는 [`transport-protocol.md`](transport-protocol.md)).

## 서버 흐름

deps는 시전 deps의 `liveRegistry`·`resolveRoom`·`now`·`sendToRoom`·`resolveCharacterName`·`resolveActorFlags`·`logger`, 아이템 명령 seam(`ShopItemDeps` — 마킹 넷과 `newObjectId`), 템플릿 인덱스 `objectTemplates`를 참조 그대로 싣는다. `rng`·`releaseStealth`·대기 저장소는 없다(결정 D11).

**`forge:open`** — 상태를 바꾸지 않는다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | `resolveLiveScope`(라이브·방이 없으면 `error{internal}`) | — |
| 1 | `judgeForgeRoom` — RFORGE 없음 → "여기는 대장간이 아닙니다." | :683·:887 |
| 2 | 무기만들기이고 방이 611이 아님 → "여기서는 무기를 만들 수가 없습니다." | :892 |
| 3 | 본인 `forge:composing{variant, classBarred: isForgeClassBarred(class, variant)}` | :714·:929 |

**`forge:make`** — 거부는 원문 `error{rule_rejected}` 1건이고 상태를 바꾸지 않는다(register·마킹·방 전송 0회).

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | `now` → `resolveLiveScope` | — |
| 1~2 | `forge:open` 1~2단계를 다시 탄다(결정 D4) | :683·:887·:892 |
| 3 | 제련·재료 3·`isForgeClassBarred` → "당신은 이런 무기를 사용할 능력이 없습니다."(첫 문장만) | :751-752 |
| 4 | 템플릿 `900 + kind - 1`이 없음 → 로그 "대장간 무기 템플릿 없음" + `error{internal}` | :722·:939 |
| 5 | `gold < forgeCost(variant, material, temper)` → "당신은 그 조건의 무기를  만들 만한 돈이 없습니다. 주인이 당신에게 "외상은 안되요~"라고 말합니다." | :842·:1083 |
| 6 | `craftForgedItem(instantiateObjectTemplate(template, 'forge:<objnum>'), variant, {material, temper}, name)` | :743-832·:964-1068 |
| 7 | `applyBuy(…, {transition: purchaseTransition, source: 'forge'})` — 변환 실패면 그 `error{internal}`을 그대로 돌려준다 | :847·:1088 |
| 8 | 관찰자 `forge:observed{actor}` — 본인 제외, 투명 행위자를 못 보는 관찰자 건너뜀, 이름이 해석되지 않으면 생략, 전송은 격리 | :849·:1091 |
| 9 | 본인 `[inventory:added, character:stats, forge:made]` | :848·:1090 |

- `craftForgedItem`은 새 객체를 만든다(`keys`·`contains`도 새 배열). 나머지 필드는 템플릿 그대로다. 메뉴 번호가 표 밖이면 `RangeError`지만 와이어 스키마가 먼저 막는다.
- 은신을 풀지 않고 `world:room`을 보내지 않는다(바닥·점유자 불변).

## 마킹 순서

상점 사·몬스터 상점 구입과 같은 "더하는 쪽 먼저"다([save-policy.md](save-policy.md) 마킹 순서 표).

1. `register`(라이브 소지품에 새 무기)
2. `markObjectDirty(새 무기 문서)`
3. `markCharacterDirtyRelocating`(금화 차감 캐릭터, 꼬리 이동 — 앞 명령이 캐릭터 키를 대기시켜도 새 문서 뒤로 간다)

트랜잭션이 없다. 중단 창은 "무기는 저장, 금화는 남음"(복제 쪽)이다. 생성 문서는 소유 문서 v2에 그대로 담기고 `objnum`은 저장하지 않는다(상점 선례, 출처 템플릿은 이름·주사위로 구별).

## 입력란·composer

**입력란**: `제련`·`무기만들기`가 줄 끝 동사면 인자와 무관하게 `forge:open{variant}`를 보낸다(`아무거나 제련`도 같다). 로컬 거부가 없다.

**composer `forge` 갈래** — `forge:composing`이 연다. 상태는 단계별 판별 유니온(`kind` → `material`(+`weaponKind`) → `temper` → `name` → `confirm`)이다. 단계 질문은 입력란 `hint`, 재질문·거부·취소는 `notice`로 내고, 자리표시는 모든 단계에서 `": "`다.

| 단계 | 입력 줄 | effect | 다음 |
|---|---|---|---|
| (시작) | `forge:composing` 수신 | hint `''`(종류 질문은 로그에만) | `kind` |
| `kind` | 첫 글자 `1`~`5` | hint = 재료 질문(명령별) | `material` |
| `material` | `3`이고 제련·`classBarred` | notice "당신은 이런 무기를 사용할 능력이 없습니다. 다른재료를 선택하십시요" | `material` |
| `material` | 첫 글자 `1`~`3` | hint = 담금질 질문(명령별) | `temper` |
| `temper` | 첫 글자 `1`~`5` | hint = 이름 질문 | `name` |
| `kind`·`material`·`temper` | 그 밖(빈 줄 포함) | notice "하나를 선택하시오:" | 같은 단계 |
| `name` | 금지 문자를 지운 뒤 괄호 / 폭 > 20 / 폭 < 3 | notice 괄호·긴 이름·짧은 이름 재질문 | `name` |
| `name` | 통과 | hint = 확인 질문 | `confirm` |
| `confirm` | `예`로 시작(`예스` 포함) | send `forge:make{variant, kind, material, temper, name}` | idle |
| `confirm` | 그 밖(빈 줄 포함) | notice "무기 제련을 취소하였습니다." | idle |

- 숫자는 첫 글자만 본다(`2번`은 2, ` 2`는 재질문). 이름은 금지 문자를 지운 값을 앞뒤 공백까지 그대로 쓰고, 폭은 `legacyByteWidth`(ASCII 1, 그 밖 2)로 잰다 — 한글 2~10자, ASCII 3~20자.
- 금화가 모자라도 composer는 확인까지 가고 서버가 외상 문구로 거부한다(원본 순서). 거부 때 초안은 되살리지 않는다.
- 새 시작 이벤트가 진행 중 갈래를 덮고, 연결·단계·캐릭터가 바뀌면 초기화되며, 활성 중 줄은 줄임말·대기열·해석을 거치지 않는다 — `useComposer` 공통 규칙이다([mail.md](mail.md) §composer 계약).

## 표시 문구

원문의 앞뒤 줄바꿈·끝 공백과 질문 끝 입력 표시(`\n:`)는 버리고 안쪽 줄바꿈은 공백 하나로 잇는다. 겹친 공백은 그대로 둔다. 문구의 단일 출처는 `FORGE_TEXT`다.

| 자리 | 문구 |
|---|---|
| `forge:composing`(로그) | `어떤 종류의 무기를 원하십니까? 1. 도 2. 검 3. 봉 4. 창 5. 궁 ?` |
| hint — 재료(제련) | `타격치에 영향을 주는 재료를 선택하십시요. 1.강 철 오만냥 2.귀금속 이십만냥 3.금강석 삼십만냥` |
| hint — 재료(무기만들기) | `타격치에 영향을 주는 재료를 선택하십시요. 1.에메랄드 100만냥 2.티타늄 200만냥  3.일루션 300만냥` |
| hint — 담금질(제련) | `훌륭한  무기는  담금질로 내구력이  향상됩니다. 몇번의  담금질을 원합니까? 1. 100번 오만냥 2. 200번 이십만냥  3. 300번 오십만냥 4. 400번 백만냥 5. 500번 이백만냥` |
| hint — 담금질(무기만들기) | `… 1. 100번  백만냥 2. 300번  2백만냥 3. 500번  3백만냥 4. 700번 4백만냥 5. 900번 5백만냥`(메뉴 원문) |
| hint — 이름 | `당신의 무기의 이름을 지으십시요. 나중에 이름을 고칠수 없으니 조심해서 지으셔야 합니다` |
| hint — 확인 | `모든것에 만족하십니까? (예/아니오)` |
| `forge:made` | `주인이 당신에게 새로 제작된 무기를 건네줍니다.` |
| `forge:observed` | `<이름>님이   무기를  제련하였습니다.` |

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 대화 상태 위치 | 서버 fd 슬롯과 `malloc` 아이템 구조체. PREADI 동안 다른 명령을 받지 않는다 | 클라이언트 composer. 서버는 무상태이고 확정 때 게이트를 다시 본다. 버튼 줄의 `도망`과 방 패널 버튼은 composer를 거치지 않아 대화 중 이동할 수 있고, 그러면 확정이 "여기는 대장간이 아닙니다."로 거부된다 |
| 게이트 재검사 | 방은 진입 때, 직업은 재료 단계에서 한 번 | 확정이 방·611·직업을 다시 본다. 직업 거부 문구는 첫 문장만 |
| 줄바꿈 | 문구마다 `\n` | 한 행에 공백 하나로 잇는다 |
| 단계 질문 출력 | 매 단계 화면 출력 | 첫 질문은 로그, 나머지는 hint, 재질문·취소는 notice |
| 이름 폭 | `strlen`(EUC-KR 바이트) | `legacyByteWidth`. 금지 문자는 지운 뒤 판정한다. 공백만 3칸인 이름도 원본처럼 받는다 |
| 템플릿 없음 | "Error (%d)"를 찍고 대화 상태가 남는다 | 확정 때 로그 + `error{internal}` |
| 즉시 반영 | 라이브 구조체 직접 변경, 주기 저장 | write-behind, 새 문서 먼저·금화 차감 꼬리 |
| 투명 행위자 관찰 | 못 보는 사람에게 `누군가` | 투명 행위자를 못 보는 관찰자는 건너뛴다 |
| 이름 표시 | `%M`(볼 수 있는 투명 사람 `(*)`) | `님`만, `(*)` 표지 없음 |
| PNOBRD | 첫 질문 동안 켰다 끈다 | 옮기지 않는다 |
| 담금질 메뉴·수치(무기만들기) | 메뉴 100·300·500·700·900번, 코드 100~500 | 원본 그대로 둔다(결정 D9) |

## 결정

| 항목 | 결정 | 근거 |
|---|---|---|
| D1 범위 | 두 명령을 한 단위로 옮긴다 | 대화·composer 갈래·확정 명령·생성 경로가 같고 표 한 장과 방 611 게이트만 다르다 |
| D2 대화 이식 | composer 갈래: `forge:open` → `forge:composing` → 확인 줄에서 `forge:make` 하나. 서버는 대화 상태를 갖지 않는다 | PREADI 포트 선례가 우편·게시판 composer다. 무상태 확정이라 반쪽 아이템이 생기지 않는다 |
| D3 와이어 | 새 도메인 `forge:`, 두 명령을 `variant` 하나로 가른다 | 원본에 지목·인자가 없고 두 명령은 같은 단계다 |
| D4 확정 재검사 | `forge:make`가 방·611·금강석 직업을 다시 본다 | 조작 프레임과 대화 중 이동·직업 전환을 막는다(게시판 D5 선례) |
| D5 classBarred | `forge:composing`에 실어 composer가 재료 단계에서 원본처럼 재질문한다 | 클라이언트에 직업 판정 표를 두지 않는다 |
| D6 무게·개수 | 검사하지 않는다 | 원본이 바로 넣는다. 한 개에 10만 냥 이상이라 남용 여지가 작다 |
| D7 영속 | `applyBuy`를 `source: 'forge'`로 재사용 — 새 문서 먼저, 금화 차감 꼬리 | 상점 구입과 같은 등록·마킹 코드를 복제하지 않는다 |
| D8 생성 문서 | 소유 문서 v2 그대로, `objnum` 미저장, 스키마 변경 없음 | 원본이 바꾸는 필드가 모두 인스턴스 필드다. 실데이터 150조합 테스트로 고정한다 |
| D9 담금질 메뉴·수치 | 무기만들기 메뉴 문구와 코드 수치를 각각 원본대로 | 문구를 고치면 원문 대조가 깨지고 수치를 고치면 원본보다 강해진다 |
| D10 문구 위치 | 첫 질문은 이벤트 로그, 단계 질문은 hint, 재질문·취소는 notice | 이벤트 로그 한 행 규칙을 건드리지 않고 메뉴를 단계 내내 보인다 |
| D11 무작위·대기 없음 | rng·대기 저장소를 싣지 않는다 | 원본에 확률·대기·경험치가 없다 |
| D12 골든 fixture 없음 | 원본 줄 번호 표 테스트, 실데이터 150조합, 금화 보존 property, 마킹 순서, 실소켓 통합으로 고정한다 | 수식이 덧셈 하나(합계)뿐이고 입력이 메뉴 번호라 표 테스트로 충분하다 |

## 범위 밖

- 이름 바꾸기·명명(`chg_name`) — #346. 제련 이름은 원본처럼 이후 고칠 수 없다.
- 대장장이 몬스터 대화·존재 검사, 원본 쿼크 보정, 대화 중 다른 명령 차단, 메뉴 선택 UI(#62), DM 투명 `(*)` 표지.

## 테스트 위치

| 대상 | 파일 |
|---|---|
| 문구 표·이름 규칙 | `packages/shared/src/protocol/forgeCommands.test.ts` |
| 스키마 경계·union 소속 | `packages/shared/src/protocol/forgeWire.test.ts` |
| 재료·담금질 표, 비용, 직업·방 판정, 제작 | `packages/server/src/items/forge.test.ts` |
| 실데이터(RFORGE 방 {611, 1042}, 150조합 스키마 통과) | `packages/server/src/items/forge.realData.test.ts` |
| deps 조립 | `packages/server/src/ws/forgeDeps.test.ts` |
| 핸들러 단계 순서·응답·관찰자 | `packages/server/src/ws/handlers/forge.test.ts` |
| 마킹 순서 | `packages/server/src/ws/handlers/forgeMarkOrder.test.ts` |
| 금화 보존 property | `packages/server/src/ws/handlers/forge.property.test.ts` |
| 조건부 등록 | `packages/server/src/ws/router.forge.test.ts` |
| 실소켓·저장 flush | `packages/server/src/ws/forgeLiveWorld.integration.test.ts` |
| 입력란 해석(+property) | `packages/client/src/commandLine/interpretForgeCommand.test.ts`·`.property.test.ts` |
| composer 전이 표(+property) | `packages/client/src/commandLine/composerForge.test.ts`·`.property.test.ts` |
| 표시 문구 | `packages/client/src/components/describeForgeEvent.test.ts` |
| 입력란 전체 대화 | `packages/client/src/App.forge.test.tsx` |
