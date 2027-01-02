# 성장·개인 설정 명령 (growth-personal-commands)

이슈 #346 "성장·개인 설정 명령" 여덟 동사(향상·직업전환·명명·칭호·칭호삭제·묘사·메모·기억)의 기준 문서다. 여덟 동사가 모두 이식돼 있다. §구성 요소부터 §결정까지와 §테스트 위치는 **명명**(원본 `chg_name`, `legacy/muhan/src/command8.c:1021-1103`)과 **기억**(원본 `moon_set`, `command8.c:1105-1147`)을 다룬다. 나머지는 [§메모](#메모)·[§직업전환](#직업전환)·[§칭호·묘사](#칭호묘사)·[§향상](#향상)이고, 범위 밖으로 남긴 일은 [§후속 자리](#후속-자리)에 있다.

명명·기억은 캐릭터가 아니라 **미착용 소지품 아이템 하나**를 바꾼다. 명명은 OCNAME(43)이 켜진 아이템의 이름을 바꾸고 OCNAME을 끄고 ONAMED(47)를 켠다. 기억은 값(`value`)이 1001인 아이템(실데이터에서는 초인의 돌 640)에 지금 방의 번호·이름을 새겨 기존 `마셔`의 초인의 돌 이동(`itemUseSpecialPotion.ts`)이 그 방으로 옮기게 한다. 바뀌는 필드는 모두 소유 문서 v2(`objectSchemaV2`)에 있어 캐릭터·아이템 저장 스키마를 바꾸지 않는다.

## 구성 요소

| 구성 요소 | 위치 |
|---|---|
| 명령 스키마 `itemRenameCommandSchema`·`itemRememberCommandSchema`, 이름 폭 `ITEM_RENAME_MAX_BYTES`(79), 원문 문구 표 `RENAME_REMEMBER_TEXT` | `packages/shared/src/protocol/renameRememberCommands.ts` |
| 이벤트 스키마 `item:renamed`·`item:renameObserved`·`item:remembered`·`item:rememberObserved` | `packages/shared/src/protocol/renameRememberEvents.ts` |
| 이름 금지 문자 지우기 `stripForbiddenNameChars`(입력란), 이어진 결합 문자까지 줄이기 `cleanGivenNameText`(서버, 판정과 저장 전) | `packages/shared/src/protocol/chatText.ts` |
| 순수 판정·새김 `OCNAME`·`ONAMED`·`STONE_BLANK_VALUE`(1001)·`PLAZA_ROOM_ID`(1001), `judgeRename`·`renameObject`·`judgeRemember`·`rememberRoom` | `packages/server/src/items/renameRemember.ts` |
| deps 조립 `assembleRenameRememberDeps(itemDeps)` — 아이템 명령 seam 참조 그대로 | `packages/server/src/ws/renameRememberDeps.ts` |
| 핸들러 `createRenameRememberHandler` — 두 타입을 한 팩토리가 가른다 | `packages/server/src/ws/handlers/renameRemember.ts` |
| 등록 | `router.ts`의 `renameRemember?` 묶음(있을 때만 두 타입 등록), `commandRegistryDeps.ts`의 조립 1줄 |
| 입력란 `interpretRenameCommand(parsed, line)`·`interpretRememberCommand(parsed)`, 원문 재해석 `parseRenameLine` | `packages/client/src/commandLine/interpretRenameRememberCommand.ts` |
| 표시 `describeRenameRememberEvent` | `packages/client/src/components/describeRenameRememberEvent.ts` |

## 명명

입력은 SOV `<물건> [#] <이름> 명명`이다. 원본 `cmnd->fullstr`은 소문자화 전 원문 줄이고 `cut_command`(`command1.c:670-685`)가 마지막 공백에서 동사를 떼어 낸다.

### 원본 판정 표

| # | 원본 | 판정·동작 | 원문 / 포트 |
|---|---|---|---|
| N1 | command8.c:1036-1040 | 인자 2개 미만 | "어떤 물건을 무슨 이름으로 바꾸고 싶으세요? <물건> [#] <이름> 명명" — 입력란 로컬 거부 |
| N2 | command8.c:1043-1049 | 원문의 앞 공백 → 첫 단어 → 공백을 건너뛴다(C `isspace`) | 입력란 `parseRenameLine` |
| N3 | command8.c:1051-1053 | 파서 서수를 버리고, 둘째 단어가 ASCII 숫자로 시작하면 `atoi`로 서수를 읽는다 | 입력란. `검#2 새이름 명명`은 서수 1, `검 3검 명명`은 서수 3·이름 `검` |
| N4 | command8.c:1055-1063 | 미착용 소지품에서 대상을 찾지 못함 | "그런 물건은 없어요." — 서버 `error{rule_rejected}` |
| N5 | command8.c:1065-1072 | ONEWEV "이벤트" 기록 갈래(주석 처리된 비활성 코드) | 이식하지 않음 |
| N6 | command8.c:1073-1077 | OCNAME 없음 | "명명 할수 있는 물건이 아닙니다." |
| N7 | command8.c:1080-1083 | 숫자·공백을 건너뛴 나머지가 이름(안쪽·끝 공백 보존) | 입력란 |
| N8 | command8.c:1086-1089 | 이름이 비면 문구 없이 끝 | 서버가 대상·OCNAME 판정 뒤 응답 없음 |
| N9 | command8.c:1093-1094 | `strncpy(…, 80)` + `name[79]=0` | 입력란이 원본 바이트 폭 79로 글자 통째 절단 |
| N10 | command8.c:1095·1099 | `F_CLR(OCNAME)`, `F_SET(ONAMED)` | `renameObject` |
| N11 | command8.c:1096-1098 | 본인 | "이름 명명 되었습니다." |
| N12 | command8.c:1100 | 같은 방(본인 제외) | "<이름>님이 자신의 물건에 이름을 명명합니다." |

직업·레벨·실명·은신·전투·대기 검사가 없고 은신(PHIDDN)을 풀지 않는다. 아이템 위치는 제자리이고(재접속하면 이름순으로 다시 놓인다), 서버는 와이어가 검증한 이름을 자르거나 다듬지 않는다.

### 서버 흐름 — `item:rename`

| 단계 | 동작 |
|---|---|
| 0 | `now` 1회 → `resolveLiveScope`(라이브·방이 없으면 `error{internal}`) |
| 1 | `resolveUnwornTarget(inventory, {kind:'name', query: target, ordinal}, composeCharacterFlags(character, now))` 없음 → "그런 물건은 없어요." |
| 2 | OCNAME 없음 → "명명 할수 있는 물건이 아닙니다." |
| 3 | `name === ''` → 응답 없음(핸들러가 `undefined`), 상태 불변 |
| 4 | `renameObject` → `isStorableObject` 실패면 로그 + `error{internal, '이름을 바꾼 물건을 저장할 수 없습니다'}`, 상태 불변 |
| 5 | 한 동기 블록: `register({...live, inventory: replaceById(inventory, updated)})` → `markObjectDirty(updated)` |
| 6 | 관찰자 `item:renameObserved{actor}` — 본인 제외, 투명 행위자를 못 보는 관찰자 건너뜀(`actorObservedFor`), 이름이 해석되지 않으면 생략, 전송 격리(`isolateCall`) |
| 7 | 본인 `[inventory:updated{items:[view]}, item:renamed]` |

## 기억

입력은 `<물건> [#] 기억`이다(사용법 문구의 `<이름>`은 읽지 않는다).

### 원본 판정 표

| # | 원본 | 판정·동작 | 원문 / 포트 |
|---|---|---|---|
| M1 | command8.c:1114-1118 | 인자 없음 | "무엇에 이곳의 위치를 기억시키실껀가요? <물건> [#] <이름> 기억" — 입력란 로컬 거부 |
| M2 | command8.c:1120-1125 | 미착용 소지품에서 대상을 찾지 못함(파서 서수) | "그런 물건은 없어요." |
| M3 | command8.c:1127-1130 | 지금 방이 1001(광장) — 빈 돌 판정보다 먼저 | "광장에선 기억을 시킬 수 없습니다." |
| M4 | command8.c:1132-1135 | `value !== 1001` | "그것은 이미 어떤 장소를 기억하고 있습니다." |
| M5 | command8.c:1137-1138 | 같은 방(본인 제외) 두 줄, 둘째 줄은 이름 뒤 조사 없음 | "<이름>님이 초인의 돌에 이곳의 장소를 기억시킵니다. <이름>님초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다." |
| M6 | command8.c:1139-1140 | 본인 두 줄 | "당신은 초인의 돌에 이곳의 장소를 기억시킵니다. 초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다." |
| M7 | command8.c:1142-1144 | 새김 | `value` = 방 번호, `description` = "<방 이름>의 광경이 어른거립니다.", `keys[1]` = 방 이름 |

아이템 종류·이름·OSPECI와 방 플래그(RNOTEL 등)를 보지 않는다 — `value`가 1001이면 무엇이든 새긴다. 문구는 늘 "초인의 돌"이다. 기억 뒤에는 `keys[1]`이 `돌`에서 방 이름으로 바뀌어 `돌`로 지목되지 않는다(`초인`으로 지목한다). `value`는 상점 판매가이기도 해서 기억 뒤 판매가는 방 번호가 된다.

### 서버 흐름 — `item:remember`

| 단계 | 동작 |
|---|---|
| 0~1 | `item:rename`과 같다 — 대상 없음 → "그런 물건은 없어요." |
| 2 | `room.roomId === PLAZA_ROOM_ID` → "광장에선 기억을 시킬 수 없습니다." |
| 3 | `value !== STONE_BLANK_VALUE` → "그것은 이미 어떤 장소를 기억하고 있습니다." |
| 4 | `rememberRoom(object, room)` — `keys`가 2개 미만이면 `keys[0]`을 `''`로 채우고 `keys[2]` 이후는 그대로 둔다. 방 이름·`description`을 자르지 않는다 → `isStorableObject` 실패면 로그 + `error{internal, '장소를 기억시킨 물건을 저장할 수 없습니다'}` |
| 5 | 한 동기 블록: `register`(`replaceById`) → `markObjectDirty(updated)` |
| 6 | 관찰자 `item:rememberObserved{actor}`(명명 6단계와 같은 규칙) |
| 7 | 본인 `[inventory:updated{items:[view]}, item:remembered]` |

돌을 먹는 쪽(`itemUseSpecialPotion.ts`, 원본 `magic1.c:577-581`)은 바꾸지 않았다 — 그 경로가 `value`를 목적지로 읽는다.

## 실데이터

`data/world/objects.json` 709개·`rooms.json` 2341방 기준. `packages/server/src/items/renameRemember.realData.test.ts`가 고정한다.

- OCNAME 템플릿 14개: 531 쥐는물건, 599 칵테일, 600 케이크, 850 경로 지팡이, 905~914 몸·팔·다리·목·손·머리·발·손가락·얼굴보호대·방패. ONAMED 템플릿 0개.
- `value === 1001` 템플릿은 640 초인의 돌 하나다(keys `["초인","돌"]`).
- 방 1001은 "광장"이다.
- 방 보관함에 들어 있는 기억된 돌은 **6개**다 — 방 3200(편지의집) 사물함의 3630 갈림길·8102 라작의 방, 방 3217 황금보관함의 3173 감옥 안 3개, 방 3446 신발장의 2527 `은 행`. 앞의 5개는 지금 방 이름과 같아 `rememberRoom(빈 돌, 그 방)`과 값이 같다. 2527 돌은 `은 행`을 새겼지만 지금 방 2527의 이름은 `선희방`이라, 방 이름이 바뀌기 전에 새긴 **옛 새김**으로 형식(`description` = `keys[1]` + "의 광경이 어른거립니다.")만 맞는다.
- 이름이 19바이트를 넘는 방은 321개, 가장 긴 방 이름은 57바이트다(원본 `key[1]`·`description` 넘침 대상, 포트는 자르지 않는다).

## 와이어

```text
item:rename   { target, ordinal?, name, id? }   // name: 원본 바이트 폭 ≤ 79, 이름 금지 문자 없음, 빈 문자열 허용, 공백만 있는 이름은 거부
item:remember { target, ordinal?, id? }
item:renamed {} · item:remembered {}                                   // 본인
item:renameObserved { actor } · item:rememberObserved { actor }        // 같은 방 관찰자(본인 제외)
```

