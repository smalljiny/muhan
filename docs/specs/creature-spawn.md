# 몬스터 스폰·활성·AI (E4-2)

> E4-1a 중앙 틱과 E4-1b 방 그래프를 바탕으로 몬스터를 라이브 인스턴스로 만든다. 점유 이벤트 기반 활성 집합, next-action 큐, autonomic 행동, 스폰 3트리거, 사망 라이프사이클로 몬스터가 실제로 동작하게 한다.

## 개요

E4 월드 상태 엔진의 세 번째 토픽이다. E4-1a(`runtime-foundation.md`)가 1Hz 중앙 `WorldClock`과 register 확장 지점(seam)을 만들었고, E4-1b(`movement-rooms.md`)가 인메모리 방 그래프, `occupants`, 단일 `tryMove` 경로를 만들었다. E4-2는 여기에 몬스터를 더한다:

1. 몬스터 템플릿(`creatures.json`)과 방 embedded 몬스터로 **라이브 인스턴스**(`CreatureInstance`)를 생성하고, `RoomNode`에 가변 몬스터 컬렉션을 둔다.
2. 플레이어 **점유 이벤트**에 따라 방 몬스터의 **활성 집합**을 증분 갱신한다. 빈 방에서는 시간이 멈춘다.
3. 활성 몬스터마다 **next-action 우선순위 큐**(민첩에 따라 2~3초)를 두고 `WorldClock` 슬롯으로 돌린다. 이 큐로 **autonomic 행동**(상태이상 만료, 재생, scavenge, wander-out)을 실행한다.
4. **스폰 3트리거**를 이식한다. perm 입장 시 lazy 리스폰, random 인터벌 배회, invasion 데이터 정의 이벤트가 그것이다.
5. **몬스터 사망 라이프사이클**을 담당한다. perm 리스폰 타이머 리셋, MSUMMO 소환, 활성 집합 제거가 여기에 속한다.

다음은 범위 밖이며 seam으로 남긴다: 전투, 어그로 타깃 판정, 특수공격, 주문 시전 같은 전술 판정과 플레이어 WS 명령 연결, object/room `special` 디스패치. 콘텐츠 출처는 `docs/notes/game-analysis-20260625`의 A9(몬스터 AI·스폰), A11(특수 객체), A1/A4(런타임·이동) 노트다. 원본 구현 방식(`first_active` 연결 리스트, `time(0)` 폴링, 하드코딩 침공 좌표)은 신규 스택으로 재설계한다. 하지만 동작 의미(활성 집합, 스폰 규칙, autonomic 율, 리스폰 규칙)는 충실히 이식한다.

## 구조 / 스키마

### 모듈 (`packages/server/src/world/`)

| 모듈 | 책임 |
|---|---|
| `creatureFactory.ts` | 템플릿·embedded 데이터 → 라이브 인스턴스. `fromEmbedded`(방 내장 몬스터 전체 필드와 판매 목록 `carry`), `fromTemplate`(몬스터 번호 조회). 두 출처 모두 묘사 `description`을 옮기고 소스에 없으면 `''`로 채운다(`봐 <몬스터>`가 보인다, [`info-commands.md`](info-commands.md)). 기본 대화 문구 `talk`도 같은 방식으로 옮긴다([`monster-talk.md`](monster-talk.md)). `creatureInstanceId(roomId, idx)` 결정적 ID 규약, `CreatureRng` gold 랜덤화 seam, 소지품 굴림 seam(`CarryValueMode`·`CarryRollInput`·`CarryRoller`·`CarrySpawn`, 기본 빈손 `defaultCarryRoller`). `fromEmbedded`는 방 파일에 저장된 소지품을 `world/itemInstance.ts`로 변환해 싣고, `fromTemplate`은 `CarrySpawn`(`{ roller, valueMode }`)을 받아 소지품을 굴린 **뒤** 금화를 굴린다. 금화 게이트: `MNRGLD`(고정 금화, 비트 25)가 아니고 금화가 0보다 클 때만 seam을 호출한다(오라클 update.c:186·room.c:378·creature.c:881) |
| `activeSet.ts` | 점유 이벤트 기반 활성/비활성(`activate`/`deactivate`), 활성 방 조회(`activeRooms`) |
| `nextAction.ts` | `cadenceSec(dexterity)`(민첩<20→3초, 그 외 2초), `scheduleNextAction`, `isDue` |
| `creatureTick.ts` | `WorldTickSlot`(1s). 도래한 몬스터에 autonomic을 실행하고 `onCombatTick` seam을 호출. wander-out으로 몬스터를 방에서 뺀 직후 `onCreatureRemoved` 훅(기본 no-op)을 부르고, 이어서 떠난 몬스터마다 `onCreatureWandered`(퇴장)를 1회 부른다. 방을 다 돈 뒤 wander-out·scavenge로 방 표시가 바뀌었으면 `onRoomChanged`를 방당 1회 부른다. 몬스터마다 `isActive`를 확인해 tick 도중 비활성화된 방을 동결 |
| `lateBinding.ts` | 지연 바인딩 슬롯의 공통 부분. `createLateBinding(label)`은 `dispatch`(바인딩 전 no-op, 뒤에는 처리기에 인자를 그대로 넘김, 처리기의 예외는 잡지 않음)와 1회만 허용하는 `bind(handler)`를 만든다. `createTickSlotBinding(name, label)`은 그 위에 1초 주기 `WorldTickSlot`을 만든다. 바인딩의 상태와 계약은 이 파일에만 있고, 아래 네 파일과 `healthPulseBinding.ts`([`combat.md`](combat.md))·`upDmgExpiryBinding.ts`([`up-damage.md`](up-damage.md))·`playTimeBinding.ts`([`play-time-age.md`](play-time-age.md))가 쓴다 |
| `combatTickBinding.ts` | 전투 tick 지연 바인딩 슬롯(`createCombatTickBinding`). `onCombatTick`과 `bind(handler)`를 낸다. 계약은 `lateBinding.ts`에 있다 |
| `creatureRemovedBinding.ts` | 비사망 소멸 지연 바인딩 슬롯(`createCreatureRemovedBinding`). `onCreatureRemoved`와 `bind(handler)`를 낸다. 계약은 `lateBinding.ts`에 있다 |
| `roomChangedBinding.ts` | 방 표시 변화 지연 바인딩 슬롯(`createRoomChangedBinding`). creatureTick(wander-out·scavenge)과 randomSpawn(배회 진입)이 방이 바뀐 방마다 tick당 1회 `onRoomChanged(room)`을 부른다. 계약은 `lateBinding.ts`에 있다 |
| `wanderNoticeBinding.ts` | 배회 통지 지연 바인딩 슬롯(`createCreatureWanderedBinding`). `onCreatureWandered(room, creature, change)`의 `change`는 등장 `{ change: 'arrived', count }` 또는 퇴장 `{ change: 'left' }`다. randomSpawn은 방마다 1회, creatureTick은 떠난 몬스터마다 1회 부른다 |
| `autonomic.ts` | `runAutonomic` 순수 함수. 만료, 재생, scavenge, wander-out(A9 §3.1~3.5), `AutonomicRng` seam |
| `itemInstance.ts` | `toItemInstance(raw, idPrefix, path)` — raw 아이템 → `ItemInstance` 재귀 변환. 방 바닥 아이템과 내장 몬스터 소지품이 공유한다(팩토리와 `worldGraph.ts`의 순환 import를 피하려고 분리) |
| `spawn.ts` | perm 리스폰(`respawnPermCreatures`, 소지품은 `'fixed'`로 굴림), `InstanceIdAllocator`(방별 monotonic idx), 스폰 템플릿 인덱스 로드(`carry`·`description`·`talk`를 복사해 싣는다) |
| `randomSpawn.ts` | random 배회 슬롯(`intervalSec=20`), `SpawnRng` seam, `RPLWAN=23`. 소지품은 `'jitter'`로 굴린다. 1마리 이상 스폰한 방마다 `onCreatureWandered`(등장)와 `onRoomChanged`를 이 순서로 1회씩 부른다. 등장에는 처음 넣은 개체와 실제로 넣은 마릿수를 넘긴다 |
| `invasion.ts` | invasion 이벤트 슬롯(이벤트당 1 슬롯), `InvasionRng`·`SpawnBroadcast` seam |
| `creatureDeath.ts` | `onCreatureDeath` seam. perm 리셋, `onDeathSummon`(MSUMMO, 소지품은 `'jitter'`로 굴림), 제거 |
| `worldRng.ts` | 월드 확률 seam 팩토리 `createWorldRngs(mrand)`. `mrand(min, max)` 하나로 `SpawnRng`·`CreatureRng`·`AutonomicRng`를 오라클 매핑대로 만든다(roll100 `(1,100)`, pickIndex `(0,len-1)`, groupSize `(1,max)`, creatureRng `(trunc(g/10), g)`, autonomicRng `(1,max)`). `combat/`을 import하지 않는다 |
| `worldRuntime.ts` | 컴포지션 루트. 슬롯 조립, 훅 연결, seam 게이팅(`createWorldRuntime`) |

