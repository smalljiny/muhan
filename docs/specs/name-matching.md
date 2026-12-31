# 이름 매칭 (주문명·대상 해석 + 별칭 `key[3][20]`)

> 사용자가 친 한글 이름을 주문·대상(몬스터·플레이어·아이템)으로 해석하는 오라클 규칙 2종과, 그 규칙이 실데이터에서 동작하는 데 필요한 별칭 파이프라인.

## 개요

라이브 게임 명령은 입력 문자열을 게임 객체로 해석해야 한다. 오라클은 이를 **서로 다른 두 규칙**으로 처리하며, 이 포트는 두 규칙을 각각 순수 함수로 이식한다.

| | 주문명 (`magic1.c:49-70` cast · `163-175` teach) | 대상 (`find_crt`·`find_obj`, `EQUAL` 매크로) |
|---|---|---|
| 규칙 | 완전일치 우선(즉시 확정) → 접두 누적 | **순수 접두만** — 완전일치 특례 없음 |
| 검사 필드 | `koreanName` 1개 | `name` + `keys[0..2]` **4개** |
| 모호할 때 | **거부** | 거부 없음 — **서수로 N번째 선택** |
| 미발견 | `notFound` (호출자가 메시지 담당) | `undefined` |

두 규칙을 한 함수로 합치면 어느 한쪽이 오라클과 어긋나므로 **통합하지 않는다**. 접속자 이름을 찾는 이야기 대상 규칙(`findTellTarget`)은 위 두 규칙과도 다른 세 번째 규칙이다(§이야기 대상 매칭).

별칭 `key[3][20]`이 함께 필요한 이유: 매칭이 접두 전용이라 `strncmp(name, "거미", 4)`는 `작은 거미`에 절대 일치하지 않는다. 별칭 없이 매처만 이식하면 규칙은 맞지만 플레이어가 몬스터를 지목하지 못한다.

## 구조 / 스키마

### 컴포넌트 배치

| 파일 | 레이어 | 역할 |
|---|---|---|
| `shared/src/naming/matchSpellName.ts` | shared | 주문명 규칙 — 완전일치 우선 + 유일 접두 + 모호 거부 |
| `shared/src/naming/matchTarget.ts` | shared | 대상 규칙 — 4필드 순수 접두 + 서수 선택 |
| `server/src/chat/tellTarget.ts` | chat | 이야기 대상 규칙(`findTellTarget`) — 완전 일치 우선 + 등록 순서의 마지막 접두 일치, DM 투명 제외 |
| `shared/src/magic/catalog.ts` | shared | `spellByName(query)` — `SPELL_CATALOG`를 바인딩한 얇은 래퍼 |
| `server/src/world/roomTargetResolvers.ts` | world | 방 스코프 몬스터·플레이어·아이템 리졸버(이름 경로·id 경로) + `RoomTargetSelector` + `find_crt`·`find_obj` 가시성 게이트 |
| `server/src/ws/targetSelector.ts` | ws | 와이어 명령의 지목 필드(`target`·`ordinal`·`instanceId`)를 `RoomTargetSelector`로 접는다(`toRoomTargetSelector`) |
| `server/src/ws/liveWorldWiring.ts` | ws | 리졸버를 확장 지점(seam)으로 노출 (1회 생성 공유) |
| `port/templates.js`·`parseRoom.js` | port | `key[3][20]` 추출 (OBJ 오프셋 160 · CRT 오프셋 255, 3×20B) |

매처는 shared 순수 함수이고 가시성 게이트·관찰자 flags는 server 리졸버에 격리된다. 매처는 `{ name, keys? }` 형태만 보므로 몬스터·아이템·플레이어 타입에 무관하다.

### 매처 계약

```ts
matchSpellName(entries, query)
  → { kind:'found', spellNo } | { kind:'ambiguous' } | { kind:'notFound' }

matchTarget(candidates, query, ordinal = 1) → T | undefined

// 방 스코프 리졸버
resolveRoomCreature(room, query, observerFlags, ordinal = 1) → CreatureInstance | undefined
createRoomPlayerResolver(resolveCharacterName, resolveActorFlags)(room, query, observer, ordinal = 1) → characterId | undefined
resolveRoomItem(room, query, observerFlags, ordinal = 1) → ItemInstance | undefined

// 방 스코프 id 리졸버 — instanceId·characterId 완전 일치(접두·서수 없음)
resolveRoomCreatureById(room, instanceId, observerFlags) → CreatureInstance | undefined
resolveRoomItemById(room, instanceId, observerFlags) → ItemInstance | undefined
createRoomPlayerByIdResolver(resolveCharacterName, resolveActorFlags)(room, characterId, observer) → characterId | undefined

// 지목 selector — 호출부가 kind로 이름 리졸버와 id 리졸버 중 하나를 고른다
type RoomTargetSelector =
  | { kind: 'name'; query: string; ordinal?: number }
  | { kind: 'instance'; instanceId: string }
```