- 지목은 `targetOrdinalPayloadSchema`(이름 1..32자, 서수 1..99)를 쓴다. 판정 거부는 `error{rule_rejected, 원문, correlationId: id}` 1건이고, 결과 이벤트는 상관 키 없는 상태 이벤트다.
- 본인 응답 순서는 `inventory:updated` → `item:renamed` | `item:remembered`, 관찰자 통지는 본인 반환 전이다.
- 클라이언트 분류: `CLEARS_TRANSIENT_ERROR`는 본인 결과 둘 true·관찰 둘 false, `COMBAT_LOG_TYPES`는 넷 모두 false다.
- 판별 union variant를 더해 프로토콜 번호를 올렸다. 번호는 [`transport-protocol.md`](transport-protocol.md)가 담당한다.

## 마킹 순서

두 명령 모두 `markObjectDirty(바뀐 문서)` 1회다. 캐릭터 마킹·툼스톤이 없고 문서 한 건 write라 중간 상태가 없다. 등록(`register`)과 마킹은 한 동기 블록이고 등록이 먼저다. [`save-policy.md`](save-policy.md) 마킹 순서 표의 "명명·기억(#346)" 행이 같은 내용이다.

## 입력란·표시

**명명** — `interpretCommandLine`이 `handlerName === 'chg_name'`일 때 원문 줄과 함께 부른다(`ply_aliases`처럼 진입점 분기 1줄, `chatHeadOf`는 끝 공백을 지워 쓰지 않는다).

| 순서 | 판정 | 결과 |
|---|---|---|
| 1 | 인자 2개 미만 | 로컬 거부 사용법(N1) |
| 2 | `parseRenameLine(line)` — 마지막 `' '` 앞부분에서 앞 공백·첫 단어·공백을 건너뛰고 ASCII 숫자 열을 서수로(없으면 1), 숫자·공백을 건너뛴 나머지를 이름으로 | `{ordinal, rawName}` |
| 3 | 서수가 1~99 밖 | 로컬 거부 "그런 물건은 없어요." |
| 4 | 이름 = `truncateLegacyBytes(stripForbiddenNameChars(rawName), 79)`. 자른 뒤 공백만 남으면 `''` | 비어도 보낸다 |
| 5 | 그 밖 | `item:rename{target: 첫 인자(소문자화·32자 절단), ordinal?(1이면 생략), name}` |

**기억** — `HANDLERS`의 `moon_set` 행. 인자 없음은 사용법(M1), 서수 범위 밖은 "그런 물건은 없어요.", 그 밖은 `item:remember{target, ordinal?}`이고 둘째 이후 인자는 버린다.