### `CreatureInstance` (`packages/shared/src/worldGraph.ts`)

라이브 몬스터다. 정적 스탯(`level`, `hpmax`, `dexterity`, `special`, `flags`)과 라이브 가변 상태(`hpcur`, `mpcur`, `enemies`, `inventory`, 타이머)를 담는다. `templateId`는 `null`(embedded)이거나 몬스터 번호다. 타이머 필드는 실초 시각으로 도래 기준을 나타낸다.

`inventory`의 시작값은 생성 경로가 정한다. 방에 박힌 몬스터는 `rooms.json` `monsters[].inventory`에 저장된 소지품을 중첩 내용물까지 그대로 갖는다(굴림·인챈트 없음, 오라클 `read_crt`. 실데이터 191마리, 최상위 379개). 템플릿 스폰(perm·random·소환)은 아래 §소지품 굴림의 결과로 시작하고, 침공은 빈손이다. 그 뒤 scavenge가 바닥 아이템을 더하며, 사망 때 바닥 드롭의 출처가 된다([combat.md](combat.md) §몬스터 사망 exp 분배·전리품 드롭).

- `nextActionAt`: 다음 행동
- `lastRegenAt`: 재생 baseline
- `lastScavengeAt`, `lastWanderAt`: 20초 게이트
- `befuddledUntil`, `charmedUntil`: MBEFUD/MCHARM 만료. 값이 설정되지 않았으면 만료된 것으로 보고, autonomic이 해당 비트를 지운다(스크럽).

`instanceId`는 `${roomId}:c${idx}` 형식으로 부팅 때 생성되며 non-durable이다.

전투 콘텐츠 필드는 불변이며, 인스턴스를 생성할 때 소스 JSON에서 옮겨 온다. `armor`, `thaco`, `ndice`, `sdice`, `pdice`([combat.md](combat.md) operand)와 마법 read 필드(`realm`, `spells`, `class`, `intelligence`, `piety`)가 여기에 속한다. [combat.md](combat.md) 사망 분배(`distributeCreatureDeath`)가 읽는 `experience`와 `alignment`는 **선택 필드**로 담는다. `befuddledUntil`/`charmedUntil`과 같은 선택 필드 관례이며, 인라인 리터럴 쪽으로 변경 영향(blast-radius)이 번지는 것을 피하려는 것이다. 소스 JSON에는 항상 실제 값이 있다. 인스턴스 생성(`creatureFactory.ts`)은 두 필드를 소스에서 복사한다. template 스폰 경로에서는 `buildSpawnTemplateIndex`(`spawn.ts`)의 명시 매핑이 두 필드를 전파한다. 그래서 embedded와 template 두 경로 모두 값을 빠짐없이 옮긴다.