**매처는 관찰자를 받지 않는다.** 오라클이 가시성 게이트를 `match++` **앞**에 두므로 게이트에 걸린 후보는 서수 슬롯을 소모하면 안 되고, 따라서 리졸버가 후보를 **먼저 거른 뒤** 매처에 넘긴다. 매처 시그니처에 관찰자를 넣으면 순수 함수가 flag 표상에 결합된다.

### 별칭 `keys`

`CreatureInstance.keys?: string[]`·`ItemInstance.keys?: string[]` — 원본 `char key[3][20]`을 위생 처리한 배열.

**선택 필드**로 둔다(`experience`/`alignment` 선례) — required면 흩어진 인라인 리터럴 테스트 fixture가 전부 컴파일 실패한다. 다만 프로덕션 리더·인스턴스 생성은 **항상 배열을 채운다**(없으면 `[]`, `undefined` 금지) — 매처가 두 경우를 따로 처리하지 않도록.

실데이터 보유율: creature 681 중 607(89%, name과 다른 진짜 별칭 359) · object 744 중 666(90%). 실례 — `작은 거미`→`거미` · `야바단의 유령`→`유령`·`야바단`·`nildredge` · `검의 달인`→`달인`.

## 동작

### 주문명 매칭

```c
if(!strcmp(str, spllist[c].splstr)) { match = 1; splno = c; break; }  // 완전일치: 리셋 + 즉시 종료
else if(!strncmp(str, spllist[c].splstr, strlen(str))) { match++; splno = c; }
```

완전일치는 누적을 **1로 리셋하고 즉시 break**하므로 선언 순서와 무관하게 이긴다. 이 리셋이 없으면 진접두 형제(`X`와 `X…`)가 있을 때 `X` 질의가 모호로 잘못 거부된다. 카탈로그 실사례가 `은둔법`(SINVIS)/`은둔감지술`(SDINVI)이다 — `은둔`은 두 건 접두 일치라 모호 거부, `은둔법`은 완전일치라 확정된다.

`else if` 구조를 그대로 유지해 완전일치가 접두 분기로 흘러들지 않게 한다. 결과는 순회 순서에 **완전히 독립**이다(모호는 거부, 유일 접두는 순서 무관).

소비자는 cast(`str[1]`)와 teach(`str[2]`) 둘이며, 오라클이 같은 do-while을 문자 그대로 복제한 코드라 함수 하나가 양쪽을 덮는다.

### 대상 매칭 + 가시성 게이트

`EQUAL`은 `name`·`keys[0..2]` 중 하나라도 질의를 접두로 가지면 참인 단락 OR다. 후보를 선언 순서대로 순회하며 `match++`하고 `match === ordinal`에서 확정한다.

`find_crt`의 게이트 2종은 매칭 루프 **안**, `match++` **앞**에 있다:

- **DM 투명** — `class >= CARETAKER(10)`와 비트 10의 **결합(AND)**이다. `creatures.json` 실측으로 `class >= 10`은 52마리, 비트 10은 50마리지만 **교집합은 0건**이라 `class` 단독으로 축약하면 52마리가 잘못 스킵된다.
  - 비트 10의 정체 주의: C `F_ISSET`은 구조체 무관 매크로라 오라클도 몬스터 순회에서 `PDMINV`를 그대로 호출하지만, `PDMINV`는 P-flag 공간의 "DM Invisibility"이고 몬스터 M-flag 공간의 같은 비트 10은 `MFLEER`다. 위 "50마리"는 DM 투명이 아니라 `MFLEER` 보유 몬스터다. 이 비트 겹침은 오라클의 성질이므로 그대로 이식한다.
- **투명** — 관찰자가 `PDINVI`(은둔감지)를 들면 무조건 통과, 아니면 몬스터의 `MINVIS`가 없어야 한다.

게이트가 `match++` 앞이라는 점이 곧 구현 계약이다 — 매칭 *후에* 거르면 투명 후보가 앞에 있을 때 `고블린 2`가 엉뚱한 대상을 고른다.