**표시** — 원문의 앞뒤 줄바꿈은 버리고 한 이벤트의 두 줄은 공백 하나로 잇는다. 행위자는 `<이름>님`이다. 문구의 단일 출처는 `RENAME_REMEMBER_TEXT`이고, 기억 관찰 둘째 줄의 조사 없이 붙는 이름은 원문 그대로다.

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 이름 길이 | `strncpy` 79바이트, 한글 반쪽 바이트가 남을 수 있다 | 원본 바이트 폭 79, 넘치는 글자는 통째로 버린다 |
| 이름 문자 | 검사 없음 | 입력란이 이름 금지 집합을 지우고 와이어 스키마가 다시 막는다. 저장 스키마는 바꾸지 않는다. 괄호·색 코드는 막지 않는다 |
| 빈 이름 | 대상·OCNAME 판정 뒤 무응답 | 같다. 금지 문자를 지우고 자른 뒤 공백만 남은 이름도 빈 이름이 된다(원본은 전각 공백만 있는 이름을 그대로 새긴다) |
| 서수 0·100 이상 | `find_obj`에 그대로 넘긴다(`atoi`는 int로 잘려 극단 값이 1이 되기도 한다) | 와이어 범위 밖이라 입력란에서 "그런 물건은 없어요."로 거부 |
| 첫 단어 뒤 원문 없음 | 버퍼 끝을 지나 읽는다(정의되지 않은 동작) | 빈 이름 |
| `key[1]` 넘침 | 19바이트를 넘는 방 이름이 `key[2]`·이후 필드로 넘친다 | `keys[1]`에 방 이름 전체, `keys[2]` 이후 불변 |
| `description` 넘침 | 57바이트 방 이름에서 1바이트 넘친다 | 자르지 않는다 |
| 투명 행위자 관찰 | 못 보는 사람에게 `누군가` | 투명 행위자를 못 보는 관찰자는 건너뛴다(#259 D1) |
| 이름 표시 | `%M`(볼 수 있는 투명 사람 `(*)`) | `님`만, `(*)` 표지 없음 |
| 즉시 반영 | 라이브 구조체 직접 변경, 주기 저장 | write-behind `markObjectDirty` 1회 |

## 결정

| 항목 | 결정 | 근거 |
|---|---|---|
| 범위·분할 | #346을 다섯 갈래로 나누고 명명·기억을 먼저 옮겼다(§후속 자리) | 여덟 동사가 아이템 문서·캐릭터 필드·새 컬렉션·최대치 식으로 저장 계층이 갈린다 |
| 스키마 | 캐릭터·아이템 저장 스키마를 바꾸지 않는다 | 바뀌는 필드가 모두 소유 문서 v2에 있다 |
| 와이어 파일 | 명령·이벤트를 새 파일 두 개에 둔다 | `commands.ts`·`events.ts`가 800줄 상한에 가깝다 |
| 서수·이름 해석 위치 | 클라이언트가 원문 줄을 원본대로 다시 읽고 서버는 와이어 값만 판정한다 | 원본은 파서 서수를 버리고 원문을 다시 읽는다. 원문 줄은 클라이언트에만 있다 |
| 이름 문자 | 입력란이 이름 금지 집합을 지우고 와이어가 다시 막는다. 저장 스키마는 그대로 | 관찰자 문구·소지품 목록에 그대로 나오는 이름이다. 저장 스키마는 구조·길이만 본다(#338) |
| 빈 이름 | 송신하고 서버가 대상·OCNAME 판정 뒤 응답 없이 끝낸다. 공백만 남은 이름은 입력란이 빈 이름으로 바꾸고 와이어는 공백만 있는 이름을 거부한다 | 원본 판정 순서. 클라이언트에서 끊으면 앞 판정의 문구가 사라진다. 와이어만 막으면 정상 입력이 `bad_payload`가 된다(#378) |
| 이름 상한 | 원본 바이트 폭 79, `ITEM_RENAME_MAX_BYTES` 하나를 입력란·스키마가 함께 쓴다 | 원본 `name[79]=0`. 한글 반쪽 바이트는 웹에서 표현할 수 없다 |
| 영속 | 제자리 교체 + `markObjectDirty` 1회, 등록 전에 `isStorableObject` | 상점 수리와 같은 조합 |
| 기억 대상 | `value === 1001`만 본다. 방 플래그도 보지 않는다 | 원본 판정 그대로 |
| 기억 새김 | 방 이름·`description`을 자르지 않고 `keys[2]` 이후는 그대로 | 원본 넘침은 메모리 손상이라 재현 대상이 아니다 |
| 무작위·대기·은신 | `rng`·대기 저장소·은신 해제를 쓰지 않는다 | 원본에 없다 |
| 문구 | 원문 그대로(붙은 이름, 늘 "초인의 돌", 사용법의 `<이름>`), 두 줄은 공백 하나로 잇는다 | 완료 기준이 원본 문구다 |
| 관찰자 | 본인 제외, 투명 행위자를 못 보는 관찰자 건너뜀, 이름 미해석 생략, 전송 격리. 은신 행위자도 통지한다 | 원본 `broadcast_rom`은 은신을 보지 않는다 |
| composer | 쓰지 않는다 | 두 명령 모두 한 줄 입력이다 |

## 메모

다른 캐릭터(자기 자신 포함)에게 한 줄 글을 남기고, 받는 사람이 다음에 접속할 때 한 번 보여 준 뒤 지운다(원본 `memo` `command12.c:84-149`, 전달 `init_ply` `player.c:243-248`). 메모 한 건은 `memos` 컬렉션의 문서 하나이고 SaveEngine 밖에서 즉시 쓴다. 캐릭터 저장 스키마와 우편(`mails`)은 바꾸지 않는다.

### 메모 구성 요소

| 구성 요소 | 위치 |
|---|---|
| 명령·상한·문구, 길이 판정 `memoExceedsLimit` | `packages/shared/src/protocol/memoCommands.ts` |
| 이벤트 | `packages/shared/src/protocol/memoEvents.ts` |
| 저장소 `MemoRepository` | `packages/server/src/repo/memoRepository.ts` |
| 저장소 묶음 `MemoStore`(메모 저장소 + `findActiveByName`) | `packages/server/src/memo/memoStore.ts` |
| 남기기 규칙 `writeMemo`, 송출 정규화 `toMemoView` | `packages/server/src/memo/memoService.ts` |
| 명령 deps·메모 전용 레인·받는 사람별 차례 | `packages/server/src/ws/memoDeps.ts` |
| 핸들러 | `packages/server/src/ws/handlers/memo.ts`(레인의 공통 단계는 같은 폴더의 `laneSteps.ts`) |
| 접속 전달 `deliverMemos` | `packages/server/src/ws/memoNoticeWiring.ts`(호출은 `mailNoticeWiring.ts`의 `withMailNotice`) |
| 송신 여부 반환 `createSendToCharacter` | `packages/server/src/ws/roomChannelPortAssembly.ts` |
| 입력란 | `packages/client/src/commandLine/interpretMemoCommand.ts` |
| 표시 | `packages/client/src/components/describeMemoEvent.ts` |

`memoStore`는 라이브 월드 묶음(`LiveWorldWiringBundle`)의 선택 필드다. 없으면 `memo:write`를 등록하지 않고 접속 전달도 하지 않는다.

### 메모 원본 판정 표

| # | 줄(`command12.c`) | 판정·동작 | 문구 | 포트 |
|---|---|---|---|---|
| W1 | :96-99 | 인자 2개 미만 | "누구에게 어떤 메모를 남기시려고요?" | 입력란 로컬 거부 |
| W2 | :101 | 받는 사람 이름의 첫 바이트를 대문자로 | — | `findActiveByName`의 후보 규칙([`mail.md`](mail.md)) |
| W3 | :102-107 | 받는 사람 없음 | "그런 사용자는 없습니다." | 서버(빈 이름만 입력란) |
| W4 | :110-114 | 동사 앞 원문 전체(이름 포함)가 80바이트 초과 | "메모의 내용이 너무 깁니다." | 서버 — 이름 폭 + 1 + 본문 폭 > 80 |
| W5 | :116-121 | 파일 열기 실패면 문구 없이 끝 | — | 저장소 오류 → `error{internal}` |
| W6 | :122-128 | 첫 공백 뒤를 본문으로 읽는다 | — | 입력란 |
| W7 | :129-133 | 빈 본문 | "무슨 말을 남기시려고요?" | 서버 |
| W8 | :135-141 | 머리줄 — 시각 + 남긴 사람 | " 에 [이름] 님이 남기신 메모 : " | 클라이언트 표시 |
| W9 | :142-145 | 본문줄 | ">>>>> " + 본문 | 클라이언트 표시 |
| W10 | :147 | 본인 응답 | "메모를 남겼습니다." | `memo:written` |
| R3 | `player.c:243-248` | 접속 때 파일을 통째로 보여 주고 지운다. 편지 알림(`:251-253`)보다 먼저다 | — | `memo:delivered` |

직업·레벨·은신·전투·대기·방 검사가 없다. 받는 사람이 접속 중이어도 쌓이기만 하고 실시간 알림이 없다.

### 메모 와이어

```text
memo:write     { recipient, text, id? }                 // 이름 1~64자·이름 금지 문자 없음, 본문 원본 바이트 폭 0~80·본문 금지 문자 없음
memo:written   {}                                       // 본인 결과
memo:delivered { memos: { sender, sentAt, text }[] }    // 1~40건, 남긴 순. sentAt = epoch ms, sender 1~64자·이름 금지 문자 없음
```

- 거부는 `error{rule_rejected, 문구, correlationId: id}` 1건이다. 두 이벤트는 상관 키 없는 상태 이벤트다.
- 빈 본문도 스키마를 통과한다. 그래야 W3·W4 뒤에 W7 문구가 나온다.
- 클라이언트 분류: `CLEARS_TRANSIENT_ERROR`는 `memo:written` true·`memo:delivered` false, `COMBAT_LOG_TYPES`는 둘 다 false, 채널은 둘 다 `game`이다.

### 메모 서버 흐름

**남기기** — 핸들러는 라이브가 없으면 `error{internal}`, 레인이 차면 "메모를 남기고 있습니다. 잠시 후 다시 하세요."를 동기로 답하고, 나머지는 캐릭터별 직렬 레인에서 돈다. 결과와 거부는 정착 시점에 본인에게 보낸다.

1. 레인 차례에 라이브가 없으면(세션 종료) 아무것도 하지 않는다.
2. 받는 사람 조회(W3) → 길이(W4) → `normalizeChatText` 뒤 빈 본문(W7) → 받는 사람 앞 메모가 20건 이상이면 "그 사람에게 남긴 메모가 너무 많습니다." → 그중 같은 보낸이의 메모가 5건 이상이면 "그 사람에게는 메모를 다섯 건까지만 남겨 둘 수 있습니다."
3. `insertMemo`를 await한 뒤 `memo:written`(W10). 거부면 쓰기는 0회다.

두 상한 판정과 저장은 받는 사람 `_id`를 키로 한 차례(`perRecipient`, `packages/server/src/util/keyedSerial.ts`) 안에서 함께 한다. 그 앞의 거부는 차례를 기다리지 않는다. 규칙은 우편과 같고 인스턴스는 따로 둔다([`mail.md`](mail.md) §받는 사람별 차례).

저장소 오류는 로그와 `error{internal, '메모를 처리할 수 없습니다'}`다. 로그에 본문과 받는 사람을 싣지 않는다.

**전달** — `withMailNotice`가 새 배치(link-dead 재연결 제외)마다 "메모 전달 → 편지 알림"을 한 사슬로 돌린다. 배치를 토큰으로 판정하고 사슬이 끝나면 토큰을 지우는 방식은 [`mail.md`](mail.md) §편지 알림과 같다. 메모 전달은 4의 지우는 요청까지 끝나야 끝난 것이다.

1. `listForRecipient`로 남긴 순 최대 40건을 읽는다. 0건이면 끝이다.
2. 같은 배치가 아니거나 레지스트리에 없으면 보내지도 지우지도 않는다.
3. `memo:delivered` 한 건으로 보낸다. 저장 스키마는 금지 문자를 검사하지 않으므로 `toMemoView`가 본문을 다시 정규화해 80바이트로 자르고, 보낸이 이름은 우편과 함께 쓰는 `toSenderName`(`packages/server/src/mail/senderName.ts`)으로 정리한다. 이름 금지 문자를 지우고 코드 포인트 64자로 자르며, 남은 글자가 없거나 공백뿐이면 "누군가"다([`mail.md`](mail.md)). 송신이 던지거나 `sendToCharacter`가 `true`를 돌려주지 않으면 지우지 않는다. link-dead 여유 기간 동안에는 라이브 엔트리가 남아 2의 판정만으로 끊긴 연결을 가르지 못하기 때문이다. 바인딩이나 소켓이 없을 때, 그리고 `safeSend`가 이벤트를 버렸을 때(소켓이 열려 있지 않음, 송신 버퍼 상한 초과, 동기 전송 오류) `false`다.
4. 보낸 `_id`만 지운다. 조회 뒤 들어온 메모는 남는다.

오류는 로그만 남기고 편지 알림을 막지 않는다. 아래 [알려진 한계](#메모-알려진-한계)를 빼면 전달은 최소 한 번이다. 송신 뒤 삭제 전에 프로세스가 죽거나 곧바로 다시 접속하면 같은 메모가 한 번 더 보일 수 있다. 남은 메모는 다음 새 배치 때 전달한다.

### 메모 저장

| 컬렉션 | 문서 | 인덱스 | 쓰기 |
|---|---|---|---|
| `memos` | `{_id: string, schemaVersion: 1, recipientId, senderId, senderName, sentAt: Date, text: string}` | `{recipientId:1, sentAt:1, _id:1}` | `insertOne`·`deleteMany({recipientId, _id: {$in: ids}})`, 즉시 await |

- 경계 스키마는 구조와 길이(본문 1~80바이트, 이름 1~40자)만 보고 금지 문자는 보지 않는다(#338). 본문 폭은 우편과 함께 쓰는 `legacyBytesSchema`(`packages/shared/src/protocol/legacyText.ts`)가 본다. 송출 때 `toMemoView`가 다시 정규화한다.
- 필터에는 서버가 만든 `recipientId`·`senderId`와 `_id` 목록만 넣는다.
- 상한: 쓰기는 받는 사람당 20건(`MEMO_INBOX_MAX`, 받는 사람별 차례로 정확히 지킨다), 그중 같은 보낸이는 5건(`MEMO_PER_SENDER_MAX`, 캐릭터 id 기준이고 자기 자신에게 남기는 메모도 센다), 읽기 40건(`MEMO_READ_LIMIT`, 차례가 생기기 전에 넘친 메모도 전달하려고 두 배로 둔다), 본문 80바이트(`MEMO_LINE_MAX_BYTES`).
- 삭제된 캐릭터 앞 메모는 정리하지 않는다.

### 메모 입력란·표시

`interpretCommandLine`이 `handlerName === 'memo'`일 때 동사 앞 원문(`chatHeadOf`)과 함께 부른다. 본문의 대소문자가 소문자화된 토큰에는 없기 때문이다.

| 순서 | 판정 | 결과 |
|---|---|---|
| 1 | 인자 2개 미만 | 로컬 거부(W1) |
| 2 | 받는 사람 = 첫 인자에서 서수를 버리고 이름 금지 문자를 지운 뒤 64자로 자른 값. 비면 | 로컬 거부 "그런 사용자는 없습니다." |
| 3 | 본문 = 원문의 첫 공백 뒤를 `normalizeChatText`로 정규화하고 80바이트로 자른 값 | `memo:write{recipient, text}`(빈 본문도 보낸다) |

- 80바이트 절단은 W4 판정을 바꾸지 않는다. 이름이 1바이트 이상이라 잘린 본문은 반드시 80바이트를 넘어 거부된다.
- 본문은 원본처럼 줄의 첫 공백 뒤다. `철수#안녕 하세요 메모`의 본문은 `하세요`, `2 철수 안녕 메모`의 본문은 `철수 안녕`이다.
- 표시는 메모마다 머리줄(W8, `Asia/Seoul` `ctime`)과 본문줄(W9) 두 줄이고 메모 사이에 빈 줄이 없다. `GameLogRow`가 `memo:delivered`의 줄바꿈을 보존한다.

### 메모 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 저장 단위 | 받는 사람 이름 파일에 덧붙임 | 문서 하나, 받는 사람 `_id` 참조. 이름이 경로에 닿지 않는다 |
| 빈 본문 거부 | 파일을 먼저 만들고 닫지 않는다 | 판정을 마친 뒤 삽입한다 |
| 상한 | 없음 | 받는 사람당 20건, 그중 같은 보낸이는 5건, 읽기 40건 |
| 길이 판정 | 이름 뒤 연속 공백·서수·앞 공백까지 센다 | 이름 폭 + 1 + 정규화한 본문 폭 |
| 앞 공백 줄 | 본문에 받는 사람 이름이 들어간다 | 줄을 trim하므로 들어가지 않는다 |
| 본문 문자 | 원문 그대로(제어문자·ANSI 포함) | `normalizeChatText` |
| 전달 경쟁 | 보여 주기와 지우기 사이에 덧붙은 메모 유실 | 보낸 `_id`만 지운다. 드물게 중복 |
| 색 | 노란색 | 없음 |
| 접속 실패 기록 | `log_fl`(`misc.c:602-630`)이 같은 파일에 쓴다 | 옮기지 않는다 |
| 시각 | 서버 현지 `ctime` | UTC 저장, `Asia/Seoul`로 그린다 |

### 메모 알려진 한계

- **보낸 뒤의 유실**: `sendToCharacter`의 `true`는 소켓에 넘겼다는 뜻이고 도착했다는 뜻이 아니다. 넘긴 뒤 콜백으로 오는 비동기 전송 오류와 네트워크 유실은 여전히 알 수 없어 그 메모는 보이지 않은 채 지워진다. 막으려면 클라이언트의 수신 확인이 필요하고 와이어가 바뀐다.
- **재연결**: 끊긴 세션의 재연결은 새 배치가 아니라 메모를 다시 보내지 않는다. 버려진 송신으로 남은 메모는 그다음 새 배치 때 전달된다.
- **단일 프로세스 전제**: 메모함 상한은 메모를 넣는 게임 서버가 한 프로세스라서 정확하다. 배포할 때 옛 서버와 새 서버가 잠시 함께 돌면 그동안은 20건을 넘을 수 있다. 서버를 둘 이상 돌리게 되면 저장 계층에서 막아야 한다.
- **응답이 오지 않는 DB**: DB가 답하지 않으면 같은 받는 사람에게 남기려는 다른 사람도 그 응답을 기다리고, 기다리는 동안 다른 메모도 남기지 못한다. 읽기는 저마다 30초에 끊겨 DB 오류로 답하고 다음 차례로 넘어간다([`persistence.md`](persistence.md) 「읽기의 시간 제한」). 저장에는 제한이 없다. 다시 접속해도 풀리지 않고, 저장이 끝나거나 서버를 다시 시작해야 풀린다. 다른 받는 사람의 차례에는 영향이 없다. 저장이 오류로 끝났는데 DB에는 뒤늦게 반영되면, 그 사이 개수를 센 다음 사람 때문에 상한을 넘을 수 있다.
- **여러 캐릭터**: 보낸이별 상한은 캐릭터 단위다. 한 사람이 캐릭터를 네 개 이상 쓰면 남의 메모함을 채울 수 있다. 한 계정이 캐릭터를 다섯까지 가지므로 계정 하나로도 된다.
- **접속 추론**: 한 사람 앞에 5건을 쌓아 둔 보낸이는 거부가 풀리는 것을 보고 받는 사람이 그 사이 접속했음을 알 수 있다. 접속 목록에 보이지 않는 사람도 같다. 거부가 풀린 시도는 메모를 한 건 남긴다.
- **읽지 못하는 문서**: 경계 스키마에 맞지 않는 `memos` 문서가 한 건이라도 있으면 그 받는 사람의 전달 전체가 실패하고, 사용자가 비울 방법이 없다. 쓰기 전에 같은 스키마로 검증하므로 지금은 생기지 않지만, 스키마 버전이나 상한을 바꿀 때는 기존 문서를 옮기거나 지운다.

### 메모 결정

| 항목 | 결정 | 근거 |
|---|---|---|
| 범위(D1·D8·D9) | 남기기와 접속 때 전달만 옮긴다. 실시간 알림·읽기·개별 삭제·접속 실패 기록은 없다 | 원본 메모 기능의 전부다. 포트 인증에는 캐릭터 암호 흐름이 없다 |
| 판정 순서·원본 결함(D2·D10) | 원본 순서와 문구를 지키고, 빈 파일·기술자 누수·무응답은 재현하지 않는다 | 파일 I/O 결함은 문서 단위 저장이 없앤다 |
| 저장 모델(D3) | 새 `memos` 컬렉션, `mails`와 공유하지 않는다 | `편지삭제`가 메모까지 지우고, 우편 스키마를 바꿔야 한다 |
| 상한(D4) | 받는 사람당 20건, 같은 보낸이 5건, 읽기 40건, 본문 80바이트. 받는 사람당 상한을 먼저 보고, 자기 자신에게 남기는 메모에도 예외를 두지 않는다 | 원본은 디스크를 끝없이 채울 수 있었다. 20건·40건은 우편과 맞추고 80바이트는 원본(W4)이다. 보낸이별 상한이 없으면 한 사람이 20건을 채워 다른 사람의 메모를 막는다. 5건이면 다 채우는 데 네 명이 필요하고, 짧은 용건을 나눠 적기에 충분하다. 받는 사람당 상한이 먼저라야 메모함이 찼을 때의 거부 문구가 그대로다. 자기 메모로 메모함을 채워도 다른 사람의 메모를 막는 것은 같다 |
| 길이 판정(D5) | 서버가 판정하고 입력란은 자르기만 한다 | "없는 사람 + 긴 본문"이 원본처럼 W3으로 끝나야 한다 |
| 정규화(D6) | 입력란·서버·송출이 `normalizeChatText`를 쓰고 저장은 구조·길이만 본다 | 한 줄 본문이라 채팅과 같은 규칙이 맞다 |
| 전달(D7) | 보낸 `_id`만 지우고, 소켓에 넘기지 못했으면 남긴다. 버린 것은 `safeSend`가 결과로 알린다 | 드문 중복이 유실보다 낫다. 호출부가 소켓 상태를 따로 보면 버퍼 상한 규칙이 두 곳에 생긴다 |
| 색(D11) | 옮기지 않는다 | 이벤트 로그에 행별 색 갈래가 없다 |
| 와이어(D12·D13) | 새 `memo:` 이름과 새 파일 두 개. 번호는 [`transport-protocol.md`](transport-protocol.md)가 담당한다 | `commands.ts`·`events.ts`가 800줄 상한에 가깝다 |
| 주입(D14) | `MemoStore`에 이름 조회를 함께 두고 묶음의 선택 필드로 넘긴다 | 필드 하나로 등록과 미등록이 갈린다 |
| 알림 사슬(D15) | `withMailNotice` 한 곳에서 메모 → 편지 순서로 돌린다 | 따로 감싸면 저장소 응답 순서에 따라 편지 알림이 먼저 올 수 있다 |
| 문서 위치(D16) | 이 문서에 절을 두고 `mail.md`에는 한 줄만 둔다 | 명령 범위가 #346이다 |
| 입력란(D17) | 진입점 분기로 원문을 넘긴다 | 본문 대소문자 보존 |
| 보낸이 이름의 송출(#392) | 우편과 같은 함수로 정리하고 와이어도 이름 금지 문자를 거부한다 | 규칙보다 먼저 저장된 이름이 있을 수 있다. 메모만 그대로 보내면 양방향 서식 문자 같은 것이 화면에 나온다. 저장 스키마는 좁히지 않는다 |
| 레인(D18) | 메모 전용 직렬 레인 | 같은 보낸이의 상한 판정·삽입 경쟁을 없애고, 우편 대기열 포화와 떼어 둔다 |
| 받는 사람별 차례(#356) | 우편과 같은 도구로 상한 판정과 저장을 묶는다. 트랜잭션이나 카운터 문서는 쓰지 않고 대기 수도 제한하지 않는다 | 레인은 보낸이로 나뉘어 서로 다른 보낸이를 막지 못한다. 근거는 [`mail.md`](mail.md)의 OQ2와 그다음 행과 같다 |

### 메모 테스트 위치

| 파일 | 고정하는 것 |
|---|---|
| `packages/shared/src/protocol/memoCommands.test.ts`·`.property.test.ts`·`memoEvents.test.ts` | 스키마 경계, 원문 문구, 80바이트 절단이 W4 판정을 바꾸지 않음(property) |
| `packages/server/src/repo/memoRepository.test.ts` | 실 Mongo: 인덱스, 검증, 정렬·한도, 받는 사람·보낸이별 건수, 목록의 `_id`만 삭제 |
| `packages/server/src/memo/memoService.test.ts`·`.senderName.test.ts`·`.property.test.ts`·`memoStore.test.ts` | 판정 순서, 상한 19/20건, 보낸이별 상한 4/5건, 두 상한의 순서와 거부면 삽입 0회(property), 동시에 남겨도 두 상한을 넘지 않음(property), 송출 정규화, 보낸이 이름 정리 |
| `packages/server/src/ws/memoDeps.test.ts`·`handlers/memo.test.ts`·`router.memo.test.ts` | 조립, 레인 포화·저장소 오류·라이브 없음, 잇단 두 명령의 보낸이별 상한, 묶음이 있을 때만 등록 |
| `packages/server/src/ws/memoNoticeWiring.test.ts`·`mailNoticeWiring.test.ts` | 보낸 뒤 삭제, 끊긴 소켓이나 버려진 송신이면 남김, 끝난 배치의 편지 조회 생략, 메모 → 편지 순서, 실패 격리 |
| `packages/server/src/ws/placementTokens.test.ts`·`mailNoticeWiring.tokens.test.ts` | 배치마다 다른 토큰, 메모 전달과 편지 조회가 어떻게 끝나도 토큰이 남지 않음, 나갔다 다시 들어와도 알림 한 번 |
| `packages/server/src/ws/memoLiveWorld.integration.test.ts` | 실소켓·실 Mongo: 남기기 → 접속 전달 → 삭제 → 재접속 때 없음, 접속 중 대상, 거부. 소켓 없이 실 Mongo: 서른 명이 한꺼번에 남겨도 20건 |
| `packages/client/src/commandLine/interpretMemoCommand.test.ts`·`.property.test.ts` | 로컬 거부, 원문 본문 읽기, 정규화·절단 |
| `packages/client/src/components/describeMemoEvent.test.ts`·`GameLog.memo.test.tsx` | 머리줄·본문줄 원문, 서울 시각, 줄바꿈 보존 |

## 직업전환

수련장(RTRAIN) 방에서 그 방의 직업으로 바꾸고 경험치 100,000을 빼며, 줄어든 경험치에 맞게 레벨을 내린다(원본 `change_class` `command7.c:1111-1148`, 확정 `chg_class_main` `:1149-1174`, 예/아니오 대화 `change_class_ok` `:1175-1196`). 바뀌는 필드(`class`·`experience`·`level`·`stats`·`hpCurrent`·`mpCurrent`·`upDmg`)는 모두 캐릭터 스키마에 있어 저장 스키마를 바꾸지 않는다. 원본의 줄 입력 확인(PREADI)은 대장간과 같은 composer 갈래가 맡고, 서버는 대화 상태 없이 확정 명령 때 게이트를 다시 본다.

### 구성 요소

| 구성 요소 | 위치 |
|---|---|
| 명령 스키마 `classChangeOpenCommandSchema`·`classChangeCommandSchema`, 원문 문구 표 `CLASS_CHANGE_TEXT` | `packages/shared/src/protocol/classChangeCommands.ts` |
| 이벤트 스키마 `classChangeComposingEventSchema`·`classChangedEventSchema` | `packages/shared/src/protocol/classChangeEvents.ts` |
| 순수 판정·적용 `CLASS_CHANGE_EXP_COST`(100,000)·`CLASS_CHANGE_MAX_CLASS`(8), `trainingRoomClass`, `judgeClassChange`, `applyClassChange` | `packages/server/src/progression/classChange.ts` |
| 핸들러 `createClassChangeHandler`·`ClassChangeHandlerDeps` — 두 타입을 한 팩토리가 가른다 | `packages/server/src/ws/handlers/classChange.ts` |
| 등록 | `router.ts`의 `classChange?` 묶음(있을 때만 두 타입 등록), `commandRegistryDeps.ts`의 `classChange: wiring.trainDeps` 1줄(연마 deps를 참조 그대로) |
| 입력란 | `interpretCoreVerbCommand.ts`의 `'change_class'` 갈래, `interpretCommandLine.ts` `HANDLERS` 1행 |
| composer 갈래 `classChangeComposerBranch`·`startClassChangeComposer` | `packages/client/src/commandLine/composerClassChange.ts`, 표 등록은 `composer.ts` |
| 표시 `describeClassChangeEvent` | `packages/client/src/components/describeClassChangeEvent.ts` |

### 원본 판정 표

진입(`change_class`)

| # | 원본 | 판정·동작 | 원문 / 포트 |
|---|---|---|---|
| C1 | command7.c:1119-1124 | 실명(PBLIND) — 수련장 판정보다 먼저 | "당신은 눈이 멀어 직업전환을 할 수 없습니다!" |
| C2 | command7.c:1125-1128 | 방에 RTRAIN(3) 없음 | "이 곳은 수련장이 아닙니다!" |
| C3 | command7.c:1129-1133 | 새 직업 = 방 비트 RTRAIN+1·+2·+3을 MSB부터 읽은 값 + 1(늘 1~8) | `trainingRoomClass` |
| C4 | command7.c:1134-1137 | 직업이 8 초과(무적 9·초인 10·운영자 11·관리자 12) — 같은 직업 판정보다 먼저 | "당신은 직업전환을 할 수 없는 직업을 갖고 있습니다." |
| C5 | command7.c:1138-1141 | 새 직업 == 지금 직업 — 경험치 판정보다 먼저 | "직업전환을 하려면 자신이 수련하는곳에서는 할 수 없습니다." |
| C6 | command7.c:1142-1145 | 경험치 100,000 미만 | "직업전환을 하려면 경험치 10만이 필요합니다." |
| C7 | command7.c:1146 → :1181-1187 | 통과하면 질문 두 줄을 내고 PREADI를 켠다 | C6 문구(첫 줄) + "정말로 직업전환을 하시겠습니까?(예/아니오)" |

확인·확정(`change_class_ok`·`chg_class_main`)

| # | 원본 | 판정·동작 | 원문 / 포트 |
|---|---|---|---|
| K1 | command7.c:1190 | 줄이 `예`로 **시작**하면 확정(`strncmp(str,"예",2)`) — `예스`·`예아니오`도 확정, 앞 공백·빈 줄은 취소 | composer `line.startsWith('예')` |
| K2 | command7.c:1193-1194 | 취소 | "직업전환이 되지 않았습니다" (마침표 없음) |
| K3 | command7.c:1158-1162 | 새 직업을 **지금 방**의 비트로 다시 계산(원본은 게이트를 다시 보지 않는다) | 서버가 확정 때 지금 방에서 계산, 게이트도 다시 본다 |
| K4 | command7.c:1163 | `experience -= 100000`(하한 없음) | `applyClassChange` — 경험치가 100,000 미만이면 계산 전에 `RangeError` |
| K5 | command7.c:1164 | `class = new_class` | 〃 |
| K6 | command7.c:1165-1167 | `exp_to_lev(experience)`보다 높은 동안 `down_level` — 직업을 바꾼 **뒤** 내리므로 새 직업의 `class_stats`·`level_cycle`을 쓴다 | `expToLevel`·`downLevel` 반복 |
| K7 | command7.c:1168 | 본인 | "당신의 직업이 전환되었습니다." |
| K8 | command7.c:1169-1172 | PFAMIL이면 패거리 명단 갱신(`edit_member`) | 갱신하지 않는다. 명부가 읽을 때마다 현재 직업을 쓴다([`family-guild.md`](family-guild.md)) |

- 레벨·금화·성향·은신·전투·대기 검사가 없고 은신을 풀지 않는다. 방 관찰자 통지·전 서버 공지도 없다. 금화를 쓰지 않는다.
- 강등(`down_level`, `player.c:820-848`)은 레벨당 `level--`, PUPDMG(잠력격발)를 끄고(`player.c:826-831`), 강등 전 레벨이 4의 배수면 `level_cycle[새 직업]`의 능력치 하나를 1 뺀다(`player.c:838-846`). 포트 `downLevel`이 같은 규칙이고 현재 체력·도력은 새 최대치로 클램프한다(풀회복이 아니다).

### 수련장 실데이터

`data/world/rooms.json` 2341방 중 RTRAIN 방은 8개이고 직업 1~8이 한 번씩 나온다. `packages/server/src/progression/classChange.realData.test.ts`가 고정한다.

| 방 | 이름 | 직업 |
|---|---|---|
| 1019 | 자객객잔 | 1 자객 |
| 1015 | 국술관 | 2 권법가 |
| 1036 | 영불사 | 3 불제자 |
| 1017 | 검무관 | 4 검사 |
| 1034 | 도선관 | 5 도술사 |
| 1053 | 연무관 | 6 무사 |
| 1038 | 포도청 | 7 포졸 |
| 1055 | 도귀당 | 8 도둑 |

경험치 곡선에서 100,000은 레벨 37 문턱이다. 경험치 100,000인 레벨 37 캐릭터는 전환 뒤 경험치 0·**레벨 1**, 120,000이면 25, 200,000이면 37, 1,000,000인 레벨 62는 61, 5,000,000인 레벨 90은 90(변화 없음)이다.

### 순수 규칙 — `progression/classChange.ts`

```text
trainingRoomClass(room)              // C3. RTRAIN 여부는 보지 않는다(확정 때 원본이 다시 보지 않는다)
judgeClassChange(char, room, flags)  // C1 → C2 → (C3) → C4 → C5 → C6.
  → { ok: false, reason: 'blind' | 'not-training-room' | 'class-locked' | 'same-class' | 'insufficient-exp' }
  | { ok: true, newClass }
applyClassChange(char, newClass, now)  // K4·K5, K6 강등 루프, 마무리 클램프
```

- `judgeClassChange`는 입력을 바꾸지 않고 `applyClassChange`는 새 `Character`를 돌려준다. 마킹·register는 핸들러가 한다. `flags`는 호출자가 `composeCharacterFlags`로 합성한 hex이고 PBLIND만 읽는다.
- `applyClassChange`는 경험치가 `CLASS_CHANGE_EXP_COST` 미만이면 계산을 시작하기 전에 `RangeError`를 던진다. 음수 경험치가 저장되지 않게 하는 전제 검사이고, 핸들러는 판정(C6)을 통과한 뒤에만 부르므로 사용자가 보는 동작은 같다(#380).
- 강등 루프는 `level > expToLevel(experience)`에서만 돌아 `downLevel`의 전제(`level >= 2`)를 늘 만족한다.
- 마무리로 `hpCurrent`·`mpCurrent`를 새 직업의 유효 최대치로 클램프한다(올리지 않는다). 강등이 없어도 최대치가 새 직업 식으로 바뀌기 때문이다. 활성 잠력격발이 남아 있으면 유효 최대치(+100) 기준이라 보너스를 지우지 않는다.
- `trainingRoomClass`는 `train.ts`의 수련 직업 비트 해석과 같은 사상이다. `train.ts`는 고치지 않고 property 테스트가 같음을 고정한다.

### 와이어

```text
progress:classChangeOpen { id? }   // 진입 판정 C1~C6, 통과하면 progress:classChangeComposing
progress:classChange     { id? }   // 확정 — 게이트를 지금 방에서 다시 본 뒤 적용
progress:classChangeComposing {} · progress:classChanged {}   // 본인 상태 이벤트(correlationId 없음)
```

- 두 명령 모두 인자가 없다. 새 직업은 서버가 정한다 — 직업을 받으면 조작 프레임으로 다른 직업을 고를 수 있다.
- 거부는 `error{rule_rejected, 원문, correlationId: id}` 1건이고 상태를 바꾸지 않는다. 확정 성공 응답 순서는 `progress:classChanged` → `character:stats`다. `progress:classChanged`에는 직업 값이 없고, 새 직업은 뒤따르는 `character:stats`의 `class`로 안다.
- 클라이언트 분류: `CLEARS_TRANSIENT_ERROR`는 두 이벤트 true, `COMBAT_LOG_TYPES`는 둘 다 false다.
- 판별 union variant를 더해 프로토콜 번호를 올렸다. 번호는 [`transport-protocol.md`](transport-protocol.md)가 담당한다.

### 서버 흐름

deps `ClassChangeHandlerDeps`는 `liveRegistry`·`resolveRoom`·`combatRegistry`·`markCharacterDirty`·`now`이고 연마 deps에서 `announce`만 뺀 모양이다. 난수·은신 해제·방 송신·대기 저장소는 없다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | `now` 1회 → 라이브 조회·방 해석(없으면 `error{internal}`) | — |
| 1 | 입력 = 등록 전투상태가 있으면 `applyVitals(live.character, 등록 상태)`, 없으면 `live.character`. 플래그 = `composeCharacterFlags(입력, now)` | — |
| 2 | `judgeClassChange` 거부 → `error{rule_rejected, 원문}` 1건 | :1119-1145 |
| 3(열기) | 통과 → `progress:classChangeComposing` 1건. 상태·마킹 불변 | :1146·:1181-1187 |
| 3(확정) | `applyClassChange(입력, newClass, now)` — 새 직업은 지금 방에서 다시 계산 | :1158-1167 |
| 4(확정) | `commitRefreshedCharacter(deps, live, 결과, now)` — (등록 전투상태가 있을 때) 재조립(던지면 라우터가 `error{internal}`로 격리, 문서·전투상태 불변) → hp·mp 동기 → register → `markCharacterDirty` 1회 | — |
| 5(확정) | 본인 `[progress:classChanged, characterStatsEvent(결과, now)]` | :1168 |

착용 아이템은 그대로 둔다(착용 직업 제한은 착용 시점에만 본다). 주문 지식·계열 숙련·자기 강화 기술 상태·일일 카운터·금화·성향은 바꾸지 않는다. 명중표·최대치가 직업에서 파생되므로 전투상태 재조립이 필요하다. 마킹은 캐릭터 문서 1회라 [`save-policy.md`](save-policy.md) 마킹 순서 표에 따로 행을 두지 않는다(연마와 같다).

### 입력란·composer·표시

**입력란** — `interpretCoreVerbCommand('change_class', parsed)`가 인자와 무관하게 `progress:classChangeOpen`을 보낸다(원본이 `cmnd`를 읽지 않는다). 로컬 거부가 없다. `HANDLERS` 행은 `['train', …]` 바로 뒤다.

**composer `classChange` 갈래** — 상태 `{kind: 'classChange'}` 하나(단계 없음).

| 상태 | 입력 | effect | 다음 |
|---|---|---|---|
| idle | `progress:classChangeComposing` 수신 | — | `classChange` |
| `classChange` | `예`로 시작 | send `progress:classChange{}` | idle |
| `classChange` | 그 밖(빈 줄, 앞 공백 뒤 `예` 포함) | notice "직업전환이 되지 않았습니다" | idle |

자리표시는 `": "`(원본 프롬프트 끝), hint는 `''`다 — 질문 두 줄은 `progress:classChangeComposing` 로그 행에 한 번 나온다. 새 시작 이벤트가 진행 중 갈래를 덮고 연결·세션이 바뀌면 idle로 돌아가는 규칙은 `useComposer` 공통이다([`mail.md`](mail.md) §composer 계약).

**표시** — 원문의 앞뒤 줄바꿈과 프롬프트 끝 `": "`는 버리고 두 줄은 공백 하나로 잇는다. `progress:classChangeComposing`은 "직업전환을 하려면 경험치 10만이 필요합니다. 정말로 직업전환을 하시겠습니까?(예/아니오)", `progress:classChanged`는 "당신의 직업이 전환되었습니다."다. 거부 원문 5개·질문·취소·성공 문구의 단일 출처는 `CLASS_CHANGE_TEXT`이고, 서버 거부 사유 → 문구 사상은 `Record`로 빠짐없이 강제한다. 원본의 빨간색(ANSI)은 옮기지 않는다.

### 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 확정 때 게이트 | 다시 보지 않는다. 대화 중 소환 등으로 수련장 밖에 있으면 직업 1(자객)이 되고, 경험치가 줄었으면 음수가 된다 | C1~C6을 지금 방·문서로 다시 보고 거부한다. 새 직업은 원본처럼 지금 방에서 계산한다 |
| 대화 중 다른 행동 | PREADI 동안 명령을 받지 않는다 | 입력란은 composer가 잡지만 버튼 줄의 `도망`과 방 패널 버튼은 composer를 거치지 않는다(대장간과 같다) |
| 최대 체력·도력 | 저장값. 강등 때 새 직업 증가분을 빼고, 강등이 없으면 옛 직업 최대치가 다음 레벨업까지 남는다 | `class`·`level` 닫힌 식이라 그 자리에서 새 직업 식이 된다. 원본도 다음 레벨업에서 같은 식으로 맞추므로 도착점이 같다 |
| 강등 회복 | `down_level`이 체력·도력을 최대치로 채운다 | `downLevel`은 새 최대치로 클램프만 한다. 강등이 없어도 새 최대치로 클램프한다 |
| 미뤄진 강등 | 사망이 `down_level`로 레벨을 맞춰 두므로 `level == exp_to_lev(exp)` | 사망이 레벨을 유지해 `expToLevel(exp) = level-1`일 수 있다. 전환이 원본 식(`while level > n`)을 그대로 써 그 1레벨도 함께 내려간다 |
| 패거리 명단 | PFAMIL이면 `edit_member`로 직업 갱신 | 갱신하지 않는다. 명부가 읽을 때마다 현재 직업을 쓴다 |
| 확인 질문 줄 | 두 줄 + 프롬프트 `": "` | 로그 한 행(두 문장을 공백으로 잇고 `": "`는 입력란 자리표시) |
| 색 | 실명 거부가 빨간색 | 색 없음 |

### 결정

| 항목 | 결정 | 근거 |
|---|---|---|
| 스키마 | 캐릭터 저장 스키마를 바꾸지 않는다 | 바뀌는 필드가 모두 기존 필드이고 `class`는 `z.int()`다 |
| 최대치 | 원본의 저장 `hpmax` 증감을 재현하지 않고 닫힌 식이 새 직업 기준으로 바로 계산한다 | 포트는 최대치를 저장하지 않는다. 재현하려면 최대치 저장 필드가 필요하다 |
| 강등 | 직업을 먼저 바꾸고 `expToLevel`보다 높은 동안 `downLevel`을 반복한다 | 원본 K5·K6 순서라 능력치 감소가 새 직업 `level_cycle`을 쓴다 |
| 현재 체력·도력 | 강등의 클램프 뒤 새 유효 최대치로 한 번 더 클램프, 올리지 않는다 | 포트 레벨 변화의 공통 규칙(재생이 채운다). 활성 잠력격발은 보너스를 지우지 않는다 |
| 확인 대화 | composer 갈래가 `예` 확인을 받고 서버는 대화 상태가 없다. 확인 인자 방식은 쓰지 않는다 | 포트의 PREADI 대응이 composer다. 경험치가 모자란 사람에게 질문 전에 거부하는 순서(C6 → C7)를 지키려면 진입 명령이 따로 있어야 한다 |
| 확정 재검사 | 확정이 C1·C2·C4·C5·C6을 지금 상태로 다시 본다 | `도망`이나 방 패널 버튼으로 대화 중 이동할 수 있고 조작 프레임도 막아야 한다 |
| 새 직업 결정 | 확정 명령에 직업을 싣지 않고 서버가 지금 방에서 정한다 | 원본도 확정 때 방에서 다시 계산한다(:1158-1162) |
| 영속·라이브 | `commitRefreshedCharacter` — 재조립 → register → `markCharacterDirty` 1회 | 연마와 같은 캐릭터 한 문서 경로 |
| deps | 연마 deps를 참조 그대로 싣는다 | 같은 원재료다. 새 조립 파일이 필요 없다 |
| 착용 아이템 | 그대로 둔다. 다시 검사하거나 벗기지 않는다 | 원본이 검사하지 않고 포트도 착용 시점에만 본다 |
| 와이어 파일 | 명령·이벤트를 새 파일 두 개에 둔다 | `commands.ts`·`events.ts`가 800줄 상한에 가깝다 |
| 확인 판정·문구 | `line.startsWith('예')`, 취소 문구의 마침표 없음·"수련하는곳에서는" 띄어쓰기 등 원문 그대로 | 완료 기준이 원본 판정·문구다 |
| 패거리 명단 | 옮기지 않는다 | 명부가 읽을 때마다 캐릭터 문서의 직업을 써서 갱신할 것이 없다([`family-guild.md`](family-guild.md)) |

### 테스트 위치

| 파일 | 고정하는 것 |
|---|---|
| `packages/shared/src/protocol/classChangeCommands.test.ts`·`classChangeEvents.test.ts` | strict 형태, 여분 키 거부, 원문 문구 |
| `packages/server/src/progression/classChange.test.ts`·`.property.test.ts`·`.realData.test.ts` | 원본 줄 번호 대조 표(C1~C6·K4~K6), 경계, 적용 불변식(property), 수련 비트 해석과 같음, RTRAIN 8방 |
| `packages/server/src/ws/handlers/classChange.test.ts`·`.property.test.ts`·`.markOrder.test.ts` | 판정 순서·응답·재검사, 전투 중 전환의 체력·도력 한도와 전투상태의 직업·레벨, 거부면 register·마킹 0회(property), 재조립 → register → 마킹 1회 순서 |
| `packages/server/src/ws/router.classChange.test.ts` | 묶음이 있을 때만 두 타입 등록 |
| `packages/server/src/ws/classChangeLiveWorld.integration.test.ts` | 실소켓: 열기 → 확정 → 같은 세션 반영 → 저장·재접속, 같은 직업 거부, 열지 않은 확정의 게이트 |
| `packages/client/src/commandLine/interpretCoreVerbCommand.test.ts`·`interpretCommandLine.changeClass.property.test.ts` | `직업전환` → 열기 명령, 인자 무시 |
| `packages/client/src/commandLine/composerClassChange.test.ts`·`.property.test.ts`·`composer.test.ts` | `예` 시작 확정·취소, 표 구조 |
| `packages/client/src/components/describeClassChangeEvent.test.ts` | 두 문구 원문 |

## 칭호·묘사

칭호는 직업·레벨로 정해지는 칭호(`lev_title`)를 사용자가 고른 문자열로 덮어쓴다(원본 `set_title` `alias.c:322-351`, `clear_title` `alias.c:353-370`). 묘사는 "당신은 ○○서 있습니다."의 ○○ 자리에 들어가는 짧은 문구다(원본 `description` `command12.c:463-498`). 원본은 칭호를 줄임말 파일의 둘째 구획에, 묘사를 캐릭터 구조체에 두었다. 포트는 둘 다 캐릭터 문서의 선택 필드로 두고, 원본이 칭호·묘사를 그리던 화면(누구·사용자검색·건강·정보·봐)에 싣고, 칭호는 왼쪽 패널이 보는 `character:stats`에도 싣는다(#459).

### 구성 요소

| 구성 요소 | 위치 |
|---|---|
| 상한 `TITLE_MAX_BYTES`(78)·`DESCRIPTION_LINE_MAX_BYTES`(31)·`DESCRIPTION_MAX_BYTES`(28)·`DESCRIPTION_STORE_MAX_BYTES`(79), 원문 문구 표 `TITLE_DESCRIPTION_TEXT`, 와이어 문자열 `playerTitleTextSchema`, 저장 스키마 `storedTitleSchema`·`storedDescriptionSchema`, 명령 스키마 넷 | `packages/shared/src/protocol/titleDescriptionCommands.ts` |
| 이벤트 스키마 `titleEventSchema`·`describedEventSchema` | `packages/shared/src/protocol/titleDescriptionEvents.ts` |
| 칭호 그리기 `TITLE_COLOR_MARKS`·`TITLE_CUT_BYTES`(35)·`renderPlayerTitle`·`displayTitle` | `packages/shared/src/naming/playerTitle.ts` |
| 저장 필드 `title`·`description` | `packages/shared/src/schema/character.ts` |
| 순수 적용·송출 정규화 `setTitle`·`clearTitle`·`setDescription`·`emittedTitle`·`emittedDescription`·`titleField` | `packages/server/src/character/titleDescription.ts` |
| 핸들러 `createTitleDescriptionHandler` — 네 타입을 한 팩토리가 가른다 | `packages/server/src/ws/handlers/titleDescription.ts` |
| 등록 | `router.ts`의 `titleDescription?` 묶음(있을 때만 네 타입 등록), `commandRegistryDeps.ts`의 `titleDescription: wiring.trainDeps` 1줄(수련 deps를 참조 그대로) |
| 표시 채우기 | `infoWhoCommand.ts`(누구·사용자검색)·`infoSheetCommand.ts`(건강·정보)·`infoLook.ts`(봐 자신·사람)·`characterStatsEvent.ts`(왼쪽 패널) |
| 입력란 `isTitleDescriptionHandler`·`interpretTitleDescription(handler, parsed, line)` | `packages/client/src/commandLine/interpretTitleDescriptionCommand.ts` |
| 표시 `describeTitleDescriptionEvent`, 칭호 열, 왼쪽 패널 | `packages/client/src/components/describeTitleDescriptionEvent.ts`, `describeWhoEvent.ts`·`describeStatusSheet.ts`, `StatsPanel.tsx` |

### 원본 판정 표

입력은 SOV `<칭호> 칭호`·`칭호삭제`·`<묘사> 묘사`다. 원본은 소문자화 전 원문 줄(`fullstr`)에서 마지막 공백 앞을 값으로 쓴다.

칭호(`set_title`)·칭호삭제(`clear_title`)

| # | 원본 | 판정·동작 | 원문 / 포트 |
|---|---|---|---|
| T1 | alias.c:329-334 | 동사만이면 지금 칭호를 35바이트에서 잘라 보여 준다 | "당신은 %s %s입니다." (칭호, 이름) |
| T2 | alias.c:335-337 | 동사 앞 원문이 78바이트를 넘으면 거부 | "칭호가 너무 깁니다." — 입력란 로컬 거부 |
| T3 | alias.c:339-342 | 동사 앞 원문을 앞·안쪽·끝 공백까지 그대로 저장 | `setTitle` |
| T4 | alias.c:343-345 | 새 칭호를 35바이트에서 자른 확인 문구 | "당신은 이제부터 %s %s입니다." |
| T5 | alias.c:349 | `paste_command`로 원문 줄 복원 | 포트는 줄을 고치지 않아 대응이 없다 |
| X1 | alias.c:359-363 | 칭호가 없으면 거부 | "칭호가 설정되어 있지 않습니다." — 서버 거부 |
| X2 | alias.c:364-366 | 칭호를 지운다. 인자를 읽지 않는다 | `clearTitle`(`''` 대입) |
| X3 | alias.c:368 | 직업·레벨 칭호로 돌아간 문구, 자르지 않는다 | T4와 같은 틀 |

칭호 그리기(`title_ply`·`ansi_title`)

| # | 원본 | 판정·동작 |
|---|---|---|
| R1 | player.c:954-956 | 고른 칭호가 있으면 직업과 무관하게 덮어쓴다(운영자·관리자도) |
| R2 | player.c:958-961 | 없으면 직업·레벨 칭호(`levelTitle`)이고 자르지 않는다 |
| R3 | alias.c:406-412 | `{` 다음 글자가 `빨 노 파 하 보 녹 흰`이면 두 글자를 먹는다(색 설정이 꺼진 결과) |
| R4 | alias.c:413-417 | 그 밖의 `{`는 그대로 내고 폭에 세지 않는다 |
| R5 | alias.c:419-424 | `}`는 내지 않는다 |
| R6 | alias.c:426-429 | 잘라내기 자리에서는 센 폭 35에서 멈추고 2바이트 글자를 반쪽으로 내지 않는다 |

묘사(`description`)

| # | 원본 | 판정·동작 | 원문 / 포트 |
|---|---|---|---|
| D1 | command12.c:472-479 | 줄 전체 길이를 먼저 잰 뒤 마지막 공백에서 동사를 뗀다 | 입력란 |
| D2 | command12.c:480-485 | 동사만이면 묘사를 지운다 — 길이 판정보다 먼저 | "당신은 서 있습니다." |
| D3 | command12.c:487-490 | **동사를 포함한 줄 전체**가 31바이트를 넘으면 거부 | "묘사가 너무 깁니다." — 입력란 로컬 거부 |
| D4 | command12.c:492-495 | 동사 앞 원문 뒤에 공백 하나를 붙여 저장 | `setDescription` |
| D5 | command12.c:496 | 저장값(끝 공백 포함) 바로 뒤에 `서`가 붙는다 | "당신은 이제부터 %s서 있습니다." |

- 세 명령 모두 실명·전투·직업·레벨 검사, 방 관찰자 통지가 없다.

### 표시 자리

| 자리 | 원본 | 값 | 잘라내기 |
|---|---|---|---|
| 누구 상세 행 끝(압축에는 칭호 열이 없다) | command5.c:479-481 | 칭호 | 35바이트 |
| 사용자검색 `%-20s` | command5.c:527-535 | 칭호 | 없음 |
| 건강 첫 줄 | command4.c:50-51 | 칭호 | 없음 |
| 정보 `[칭  호]` | command4.c:262 | 칭호 | 없음 |
| 칭호 보기·설정 확인 / 칭호삭제 확인 | alias.c:331·344 / alias.c:368 | 칭호 | 35바이트 / 없음 |
| 왼쪽 패널의 직업 옆(`StatsPanel.tsx`) | 없음 — 포트의 화면이다(#459) | 칭호 | 35바이트 |
| 봐(사람·자신) | command2.c:189-192·250-253 | 묘사 | — |
| 건강 마지막 줄 | command4.c:106 | 묘사 | — |

### 저장 필드와 와이어

캐릭터 문서 선택 필드 `title`(원본 바이트 폭 ≤ 78)·`description`(≤ 79, 끝 공백 포함)이다. 키가 없는 경우와 `''`는 없음이고, 지우기는 키 삭제가 아니라 `''` 대입이다(flush가 `$set`만 쓴다). 저장 스키마는 **길이만** 본다 — 금지 집합을 넓혀도 기존 문서 로드가 깨지지 않게 한다(#338). backfill과 `schemaVersion` 변경이 없다.

```text
character:showTitle { id? } · character:setTitle { title, id? } · character:clearTitle { id? }
character:setDescription { description, id? }          // '' = 지우기, 그 밖은 몸통(서버가 붙일 공백은 넣지 않는다)
character:title { change: 'current' | 'set' | 'cleared', name, class, level, title: string | null }
character:described { description }                    // 저장값, '' = 지워짐
info:result 누구 접속자·사용자검색·건강·정보의 title?   // 고른 칭호 원문(색 코드 포함), 없으면 키 없음
```

- 폭은 와이어와 저장 모두 `legacyBytesSchema`(`packages/shared/src/protocol/legacyText.ts`)가 본다. `playerTitleTextSchema`는 폭 ≤ 78, 이름 금지 문자 없음, 공백 아닌 글자 하나 이상이다. 묘사 몸통은 `''` 또는 같은 규칙의 폭 ≤ 28이다. 28은 줄 상한 31에서 가장 짧은 동사 `묘`(2)와 공백(1)을 뺀 값이다.
- 결과는 본인에게만 가는 상태 이벤트라 `correlationId`가 없다. 명령마다 위 둘 가운데 1건이고, 칭호를 바꾼 명령은 그 뒤에 `character:stats`가 따라간다. 거부는 `error{rule_rejected, 원문, correlationId: id}` 1건이다.
- 클라이언트 분류: `CLEARS_TRANSIENT_ERROR`는 두 이벤트 true, `COMBAT_LOG_TYPES`는 둘 다 false, 채널 분류는 `game`이다. 프로토콜 번호는 [`transport-protocol.md`](transport-protocol.md)가 담당한다.

### 서버 흐름

deps는 `TitleDescriptionHandlerDeps`로, 설정 명령의 `OptionsHandlerDeps`(`liveRegistry`·`markCharacterDirty`)에 시각 `now`와 읽기만 하는 전투상태 조회 `combatRegistry.get`을 더한 것이다. 라이브가 없으면 `error{internal}`이다.

| 명령 | 동작 | 원본 |
|---|---|---|
| `showTitle` | `character:title{change:'current'}`. register·마킹 없음 | alias.c:329-334 |
| `setTitle` | 새 문서 register → `markCharacterDirty` 1회 → `change:'set'` → `character:stats` | alias.c:339-345 |
| `clearTitle` | 칭호가 없으면 거부(확정 없음). 있으면 `''` 대입 → register → 마킹 1회 → `change:'cleared'` → `character:stats` | alias.c:359-368 |
| `setDescription` | `''`는 지우기, 그 밖은 몸통 + `' '` → register → 마킹 1회 → `character:described`. 값이 같아도 확정한다 | command12.c:480-496 |

**뒤따르는 `character:stats`**(#459) — 왼쪽 패널은 이 이벤트만 보므로 칭호를 바꾼 응답에 바뀐 칭호를 실어 덧붙인다. 접속 중인 체력·도력의 기준은 전투상태라, 등록돼 있으면 `applyVitals`로 얹은 사본으로 이벤트를 만든다. 확정하는 문서와 전투상태는 바꾸지 않는다. 보기, 거부, 묘사에는 붙이지 않는다.

**송출 정규화** — 저장값에는 금지 문자가 있을 수 있으므로 이벤트를 만들 때 `emittedTitle`·`emittedDescription`이 한 번 더 지우고, 이어진 결합 문자를 셋까지만 남긴다(#304). 칭호는 화면이 색 표지와 `}`를 지우고 그리므로 이들을 건너뛰며 센다. 지운 뒤 공백뿐인 칭호는 없는 것으로 본다. 정보 결과는 `titleField`로 펼쳐 칭호가 없으면 `title` 키를 만들지 않는다. 몬스터 묘사는 바뀌지 않는다.

### 입력란과 표시

`interpretCommandLine`이 세 동사를 원문 줄과 함께 넘긴다. composer는 쓰지 않는다.

- **칭호**: 인자 없음 → 보기. 동사 앞 원문 폭 > 78 → 로컬 거부. 금지 문자를 지운 뒤 공백뿐 → 보기. 그 밖 → 공백까지 그대로 설정.
- **칭호삭제**: 인자와 무관하게 `clearTitle`.
- **묘사**: 줄에 공백 없음 → 지우기. 줄 전체 폭 > 31 → 로컬 거부. 금지 문자를 지운 뒤 공백뿐 → 지우기. 그 밖 → 몸통 설정.

폭은 금지 문자를 지우기 **전**에 잰다. 어떤 줄도 와이어 검증에서 `bad_payload`가 되지 않는다(property로 고정). 문구의 단일 출처는 `TITLE_DESCRIPTION_TEXT`이고 칭호는 늘 `displayTitle(title, class, level, cut)`로 그린다.

### 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 저장 | 칭호는 줄임말 파일을 즉시 다시 쓰고 묘사는 구조체 주기 저장 | 둘 다 캐릭터 문서 write-behind |
| 문자 | 검사 없음 | 입력란이 이름 금지 문자를 지우고 와이어가 다시 막는다. 색 코드·괄호는 막지 않는다 |
| 금지 문자만 남는 입력 | 그대로 저장 | 칭호는 보기, 묘사는 지우기로 처리한다 |
| 색 | 보는 사람의 색 설정에 따라 ANSI 색 | 색 설정이 이식되지 않아 늘 코드를 지운다. 저장은 원문이다 |
| 방 목록 묘사 | 묘사보기(PDSCRP)를 켠 사람에게 점유자마다 묘사 줄(원본 기본은 미설정) | 묘사보기가 이식되지 않아 이름만 싣는다 |
| DM `*상태` | 접속 중인 사람의 칭호 표시(`dm2.c:291`) | DM 상태 명령이 없다 |

색 표지만 넣은 칭호(예: `{빨`)는 빈칸으로 보인다. 이는 원본과 같다.

**되돌림 절차** — 되돌린 빌드의 strict `characterSchema`는 모르는 키를 거부한다. 배포 **전에** 지운다.

```js
db.characters.updateMany(
  { $or: [{ title: { $exists: true } }, { description: { $exists: true } }] },
  { $unset: { title: '', description: '' } },
)
```

### 칭호·묘사 결정

| 항목 | 결정 | 근거 |
|---|---|---|
| 필드 | 줄임말 배열에 섞지 않고 별개 선택 필드로 둔다 | 원본이 같은 파일에 둔 것은 저장 편의일 뿐이다([`command-aliases.md`](command-aliases.md) D16) |
| 금지 집합 | 칭호·묘사 모두 본문 집합보다 좁은 이름 집합 | 칭호는 이름 바로 곁에 찍혀 사칭 경로가 된다 |
| 끝 공백 | 묘사 저장값에 원본처럼 공백 하나를 붙인다 | 봐·건강의 `${description}서 있습니다.` 표시를 바꾸지 않는다 |
| 이벤트 | 칭호 보기·설정·삭제를 이벤트 하나의 `change`로 가른다 | 세 문구가 같은 값을 쓴다 |
| 표시 값 | 서버는 칭호 원문만 싣고 클라이언트가 그린다 | 키가 없는 경우가 직업·레벨 칭호라 기존 결과가 그대로다 |
| 길이 재는 때 | 금지 문자를 지우기 전 원문 폭으로 잰다. 동사 폭은 서버가 모르므로 묘사 와이어 상한은 닿을 수 있는 최대 몸통 28이다 | 원본 T2·D3이 원문 줄로 잰다 |
| 공백만 남는 값 | 입력란이 칭호는 보기, 묘사는 지우기로 바꿔 보낸다 | 정상 입력이 `bad_payload`가 되지 않게 한다(#378과 같은 구멍을 막는다) |
| 색 코드 | 저장은 코드 포함 원문, 표시에서만 지운다 | 색을 나중에 그려도 데이터가 남는다 |
| 표시 범위 | 원본 표시 자리 중 포트에 화면이 있는 곳과 포트의 왼쪽 패널(#459)에 잇는다. 방 목록 묘사는 넣지 않는다 | 묘사보기는 원본 기본값이 미설정이고, 넣으면 방 이벤트 계약이 바뀐다 |
| 영속·deps | 값이 같아도 확정한다. 확정에 쓰는 deps는 설정 명령과 같고, `character:stats`를 만들 시각과 전투상태 조회는 `OptionsHandlerDeps`가 아니라 따로 둔 묶음에 더한다(#459). 설정 명령은 전투상태를 모르는 것이 보장이다. [`save-policy.md`](save-policy.md) 마킹 순서 표에 행을 두지 않는다 | 줄임말·설정과 같은 캐릭터 한 문서 경로다 |
| 연속 공백 | 칭호의 앞·안쪽·끝 연속 공백을 줄이지 않고 원본처럼 그대로 저장한다(#384) | 원본이 원문을 그대로 저장한다. 누구 목록은 칭호를 35바이트에서 자르고 줄바꿈은 금지 문자라 다른 사람의 행을 흉내 낼 수 없다 |
| 확인 줄의 공백 | 칭호·묘사 확인 줄은 `EventLog`의 `MULTILINE_EVENT_TYPES`에 넣어 연속 공백을 보존한다 | 원본이 그대로 찍고(alias.c:344, command12.c:496) 누구·건강·정보·봐 표시도 보존한다 |
| 칭호를 바꾼 뒤의 패널 | 서버가 `character:stats`를 덧붙인다(#459) | 클라이언트가 `character:title`로 패널을 고치면 출처가 둘이 된다 |
| 색 표지만 넣은 칭호 | 막지 않고 빈칸으로 보여 준다. 왼쪽 패널은 직업만 적는다 | 원본과 같은 동작이다 |

### 칭호·묘사 테스트 위치

| 파일 | 고정하는 것 |
|---|---|
| `packages/shared/src/protocol/titleDescriptionCommands.test.ts`·`.property.test.ts`·`titleDescriptionEvents.test.ts` | 폭 경계, strict, 원문 문구, 와이어 값이 저장 스키마도 통과함(property) |
| `packages/shared/src/schema/character.titleDescription.test.ts` | 선택 필드, 길이만 검사 |
| `packages/shared/src/naming/playerTitle.test.ts`·`.property.test.ts` | R1~R6 대조 표, 접두·폭 상한(property) |
| `packages/server/src/character/titleDescription.test.ts` | 적용·송출 정규화, 입력 문서 불변 |
| `packages/server/src/ws/handlers/titleDescription.test.ts`·`.property.test.ts`·`.markOrder.test.ts` | 응답·거부·확정 횟수, 뒤따르는 `character:stats`의 칭호·시각·전투 중 체력과 도력, 바뀐 필드 한정(property), register → 마킹 순서 |
| `packages/server/src/ws/handlers/infoCommand.titleDescription.test.ts` | 누구·사용자검색·건강·정보·봐의 칭호·묘사 값과 키 없음 |
| `packages/server/src/ws/router.titleDescription.test.ts`·`titleDescriptionLiveWorld.integration.test.ts` | `titleDescription` 묶음의 조건부 등록, 실소켓 설정·조회·저장·재접속·삭제와 `character:stats`의 칭호 |
| `packages/client/src/commandLine/interpretTitleDescriptionCommand.test.ts`·`.property.test.ts` | 판정 순서·폭 경계, `bad_payload` 없음(property) |
| `packages/client/src/components/describeTitleDescriptionEvent.test.ts`·`describeWhoEvent.title.test.ts`·`describeStatusSheet.title.test.ts` | 다섯 문구, 칭호 열과 잘라내기 |
| `packages/client/src/components/StatsPanel.test.tsx`·`packages/client/e2e/selfName.spec.ts` | 왼쪽 패널의 칭호, 적지 않는 때, 자르기와 줄바꿈 |
| `packages/client/src/components/GameLog.title.test.tsx` | 칭호·묘사 확인 줄의 연속 공백 보존 |

## 향상

초인(CARETAKER, 직업 10)이 경험치 1억 초과분과 금화로 최대 체력·도력을 영구히 올리거나 능력치 다섯 중 하나를 1 올린다(원본 `buy_states`, `legacy/muhan/src/command11.c:942-1105`). 산 최대치는 캐릭터 문서의 선택 필드 `hpMaxBonus`·`mpMaxBonus`에 쌓이고, 산 능력치는 기존 `stats`에 들어간다.

### 향상 구성 요소

| 구성 요소 | 위치 |
|---|---|
| 명령·대상 열거·단어 표 `STAT_UPGRADE_WORDS`·원문 문구 표 `STAT_UPGRADE_TEXT` | `packages/shared/src/protocol/statUpgradeCommands.ts` |
| 이벤트 `progress:statUpgraded` | `packages/shared/src/protocol/statUpgradeEvents.ts` |
| 공지 kind `statUpgrade` | `packages/shared/src/protocol/chatEvents.ts` |
| 초인 최대치 가산 `resolveHpMax`·`resolveMpMax` | `packages/shared/src/progression/maxResolvers.ts` |
| 순수 규칙 `judgeStatUpgrade`·`applyStatUpgrade`와 비용·상한 상수 | `packages/server/src/progression/statUpgrade.ts` |
| 핸들러·deps 조립 | `packages/server/src/ws/handlers/statUpgrade.ts`·`packages/server/src/ws/statUpgradeDeps.ts` |
| 입력란 | `packages/client/src/commandLine/interpretStatUpgradeCommand.ts` |
| 표시(축하·공지) | `packages/client/src/components/describeStatUpgradeEvent.ts`·`describeSocialEvent.ts` |

### 향상 원본 판정 표

위에서 아래 순서로 판정한다. `amt = (경험치 − 100,000,000) / 1,000,000`(0 쪽 절단)이고 포트 이름은 `units`다.

| # | 줄(`command11.c`) | 판정·동작 | 문구 |
|---|---|---|---|
| U1 | :951-954 | 초인이 아님 — 인자 판정보다 먼저 | "초인만이 가능합니다." |
| U2 | :956-959 | 인자 없음 | `"체력" 과 "도력" 중 어느 것을 올리시려고요?`(안쪽 큰따옴표가 원문이다) |
| U3 | :961-966 | `amt < 1` | "당신의 경험치로는 능력치 향상을 할 수 없습니다." |
| U4 | :968-971 | 금화 < `amt` × 1,000,000 — 능력치·모르는 단어에도 적용 | "당신이 가진 돈으로는 능력치 향상을 할 수 없습니다." |
| U5 | :973-977 | `체력`, 최대 체력 ≥ 2000이고 레벨 < 128 | "더이상은 체력을 올릴수 없습니다." |
| U6 | :978-989 | 경험치·금화 −`amt` × 1,000,000, 최대 체력 +(2·`amt` − 1 + Σ(`mrand(0,3)` + 1)), 체력을 최대치로 채움 | — |
| U7·U8 | :992-1008 | `도력` — U5·U6과 대칭 | "더이상은 도력을 올릴수 없습니다." |
| U9 | :1012-1015 | 능력치 단어, 1억 초과 경험치 < 2,000,000 | "당신의 경험치로는 능력치를 올릴수 없습니다." |
| U10 | :1016-1019 | 그 능력치 > 44 | "더이상 올릴수 없는 능력치입니다." |
| U11 | :1020-1025 | 경험치 −2,000,000, 금화 −1,000,000, 능력치 +1, `mrand(0,1)`이 1이면 최대 체력 +4, 0이면 최대 도력 +3. 현재치는 그대로 | — |
| U12 | :1096-1099 | 그 밖의 단어 | "어떤 능력치를 올리시려고요?" |
| U13 | :1100-1102 | 주사위 4·4·4(셋째 값은 잠력격발 중이 아닐 때만) | — (옮기지 않는다) |
| U14 | :1103 | 전 서버 공지 | `### <이름>님의 능력치가 향상이 되었습니다!` |
| U15 | :1104 | 본인 | "축하합니다! 당신의 능력치가 올랐습니다!" |

U9~U11의 줄 번호는 `힘` 갈래다. `민첩`·`맷집`·`지식`·`신앙심`(:1028-1093)도 판정·비용·문구가 같다. 단어는 정확히 일치해야 한다. 체력·도력은 1억 초과분을 백만 단위로 전부 쓰고 양을 고르는 인자가 없다. 전투·대기·방·은신 판정과 확인 대화가 없고 은신을 풀지 않는다.

### 향상 와이어

```text
progress:statUpgrade  { target?, id? }   // target = hp·mp·strength·dexterity·constitution·intelligence·piety·unknown. 키 부재 = 인자 없음
progress:statUpgraded {}                 // 본인 성공
chat:notice { notice: { kind: 'statUpgrade', name } }
```

- 거부는 `error{rule_rejected, 원문, correlationId: id}` 1건이다. 라이브 미등록은 `error{internal}`이다.
- 클라이언트 분류: `CLEARS_TRANSIENT_ERROR` true, `COMBAT_LOG_TYPES` false, 채널 `game`. 공지는 다른 `chat:notice`와 같은 채널을 탄다.

### 향상 서버 흐름

1. 입력은 등록 전투상태가 있으면 그 체력·도력을 반영한 문서, 없으면 라이브 문서다.
2. `judgeStatUpgrade`가 거부하면 굴림·상태·마킹 없이 끝난다. 최대치 상한(U5·U7)은 잠력격발 +100을 포함한 유효 최대치, 능력치 상한(U10)은 자기 강화 기술을 포함한 유효 능력치로 본다.
3. `applyStatUpgrade`가 새 문서를 만든다. 증가는 가산분과 base `stats`에 쓰고, 체력·도력을 사면 그 현재치를 새 유효 최대치로 채운다. 굴림은 부팅 전투 RNG(`defaultCombatRng`)다.
4. `commitRefreshedCharacter`로 확정한다(재조립 → register → 마킹 1회). 재조립이 던지면 문서는 그대로다.
5. 본인을 뺀 접속자에게 공지하고, 본인에게 공지 → `progress:statUpgraded` → `character:stats` 순으로 답한다.

### 향상 저장

`hpMaxBonus`·`mpMaxBonus`는 0 이상 정수인 선택 필드이고 키가 없으면 0과 같다. 상한은 두지 않는다(원본의 2000 절단은 주석 처리돼 있다). `resolveHpMax`·`resolveMpMax`의 초인 갈래만 800·600에 더하고 다른 직업은 읽지 않는다. 최대치를 쓰는 곳은 모두 이 리졸버를 거치므로 재생·부활·치유·건강 표시가 그대로 따른다.

### 향상 입력란·표시

입력란은 첫 인자만 대상으로 바꾸고(모르는 단어는 `unknown`) 로컬 거부를 두지 않는다. 원본이 직업(U1)을 인자 유무(U2)보다 먼저 보므로 인자가 없어도 서버로 보낸다. `향` 한 글자는 앞 항목 `향로`(이동)로 풀린다.

### 향상 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 최대치 저장 | `hpmax`·`mpmax`에 직접 더한다 | 초인 기본 최대치 + 가산분 필드. 초인은 레벨 127 고정이라 값은 같다 |
| 레벨 경로 | `up_level`이 4의 배수 레벨에서 가산분을 지운다 | 초인은 수련·직업전환이 막혀 그 경로가 없다 |
| 주사위 U13 | 4·4·4를 대입한다. 승급이 이미 4·4·4로 만들어 값은 그대로다(`command7.c:628-630`) | 저장 필드가 없어 옮기지 않는다. 포트 초인의 맨손 주사위는 `class_stats`의 5·5·5이고, 이 차이는 향상과 무관한 기존 차이다([`up-damage.md`](up-damage.md) 비목표) |
| 공지 | `broadcast_all` 한 번이 본인을 포함한다 | 본인 제외 공지 + 본인 응답의 첫 이벤트. 순서는 같다 |
| 굴림 횟수 | 32비트 경험치라 최대 2,047회 | `units`회이고 상한이 없다. 현실 값에서 수천 회다 |
| 줄바꿈·색 | 공지·축하 앞 줄바꿈 | 버린다 |

**되돌림 절차** — 되돌린 빌드의 strict `characterSchema`는 모르는 키를 거부한다. 배포 **전에** 지운다. 산 최대치는 사라지고 산 능력치는 남는다.

```js
db.characters.updateMany(
  { $or: [{ hpMaxBonus: { $exists: true } }, { mpMaxBonus: { $exists: true } }] },
  { $unset: { hpMaxBonus: '', mpMaxBonus: '' } },
)
```

### 향상 결정

| 항목 | 결정 | 근거 |
|---|---|---|
| 저장 | 선택 필드 둘, `schemaVersion` 8 유지, backfill 없음 | 기존 문서가 모두 통과하고 키가 없는 경우가 0과 같다 |
| 가산 위치 | 리졸버의 초인 갈래 한 곳 | 원본 가산분은 초인에게만 생긴다. 소비처를 바꾸지 않는다 |
| 대상 열거 | 모르는 단어를 `unknown`으로 서버에 보낸다 | 경험치·금화(U3·U4)가 모르는 단어(U12)보다 먼저다. 자유 텍스트가 와이어에 없다 |
| 판정 입력 | 상한은 유효 최대치·유효 능력치로 보고, 구입 뒤 현재치도 유효 최대치로 채운다 | 원본은 잠력격발·자기 강화 기술이 저장값을 직접 바꿔 비교값에 가산이 들어 있다 |
| 공지 수신자 | 잡담듣기 거부와 무관하게 모두에게 보낸다 | 원본이 `broadcast_all`이다. 수련 공지와 같다 |
| 영속 | [`save-policy.md`](save-policy.md) 마킹 순서 표에 행을 두지 않는다 | 수련·직업전환과 같은 캐릭터 한 문서 경로다 |

### 향상 테스트 위치

| 파일 | 고정하는 것 |
|---|---|
| `packages/shared/src/protocol/statUpgradeCommands.test.ts`·`statUpgradeEvents.test.ts`·`chatNotice.statUpgrade.test.ts` | strict, 열거·단어 표, 원문 문구 |
| `packages/shared/src/schema/character.statUpgrade.test.ts`·`packages/shared/src/progression/maxResolvers.statUpgrade.test.ts` | 선택 필드 경계, 초인만 가산(property) |
| `packages/server/src/progression/statUpgrade.test.ts`·`.property.test.ts` | U1~U12 대조 표와 경계, 증가량 범위·바뀐 필드 한정(property) |
| `packages/server/src/ws/handlers/statUpgrade.test.ts`·`.property.test.ts`·`.markOrder.test.ts` | 응답·거부·확정 횟수, 재조립 → 마킹 → 공지 순서 |
| `packages/server/src/ws/router.statUpgrade.test.ts`·`statUpgradeLiveWorld.integration.test.ts` | 조건부 등록, 실소켓 구입·공지·저장·재접속 |
| `packages/client/src/commandLine/interpretStatUpgradeCommand.test.ts`·`.property.test.ts` | 단어 변환, `bad_payload` 없음(property) |
| `packages/client/src/components/describeStatUpgradeEvent.test.ts`·`describeSocialEvent.statUpgrade.test.ts` | 축하·공지 문구 |

## 후속 자리

#346의 여덟 동사는 모두 이식됐다. 명명·기억 뒤의 갈래와 기준 절은 아래 표와 같고, 그 아래는 범위 밖으로 남긴 일이다.

| 순서 권장 | 토픽(안) | 동사 | 먼저 정할 점 |
|---|---|---|---|
| 2 | `class-change-command` | 직업전환 | 이식됨 — [§직업전환](#직업전환)이 기준이다 |
| 3 | `title-description-commands` | 칭호, 칭호삭제, 묘사 | 이식됨 — [§칭호·묘사](#칭호묘사)가 기준이다 |
| 4 | `offline-memo-notes` | 메모 | 이식됨 — [§메모](#메모)가 기준이다 |
| 5 | `stat-upgrade-purchase` | 향상 | 이식됨 — [§향상](#향상)이 기준이다 |

- 향상과 칭호·묘사는 `packages/shared/src/schema/character.ts`에 선택 필드를 더했다. 직업전환·메모는 캐릭터 스키마를 바꾸지 않는다.
- **ONAMED 소비처**: 원본에서 ONAMED를 읽는 곳은 `교환`(`trade`, `command10.c:709-712` "교역할 수 있는 물건이 아닙니다.")뿐이다. 포트의 교환도 같은 문구로 거부한다([`item-trade.md`](item-trade.md)).
- 초인의 돌 생성(`update_moonstone`, `update.c:728-748`)과 이름 정렬 재삽입, DM 투명 `(*)` 표지는 범위 밖이다.
- **묘사보기·칭호 색**: 방 목록의 사람별 묘사 줄은 묘사보기(PDSCRP) 설정과 방 표시 묶음(`roomViewShape`) 변경이 필요하고, 칭호 색은 색 설정(PANSIC·PBRIGH)이 필요하다. 둘 다 설정 표를 이식할 때 다룬다.
- **패거리 명단(직업전환 K8)**: 해소됐다. 명부(`familyStore.listRoster`)가 읽을 때마다 캐릭터 문서의 직업을 쓰므로 직업전환이 명단을 갱신하지 않아도 원본 `edit_member`(`command7.c:1169-1172`)와 결과가 같다([`family-guild.md`](family-guild.md)).

## 테스트 위치

| 파일 | 고정하는 것 |
|---|---|
| `packages/shared/src/protocol/chatText.test.ts`(`stripForbiddenNameChars` 블록) | 금지 문자 지우기, 결과에 금지 문자 없음·멱등(property) |
| `packages/shared/src/protocol/renameRememberCommands.test.ts`·`.property.test.ts`·`renameRememberEvents.test.ts` | 스키마 경계(폭 79·80, 금지 문자, 빈 이름, strict), 원문 문구 |
| `packages/server/src/items/renameRemember.test.ts`·`.realData.test.ts` | 원본 줄 번호 대조 표, 새김 경계, 실데이터(OCNAME 14개, 돌 640, 광장, 기억된 돌 6개) |
| `packages/server/src/ws/renameRememberDeps.test.ts` | deps 참조 동일성 |
| `packages/server/src/ws/handlers/renameRemember.test.ts`·`.property.test.ts`·`renameRememberMarkOrder.test.ts` | 판정 순서·응답·관찰자·은신·저장 실패, 바뀐 필드 한정(property), 등록 → 마킹 1회 순서(실 `DirtyTracker`) |
| `packages/server/src/ws/router.renameRemember.test.ts` | 묶음이 있을 때만 두 타입 등록 |
| `packages/server/src/ws/renameRememberLiveWorld.integration.test.ts` | 실소켓: 칵테일 명명·저장·재접속, 빈 돌 기억 저장 값이 실데이터 3630 돌과 같고 `마셔`로 이동, 광장 거부 |
| `packages/client/src/commandLine/interpretRenameRememberCommand.test.ts`·`.property.test.ts` | 원문 재해석·로컬 거부·이름 정규화 |
| `packages/client/src/components/describeRenameRememberEvent.test.ts` | 표시 문구(붙은 이름 포함) |