이름 매칭용 별칭 `keys?: string[]`도 같은 선택 필드 관례를 따른다(원본 `char key[3][20]`, CRT 오프셋 255). 소비자는 방 스코프 몬스터 리졸버이고, 규칙 기준은 [`name-matching.md`](name-matching.md)다. 인스턴스 생성 경로는 모두 필드를 하나씩 골라 복사한다. 그래서 타입만 추가하면 값이 어디에서도 채워지지 않는다. 게다가 `keys?`가 optional이라 컴파일도 통과하므로 **아무 경고 없이 값이 빠진다**. 따라서 `creatureFactory.ts`(embedded), `buildSpawnTemplateIndex`(template), `server/src/world/worldGraph.ts`(방 로드) 세 지점 모두에서 명시적으로 전파해야 한다. 프로덕션 리더와 인스턴스 생성은 별칭이 없어도 `[]`를 채운다. `undefined`는 금지한다. 매처가 두 경우를 따로 처리하지 않게 하려는 것이다.

처치 임무 번호 `questnum?: number`도 같은 선택 필드 관례를 따르는 불변 콘텐츠다. 0은 임무가 없다는 뜻이고, 읽는 쪽은 `creature.questnum ?? 0`으로 읽는다. 변환기는 0도 빠짐없이 싣는다. 템플릿 스폰과 사망 소환은 `buildSpawnTemplateIndex`를 거치므로 이 매핑에서 빠지면 임무 몬스터가 번호 없이 태어난다. `creatureQuestnum.realData.test.ts`가 방에 박힌 몬스터, 스폰, 소환의 세 경로를 실데이터로 고정한다. 완료 규칙의 기준은 [`quests.md`](quests.md)다.

### `RoomNode` 스폰 필드 (G3)

`RoomNode`에 라이브 `creatures: CreatureInstance[]`(가변)와 스폰 정의 필드를 추가한다:

- `permMon: PermMonSlot[]` — `{interval, ltime, misc}`. `misc`는 스폰 몬스터 번호, `interval`은 리스폰 지연(초), `ltime`은 마지막 스폰/사망 실초(가변)다.
- `random: number[]` — 배회 후보 몬스터 번호(길이 10, 불변).
- `traffic: number` — 진입/퇴장 확률(불변).

### converter 확장 (`packages/port`)

`parseRoom.js`와 `convertWorld.js`가 방 레벨 스폰 필드를 emit한다. `perm_mon` 오프셋은 C 오라클(`mstruct.h:154`)로 **@216으로 확정**했다(`random@192`, `traffic@212`는 기존 값). converter는 로더가 실제로 소비하는 번들 `rooms.json`, `meta.json`을 emit한다. embedded 몬스터는 `templates.js readCreature`를 재사용해 전체 1184B 필드를 인라인으로 추출한다. 빌더가 커스터마이즈한 스탯이 템플릿과 달라서 템플릿 링크로는 재구성할 수 없기 때문이다. 재변환의 멱등성과 orphan 제외 규칙은 그대로 유지한다.

템플릿 엔트리(`creatures.json`)는 소지 슬롯 `carry`(길이 10의 정수 배열, 빈칸 0 포함)를 싣는다. `templates.js` `readCarry(b, base)`가 `CRT.carry`(438)에서 `int16LE` 10개를 읽고, `convertWorld.js`가 템플릿 엔트리에 붙인다(`readCreature`는 건드리지 않고 `readCarry`를 따로 불러, 아래 방 몬스터 경로와 함께 쓴다). 빈칸이 빈손 확률을 정하므로 0을 압축하지 않는다. 실데이터는 674종 중 389종이 빈칸 아닌 슬롯 2,623개를 가진다. 방에 박힌 몬스터도 `carry`를 싣는다. `parseRoom.js`가 `readCarry`로 읽어 방 몬스터 엔트리에 붙이고(`inventory` 앞), 몬스터 생성 팩토리(`creatureFactory.ts`)가 템플릿 스폰·방 몬스터 두 출처 모두 `CreatureInstance.carry`(판매 목록, 콘텐츠·불변, 인스턴스마다 새 배열)로 옮긴다. 소스에 `carry`가 없으면 빈 배열이다. 소지품 굴림은 템플릿 스폰만 쓰고, 이 `carry`는 몬스터 상점(`구입`·`선택`)이 읽는다([`shop-commands.md`](shop-commands.md)).

별칭 `key[3][20]` 추출도 두 리더에 함께 들어간다. 하나는 `templates.js`(OBJ 160·CRT 255)이고, 다른 하나는 자체 오프셋 테이블을 쓰는 `parseRoom.js`다. 방 embedded 개체는 `templateId=null`이라 템플릿을 다시 조회할 수 없다. 그래서 `parseRoom.js` 쪽을 빼면 같은 몬스터라도 방에 따라 별칭이 있기도 하고 없기도 하다. 위생 규칙(공백만 있는 슬롯 드롭, 20B 절단, U+FFFD 보존)은 [`name-matching.md`](name-matching.md) §별칭 추출 위생을 따른다.

converter는 한 번 실행으로 방별 파일 `rooms/r#####.json`과 번들 `rooms.json`을 같은 객체에서 쓴다. 서버 런타임은 번들만 읽지만 방별 파일도 정식 산출물이다(`meta.json`의 `files.perRoom`, `worldLoader.test.ts`가 `rooms/r00000.json`을 읽음). 재변환 결과는 `node packages/port/convertWorld.js legacy/muhan data/world`(`--pretty` 없이)로 산출물 전체를 함께 커밋한다. `packages/port/roomFilesSync.test.js`의 가드가 커밋된 `data/world`를 읽기만 하여 모든 방별 파일이 번들의 같은 `id` 방과 깊은 비교로 같고 개수도 같은지 단언한다. 가드는 파일명이 `r` + `id` 5자리 0채움 + `.json`과 다른 방별 파일(`nameMismatches`), 둘 이상의 방별 파일에 나오는 `id`(`duplicateFileIds`), 번들 `rooms.json` 안에 둘 이상 나오는 `id`(`duplicateBundleIds`)도 따로 분류하고, 실데이터 테스트는 세 분류가 비어 있음을 단언한다. 번들 개수 `bundleCount`는 `id`로 합치기 전 배열 길이라 번들 중복이 개수 대조를 가리지 않는다. 번들에 같은 `id`가 둘 이상이면 내용 비교는 마지막 항목과 한다. 어긋나면 `roomFilesSync.js`의 `formatRoomFileMismatches`가 분류별(내용 다름·방별 파일에만 있음·번들에만 있음·파일명과 id 불일치·방별 파일 중복 id·번들 중복 id) 항목을 앞 20개와 총 개수로 싣고(이름 불일치는 `r00006.json(id 7)` 형태), 재생성 명령을 실패 메시지에 싣는다.