### 이야기 대상 매칭 (`sendman`, 세 번째 규칙)

이야기(`chat:tell`, #37)의 대상 찾기는 위 두 규칙과 다른 **세 번째 규칙**이다. 원본 `sendman`(command4.c:409-420)이 접속자 표를 fd 순서로 돌며 이름 접두가 일치하면 후보를 갈아 끼우고(**마지막 접두 일치**가 남는다), 이름이 완전히 같으면 즉시 멈춘다. `findTellTarget`(`server/src/chat/tellTarget.ts`)이 이를 옮긴다.

- 순서: 완전 일치 우선(즉시 확정) → 없으면 등록 순서의 마지막 접두 일치. 포트는 fd 순서를 라이브 레지스트리 등록 순서(`liveRegistry.list()`)로 옮긴다. 같은 키 재등록은 순서를 유지하고, 새 로그인으로 지워졌다 다시 들어가면 끝으로 간다.
- 비교는 ASCII 대소문자를 무시한다(`foldAscii`, 누구·사용자검색 `findWhoTarget`과 같은 접기). 한글 이름에는 영향이 없다.
- 발신자 class < DM이면 DM 투명(PDMINV) 대상을 후보에서 뺀다. 상태는 이름을 견준 다음에 읽는다: 접두로도 맞지 않는 후보와, 발신자가 DM 이상일 때의 후보는 상태를 합성하지 않는다(`dmInvisible`은 함수로 받는다). 상태를 먼저 읽어도 고르는 대상은 같다. 연결이 없는 항목(link-dead)은 호출자가 후보를 거를 때 뺀다.
- 빈 질의·일치 없음은 `undefined`다. 모호 거부가 없고 서수도 없다 — 주문명 규칙(모호 거부)·대상 규칙(서수 N번째 선택)과 어느 쪽도 같지 않아 **통합하지 않는다**(비통합 원칙).
- 대답(`chat:reply`)·듣기거부(`chat:ignore`)는 이 규칙이 아니라 `findWhoTarget`(완전 일치만)을 쓴다. 원본 `resend`·`ignore`가 `find_who`로 찾기 때문이다.

### 방 아이템 지목 (`find_obj`)

`resolveRoomItem`은 `room.items`의 최상위 아이템만 후보로 삼는다(중첩 `contains`는 후보가 아니다). 오라클 `find_obj`(object.c:143-147)처럼 관찰자가 `PDINVI`가 없으면 `OINVIS` 아이템을 **먼저 걸러** 서수 슬롯을 차지하지 않게 한 뒤 `matchTarget`에 넘긴다. `OHIDDN` 아이템은 후보로 남는다. 서수 기준은 `room.items` 배열 순서이고, 반환값은 그 배열 원소의 참조 그대로다 — 금화 줍기 핸들러가 참조 동일성으로 제거한다. 소비자는 금화 줍기 게이트 `resolveGet`이며 판정 순서는 [`items-equipment.md`](items-equipment.md) §금화 줍기가 기준이다.

`resolveRoomItemById`는 같은 후보(`room.items` 최상위)에서 `instanceId` 완전 일치로 찾고, `OINVIS` 게이트(`isItemTargetable`)를 이름 경로와 같은 함수로 적용한다. 이름 경로와 달리 숨은 물건(`OHIDDN`)도 거른다(§id 지목). 반환값도 `room.items` 원소 참조 그대로다.

### id 지목

id 지목은 대상 해석 단계만 이름 지목과 갈린다. `resolveRoomCreatureById`·`resolveRoomItemById`·`createRoomPlayerByIdResolver`는 이름·서수 매칭 대신 id **완전 일치**로 찾고, 후보 자격은 이름 리졸버가 쓰는 함수(`isCreatureTargetable`·`isItemTargetable`·`resolveTargetableOccupantName`)로 거른다. 그래서 DM 투명·`MINVIS`·`OINVIS`에 걸린 개체는 id를 알아도 찾히지 않고, 이름이 해석되지 않거나 관찰자에게 투명한 점유자는 id로도 지목되지 않는다. 사람 id 리졸버는 `room.occupants`에 있는 characterId만 돌려준다. 명령의 앞 게이트와 뒤 판정은 호출부가 이름 경로와 같은 코드·같은 순서로 태운다. 몬스터를 id로 지목하는 명령은 공격(`combat:attack`), 주문(`progress:cast`), 대화(`talk:ask`)와 주문이 든 물건의 사용(`item:read`·`item:zap`·`item:use`)이다.

몬스터와 물건의 id 지목에는 이름 지목에 없는 게이트가 하나 더 있다. `resolveRoomCreatureById`는 숨은 몬스터(`MHIDDN`)를, `resolveRoomItemById`는 숨은 물건(`OHIDDN`)을 거르며, 관찰자가 투명체를 감지해도(`PDINVI`) 같다. 월드가 놓아둔 몬스터와 바닥 물건의 id는 `<방 번호>:c<순번>`, `<방 번호>:<순번>` 형식이라 조작한 클라이언트가 추측할 수 있기 때문이다. 은신한 사람(`PHIDDN`)과 장면물(`OSCENE`)은 id 지목에서도 거르지 않는다.

몬스터를 id로 지목하는 위 명령은 모두 `resolveRoomCreatureById`를 쓰므로, 숨은 몬스터의 id를 보내면 거부 문구와 은신 해제, 대기 시간 소모, 관찰자 통지가 모두 없는 id를 보냈을 때와 같다. 바닥 물건을 id로 지목하는 명령은 줍기(`item:get`), 넣기와 꺼내기의 바닥 컨테이너(`containerInstanceId`), 물건 숨기기(`world:hideItem`)이고 모두 `resolveRoomItemById`를 쓴다. 숨은 물건의 id를 보내도 결과가 없는 id와 같고, 물건은 바닥에 숨은 채로 남는다. 보이던 물건이 숨으면 방 목록에서 받아 둔 id도 그때부터 거부된다.

남는 한계가 있다. 어두운 방이나 실명으로 방 내용이 가려져도 id 지목은 막지 않으므로, 추측한 id로 숨지 않은 보통 몬스터를 지목하면 응답에서 그 이름을 알 수 있다. 또 방 목록에 보이는 개체의 순번에 빈자리가 있으면 숨은 개체가 있다고 짐작할 수는 있지만, 그 이름은 알 수 없고 id로 지목할 수도 없다.

### 연결 (1회 생성 공유)

`resolveRoomCreature`·`resolveRoomCreatureById`·`resolveRoomItemById`는 의존이 없어 모듈 함수를 그대로 노출한다(참조가 곧 단일 인스턴스). `resolveRoomPlayer`와 `resolveRoomPlayerById`는 기존 `resolveCharacterName` **인스턴스를 재사용해** 각각 1회 생성한다(`resolveRoomPlayerById`는 `liveWorldWiring`이 만들고 공격·시전 deps와 `LiveWorldWiring`이 같은 인스턴스를 쓴다) — 지목 경로가 표시 경로와 다른 클로저를 배후에 두면 "보이는 이름"과 "지목되는 이름"이 갈린다. 기준은 [`live-world-foundation.md`](live-world-foundation.md) §조립.

### 별칭 추출 위생

| 항목 | 건수 | 처리 |
|---|---|---|
| 공백 전용 슬롯 | 74 | 배열에서 제외 — 남기면 `strncmp(key, " ", 1)` 위양성 경로가 열린다 |
| 정확히 20바이트 (NUL 미종단) | 119 | 필드 길이로 절단 (`cstr` 관례) |
| 백스페이스 등 제어 문자 | 45 (템플릿 9, 방 데이터 36) | `cstr`의 `cleanLegacyText`가 화면에 보이던 글자로 푼 뒤 trim한다([`creature-spawn.md`](creature-spawn.md) §원본 글 정리) |
| EUC-KR 깨짐 (U+FFFD) | 1 (`m00#87` key[1]) | **보존** — 원본 바이트 충실, 매칭에 무해 |

방 embedded 개체도 리더가 직접 추출한다 — `templateId=null`이라 템플릿 재조회가 불가능해, 여기를 빼면 같은 몬스터가 방마다 별칭 유무가 갈린다.

## 제약사항

### 알려진 divergence (의도)

- **서수 기준 순서는 오라클 이름 정렬을 따른다** — 오라클 `first_ply`·`first_mon`·`first_obj`와 소지품·컨테이너 내용물은 입장 순 리스트가 아니라 **`strcmp` 이름 정렬 삽입 리스트**다(`room.c:17-19`, `add_ply_rom`·`add_crt_rom`·`add_obj_rom`·`add_obj_crt`·`add_obj_obj`). 포트는 목록마다 다음처럼 같은 순서를 만든다.
  - **방 몬스터·방 바닥 아이템·컨테이너 내용물**: 삽입이 순서를 만든다. `world/nameOrder.ts`의 `insertCreature`·`insertFloorItem`·`withContained`가 오라클 루프처럼 "기존 원소가 새것보다 큰 첫 자리 앞, 없으면 끝"에 넣는다(목록이 정렬돼 있다고 가정하지 않는다). 몬스터는 이름만, 아이템은 이름이 같으면 `adjustment`로 비교한다. 동률은 기존 원소 뒤에 붙는다. 여러 개를 한꺼번에 놓을 때(`모두` 버리기·처치 드롭·사망 드롭·`모두` 넣기)는 원래 순서대로 하나씩 넣는다.
  - **방 플레이어**: `room.occupants`(Set)는 도착 순으로 두고, 리졸버와 방 표시가 읽을 때 `orderOccupants`로 이름 순 정렬한다. 플레이어 이름이 유일해 오라클 정렬 삽입 리스트와 결과가 같다. 방 표시는 가시성 필터 뒤에 정렬해 숨은 점유자의 이름을 해석하지 않는다. 클라이언트도 `world:presence` 등장 델타를 같은 비교로 제자리에 넣는다.
  - **소지품**: `compareInventoryOrder`(이름 → `adjustment` → `_id` 바이트) 전순서를 진입 정렬(`overlayPendingObjects`)과 라이브 삽입(`insertByInventoryOrder`)이 함께 쓴다. 3차 키 `_id`는 재접속 전후 서수를 같게 하려는 결정적 동률 처리다.
  - **비교 키(`compareEucKr`, `shared/naming`)**: 문자마다 EUC-KR 바이트 키를 만들어 이어 붙인 바이트 사전순이다. ASCII는 1바이트, KS X 1001 표(Node `TextDecoder('euc-kr')`로 생성한 94행 정적 표, C9·FE 행은 PUA)에 있는 문자는 2바이트 코드, 표에 없는 한글 음절은 CP949 확장 코드 2바이트, 그 밖의 문자는 `0xFF`로 시작하는 4바이트다. 접두 없는 키라 문자별 비교와 같고 단사 전순서다. 원본 이름 원 바이트를 `Buffer.compare`로 정렬한 골든 fixture(`oracle/fixtures/name_order.json`)로 고정한다. fixture는 `legacy/muhan/objmon` 몬스터·아이템 이름 묶음과, 실데이터에 없는 한자·전각·기호 이름을 KS 칸 바이트로 만든 합성 묶음으로 이뤄진다(실데이터 이름의 lead 바이트는 0xB0~0xC8 한글뿐이다). 클라이언트는 Node 전용 모듈을 끌어오지 않는 하위 경로 `shared/naming`으로 이 함수를 쓴다.
  - **남는 차이**: 변환 때 디코드에 실패해 U+FFFD가 된 이름은 원래 바이트를 잃어 `0xFF` 키로 뒤에 놓인다. 원본은 백스페이스와 색 코드가 든 바이트 그대로 비교하지만 포트는 변환기가 푼 이름으로 비교하므로, 그런 이름의 물건은 새로 놓일 때 원본과 다른 자리에 올 수 있다(예: 방 3465 상자 속 사탕). 소지품은 비 ObjectId `_id`이거나 수리처럼 제자리에서 바뀐 동명 아이템이 재접속 전후 다른 자리에 올 수 있다(라이브 삽입은 동률 시 기존 뒤, 진입 정렬은 `_id` 순). 방 점유자를 순회만 하는 경로(전회복 대상 목록, 몬스터 선공 후보)는 서수와 무관해 `room.occupants` 도착 순서 그대로 돈다.
- **플레이어 별칭 미검사** — 오라클 `EQUAL`은 `first_ply`에도 `key[]`를 적용하나 플레이어 세이브의 key는 실무상 비어 있어 `characterSchema`에 별칭 필드를 두지 않는다.
- **별칭 보관값 trim** — 리더가 빈 슬롯 판정뿐 아니라 보관값도 trim한다. 오라클은 앞뒤 공백을 보존하므로 `strncmp(" 거미", "거미", 4)`가 의도적으로 실패하는 반면 포트는 `거미`로 지목된다. 실측 영향은 앞공백 27·뒤공백 28슬롯이고 **전량 표지판 객체**(key 필드에 안내문을 넣은 사례), 몬스터는 0건이다. 값이 이미 `data/world/objects.json`에 동결돼 있다.
- **20B NUL 미종단 키 절단** — 오라클 `strncmp`는 연속 메모리라 20B 경계를 넘어 다음 슬롯까지 이어 읽는다. 포트는 필드 길이에서 자른다(`name`·`description`의 기존 `cstr` 관례와 일관). 발현 조건은 병리적이며 테스트가 60B over-read가 없음을 lock한다.

### 미구현 경계 (소유권 분리)

매처·리졸버에 의도적으로 넣지 않은 것들이다. 미리 넣으면 소비 토픽의 게이트와 중복·충돌한다.

- **플레이어 후보 가시성 게이트** — 투명(`PINVIS`) 점유자는 걸러지고(#229) `PHIDDN`·`PDMINV` 점유자 필터는 지목 경로에 없다. 플레이어 리졸버(이름·id 모두)는 관찰자 flags를 받아 관찰자에게 `isInvisibleTo`(점유자 `PINVIS`이고 관찰자 `PDINVI` 없음, `world/occupantVisibility.ts`)인 점유자를 매칭 **전에** 뺀다. 걸러진 후보는 서수 슬롯을 쓰지 않고, 본인은 투명이어도 자기 이름·id로 지목된다(원본 `find_crt`에는 본인 예외가 없는 의도적 차이). 숨은(`PHIDDN`) 플레이어는 방 목록에서는 빠지지만 이름 지목·공격·시전 대상 해석은 여전히 후보로 싣는다(원본 `find_crt`도 `PHIDDN`을 거르지 않는다). 투명 게이트에 걸린 후보를 지목하면 호출처의 대상 없음 처리로 간다.
  - 남은 비트: `PDMINV`는 `dmInvisible` 필드에서 파생되나 켜는 명령이 없어 현재 0이라 DM 투명 명령 트랙(#533)이 표시 경로와 함께 담당한다(#129는 광원·실명 몫만 구현했다). `PINVIS`는 은둔법 시전(#229, [magic.md](magic.md) §버프 주문 경로)이 켠다. 리졸버는 투명이 아닌 점유자를 이름이 해석되는 한 후보로 싣는다 — 몬스터 리졸버와 **비대칭**이다.
- **자기 자신 제외 · `strlen(str) < 2` 거부** — `command5.c:79`의 2단 해석 조건은 공격 핸들러(`ws/handlers/attack.ts`)가 적용한다. 몬스터를 먼저 찾고 없을 때 사람을 찾으며, 사람이 해석돼도 `victimId === attackerId`이거나 질의의 EUC-KR 바이트 길이가 2 미만이면 not-found로 처리한다(은신·쿨다운 불변). 바이트 길이는 순수 함수 `eucKrByteLength(query)`(`world/eucKrByteLength.ts`)가 센다 — 코드 포인트 ≤ 0x7F는 1바이트, 그 밖은 2바이트(KS X 1001 완성형 기준)라 한글 한 글자는 통과하고 빈 문자열과 ASCII 한 글자만 거부된다. 공격 질의 전용이며 리졸버(`roomTargetResolvers.ts`)는 이 조건을 모른다(주문 대상은 아래 §주문 대상 이름 질의 길이 경계가 시전 리졸버에서 적용한다). 리졸버에서 질의가 빈 문자열이면 `strncmp(a,b,0)===0`이라 첫 후보에 매치한다(오라클 그대로).
- **주문 대상 이름 질의 길이 경계**(pvp-spell-debuff-opening D8) — 시전 리졸버(`ws/castGates.ts`·`ws/debuffCastGates.ts`)가 같은 `eucKrByteLength`로 원본 `strlen` 검사를 사람 후보에 적용한다. 몬스터를 먼저 찾고 없을 때만 사람을 보며, 사람이 해석돼도 길이가 모자라면 주문별 없음 처리다. 순수 판정(리졸버 자체는 길이를 모른다)은 시전 리졸버가 한다.

  | 주문 | 사람 후보 길이 검사 | 근거 |
  |---|---|---|
  | 공격 주문 | 이름 질의 `< 2` 바이트면 없음 | magic1.c:1035 |
  | 몬스터 먼저 디버프(혼동·실명·공포·봉합구) | 이름 질의 `< 3` 바이트면 없음(한글 한 글자는 거부) | magic3.c:751, magic8.c:256·377·515 |
  | 사람 먼저 디버프(이혼대법·백치술) | 검사 없음 | magic8.c:727-740, magic7.c:491-504 |
  | id 지목(`characterId`) | 어느 주문이든 검사 없음 | id는 질의 문자열이 아니다 |

  자기 지목은 공격 주문·몬스터 먼저 디버프에서 없음이고, 사람 먼저 디버프에서는 "아직 쓸 수 없는 주문입니다."(미연결)다.
- **질의 전처리** — `command5.c:76`의 첫 바이트 대문자화는 영문 플레이어명 관례이며 한글에 무효라 이식하지 않는다. 서수 토큰 분해·SOV 어순 처리도 입력 계층 담당이다.
- **생존·은신 게이트** — `hpcur > 0`과 `MHIDDN`은 `find_crt`에 없어 두지 않는다. 결과적으로 **숨은 몬스터는 방 목록에 안 보여도 이름으로는 지목된다** — 표시 경로(`roomView.isCreatureHidden`)와 의도된 비대칭이다. id 지목(`resolveRoomCreatureById`)은 `MHIDDN`을 거른다(§id 지목). 생존 게이트는 id 지목에도 없다.

### 미연결 소비자

- **아이템 리졸버** — `characterSchema`에 `inventory`/`ready`가 없어 study 대상 자체가 존재하지 않는다(**#120**). 매처는 타입 무관이라 그대로 재사용된다.
- **`ObjectTemplate.keys`** — 템플릿 인덱스는 `keys`를 전파하지 않는다. 이 인덱스를 읽는 이름 매칭 소비자가 0건이기 때문이며, #120이 template-backed 아이템 별칭을 필요로 할 때 함께 전파한다.
- **명령 variant** — teach(#119)·study(#120)·attack(#121)·cast(#122)가 각자 연결한다. 본 문서 범위는 공유 seam까지다.

## 관련 문서

- 선행: [`live-world-foundation.md`](live-world-foundation.md), [`creature-spawn.md`](creature-spawn.md), [`magic.md`](magic.md), [`world-view.md`](world-view.md)
- 후속: teach(#119) · study(#120) · attack(#121) · cast(#122) · 표시 가시성의 DM 투명 몫(#533 트랙)

## Decisions

| Decision | Rationale |
|---|---|
| 비교 구현: 정적 KS X 1001 표 + CP949 확장 알고리즘 + 범위 밖 0xFF 키로 비교하고 의존성을 더하지 않는다 | `packages/port`에 인코드 표가 없고 Node `Buffer`·`TextEncoder`가 EUC-KR 인코딩을 못 한다. `iconv-lite` 같은 의존성은 브라우저 번들에 새 런타임 의존을 들이고 변환기와 다른 매핑을 쓸 위험이 있다. 변환기와 같은 디코더로 만든 표(94행, C9·FE 행은 PUA)는 데이터 이름을 원래 바이트로 정확히 되돌린다 |
| 표를 정적 데이터로 둠: 런타임 디코더로 표를 만들지 않고 생성한 TS 데이터(`ksx1001Table.ts`)를 커밋한다 | Node(ICU) `euc-kr`은 KS X 1001 영역만, 브라우저는 WHATWG CP949 표를 써서 같은 코드가 환경마다 다른 표를 만든다. 정적 표는 서버·클라이언트가 같은 결과를 내고, Node 디코드가 바뀌면 표 검증 테스트가 잡는다 |
| KS X 1001 밖 문자: 한글 음절은 CP949 확장 코드, 나머지는 0xFF 4바이트 키(코드포인트 순, 모든 인코딩 문자 뒤)를 쓴다 | 완성형 밖 한글은 CP949 클라이언트가 보낸 바이트 순서가 가장 가깝고 표 없이 계산된다. 나머지는 원작이 저장할 수 없던 문자라 결정적이고 단사인 키면 충분하다. U+FFFD 이름은 원래 바이트 순서와 다를 수 있다 |
| 소지품 3차 키: (이름, `adjustment`, `_id`) 전순서로 진입 정렬과 라이브 삽입을 함께 한다 | 포트 소지품은 문서별 저장이라 리스트 순서를 저장하지 않는다. 진입 때 다시 정렬하므로 라이브 삽입도 같은 전순서를 써야 재접속 전후 서수가 같다. 비 ObjectId `_id`와 제자리 변경된 동명 아이템만 재접속 뒤 위치가 달라질 수 있다 |
| 방 플레이어: `Set`은 그대로 두고 읽을 때 이름 순으로 정렬한다 | 점유는 많은 곳이 `has`·`add`·`delete`로 쓰고 순서를 보는 곳은 리졸버·방 표시뿐이다. 이름이 유일해 읽을 때 정렬한 결과가 오라클 정렬 삽입 결과와 같고, 방 인원이 적어 비용도 작다 |
| 몬스터·바닥·내용물: 리졸버에서 정렬하지 않고 삽입 지점에서 오라클 루프를 재현한다 | 초기 목록은 파일 순서(미정렬일 수 있음)이고 오라클은 그 위에 "첫 번째 더 큰 원소 앞" 삽입을 한다. 읽을 때 전체 정렬하면 파일 순서가 정렬과 다른 방에서 오라클과 달라진다 |
| PROTOCOL_VERSION: 순서 변경으로 올리지 않는다 | 버전 정책은 "하위 비호환으로 바뀔 때"다. 스키마·필드 의미가 그대로이고(`inventory:added.index`는 여전히 서버 배열 위치), 구·신 조합 모두 프레임을 받아들인다 |
| 클라이언트 점유자 삽입: 공용 `compareEucKr`(`shared/naming`)로 제자리 삽입하고 와이어에 위치를 싣지 않는다 | 위치 필드를 더하면 스키마 변경·버전 상향이 필요하다. 표 데이터가 클라이언트 번들에 들어가지만(gzip 약 22KB) 비교 결과가 서버와 같다는 보장이 더 중요하다 |
| 범위: 방 바닥·컨테이너 내용물도 같은 규칙으로 고친다 | 같은 오라클 삽입 코드와 같은 비교 함수라 함께 고쳐야 기준 문서의 순서 기록이 한 규칙으로 정리된다 |
| unsigned char: `strcmp`를 unsigned char 비교로 본다 | C89 7.11.4.2가 차이의 부호를 unsigned char 값으로 정한다. 키 바이트를 `Uint8Array`로 비교하는 것이 이와 같다 |
| 숨은 몬스터의 id 지목: 리졸버가 `MHIDDN`을 거른다 | 한 함수가 몬스터를 id로 지목하는 모든 경로를 함께 막는다. id를 추측할 수 없는 값으로 바꾸면 id 형식에 기대는 소지품 id(`<instanceId>:i<n>`)와 금화 id까지 고쳐야 하고, 정상 버튼이 얻는 것은 같다 |
| 숨은 몬스터의 이름 지목: 거르지 않는다 | 원본 `find_crt`에 은신 검사가 없다(`creature.c:29-60`) |
| 투명체 감지: `PDINVI`여도 숨은 몬스터는 id로 찾지 못한다 | 방 목록이 `PDINVI` 관찰자에게도 숨은 몬스터를 보내지 않는다(`room.c:672-673`). id 지목은 목록에 보인 것을 고르는 수단이다 |
| 어두운 방과 실명: id 지목을 더 막지 않는다 | 방이 가려지기 전에 받은 id로 싸움을 잇는 것은 정상 사용이다. 원본도 어둠과 실명에서 이름 지목을 막지 않는다 |
| 숨은 몬스터의 거부 문구: 각 명령의 없음 문구를 그대로 쓴다 | 다른 문구를 주면 그 id에 숨은 몬스터가 있다는 것이 드러난다 |
| 숨은 물건의 id 지목: 리졸버가 `OHIDDN`을 거른다 | 숨은 몬스터와 같은 방법이다. 한 함수가 줍기, 바닥 컨테이너, 물건 숨기기를 함께 막고 id 형식은 그대로다 |
| 숨은 물건의 이름 지목: 거르지 않는다 | 원본 `find_obj`가 `OHIDDN`을 보지 않는다(`object.c:134-161`) |
| 숨은 물건과 투명체 감지: `PDINVI`여도 숨은 물건은 id로 찾지 못한다 | 방 목록이 `PDINVI` 관찰자에게도 숨은 물건을 보내지 않는다. id 지목은 목록에 보인 것을 고르는 수단이다 |
| 장면물의 id 지목: `OSCENE`을 거르지 않는다 | 월드의 장면물은 모두 `ONOTAK`이 함께 있어 줍기와 숨기기가 이미 거부된다. 누구나 이름으로 쓰는 물건이라 숨은 정보가 아니다. 거르면 장면물 컨테이너를 id로 쓰는 길만 없어진다 |
| 보이다가 숨은 물건: 목록에서 받은 id여도 숨은 뒤에는 거부한다 | 새 방 목록이 버튼을 없앤다. 그 직전에 누른 요청만 거부되고, 이때의 없음 문구는 화면과 맞다 |
| 숨은 물건의 거부 문구: 각 명령의 없음 문구를 그대로 쓴다 | 다른 문구를 주면 그 id에 숨은 물건이 있다는 것이 드러난다 |