#### 원본 글 정리

원본 제작자가 줄 편집으로 남긴 백스페이스(U+0008)와 ANSI 제어열이 디스크의 글에 그대로 있다. `legacyText.js`의 `cleanLegacyText(text)`가 이를 원본 단말 화면에 보이던 글자로 푼다. EUC-KR 글을 읽는 세 지점(`templates.js`의 `cstr`, `parseRoom.js`의 `cstr`·`readDesc`)이 디코드 결과를 이 함수에 넘기므로 이름·별칭·묘사·대사·사용 문구·출구 이름·방 설명이 모두 정리된다. 방에 박힌 몬스터와 상자 속 아이템도 같다.

1. 줄바꿈(LF) 밖의 제어 문자가 없으면 입력을 그대로 돌려준다.
2. ANSI 제어열(`ESC [` 숫자·`;` 영문자)을 통째로 지운다. ESC만 지우면 `[31m`이 남는다.
3. 줄바꿈과 백스페이스 밖의 `\p{Cc}`를 지운다. 월드 데이터의 줄바꿈은 LF뿐이라 CR도 지운다.
4. 줄마다 백스페이스를 칸 단위로 푼다. ASCII는 1칸, 그 밖은 2칸이다. 커서는 첫 칸에서 멈추고 뒤 글자가 앞 글자를 덮는다. 반쪽만 덮인 글자의 나머지 칸은 공백이 된다. 끝에 남은 백스페이스는 글자를 지우지 않는다.
5. 결과가 빈 문자열이면 공백 한 칸을 돌려준다.

공백은 다듬지 않고 U+FFFD는 남긴다. 색 코드가 든 이름은 상자 속 사탕 넷(방 3226에 하나, 방 3465에 셋)이고, 원문의 제어열 주변에 공백이 없어 `노랑 사탕`처럼 풀린다. 예: `안개유련\b\b령` → `안개유령`, `말하 \b는 나무` → `말하는 나무`. 원 바이트를 hex로 내는 오라클 대조 출력(`lineObj`·`lineCrt`)은 `cstr`을 쓰지 않아 원본 그대로다.

`legacyText.test.js`가 규칙과 변환 산출물 전체를, 서버의 `worldNames.forbidden.test.ts`가 커밋된 데이터의 몬스터·아이템 이름을, `worldCreatureNameEvents.integration.test.ts`가 몬스터 707·746이 실린 `chat:acted`·`chat:notice`를 고정한다.

### `events.json` (invasion 데이터 정의)

`data/world/events.json`은 직접 작성한(hand-authored) 정적 파일이며 converter 산출물이 아니다. 원본에 하드코딩된 좌표를 데이터로 정의한 이벤트로 분리한다:

```json
{ "id": "chaos-invasion", "periodSec": 4000,
  "roomRange": { "min": 8000, "max": 8300 },
  "mobRange": { "min": 732, "max": 755 },
  "count": 50, "broadcast": "…" }
```

## 동작

### 활성 집합 (점유 이벤트 기반)

`tryMove` join 경로의 `onRoomEntered` entry-hook은 방에 첫 플레이어가 들어오면 방 몬스터를 활성화하고, 몬스터별 next-action 시각을 초기화한다. leave 경로의 `onRoomLeft` 훅(`broadcastLeave`와 대칭)은 방이 비면 몬스터를 비활성화한다. 이 대칭 seam이 없으면 방↔방 이동 때 빈 방이 비활성화되지 않는다. 비활성 몬스터의 상태와 타이머는 **동결**된다(빈 방에서는 시간이 멈춘다). `tryMove` 훅 순서는 delete→`onRoomLeft`, add→`onRoomEntered`다.

### next-action 큐 + autonomic 절단선

`creatureTick` 슬롯(1s)은 `nextActionAt`이 도래한 몬스터만 처리한다. 도래한 몬스터마다 `runAutonomic`을 실행하며, 처리 순서가 곧 우선순위다:

| A9 절 | 행동 | 처리 |
|---|---|---|
| §3.1 | 상태이상(MBEFUD)·charm(MCHARM) 만료 | 구현 |
| §3.2 | 재생 (60s마다 HP hpmax/10·MP mpmax/6, while 루프로 소급) | 구현 |
| §3.3 | scavenge (MSCAVE, 20s/15%, 바닥에서 처음 찾은 회수 가능 아이템) | 구현 |
| §3.4 | wander-out (배회 몬스터가 적이 없을 때 확률적으로 퇴장, 확률=traffic) | 구현 |
| §3.5 | 조기종료 게이트(적이 없고 공격형이 아니면 종료) | 구현 (절단선) |
| §3.6~7 | 전투·어그로·특수공격 | `onCombatTick` seam → **E6** |

재생 소급은 활성화 시각을 기준으로 한다. 동결 구간(관측되지 않은 시간)은 소급하지 않는다. `onCombatTick`은 §3.5를 통과한 몬스터(적이 있거나 공격형)에만 호출된다. 주입이 없을 때의 기본 구현은 no-op이며, 프로덕션 boot는 지연 바인딩 슬롯으로 전투 핸들러를 연결한다(§컴포지션 루트).

**tick 도중 비활성화된 방은 동결한다.** 앞 몬스터의 전투 처리(사망 seam의 부활 이동 → `onRoomLeft` 훅의 `deactivate`)로 방이 비면, 같은 tick의 그 방 나머지 몬스터는 autonomic·재스케줄·전투 디스패치를 받지 않는다. `activeRooms()`와 `room.creatures`를 스냅샷으로 순회하므로 이 전이가 보이지 않는다. 그래서 몬스터마다 `isActive(roomId)`를 다시 확인하고, 비활성이면 그 방의 순회를 멈춘다(빈 방=시간 정지).

### 스폰 3트리거

| 모델 | 트리거 | 조건 | 그룹 크기 |
|---|---|---|---|
| **perm** | 입장 기반(entry-hook) | `ltime+interval ≤ now`인 슬롯을 lazy 리스폰, 방 안에 살아 있는 같은 이름의 MPERMT 수만큼 차감 | 슬롯 몬스터 번호별 |
| **random** | 20초마다 폴링하는 슬롯 | 활성 방 순회, `roll ≤ traffic` | `RPLWAN`이면 플레이어 수, 그 외 `numwander` |
| **invasion** | 이벤트 주기 슬롯 | `periodSec`마다 무조건 `count` 스폰 | 데이터에 정의된 `count` |

perm의 `ltime`은 오라클이 저장한 epoch 초이고, 비교 기준 `now`는 월드 틱(운영 부트에서 epoch 초로 시작, [runtime-foundation.md](runtime-foundation.md) §`WorldClock`)이다. 두 값이 같은 기준이라 `ltime + interval ≤ now` 판정이 오라클과 같은 의미를 갖는다. `ltime ≠ 0`인 슬롯(유효 1019개 중 984개)도 첫 입장 때 오라클처럼 리스폰된다. 방 3601은 `ltime`이 1953723648(2031년)이라 그 시각까지 스폰되지 않는다(오라클 데이터 그대로). 원래 배치 몬스터가 없는 280개 방의 슬롯 347개가 첫 입장 때 몬스터를 낸다.

perm은 스케줄러를 쓰지 않고 입장 시점에 lazy하게 재계산한다. 빈 방에서는 미리 리젠하지 않으므로 "빈 방=시간 정지" 원칙과 일관된다. random의 `traffic`은 진입(이 슬롯)과 퇴장(§3.4 wander-out) 양쪽의 확률로 재사용된다. 스폰 3경로는 모두 방별 monotonic `InstanceIdAllocator`(D7)를 공유해, 사망 후 idx가 충돌하지 않게 한다.

### 소지품 굴림 (`items/carryRoll.ts`)

`createCarryRoller(objectTemplates, mrand)`가 만든 `CarryRoller`가 오라클 절차(perm `room.c:355-376`, random `update.c:160-182`, 소환 `creature.c:855-877` 공통)를 재현한다.

1. `mrand(1,100)`이 90 미만이면 1회, 96 미만이면 2회, 나머지는 3회 시도한다(89% / 6% / 5%).
2. 시도마다 슬롯을 뽑는다. MNRGLD(25)면 `mrand(0,49)`를 굴려 9를 넘으면 그 시도를 버리고, 아니면 `mrand(0,9)`다.
3. 슬롯 값이 0이면 그 시도는 빈손이다(다시 뽑지 않는다). 같은 슬롯이 여러 번 나오면 같은 아이템을 여러 개 갖는다.
4. 아이템 템플릿으로 새 인스턴스를 만들고 ORENCH면 `applyRandEnchant`를 적용한다([items-equipment.md](items-equipment.md) §rand_enchant).
5. `valueMode`가 `'jitter'`(random·소환)일 때만 `value = mrand(trunc(value*9/10), trunc(value*11/10))`을 적용한다. perm(`'fixed'`)은 오라클 `room.c`에 이 단계가 없어 템플릿 값을 그대로 쓴다.

| 경로 | valueMode | 굴림기 출처 |
|---|---|---|
| perm 리스폰 | `'fixed'` | `PermRespawnDeps.carryRoller` |
| random 배회 | `'jitter'` | `RandomSpawnDeps.carryRoller` |
| MSUMMO 소환 | `'jitter'` | `CreatureDeathDeps.carryRoller` |
| 침공 | 굴리지 않음 | 넘기지 않는다(오라클 `update_monster`·`_two`는 `load_crt` 뒤 바로 방에 넣는다) |

- **인스턴스 규칙**: 아이템 id는 `<몬스터 instanceId>:i<n>`(예 `135:c0:i0`)이고 `n`은 실제로 만든 아이템의 순번이다. 내장 소지품의 중첩은 `<몬스터 instanceId>:i<n>.<m>`이다. 몬스터 id가 방별 단조 발급이라 프로세스 안에서 유일하고, 금화 드롭 `:gold`와 겹치지 않는다. `keys`·`contains`는 인스턴스마다 새 배열이다(컨테이너 꺼내기가 `contains`를 제자리에서 바꾸기 때문). 템플릿 생성분은 `contains`가 빈 배열, `shotscur`는 템플릿 값이다.
- **없는 템플릿**: `carry`가 가리키는 번호가 아이템 템플릿 인덱스에 없으면 그 시도는 빈손으로 끝나고 인챈트·값 굴림도 하지 않는다. 이름이 비어 `objects.json`에서 빠진 번호(슬롯 51개)와 type>14라 인덱스에서 빠진 게시판 아이템(몬스터 429의 슬롯 2개)이 해당한다. 부팅·스폰을 실패시키지 않는다.
- **`carry` 없음**: 스폰 템플릿에 `carry` 필드 자체가 없으면(구형 데이터·테스트 픽스처) 굴림기를 부르지 않아 난수를 쓰지 않는다. 10칸이 모두 0인 배열은 굴림을 그대로 수행해 빈손이 된다.
- 굴림기를 주입하지 않으면 `defaultCarryRoller`(빈손)를 써 기존 단위 테스트의 결정성이 유지된다.

### 사망 라이프사이클 + special 3도메인

`onCreatureDeath` seam은 E6이 HP<1을 판정한 뒤 호출하고, 처리는 E4-2가 맡는다:

- (a) MPERMT면 방 `permMon[]`에서 같은 이름의 슬롯을 `ltime = now`로 바꾼다(리스폰 타이머 리셋).
- (b) MSUMMO면 `creature.special`(소환 몬스터 번호)로 `onDeathSummon`을 실행한다.
- (c) 활성 집합과 방 몬스터 컬렉션에서 제거한다.

`special`은 3도메인에서 이름만 같고 뜻이 다르므로 통합 레지스트리를 만들지 않는다. creature `onDeathSummon`(MSUMMO)만 구현한다. room `special`(가문·결혼 게이트 → E5/E7)과 object `special`(명령 디스패치 → 명령 에픽)은 별개 개념의 seam이다.

### 컴포지션 루트 (`createWorldRuntime`)

`worldRuntime.ts`가 슬롯을 조립하고 훅을 연결한다. `index.ts`는 `now: () => worldClock.currentTick()`과 함께 `createWorldRngs(defaultCombatRng)`로 만든 `spawnRng`·`creatureRng`·`autonomicRng`를 주입하고, 반환된 `slots`를 register한다. 같은 `creatureRng` 인스턴스를 live-world 묶음의 `creatureRng`로도 실어 MSUMMO 소환 금화에 쓴다(오라클 summon_crt도 perm·random과 같은 게이트로 금화를 랜덤화한다). 소지품 굴림기도 `createCarryRoller(objectTemplates, defaultCombatRng)`로 **1회** 만들어 `createWorldRuntime({ carryRoller })`(perm·random)와 live-world 묶음의 `carryRoller`(사망 seam의 소환)에 같은 인스턴스를 싣는다. 침공에는 넘기지 않는다. `onRoomEntered`/`onRoomLeft` 훅은 세션 진입/퇴장과 `tryMove` 경로가 공유해 같은 활성 집합을 갱신한다. `alloc`과 `templates`는 사망 seam 조립에서 재사용하도록 노출한다.

`onCombatTick`은 지연 바인딩 슬롯(`combatTickBinding.ts`, 공통 계약은 `lateBinding.ts`)을 거친다. 실 전투 핸들러는 세션·전송 계층이 갖춰지는 조립 단계에서야 만들 수 있고, 월드 런타임은 그보다 먼저 만들어지기 때문이다. `index.ts`가 슬롯을 프로세스당 **1회** 만들어 `slot.onCombatTick`을 `createWorldRuntime({ onCombatTick })`에 넘기고, `slot.bind`를 `bindCombatTick`으로 live-world wiring 묶음에 싣는다. wiring이 전투 핸들러를 만들어 `bindCombatTick`으로 꽂는다([`live-world-foundation.md`](live-world-foundation.md)). 슬롯의 `onCombatTick`은 바인딩 전후로 같은 함수 참조이며, creatureTick이 생성 시점에 그 참조를 캡처한다. 바인딩 전(boot부터 wiring 조립까지)에는 플레이어 세션이 없어 전투 대상이 없으므로 no-op 디스패치로 잃는 라운드가 없다. 두 번째 `bind`는 조립 오류로 throw한다. world 레이어는 전투 레이어를 import하지 않고 `creatureTick.ts`의 `OnCombatTick` 타입만 쓴다.

## 제약사항

- **이미 저장된 아이템의 글**: 플레이어 아이템은 이름·별칭·묘사·사용 문구를 저장 문서에 복사해 둔다. 원본 글 정리 전에 얻은 아이템(예: `백금 용 \b의 반지`)은 옛 글을 계속 보인다. 새로 얻는 아이템과 v1에서 올라오는 아이템은 정리된 글을 쓴다.
- **invasion 게이팅**: invasion 슬롯은 실제 `invasionRng`가 주입될 때만 boot에서 register된다. boot(`index.ts`)는 `invasionRng`를 주입하지 않으므로 침공은 꺼져 있다.
  - 끈 이유: invasion은 확률 게이트 없이 주기마다 무조건 `count`만큼 스폰한다(4000초마다 50마리, 5000초마다 10마리). 상한이 없어 누적되고, 침공 대상 방은 대개 비어 있어 비활성이므로 wander-out으로 빠지지도 않는다. 침공을 알리는 전역 방송 seam도 아직 없다(기본 로컬 no-op).
  - 켜는 조건: 스폰 상한과 전역 방송을 함께 갖춘 뒤 후속 이슈에서 `invasionRng`를 주입한다. 슬롯 자체는 조립되고 테스트돼 있다.
  - 침공 경로는 금화를 랜덤화하지 않는다. 오라클 update_monster/_two는 load_crt 후 바로 add_crt_rom한다(update.c:755·784). 그래서 `InvasionDeps`는 `creatureRng`를 받지 않고 항상 identity를 쓴다. 같은 이유로 소지품 굴림기도 받지 않아 침공 몬스터는 빈손이다.
- **RNG seam**: 스폰 확률(traffic), scavenge 15%, wander-out, gold 랜덤화는 주입 seam이다. boot는 `defaultCombatRng`(`Math.random` 기반 균등 정수) 위에 `createWorldRngs`로 만든 프로덕션 seam을 주입한다. 테스트 기본값은 결정적 no-op·identity로 남는다(`spawnRng`를 주입하지 않으면 random 슬롯은 아무것도 하지 않는다). 결과 범위와 임계만 오라클과 맞추고, 범위 안의 분포(libc `rand()` 모듈로 편향)는 재현하지 않는다. seeded PRNG와 재현 로그는 범위 밖이다. 플레이어 도망 굴림은 전투와 같은 `CombatRng` 인스턴스를 쓴다([`movement-rooms.md`](movement-rooms.md) 도망 경로).
- **연결 경계**: `onCombatTick`은 프로덕션 boot가 지연 바인딩 슬롯으로 전투 핸들러에 연결한다. 방 활성화·비활성화(entry/leave 훅)도 세션 진입·이동 경로가 연결한다. `onCreatureDeath`는 사망 seam이 호출한다. 비사망 소멸 훅 `onCreatureRemoved`도 같은 방식의 지연 바인딩 슬롯(`creatureRemovedBinding.ts`)으로 연결돼, wander-out된 몬스터의 데미지 원장을 폐기한다([`combat.md`](combat.md)). 훅 예외는 바인딩된 핸들러가 스스로 삼키고 로그를 남긴다. boot가 creatureTick의 `rng`(`autonomicRng`)를 주입하므로 wander-out과 scavenge가 동작한다. 방 표시 변화(배회 진입·wander-out·scavenge)는 지연 바인딩 슬롯 `onRoomChanged`(`roomChangedBinding.ts`)로 연결 계층에 전달되고, `ws/roomChangedNotifier.ts`가 공유 방 송신기로 그 방 점유자 전원에게 `world:room` 스냅샷을 다시 보낸다(플레이어 이동 없이 방이 바뀌는 경로라 이것이 같은 방 점유자 화면을 갱신하는 유일한 계기다). 이 스냅샷은 `refresh: true`를 실어, 클라이언트가 방 목록만 교체하고 직전 조작의 일시 오류(`lastError`)는 남기게 한다([`session-entry.md`](session-entry.md) §에러 표면화). 배회 몬스터의 등장과 퇴장은 슬롯 `onCreatureWandered`(`wanderNoticeBinding.ts`)로도 전달되고, `ws/wanderNoticeNotifier.ts`가 같은 방 송신기로 `world:wandered`를 보낸다. 그 변화를 담은 `world:room`보다 먼저 간다. 누가 받는지는 [`protocol-events.md`](protocol-events.md)의 `world:wandered`가 기준이다. 이미 방에서 빠진 몬스터(처치 등), 소환, 침공, perm 리스폰은 이 통지를 내지 않는다. 두 슬롯은 예외를 막지 않으므로 통지기가 스스로 삼키고 로그를 남긴다. 방 입장 경로의 perm 리스폰은 `onRoomChanged`도 내지 않는다 — 입장자 본인은 진입·이동 응답으로 새 뷰를 받지만 이미 방에 있던 점유자의 화면은 갱신되지 않는다(후속 과제). 다만 기본 월드의 초기 바닥 아이템은 모두 `OPERMT`라 scavenge는 #196이 회수 가능한 아이템을 공급한 뒤에야 관찰된다. 몬스터 단위 예외는 wiring의 핸들러 래퍼가 격리한다(한 몬스터의 예외가 그 tick의 나머지를 건너뛰게 하지 않는다). 기본이 no-op인 주입 seam으로 남은 것은 broadcast이고, invasion 슬롯은 `invasionRng`가 주입될 때만 동작한다.
- **전투·전술 판정 범위 밖**: 전투 실행, 어그로 타깃(piety 역가중), 특수공격(breath, 드레인, 상태이상, 아이템 파괴), 주문 시전, HP<1 사망 판정은 E6이 맡는다. 사망 보상(경험치, gold 드롭, 인벤 드롭)은 E6/E8이 맡는다.
- **명령·특수 디스패치 범위 밖**: 플레이어 WS 명령 연결, object/room `special` 디스패치는 명령 에픽/E5/E7이 맡는다. 몬스터 키워드 대화는 [`monster-talk.md`](monster-talk.md)가 기준이다.
- **데드 스캐폴드 미구현**: 몬스터 도주(MFLEER)와 주기 발화(MSAYTLK)는 출시본(as-shipped)에서도 동작하지 않는 데드 코드다. 그래서 그대로 재현한다(구현하지 않음). 그 발화 데이터인 `objmon/rndtalk/` 세 파일도 원본에서 읽는 코드가 없어 옮기지 않는다. 되살릴지는 별도 결정 게이트에서 정한다.
- **영속화 없음**: 라이브 상태와 perm `ltime`은 인메모리에만 있고, write-back은 후속 작업이다. 재부팅하면 스폰 상태는 기본값으로 돌아간다. 내장 몬스터와 그 소지품도 처음 상태로 돌아온다(바닥 아이템과 같은 제약).
- **소지품 범위 밖**: 방 상주 아이템 재생성(`perm_obj`, `room.c:391-457`), 대화 보상·교환·구매·DM 생성, 처치 때 "가지고 있던것" 문구, 훔치기, 몬스터 장비 착용, 몬스터 소지품의 이름순 정렬(생성 순서를 쓴다)은 다루지 않는다.

## Decisions

| Decision | Rationale |
|---|---|
| 원본 글을 고치는 곳: 변환기에서 풀고 `data/world`를 다시 만든다 (#388) | 서버 로더에서 풀면 약 6MB의 `rooms.json`을 부팅과 테스트마다 훑어야 하고, 방별 파일과 데이터를 바로 읽는 코드에는 옛 글이 남는다. 원본 바이트는 `legacy/muhan`에 있어 잃는 정보가 없다 |
| 백스페이스로 지우는 단위: 화면 칸, 한글은 2칸 (#388) | 원본 단말과 실데이터가 이 단위다. 문자 단위로 세면 `안개유련\b\b령`이 `안개령`이 되어 별칭 `유령`과 어긋난다 |
| 월드 글의 ANSI 색: 제어열을 지우고 색 표시를 만들지 않는다 (#388) | 상자 속 사탕 이름에서 색 코드가 `[33m` 같은 글자로 보였다. 대사는 클라이언트가 이미 색을 지워 보여 화면이 그대로다 |
| 다 지워진 글: 공백 한 칸 (#388) | 방 3415 상자 속 아이템의 이름이 `\b` 하나다. 원본 화면에서도 글자가 보이지 않았다. 빈 문자열이면 이름에 `min(1)`을 건 이벤트가 거부되고, 이름을 지어내지는 않는다 |
| 저장된 아이템: 이전하지 않는다 (#388) | 운영 DB를 바꾸지 않는다. 교환·임무 결과가 달라지지 않고, 아이템 이름에는 금지 문자 규칙이 없어 이벤트가 거부되지도 않는다 |
| 정리 범위: 이름만이 아니라 월드 글 전체 (#388) | 글을 읽는 세 지점에 같은 함수를 두면 끝난다. 필드를 고르면 코드가 늘고 화면에는 옛 글이 남는다 |
| 클라이언트의 같은 이름 함수: 남기고 변환기에 따로 둔다 (#388) | `talk.json`의 색 코드에 아직 필요하다. 이 함수는 대화 표시에만 쓰이므로 저장된 옛 아이템의 글은 풀지 않는다. 변환기는 의존성 없는 CommonJS라 클라이언트 모듈을 가져올 수 없다. 두 함수는 같은 실데이터 예로 시험한다 |
| 재생성 vs 방별 파일 폐지: 방별 파일을 재생성해 유지한다 | `worldLoader.test.ts`가 방별 파일을 읽고, `meta.json`·변환기 주석·이전 재생성 커밋이 방별 파일을 정식 산출물로 다룬다. 폐지는 변환기·메타·테스트·문서를 함께 바꾸는 별도 결정이다 |
| 방별 파일 가드 비교 방식: JSON 파싱 뒤 깊은 비교 | 들여쓰기·키 순서 차이가 아니라 내용 차이를 잡는다. 변환기가 두 산출물을 같은 객체에서 쓰므로 내용이 같아야 한다 |
| 방별 파일 가드 위치: `packages/port` 테스트 | 변환기 산출물 규약을 변환기 옆에 둔다. 서버·shared 테스트에 데이터 일관성 책임을 더하지 않는다 |
| 파일명·id 일치와 중복 id 검사 위치: 기존 방별 파일 가드 모듈·테스트를 넓힌다 | 어긋남은 변환기가 아니라 커밋 단계에서 생긴다. 변환기는 파일명과 번들을 같은 `num`·객체에서 한 번에 쓰므로 변환기 검증은 이 위험을 잡지 못한다. 가드가 이미 커밋된 `data/world`를 읽고 있어 변경이 가장 작다 |
| 결과 표현: 원인별 분류 필드(`nameMismatches`·`duplicateFileIds`·`duplicateBundleIds`)로 보고한다 | 기존 분류처럼 원인별로 나눠 보고하고 실패 메시지에 원인 방을 싣는다. 예외를 던지면 다른 분류를 함께 볼 수 없다 |
| 번들 중복 시 개수: `bundleCount`는 합치기 전 배열 길이다 | 합친 개수는 중복을 가려 개수 대조가 거짓으로 통과할 수 있다 |
| 중복 방의 내용 비교: 번들은 마지막 항목과 비교한다 | 중복이 있으면 `duplicate*` 분류가 이미 실패시킨다. 비교 규칙을 따로 정할 필요가 없다 |
| 지연 바인딩 여섯 파일(#404): 공통 부분만 `lateBinding.ts`로 모으고 파일은 없애지 않는다 | 이름이 있는 진입점과 슬롯마다의 설명이 남고, 부르는 쪽을 고치지 않는다 |
| 틱 슬롯의 주기(#404): `createTickSlotBinding`은 1초로 고정하고 인자로 받지 않는다 | 다른 주기를 쓰는 슬롯이 없다 |
| 배회 등장 문구(#555): 원본 그대로 `(xN) ` 표기까지 쓴다 | 원본 `add_crt_rom`과 `crt_str`의 문장이다 |
| 배회 퇴장 문구(#555): `○○이 주위를 방황하다 떠났습니다.`로 고친다 | 원본 `당신 주위를 방황하고 있습니다.`로는 떠났다는 것을 알 수 없다. 원본의 낱말 `주위`와 `방황`은 남긴다 |
| 투명 몬스터의 퇴장(#555): 투명체 감지(`PDINVI`)가 있는 사람에게만 알린다 | 원본은 모두에게 이름을 보내 투명 몬스터가 있었다는 것이 드러난다. 방 목록과 이름 지목의 가시성 규칙에 맞춘다 |
| 투명 몬스터의 등장(#555): 감지한 사람에게도 알리지 않는다 | 원본 `add_crt_rom`과 같다. 감지한 사람은 뒤따르는 `world:room`의 목록에서 본다 |
| 은신 몬스터(#555): 등장과 퇴장을 모두 알린다 | 원본은 은신을 보지 않는다. 해당하는 배회 후보는 `왕박쥐` 하나다. 방 목록과 id 지목이 숨기는 규칙은 그대로다 |
| 실명과 어둠(#555): 그대로 알린다 | 원본 `broadcast_rom`은 시야를 보지 않는다 |
| 배회 알림의 양(#555): 줄이지 않는다 | 등장은 방마다 20초에 많아야 한 건이고 `traffic` 확률을 거친다. 배회 후보가 있는 방은 70곳뿐이고 `전투`, `대화` 탭에는 보이지 않는다 |
| 배회 알림의 이벤트(#555): `world:presence`를 넓히지 않고 `world:wandered`를 새로 둔다 | `world:presence`는 사람의 점유자 목록을 고치는 델타라, 몬스터를 넣으면 목록 갱신과 은신 규칙이 함께 흔들린다. `world:room`은 수신자마다 다른 스냅샷이다 |
| 떠나는 몬스터(#555): 묶지 않고 한 마리에 한 건 | 원본과 같다. 몬스터마다 따로 굴리므로 같은 초에 여럿이 떠나는 일이 드물다 |
| 상주(`MPERMT`) 몬스터의 등장(#555): 통지기에서 한 번 더 거른다 | 배회 후보에 상주 몬스터는 없지만 원본의 조건이다. 데이터가 바뀌어도 지켜진다 |
