# 아이템·장비 (items)

> `data/world/objects.json` object 템플릿 인덱스 위에서 착용 게이트(wear/ready/hold)·파생 스탯 변환·rand_enchant·소비 아이템 주문 분류와 사용 명령을 순수 함수 + 확장 지점(seam)으로 재현하는 서버 아이템 계층. `packages/server/src/items/`.

## 개요

무한의 모든 아이템은 `object` 구조체 하나(type 0~14)로 표현되며, 착용은 오라클의 `ready[20]` 슬롯 배열에 포인터를 꽂고 다층 게이트(직업·성별·성향·크기·레벨)를 통과하는 방식이다. 이 계층은 그 규칙(무엇을)을 오라클(`command3.c`·`object.c`·`magic1.c`·`mtype.h`) 충실로 이식하되, 구현 방식(어떻게)은 순수 함수 + seam으로 재설계한다.

계층 경계는 **순수 로직 + 조회 인덱스 + seam**이다. 아이템 인스턴스는 템플릿 번호 없이 오라클 `struct object`의 게임 속성을 모두 싣는 **자기기술 값**이다(#222). 방 바닥 줍기(금화·일반 아이템)·버리기·`냥` 버리기·컨테이너 넣기·꺼내기·`모두` 4종(줍기·버리기·넣기·꺼내기)·소지품 조회·objects write-back은 연결됐고(#224), 입어·벗어·무장·쥐어·장비 명령(#201)도 연결돼 착용 게이트의 판별 outcome이 실 소지품 갱신·저장·관찰 통지로 이어진다(§착용·벗기·무장·쥐기·장비 명령). 물약·두루마리·막대 사용 명령(마셔·먹어·읽어·zap·사용)과 그 소비(`shotscur` 감소·파괴)도 연결됐다(#205, §소비 아이템 사용 명령). 이 계층은 입력을 받아 새 값(불변)이나 판별 outcome을 반환하는 순수 함수를 제공한다. `objectSchema`는 v2(자기기술)로 바뀌었고 v1 문서는 저장소 읽기 경계에서 v2로 올린다([`persistence.md`](persistence.md)).

## 구조 / 스키마

### 모듈 (`packages/server/src/items/`)

| 모듈 | 책임 |
|------|------|
| `taxonomy.ts` | object 타입 상수 0~14·`isWeapon(type)`·wearflag 슬롯 상수(BODY=1…WIELD=20, MAXWEAR=20)·**`WIELD_SLOT`(=WIELD−1, 0-based 19)**·`routeWearCommand`·`resolveSlot` |
| `flags.ts` | object 플래그 비트 상수·게이트 predicate(성별·성향·직업·크기·저주·결혼·귀속·enchant) + 종족/성별 상수 |
| `objectTemplate.ts` | `ObjectStats`·`ObjectTemplate` 타입, `buildObjectTemplateIndex(raw)` → `ReadonlyMap<objnum, ObjectTemplate>`·`loadObjectTemplates(worldRoot?)` 부팅 seam. 인덱스는 v1 올림의 출처다(페어링에는 쓰지 않는다) |
| `objectPairing.ts` | `projectStats(instance)`(인스턴스 → `ObjectStats` 변환)·`pairObject`·`pairObjects` — `EquippedPair` 생성의 단일 출처 |
| `carriedTargetResolver.ts` | `resolveCarriedObject` — 소지품 스코프 이름·서수 대상 해석(오라클 `find_obj` 2단 스캔). 착용품 지목은 `resolveWornObjectVisible`(슬롯 순서 + OINVIS 게이트, 벗기 이름 지목)·`resolveWornObjectById`(id 완전 일치, 게이트 없음)·`wornInSlotOrder`·`wornBySlot`(점유 슬롯 지도)이 맡는다. `resolveWornObject`(게이트 없음)는 연마(study)용으로 그대로 둔다 |
| `inventoryIntegrity.ts` | `isSlotted`(착용 슬롯 유효성 조건의 단일 출처)·`diagnoseInventory` — 착용인데 slot 무효인 인스턴스를 가려내는 순수 진단 |
| `get.ts` | `resolveGet` — 방 바닥 줍기 판정 게이트(금화·일반 아이템, 상태를 바꾸지 않는다) |
| `carryState.ts` | `carryState(live, flags)`·`toWeightNode` — 오라클 `weight_ply`·`count_inv(-1)` 공식의 소지 무게·개수 산출 |
| `toOwnedObject.ts` | `toOwnedObject(item, characterId, id, transition?)` — 바닥 아이템 → 소유 문서(v2) 변환. 최상위 플래그 전이는 `transition`(기본 줍기 전이)이 정한다 |
| `flagTransitions.ts` | 최상위 플래그 전이 정책 `pickupTransition`·`takeSingleTransition`·`takeAllTransition`(순수 함수, 새 hex 문자열을 돌려준다). 변환 함수가 인자로 받는다(#224 D7) |
| `toFloorItem.ts` | `toFloorItem(source, instanceId)` — 소유 문서·내장 내용물 → 바닥 아이템 변환과 `floorInstanceIdOf(_id)`(`drop:<_id>`). 소유 필드를 버리고 `contains`를 재귀 변환한다 |
| `containedConversion.ts` | `toContainedObject`(소유 문서 → 내장 내용물)·`toOwnedFromContained`(내장 내용물 → 소유 문서, 새 `_id`와 꺼내기 전이) |
| `containerTarget.ts` | `resolveContainer` — 컨테이너 지목 해석(소지품 미착용 → 방 바닥 → 착용 순, 소지품 id·바닥 id·이름). OCONTN 판정은 호출부 몫이다 |
| `containerContents.ts` | `addToOwnedContainer`·`removeFromOwnedContainer`·`replaceById` — 소유 컨테이너 문서를 불변으로 갱신하고 `shotscur`를 맞춘다 |
| `drop.ts` | `resolveDrop`(버리기 판정)·`resolveDropGold`(`냥` 버리기 판정)·`resolveUnwornTarget`(미착용 소지품 해석. 넣기와 상점의 팔아, 가치, 수리도 쓴다)·제물 보상 상수와 `addCapped` |
| `put.ts` | `resolvePut`(단일 넣기 판정)·`resolvePutContainer`(컨테이너 게이트, 단일·`모두` 공용) |
| `take.ts` | `resolveTake`(단일 꺼내기 판정)·`resolveTakeContainer`(컨테이너 게이트, 단일·`모두` 공용) |
| `all.ts` | `planGetAll`(`모두` 줍기)·`planDropAll`(`모두` 버리기) 판정 |
| `allContainer.ts` | `planPutAll`(`모두` 넣기)·`planTakeAll`(`모두` 꺼내기) 판정 |
| `moneyItem.ts` | `makeMoneyItem(amount, instanceId)` — 금화 바닥 아이템(템플릿 0 미러). 처치 금화 드롭과 `냥` 버리기가 공유한다 |
| `inventoryOrder.ts` | `insertByInventoryOrder` — 라이브 인벤을 `compareInventoryOrder`(이름 → `adjustment` → `_id` 바이트) 순서 위치에 삽입하고 `{ inventory, index }`(새 배열과 삽입 위치)를 돌려준다. 위치 판정의 단일 출처라 호출부가 다시 찾지 않는다. `insertAllByInventoryOrder`는 이를 차례로 접어 항목별 삽입 시점 위치를 돌려준다(`모두` 줍기·꺼내기) |
| `equipStats.ts` | `projectEquipStats` — 착용 객체 → `EffectiveStatContext` 기여 필드 compute-on-read 변환. **`findWieldedPair`** — 착용 WIELD 무기 선택의 단일 출처 |
| `wear.ts` | `wearGate`(방어구)·`readyGate`(무기 장착)·`holdGate`(쥠) 다층 게이트 순수 함수. 거부·소각·튕김을 문구 대신 코드로 돌려준다(`WEAR_GATE_REJECT_CODES`·`READY_GATE_REJECT_CODES`·`HOLD_GATE_REJECT_CODES`). `isNeverHoldable`은 누가 쥐어도 거부되는 물건을 가린다 |
| `wearActor.ts` | `toWearActor(character)`(`gender`가 없으면 여성, `married`는 `spouseName`이 문자열이면 true)·`isBoundOwner`(`keys[2] === character.name`) — 게이트 입력 어댑터 |
| `equip.ts` | 명령 단위 판정: `resolveWear`·`resolveRemove`·`planRemoveAll`·`resolveReady`·`resolveHold`와 명령별 거부 코드 배열(`WEAR_REJECT_CODES`·`REMOVE_REJECT_CODES`·`READY_REJECT_CODES`·`HOLD_REJECT_CODES`). `planWearAll`을 다시 내보낸다 |
| `equipAll.ts` | `planWearAll`(`모두` 착용 계획)·`isWearAllAcSkip` — 단일 게이트를 재사용하지 않고 건너뛰기 규칙을 술어 배열로 둔다 |
| `enchant.ts` | `randEnchant(rng)` 확률 순수 함수(rng 주입)와 적용 함수 `applyRandEnchant(props, rng)` |
| `carryRoll.ts` | `createCarryRoller(templates, mrand)` — 몬스터 템플릿 `carry[10]`로 소지품을 굴려 새 `ItemInstance`를 만드는 굴림기(ORENCH 인챈트·값 변동 포함). 절차는 [creature-spawn.md](creature-spawn.md) §소지품 굴림 |
| `itemSpell.ts` | `classifyItemSpell(magicpower)` — 아이템에 담긴 주문을 계열(공격·회복·버프·디버프)·`unported`·`none`으로 분류하는 순수 함수와 미이식 주문 집합 `UNPORTED_ITEM_SPELLS` |

### 자기기술 아이템 인스턴스 (#222)

오라클 `struct object`(`mstruct.h:112`)에는 템플릿 번호가 없고, 방 파일과 플레이어 파일은 구조체 전체를 저장한다. 포트도 같은 모델을 따른다. 인스턴스가 속성을 모두 싣고 템플릿을 참조하지 않는다. 이름 대조로 `objnum`을 붙이는 방식은 방·몬스터 소지품 8,622개 중 같은 이름 템플릿이 없는 976개(11%)를 연결하지 못하고 일부는 수치가 바뀌어 채택하지 않았다.

```
ObjectProperties (shared)          — 오라클 struct object의 게임 속성 전부(use_output 포함, 20필드)
  ├─ ItemInstance (월드 그래프)    = { instanceId, ...ObjectProperties, contains: ItemInstance[] }
  └─ OwnedObject (objectSchema v2) = { _id, owner, slot, equipped, objnum?, schemaVersion: 2,
                                       ...ObjectProperties, contains: ContainedObject[] }
                                     ContainedObject = { ...ObjectProperties, contains: ContainedObject[] }

ObjectStats    = Omit<ObjectProperties, 'description' | 'shotscur'>   — 출처 없는 스탯(keys는 readonly)
ObjectTemplate = ObjectStats & { objnum: number; description: string; shotscur: number } — objects.json 조회 인덱스
EquippedPair   = { instance: ObjectInstance, template: ObjectStats }   — template = projectStats(instance)
```

- `ObjectProperties`는 `name`·`description`·`keys`·`type`·`value`·`weight`·`adjustment`·`shotsmax`·`shotscur`·`ndice`·`sdice`·`pdice`·`armor`·`wearflag`·`magicpower`·`magicrealm`·`special`·`questnum`·`flags`다. 모두 **필수**다 — 소비처가 누락 분기를 따로 두지 않도록 생산 경로(월드 그래프 로더·금화 드롭·테스트 팩토리)가 전부 채운다. 변환기가 방 아이템(중첩 `contains`·내장 몬스터 소지품 포함)에 `weight`·`adjustment`·`shotsmax`·`shotscur`·`ndice`·`sdice`·`pdice`·`armor`·`wearflag`·`magicpower`·`magicrealm`·`special`·`questnum` 13필드를 싣고, 월드 그래프 로더가 raw → 인스턴스로 복사한다([`world-view.md`](world-view.md)).
- 템플릿은 "새 인스턴스를 찍는 틀"로만 쓴다(오라클 `load_obj`). 용도는 v1 문서 올림, 금화 드롭 교차 테스트, 몬스터 소지품 굴림(`carryRoll.ts`)이다.
- 내용물(`contains`)은 별도 문서가 아니라 소유 문서 안에 내장한다(재귀).
- **금화 드롭 필드 구분**(오라클 `load_obj(0)` 뒤 이름·value만 바꾸는 동작, `combat/deathDistribution.ts`): `name`은 런타임 `"${gold}냥"`, `value`는 몬스터 gold이고, `description`·`keys`·`type`·`weight`·`shotsmax`·`shotscur`·그 밖의 속성·`flags`는 템플릿 0(`objects.json` id 0 미러, 교차 테스트)이다. 이전에는 드롭이 type·value·flags만 가졌고 이제 `description`·`weight`·`shotsmax`·`shotscur`도 템플릿 0 값을 싣는다.

### ObjectTemplate·ObjectStats (런타임 타입)

`ObjectStats`는 `ObjectProperties`에서 표시용 `description`과 런타임 가변값 `shotscur`를 뺀 변환 타입이다. 페어링·착용 스탯 계산이 읽는 단일 형태이며 템플릿과 인스턴스 변환(`projectStats`) 모두 이 형태를 만든다. `keys`는 별칭 배열(예 `["단도","도","단"]`)로, 오라클 `EQUAL`(`mtype.h:579`)이 `name` + `key[0..2]` 4필드를 검사하므로 이름 리졸버가 성립하려면 스탯이 별칭을 실어야 한다.

`ObjectTemplate = ObjectStats & { objnum, description }`은 objectSchema(인스턴스 문서)와 별개인 런타임 조회 타입이다. `description`은 v1 문서 올림([`persistence.md`](persistence.md))이 템플릿에서 가져오므로 인덱스가 싣는다. `shotscur`는 새 인스턴스의 초기값으로 싣는다(몬스터 소지품 굴림이 쓴다). 보따리처럼 `shotscur`와 `shotsmax`가 다른 템플릿이 15개라 `shotsmax`로 대신할 수 없다. `ObjectStats`에는 넣지 않는다(인스턴스의 런타임값). 소유 문서 올림은 문서 자신의 값을 쓴다. `world/spawn.ts`의 `SpawnTemplateIndex` 관례(필요 필드만 복사해 raw 번들과 분리, `ReadonlyMap` 반환, `loadWorldFile` seam)를 미러링한다.

`buildObjectTemplateIndex`는 `type > 14`(게시판 엔트리 type 100~120, 18개)를 인덱스에서 제외한다. `data/world/objects.json` 709 엔트리 → 기준 691 엔트리. `flags`는 hex 문자열 비트필드(예 `"0800000000000000"`)로 그대로 보존한다.

### 착용 슬롯 인덱싱

`object.slot`은 0-based(`wearflag − 1`, 0~19)로 objectSchema의 기존 `slot`(nullable int)·`equipped`(boolean) 필드에 저장한다. 오라클의 `ready[20]` 포인터 배열·OWEARS/OWHELD 착용 플래그는 `equipped:true` + `slot`으로 **대체**하며, 별도 flag 영속 필드를 두지 않는다.

다중 슬롯 부위는 `resolveSlot(wearflag, occupied)`이 first-free 0-based 인덱스(만석이면 null)를 반환한다: NECK(wearflag 4)는 슬롯 3·4(2칸), FINGER(wearflag 9)는 슬롯 8~15(8칸), 그 외 단일 부위는 슬롯 `wearflag − 1` 하나. 오라클 `command3.c` `switch(wearflag)` 구조를 그대로 이식한다.

## 동작

### 플래그 게이트 predicate (`flags.ts`)

flags(hex string) 위에서 `world/hexFlags.js`의 `F_ISSET`으로 비트를 판정하는 순수 predicate substrate다. 게이트 순서·ARMOR type 검사·INVINCIBLE 전역 우회 조립은 소비자(`wear.ts`) 담당이며, 이 모듈은 predicate만 제공한다.

- `genderAllowed(flags, gender)` — ONOFEM(여성 거부)·ONOMAL(남성 거부). 오라클 명명 역전 반영(gender 1=남/2=여).
- `alignmentAllowed(flags, alignment)` — OGOODO+성향<−50 거부, OEVILO+성향>50 거부. `alignment`가 `-1000..+1000` 스칼라(생성 시 0, 몬스터 처치가 바꾼다)이므로 오라클 임계값 그대로 동작한다. 경계값(-50·50)은 통과하고 그 바깥에서 착용이 막힌다([character-flags.md](character-flags.md)).
- `sizeAllowed(flags, race)` — `i = OSIZE1?2:0 + OSIZE2?1:0`; 1=소형(GNOME/HOBBIT/DWARF)·2=중형(HUMAN/ELF/HALFELF/ORC)·3=대형(HALFGIANT)·0=무제한. INVINCIBLE 우회는 담지 않는다(호출자가 외부 래핑).
- `classAllowed(flags, class)` — ONOMAG+(MAGE|CLERIC) 거부 + OCLSEL 게이트 융합. 게이트 순서상 ONOMAG·OCLSEL이 분리 검사되어야 하므로 착용 게이트는 이 융합 predicate를 쓰지 않고 아래 `oclselBlocks`를 쓴다.
- `oclselBlocks(flags, class)` — OCLSEL 세트 + (OCLSEL+class) 비트 없음 + class<INVINCIBLE이면 거부(true). 세 게이트가 공유해 INVINCIBLE 우회를 단일 출처로 둔다.
- `isCursed`(OCURSE)·`isPersonalBound`(ONEWEV)·`isMarriageGated`(OMARRI)·`needsRandEnchant`(ORENCH) — 단순 비트 조회. OCURSE는 `world/hexFlags.js`에서 재사용한다(중복 정의 없음). ORENCH는 오라클이 템플릿에서 아이템을 만들 때(`load_obj` 직후) `rand_enchant`를 적용하는 표지이고 착용 경로는 부르지 않는다.

### 착용 게이트 (`wear.ts`)

세 게이트 모두 오라클 순서대로 첫 실패에서 즉시 판별 outcome을 반환하는 순수 함수다. E6 보류 필드(결혼 상태·수치 성향·무기 숙련·ONEWEV 소유자 일치)는 명시 입력 인자(`WearActor`·`isBoundOwner`)로 받는다. outcome은 `equipped`(slot·equipped 설정된 새 인스턴스, 불변)·`rejected`·`burned`(밸런스 소각)·`bounced`(성향 반발) 판별 유니온이고, `rejected`·`burned`·`bounced`는 문구 대신 코드를 싣는다. 점유 거부(`occupied`·`occupied-head`)만 점유 슬롯(0-based)을 함께 싣고, 문구는 핸들러가 명령별 표(§거부 코드와 원문)로 만든다. 명령 단위 판정(지목·점유물 해석)은 `equip.ts`가 이 게이트를 감싼다.

- **`wearGate`(방어구, `command3.c` wear 52~194)**: 라우팅(WIELD/HELD/미착용·슬롯 범위 1..MAXWEAR 밖 wearflag는 `not-wearable` 거부) → ①ONOMAG(type===ARMOR) → ②성별(type===ARMOR) → ③shots 소각(`>1001`, questnum==0) → ④레벨/AC(`check_ac`=armor×5·BODY armor×2; `>151 && questnum==0`→burned; `<30`→0; `class<INVINCIBLE && questnum==0 && !ONEWEV && level<check_ac`→rejected) → ⑤결혼(type===ARMOR) → ⑥슬롯 점유 → ⑦파손(shotscur<1) → ⑧성향→bounced → ⑨OCLSEL → ⑩OSIZE. AC 소각은 `<30→0` 리셋 이전에 검사하며, ONEWEV는 레벨 거부만 면제하고 소각은 면제하지 않는다.
- **`readyGate`(무기 장착 WIELD, `command3.c` ready 691~)**: ①WIELD 아님 거부 → ②마법사 무거운 무기 제한(SHARP/THRUST + dice합>14 + questnum==0 + !ONEWEV + MAGE/CLERIC — 플래그 없는 dice 규칙) → ③성별(SHARP/THRUST 조건부) → ④WIELD 슬롯 점유 → ⑤OCLSEL → ⑥성향→bounced → ⑦OSIZE → ⑧dice 소각(`>39`, questnum==0 && !ONEWEV) → ⑨shots 소각(`>600`, !ONEWEV만 — questnum 무관, ⑧과 비대칭) → ⑩ONSHAT+OALCRT 소각 → ⑪레벨(check_dmg=dice합; FIGHTER−7·ASSASSIN/THIEF−3·PALADIN/RANGER−2; `check_dmg>15 && !ONEWEV && level<check_dmg×3 && questnum==0`) → ⑫ONEWEV 귀속(isBoundOwner 불일치 거부).
- **`holdGate`(쥠 HELD, `command3.c` hold 860~)**: ①HELD/WIELD 아님 거부 → ②이벤트템/임무템(OEVENT‖questnum>0) → ③귀속템/임무템(ONEWEV‖questnum>0) → ④HELD 슬롯 점유 → ⑤강력무기(dice합>100) → ⑥OCLSEL → ⑦성향→bounced. 통과 시 type 무관하게 equipped=true + HELD 슬롯(16)을 무조건 설정한다(오라클 `type<ARMOR` 분기는 drop된 OWHELD 플래그 전용). ②③과 ⑤는 술어 둘로 나눠 저마다의 자리에서 부른다. ④가 그 사이에 있어 한 번에 보면 쥔 칸이 찼을 때의 거부 코드가 바뀐다.

저주(OCURSE)는 세 착용 게이트가 검사하지 않는다 — 오라클에서 저주는 탈착(remove) 시점에 작용한다. 탈착 판정은 `equip.ts`의 `resolveRemove`(단일 벗기, OCURSE면 `cursed` 거부)와 `planRemoveAll`(`모두` 벗기, 저주품은 안내 없이 남김)이 `isCursed`로 한다(§착용·벗기·무장·쥐기·장비 명령).

### 파생 스탯 변환 (`equipStats.ts`)

`projectEquipStats(equipped, weaponProficiency)`가 착용 (ObjectInstance, ObjectStats) 쌍 집합을 `EffectiveStatContext` 기여 부분집합(`equipArmor`·`weaponAdjustment`·`weaponProficiency`)으로 compute-on-read 변환한다. stats-core `computeAc`/`computeThaco`는 재구현하지 않고 이 변환값을 읽는다.

- `instance.equipped === true`인 쌍만 집계한다 — 오라클 `compute_ac`(player.c:980)가 착용 슬롯 배열 `ready[]`만 순회하므로, 호출자가 전 인벤을 넘겨도 미착용 아이템이 AC/THAC0를 오염시키지 않는다.
- `equipArmor` = Σ `template.armor`(부호 유지 — 저주 장비 음수·방패 포함, WIELD 무기 armor도 포함하는 것이 오라클 충실).
- `weaponAdjustment` = `findWieldedPair`가 고른 착용 무기의 `template.adjustment`(슬롯 번호로 판정 — HELD 무기 오인 방지, WIELD 미착용이면 0).

**WIELD 판정을 복제하지 않는다(#121).** 슬롯 좌표 `WIELD_SLOT`은 원산지인 `taxonomy.ts`가 담당하고(wearflag는 1-based, `ObjectInstance.slot`은 0-based라 −1 파생), 선택 자체는 `findWieldedPair(equipped)`가 단독 담당한다. 이유는 명중 보정(`weaponAdjustment`)과 무기 피해 서술자(`combat/assemblePlayerCombatState`의 `WeaponDamage`)가 **서로 다른 모듈에서 만들어지면서 같은 아이템을 설명해야** 하기 때문이다. 각자 판정을 복제하면 그 일치가 두 구현의 우연한 동형성에 기대게 되고, 한쪽에 조건이 하나 붙는 날(부서진 무기 제외 등) 조용히 갈린다 — 두 모듈 각자는 자기 안에서 일관되므로 어느 테스트도 그 갈라짐을 잡지 못한다. 후보가 여럿이면 입력 순서상 첫 매치이며 `pairObjects`가 인벤 순서를 보존한다.
- `weaponProficiency`는 명시 입력 인자를 그대로 변환 결과에 싣는다. 캐릭터의 숙련 환산값은 `buildStatContext`가 넣는다([combat.md](combat.md) §무기 숙련).

### rand_enchant (`enchant.ts`)

`randEnchant(rng)`가 rng 주입 순수 함수로 확률표를 재현한다. `rng`는 `(min,max)=>number`(포함 구간) 주입이며 `Math.random`을 직접 호출하지 않는다(shared `makeSeededRng`+`nextIntInRange`로 재현 가능). `draw = rng(1,100)`(포함 구간)에 대해 `draw>98`={99,100}→+3(**2%**)·`draw>90`→+2(8%)·`draw>50`→+1(40%)·`draw≤50`→무변화(50%). `EnchantResult`(`enchanted`·`adjustment`·`pdiceDelta`)만 반환한다. 오라클에서 호출자는 `load_obj` 직후의 ORENCH 검사뿐이라 착용 경로는 부르지 않고 적용 시점은 아이템 생성이다. 적용은 `applyRandEnchant(props, rng)`가 한다. 걸리면 OENCHA를 켜고 `adjustment`를 그 값으로 **대입**(더하지 않음)하며 `pdice`에 변화량을 더한다. 발동 여부와 무관하게 마지막에 `pdice = MAX(pdice, adjustment)`를 적용하고, 입력을 바꾸지 않은 새 객체를 돌려준다. 호출처는 템플릿에서 새 아이템을 만드는 몬스터 소지품 굴림(`carryRoll.ts`, #225)이다. 방에 박힌 몬스터의 저장 소지품은 굴리지 않는다(내장 소지품에 ORENCH 아이템은 0개). 오라클 실소스 `object.c:258`가 기준이며, 스펙 초안의 "+3 3%"는 off-by-one 옮겨 적기 오차(합 101%)로 포팅 원칙에 따라 오라클 실값 2%를 구현한다.

### 소비 아이템 주문 분류 (`itemSpell.ts`)

`classifyItemSpell(magicpower)`가 POTION(6)·SCROLL(7)·WAND(8)에 담긴 주문을 분류한다(순수). `spellNo = magicpower − 1`이고, 결과는 다음 여섯 종류다.

| kind | 조건 | 명령 8단계 |
|------|------|-----------|
| `none` | `magicpower < 1` | 거부하지 않는다. 마셔 6단계·읽어/zap 11단계가 원본 문구로 거부한다 |
| `unported` | 미이식 6종(`UNPORTED_ITEM_SPELLS`: 빙의·귀환·소환·추적·천리안·전송), 또는 시전 게이트 ⑥ 표(`magic/spellFamily.ts` `spellFamilyOf`)에 없는 주문 | `SPELL_NOT_WIRED_MESSAGE`("아직 쓸 수 없는 주문입니다.")로 거부, 소비 없음 |
| `offensive`·`support`·`buff`·`debuff` | 계열 표 행과 `spellNo`를 함께 싣는다 | 실행기·사전 게이트 입력이다 |

`shotscur` 감소·파괴는 이 함수가 하지 않는다. 오라클 drink/readscroll/zap은 주문 함수가 성공(`if(n)`)일 때만 소비하므로(magic1.c:647·476·802) 소비는 명령 핸들러가 실행기의 `succeeded`를 받아 반영한다(§소비 아이템 사용 명령).

### 인스턴스 투영과 쌍 결합 (`objectPairing.ts`)

v2 인스턴스는 자기기술이라 결합이 템플릿 인덱스를 조회하지 않는다. `projectStats(instance)`가 인스턴스 자신의 속성에서 `ObjectStats`를 골라 복사하고(`description`·`shotscur` 제외, `keys` 배열은 새로 복사), `pairObject`(단수)·`pairObjects`(복수)가 이를 `EquippedPair.template` 자리에 둔다. `projectStats`는 필드를 하나씩 골라 복사하므로 입력이 `_id`·`owner`·`contains`·`instanceId` 같은 더 넓은 객체여도 결과에 새지 않는다. `template` 필드 이름은 그대로라 `equipStats`·`wear` 게이트·`findWieldedPair`는 바뀌지 않는다. 타입만 `ObjectTemplate`에서 `ObjectStats`로 좁혔다.

- `objnum`이 없는 인스턴스도 그대로 쌍이 된다. 복수형이 인스턴스를 드롭하는 일이 없고 **입력 순서를 보존**한다(이전에는 템플릿 미해석 인스턴스를 조용히 드롭했다).
- `instance`는 입력 참조 그대로, `template`은 매번 새로 만든 변환 객체다(입력 불변).
- 템플릿 값을 인스턴스에 복사하는 경로는 v1 올림 하나뿐이고 저장소 읽기 경계에서 일어난다. 올릴 템플릿이 없는 v1 문서는 라이브 상태에 들어오기 전에 걸러진다([`persistence.md`](persistence.md)).
- 착용 여부 필터는 여기서 하지 않는다 — 결합은 착용·미착용을 구분하지 않는 순수 조회이고 필터는 소비자 책임이다.
- 소비자(전투 스탯 조립 `combat/assemblePlayerCombatState.ts`·소지 판정 `combat/buildStatContext.ts`·학습 핸들러·소지품 대상 해석)는 같은 속성 입력에서 같은 결과를 낸다. `buildStatContext(live, flags)`는 전투 조립의 인라인 `EffectiveStatContext` 조립을 추출한 함수이며 PPROTE 판정에 P-flag hex(`flags`)를 받는다.

### 소지품 대상 해석 (`carriedTargetResolver.ts`)

`resolveCarriedObject(inventory, query, observerFlags, ordinal?)`가 오라클 `find_obj`의 **2단 스캔**을 이식한다: 1단은 미착용 소지품, 2단은 착용품(`ready[]` 슬롯 순서)이다. 매칭은 `name` + `keys` 별칭 대조([`name-matching.md`](name-matching.md))이고, 가시성 게이트는 관찰자가 `PDINVI`(은둔감지)를 들면 무조건 통과, 아니면 아이템의 `OINVIS`가 없어야 한다.

서수 기준은 오라클과 divergence가 있다(인벤 순서 근거는 [`live-world-foundation.md`](live-world-foundation.md), 추적 [#142](https://github.com/smalljiny/muhan/issues/142)). 오라클 파서가 서수 미지정 시 `val[1]=1`을 넣으므로(`command1.c:505-580`) 와이어 스키마도 `ordinal`을 `min 1`로 강제한다 — `ordinal === 0` 갈래는 라이브 경로에서 도달 불가하지만 오라클 조건(`!obj_ptr || !val`)을 문자 그대로 이식해 단위 테스트가 그 동작을 고정한다.

2단 스캔 자격은 `equipped === true`이면서 `0 <= slot < MAXWEAR`인 것으로 제한한다(오라클 루프가 그 밖의 번호에 도달할 수 없다). `equipped === true`인데 slot이 무효인 인스턴스는 1단에서도 빠져 **이름으로 지목 불가**가 된다. 조회 동작은 그대로 두고, 세션 진입 시 진단이 경고로 남긴다(아래). 슬롯 유효성 조건 `isSlotted`는 `inventoryIntegrity.ts`에 있고 이 스캔과 진단이 같이 쓴다.

### 세션 진입 결합 진단 (`inventoryIntegrity.ts`)

`diagnoseInventory(instances)`는 인벤토리에서 데이터 정합성 실패를 가려 `{ invalidSlot }`으로 돌려주는 순수 함수다. `invalidSlot`은 `equipped === true`인데 `slot`이 `null`이거나 `[0, MAXWEAR)` 밖인 인스턴스이고 입력 순서를 보존한다. **"템플릿 미해석" 진단(`unresolved`)은 없다** — v2 인스턴스는 자기기술이라 해석할 템플릿이 없고, v1 문서의 올림 실패는 저장소 읽기 경계가 경고로 남기고 조회에서 제외한다([`persistence.md`](persistence.md)).

호출 지점은 세션 **최초 입장** 하나다(`ws/liveWorldWiring.ts` 진입 래퍼의 `place` → `ws/inventoryIntegrityLog.ts`). 최초 입장 판정은 래퍼가 전투상태 carry에 쓰는 것과 같은 기준(등록된 전투상태 없음)이고, 진단 대상은 라이브 레지스트리에 실제로 등록된 엔트리의 인벤토리다. 경고 로그 1건 `{ characterId, count, items: [{ _id, objnum, slot }] }`을 남기고(`objnum`은 선택 출처 표시라 없을 수 있다), `items`는 앞 20개까지만 싣는다(초과분은 `count`로만 드러난다). 목록이 비면 로그가 없다. grace 안 재접속은 전투상태가 유지되므로 반복하지 않고, 축출·종결 뒤의 새 진입은 다시 남긴다. 진단이나 로그가 실패하면 `{ err, step: 'inventoryIntegrity', characterId }` error 로그 1건을 남기고 진입을 계속한다. 조회 경로(2단 스캔의 탈락)의 동작은 바꾸지 않으며, `objectSchema`의 slot 범위 검증도 추가하지 않았다 — 저장된 문서가 범위를 벗어나 있으면 로드 자체가 실패해 진입이 막히기 때문이다.

### 줍기 (`items/get.ts`, `ws/handlers/get.ts`, #196·#222)

`item:get{target?, ordinal?, instanceId?, all?, id?}`(`target`·`instanceId`·`all` 중 정확히 하나의 형태)가 방 바닥의 금화(MONEY, type 10, #196)와 일반 아이템(#222)을 줍는다. 이 절은 단건 줍기이고 `all`(`모두`·`모든X`, #224)은 §`모두`가 다룬다. 판정은 순수 게이트 `resolveGet`이 하고(상태를 바꾸지 않는다), 핸들러가 결과를 보고 상태 변경·전송을 한다. 오라클 `get`(`command2.c:694-816`)의 1개 줍기 분기를 따른다. 결과는 거부 9종(`stone`·`guarded`·`blind`·`not-found`·`not-takeable`·`not-yet`·`overflow`·`too-heavy`·`quest-done`)과 성공 2종(`money{item}`·`object{item}`)이다.

**게이트 표** — 앞 게이트가 이긴다. 모든 게이트는 상태 변경 전에 판정한다. 거부는 핸들러가 상태 변경·영속 마킹·성공 이벤트 없이 `error{code: rule_rejected, message, correlationId: id}`로 답한다.

| 순서 | 판정 | outcome | 문구 |
|------|------|---------|------|
| 0 | `target` 빈 문자열, `target`·`instanceId`·`all` 중 정확히 하나가 아님 등 페이로드 스키마 위반 | 라우터 거부 `error{bad_payload, correlationId: id}`(`id`가 64자 이하 문자열일 때만 싣는다), 핸들러 미호출 | — |
| 1 | 같은 서수의 `초인의 돌` 아이템 value가 1001이고 class < CARETAKER(10) | `stone` | 초인의 돌의 힘이 당신이 무언가를 줍는것을 방해합니다. |
| 2 | 방에 MGUARD 몬스터(첫 번째)가 있고 class < CARETAKER | `guarded` | `<몬스터 이름>이/가 당신이 어떤것을 줍는 것을 방해합니다.` |
| 3 | 관찰자 flags에 PBLIND | `blind` | 그런 건 보이지 않습니다. |
| 4 | 대상 해석 실패(이름 지목은 `resolveRoomItem`, id 지목은 `resolveRoomItemById`), 또는 선택된 아이템이 OINVIS | `not-found` | 그런건 여기 없어요. |
| 5 | ONOTAK 또는 OSCENE | `not-takeable` | 주을 수 있는 물건이 아닙니다. |
| 6a | MONEY(type 10): `value`가 0 이상의 안전한 정수가 아니거나 `gold + value > Number.MAX_SAFE_INTEGER` | `overflow` (포트 전용) | 당신은 더이상 가질 수 없습니다. |
| 6b | MONEY 통과 | `money{item}` | 성공(#196 그대로, 무게·개수 미적용) |
| 7 | 비-MONEY: `type > 14`(게시판 엔트리 등, 저장 스키마 범위 밖) | `not-yet` (포트 전용, #222 D10) | 아직 주울 수 없는 물건입니다. |
| 8 | 비-MONEY: `canCarry(carrier, toWeightNode(item), 'get')`가 false | `too-heavy` | 당신은 더이상 가질 수 없습니다. |
| 9 | 비-MONEY: `questnum > 0`이고 이미 완료한 임무(778-787) | `quest-done` ([`quests.md`](quests.md)) | 당신은 그것을 주울수 없습니다. 이미 당신은 임무를 완수하였습니다.. |
| 10 | 통과 | `object{item}` | 성공 |

- MONEY도 `questnum > 0`이고 이미 완료한 임무면 6a행보다 먼저 `quest-done`으로 거부한다([`quests.md`](quests.md) D7).
- 6a·6b행(MONEY 분기)은 무게 게이트 앞에서 갈린다 — #196의 "MONEY 무게·개수 미적용"을 유지하기 위해서다(#222 D7). 7~10행은 비-MONEY 분기이고 금액(value)을 보지 않는다.
- 8행 무게·개수는 오라클 `command2.c:772-776`을 따른다. `canCarry`는 개수 150과 무게 `maxWeight`(`20 + 유효 힘×10`, 바바리안은 `((level+3)/4)×10` 추가) 상한을 둘 다 strict `>`로 판정하고, 줍는 아이템의 OWTLES 내용물은 `weightOf`가 뺀다. 소지 상태 `carryState(live, flags)`는 줍기 **전** 값이라 오라클 그대로 151번째까지 들어간다. 유효 힘은 활성 기공집결의 +3을 포함한다(`buildStatContext`가 flags의 PPOWER 비트로 합성, [class-skills.md](class-skills.md)).
  - `weightCarried` = 미착용 비-OWTLES 아이템의 `weightOf` 합 + 착용 아이템 전부의 `weightOf` 합(`weight_ply`: 착용품은 OWTLES여도 센다).
  - `invCount` = 착용 수 + 미착용 수 + 미착용 OCONTN 아이템의 `shotscur` 합(`count_inv(-1)`; 오라클의 `MIN(200, …)` 상한은 150 판정에 영향이 없어 생략).
  - `context` = `buildStatContext(live, flags)` — 전투와 같은 힘·클래스·레벨.
  - OWTLES(비트 7)·OCONTN(비트 6)·OTEMPP(비트 8)는 `world/hexFlags.ts`에 있다.
- 4행: `resolveRoomItem`은 관찰자가 PDINVI일 때만 OINVIS 아이템을 후보(서수 슬롯)로 센다. 선택된 아이템이 OINVIS면 `resolveGet`이 거부하므로 투명 아이템은 누구도 주울 수 없다.
- 이름 지목은 OHIDDN을 검사하지 않아 숨은 아이템도 이름을 알면 주울 수 있다. id 지목은 OHIDDN을 거르므로(PDINVI여도 같다) 숨은 아이템의 id는 방에 없는 id처럼 `not-found`다.
- 서수 기준은 `room.items` 배열 순서다. 바닥 추가가 이름 순서 삽입이라 오라클 서수와 같다([name-matching.md](name-matching.md) §서수 기준 순서).
- **id 지목 경로** — `GetInput.selector`는 이름(`{kind:'name', query, ordinal?}`)과 개체 id(`{kind:'instance', instanceId}`) 중 하나다. 판정 순서는 ① 돌 → ② 경비 → ③ 실명 → ④ 대상 해석이고, 4행의 대상 해석만 갈린다(이름은 `resolveRoomItem`, id는 `resolveRoomItemById`의 완전 일치이며 숨은 아이템(OHIDDN)을 거른다). 5행 이후 판정은 두 경로가 같다. 1~3행이 대상 해석 앞이므로 경비·실명 상태에서는 방에 없는 id도 `guarded`·`blind`로 거부된다. id 경로의 돌 판정은 사용자가 친 서수가 없어 서수 1 기준이다. 스키마가 막는 지목 조합이 핸들러에 오면 라우터와 같은 문구의 `bad_payload`로 끊는다.
- 관찰자 flags는 핸들러가 `composeCharacterFlags`로 1회 합성해 돌·대상 해석·실명 판정에 같은 스냅샷을 쓴다.

**금화 성공 경로(#196)** — (1) `pickupMoney`로 `gold`를 가산하고(D14), (2) `room.items`에서 그 인스턴스를 참조 동일성으로 제거하고, (3) 새 `character`로 라이브 레지스트리에 재등록하고, (4) `markCharacterDirty`를 1회 부른다. 가산을 먼저 해서 던지더라도 방 아이템이 사라지지 않게 한다. 이어서 같은 방 다른 점유자에게 `item:observed` → `world:room`(단 줍는 사람이 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 점유자에게 `item:observed`는 보내지 않고 `world:room`만 보낸다, #259), 본인에게 `item:gotGold` → `character:stats` → `world:room`을 보낸다(계약은 [protocol-events.md](protocol-events.md)). 금화 드롭이 이제 템플릿 0의 속성을 싣지만 줍기 판정·가산·이벤트는 그대로다. 임무 금화면 [`quests.md`](quests.md) §확정 단계를 따르고 `character:stats` 앞에 `quest:completed`가 온다.

**일반 아이템 성공 경로(#222)** — 실패할 수 있는 준비를 모두 끝낸 뒤에만 상태를 바꾼다.
1. 새 `_id`(Mongo ObjectId 16진 문자열)를 만들고 `toOwnedObject`로 소유 문서(v2)를 만든 뒤 `objectSchema`로 검증한다. 최상위 게이트를 통과해도 내용물이 저장 스키마 밖(`type > 14` 등)이면 변환이 실패한다 — 이때는 로그를 남기고 `error{internal}`로 끝내며 방·인벤·마킹·전송은 그대로다.
2. `room.items`에서 참조로 제거 → 라이브 인벤의 순서 위치에 삽입(`insertByInventoryOrder`, 새 배열과 삽입 위치 `index`) → `markObjectDirty(doc)` 1회. 이 세 단계는 던지지 않는다. 캐릭터 문서는 바뀌지 않아 `markCharacterDirty`는 부르지 않는다. 임무 아이템이면 완료를 함께 확정하면서 캐릭터도 꼬리 이동으로 마킹한다([`quests.md`](quests.md) §확정 단계).
3. 관찰자에게 `item:observed` → `world:room`(`sendToRoom`, 본인 제외. 줍는 사람이 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 관찰자에게 `item:observed`는 생략한다, #259), 본인에게 핸들러 반환 `[item:got, inventory:added, world:room]`(임무 아이템이면 `world:room` 앞에 `quest:completed`, `character:stats`). `inventory:added.index`는 2단계 `insertByInventoryOrder`가 돌려준 삽입 위치다(핸들러 안에서는 방 위치와 구분해 `insertedAt`으로 받는다).

**소유 문서 변환과 인벤 순서(`toOwnedObject`·`insertByInventoryOrder`)** — 변환은 오라클 `get` 성공 처리 순서대로 최상위 플래그를 바꾼다: (1) OTEMPP면 OPERM2·OTEMPP 해제, (2) OPERMT면 OPERM2 설정·OPERMT 해제(`get_perm_obj`의 플래그 부분), (3) OHIDDN 해제. 결과 문서는 `owner = {type:'character', id}`, `slot: null`, `equipped: false`, `objnum` 없음, `schemaVersion: 2`이고 속성은 필드를 하나씩 골라 복사한다(`instanceId` 같은 런타임 필드가 새지 않는다). `contains`는 재귀 변환하되 **내용물의 플래그는 바꾸지 않는다**(오라클은 최상위에만 적용). 라이브 인벤과 진입 정렬은 모두 `compareInventoryOrder`(이름 `compareEucKr` → `adjustment` → `_id` UTF-8 바이트)이고, 줍기는 끝에 붙이지 않고 그 순서 위치에 삽입한다. 그래서 오라클 `add_obj_crt` 이름 정렬과 같은 서수가 되고 재접속 전후로 순서·서수가 같다(남는 차이는 [name-matching.md](name-matching.md) §서수 기준 순서). "획득 순서"는 보장하지 않는다.

**결정**
- **D1 줍기 범위** — 금화(#196)와 일반 아이템(#222, 단건)을 수령하고 `모두` 줍기는 #224가 더한다. 이전의 objnum 연결 필요성은 자기기술 인스턴스(§자기기술 아이템 인스턴스)로 해소됐고, 저장 경로는 objects 통합 라우트([save-policy.md](save-policy.md)), 인벤 이벤트는 `inventory:*`([protocol-events.md](protocol-events.md))가 담당한다.
- **D2 type 출처** — 변환기가 원본 `type`을 방 아이템(중첩 `contains`·내장 몬스터 소지품 포함)에 실어 `ItemInstance.type`으로 복사한다(필수 필드). 이름이나 id 접미사(`:gold`)로 추정하지 않는다.
- **D14 금화 가산** — 성공 경로의 가산은 기존 `pickupMoney`를 재사용해 금화 규칙을 한 곳에 둔다. `pickupMoney`는 음수·비정수만 막고 합산 범위를 검사하지 않으며 위반 시 던지므로, 6a행 `overflow` 게이트(D12)가 상태 변경 전에 먼저 거른다.

**알려진 차이 (known-divergence)** — 아래 `#196` 표지는 금화 줍기 토픽의 결정 번호이고 `#222` 표지는 일반 아이템 줍기 토픽의 결정 번호다.
- **#222 D4 인벤 순서** — 오라클의 이름·adjustment 정렬 삽입(`add_obj_crt`, `player.c:857-899`)을 따르고, (이름, adjustment)가 같으면 `_id` 바이트 순으로 결정적으로 놓는다.
- **#222 D5 임무 아이템 (#396으로 대체됨)** — 지금은 처음 주우면 완료를 기록하고 보상을 주며, 이미 완료한 임무면 `quest-done`으로 거부한다. 기준은 [`quests.md`](quests.md)이다. 대체되기 전 결정은 이렇다: `questnum > 0`이면 `not-yet`으로 거부한다(9행). 캐릭터에 임무 비트(`quests`)와 `quest_exp` 표가 없어, 임무 시스템 없이 줍게 하면 완수 판정("이미 당신은 임무를 완수하였습니다.")·경험치 지급을 빠뜨린다.
- **#222 D6 영구 아이템 재생성** — `get_perm_obj`의 플래그 전이만 하고 방 슬롯 재생성 시각은 다루지 않는다. 방 바닥은 비영속이라 재부팅하면 `rooms.json`의 영구 아이템이 다시 나타난다(오라클의 주기적 재생성에 가깝다).
- **#222 D8 소지품 묶음** — 서버가 묶음을 만들지 않고 클라이언트가 이웃한 같은 이름을 묶는다. adjustment가 와이어에 없어 이름이 같고 adjustment가 다른 아이템도 묶인다(adjustment는 PDMAGI 관찰자 전용 정보).
- **#222 D14 소지품 OINVIS** — 스냅샷과 소지품 표시는 OINVIS를 거르지 않는다. 오라클 `inventory`는 PDINVI가 없으면 OINVIS를 숨긴다(`command2.c:1209-1239`). 스냅샷은 상태 동기화라 관찰자 플래그로 거르면 PDINVI가 바뀔 때마다 재전송이 필요하다(대상 17개).
- **#222 D10 `type > 14`** — 저장 스키마 `type`은 0..14라 방 바닥 `type > 14`(게시판 엔트리)는 `not-yet`으로 거부한다(대부분 ONOTAK·OSCENE이라 5행에서 먼저 걸린다).
- **#196 D5 무게·개수 게이트(MONEY)** — MONEY에는 적용하지 않는다(#222 D7로 유지). MONEY는 인벤에 들어가지 않는다. 일반 아이템만 무게·개수를 판정한다.
- **#196 D6 `모두` 줍기** — `item:get{all: true}`가 받는다(#224, §`모두`). 이름 지목에 오는 `모두`·`모든…` 문자열은 `all`이 아니라 이름 질의라 대개 `not-found`가 된다 — `모두` 해석은 명령 입력란 파서(#264)가 `all`로 바꿔 보낸다(§텍스트 입력).
- **#196 D7 OPERMT·OTEMPP** — 금화는 사라지므로 플래그 해제가 관측 불가다. 일반 아이템은 소유 문서 변환에서 전이한다. 영구 아이템 재생성은 위 #222 D6이다.
- **PHIDDN 해제(#247)** — 줍기는 인자 검증 뒤·대상 해석 전에 `releaseStealth`로 줍는 사람의 은신을 푼다(`command2.c:712`). 대상 판정이 거부돼도 풀리고, 지목이 없어 `bad_payload`로 끊기면 풀지 않는다. OHIDDN(아이템)은 소유 문서 변환에서 해제한다.
- **#196 D9 방 바닥 비영속** — 방 바닥을 저장하지 않는다(`roomStateSchema`에 items 없음). 처치 드롭은 재부팅 시 사라진다. 주운 일반 아이템은 소유 문서로 저장된다.
- **#196 D13 연결되는 MONEY 경로** — (1) 방 바닥 MONEY(`rooms.json` `items`), (2) 라이브 몬스터 인벤 드롭, (3) 몬스터 `gold`에서 만드는 금화 드롭 세 경로로 한정한다. 내장 몬스터의 초기 소지품은 이제 라이브 인스턴스로 바뀌어(#225) 처치하면 (2) 경로로 떨어진다. 몬스터 소지품의 줍기 결과는 새 규칙 없이 기존 판정을 따른다 — 일반 아이템은 소유 문서가 되고(최상위 `flags`만 `pickupTransition`을 거치며 `adjustment`·`pdice`·`value`·OENCHA와 중첩 내용물은 유지), MONEY(내장 최상위 6개, `carry` 46슬롯)는 금화에 더해지고, 임무 아이템(`carry` 34슬롯)은 떨어지면 처음에는 완료와 함께 줍고 이미 완료했으면 바닥에 남는다. 내장 1개(계석치무)는 교역 몬스터라 떨어지지 않는다([`quests.md`](quests.md)).
- **#224 단일 넣기 컨테이너 중첩(D5)** — 원본은 문구만 내고 넣는 return 누락 버그이고, 포트는 `모두` 경로처럼 거부한다. 거부(8행)가 OCNDES 소멸(9행)보다 앞이라 OCONTN 아이템은 OCNDES 컨테이너에도 들어가지 못한다(원본은 소멸시킨다).
- **#224 OCNDES 소멸 알림(D10)** — 원본 `모두` 넣기는 소멸을 `full++`로 세어 "더이상 물건을 넣을 수 없습니다."를 내고, 전부 소멸이면 "…아무것도 갖고 있지 않습니다."를 낸다. 포트는 소멸을 실패로 세지 않고 결과 이벤트 `item:put.destroyed`로 알린다. 단일 넣기의 관찰 문구도 원본(1419 "…에 넣습니다")과 달리 관찰 페이로드에 소멸 여부가 없어 일반 넣기 관찰 문구를 쓴다.
- **#224 `모두` 넣기 전부 실패 문구** — 원본 `drop_all_obj`는 넣은 물건이 하나도 없으면(`last_obj == NULL`) `full > 0`이어도 "당신은 그것 안에 넣을 물건을 아무것도 갖고 있지 않습니다."를 내고 바로 끝낸다(`command2.c:1657-1661`이 1664-1665의 "%I안에 더이상 물건을 넣을 수 없습니다."보다 앞). 포트는 넣거나 없앤 것이 없을 때 OCONTN·용량 실패가 하나라도 있으면 `all-failed`("`<컨테이너 이름>`안에 더이상 물건을 넣을 수 없습니다.")를 내고, 실패가 없을 때만 `empty`를 낸다(`allContainer.ts` `planPutAll`).
- **#224 소지품 id 지목의 OINVIS (#222 D14 연장)** — 이름 지목(`resolveUnwornObject`·`resolveRoomItem`)과 바닥 id 지목(`containerInstanceId`, `resolveRoomItemById`)은 PDINVI가 없으면 OINVIS 아이템을 거른다(원본 `find_obj`, `object.c:145-147`). 바닥 id 지목은 OHIDDN 아이템도 PDINVI와 무관하게 거른다([`name-matching.md`](name-matching.md) §id 지목). 소지품 id 지목(버리기·넣기와 상점의 팔아·가치·수리 `objectId`의 `resolveUnwornObjectById`, 컨테이너 `containerObjectId`의 `resolveContainer` `object` 분기)은 가시성 게이트가 없어 PDINVI 없이도 OINVIS 소지품을 버리거나 팔거나 컨테이너로 지목할 수 있다. id는 OINVIS를 거르지 않는 클라이언트 소지품 목록(#222 D14)에서 오는 본인 소지품이라 가리지 않는다. 또 `containerObjectId`는 `equipped`만 보고 착용 여부를 가르므로 slot이 무효인 비정상 착용 문서도 `worn` 컨테이너로 찾는다(이름 지목의 `resolveWornObject`는 `isSlotted`로 뺀다). 이런 문서는 진입 진단(`diagnoseInventory`) 경고 대상이다.
- **#224 금화 무게·개수** — 원본 `모두` 줍기·`모두` 꺼내기·단일 꺼내기는 MONEY에도 무게·150개를 본다(954·1084·866). 포트는 #196 D5대로 금화에 무게·개수를 보지 않는다. 금화 overflow(#196 D12)는 단일이면 거부하고 `모두`면 안내 없이 건너뛴다.
- **#224 버린 아이템의 방 위치** — 원본처럼 `room.items`의 (이름, adjustment) 순서 자리에 넣는다(`insertFloorItem`).
- **#224 바닥 영속** — 원본은 OPERMT 컨테이너에서 꺼내거나(881·1138 `모두`) 넣은 뒤(1432 단일은 RBANK 방 한정·1676 `모두`) 방을 저장한다(`resave_rom`). 포트는 방 바닥이 비영속이라(#196 D9) 저장하지 않는다.
- **#224 임무 아이템** — 줍기·교환·대화로 얻은 임무 아이템([`quests.md`](quests.md))이 소지품에 있으므로 버리기·넣기 게이트가 막는다.
- **#224 `모든X` 대상 제외** — 원본은 순회 중인 항목에만 자격 검사(`모두` 줍기 936-938, `모두` 꺼내기 1067-1069, `모두` 넣기 1606-1607)를 걸고 `find_obj`가 돌려준 다음 매치 아이템에는 보지 않는다. 그래서 장면물·줍기 불가·숨은 아이템(줍기·꺼내기)이나 컨테이너 자신(넣기, OCONTN 실패로 세어진다)을 고를 수 있다. 포트는 제외를 먼저 하고 이름으로 거르므로 제외 아이템은 이름 필터로도 고르지 않는다.
- **#224 `모두` 개수 누적** — 원본은 시작 때 `count_inv`로 한 번 세고 성공마다 `cnt++`만 한다(923·970 등). 포트는 컨테이너를 줍거나 꺼내면 `1 + shotscur`를 더해 150개 경계에서 원본보다 엄격하다(단일 줍기의 소지 개수 규칙과 맞춘다). 변환 실패(스키마 밖 내용물) 항목도 판정 누적에는 들어가 있어 뒤 항목이 무게·개수 실패로 건너뛰어질 수 있다(상태 변경 전에 준비를 끝내 원자성은 지킨다).
- **#224 `모두` 꺼내기 무게 게이트** — 원본 `get_all_obj`의 무게 게이트는 컨테이너 위치와 무관하고(1084) 이미 소지 무게에 든 컨테이너 내용물을 다시 더해 본다. 포트도 그대로 따르므로 위치별로 판정하는 단일 꺼내기(866-870)와 다르다.
- **#224 `모두` 결과 문구 묶음** — 원본은 같은 이름이 이웃하면 `obj_str(last_obj, n)`로 `(x2) 사과`처럼 묶고 adjustment까지 비교한다. 포트는 결과 이벤트가 이름 목록을 싣고 클라이언트가 이름만으로 이웃한 같은 이름을 `사과 2개`로 묶는다(adjustment 비교 없음). `모두` 버리기·넣기·꺼내기·줍기 모두 같다.
- **#224 제물 금화 상한** — 원본은 상한 없이 더하고(1339·1550) 포트는 단일·`모두` 모두 `Number.MAX_SAFE_INTEGER`에서 멈춘다(`addCapped`, 저장 스키마의 정수 계약). `모두` 제물은 아이템마다 금화 10뿐이고 경험치가 없다(1550, 문구도 "약간의 상금"만).
- **#224 `모두` 버리기 전체 거부** — 사전 검사(`check_event_obj`)는 DM 예외가 없고 가시성·이름 필터와 무관하다. 보이지 않는 OINVIS 소지품이나 필터에 걸리지 않는 아이템 때문에도 전체가 거부될 수 있다(오라클 그대로).
- **#224 방 바닥 아이템 개수 상한 없음 (parity)** — 버리기·`모두` 버리기·`냥` 버리기는 방 바닥 아이템 수를 보지 않는다. 오라클 `drop`도 `add_obj_rom`(1335·`모두` 1544) 앞에 개수 검사가 없다. 한 사람이 반복해 버려 `room.items`를 키우는 속도는 인바운드 메시지 유량 게이트([ws-rate-limit.md](ws-rate-limit.md))만 제한한다. `냥` 버리기는 소지금이 남아 있는 한 바닥 금화 아이템을 새로 만든다.
- **#224 관찰 통지의 OINVIS 아이템 이름 (parity)** — `item:observed.itemNames`는 OINVIS 아이템 이름도 그대로 싣는다(관찰자의 PDINVI를 보지 않는다). 오라클 방 문구는 `%1i`가 `obj_str`(`misc.c:193`)을 거치는데 `obj_str`은 OINVIS를 가리지 않는다. 행위자 투명(PINVIS)에 따른 관찰 생략(#259)은 이와 별개다.
- **#224 단일 꺼내기의 내용물 자격 (parity)** — 단일 꺼내기는 내용물의 OSCENE·ONOTAK·OHIDDN·`questnum`을 보지 않고 OINVIS 가시성(PDINVI)만 본다. 오라클 `get` 2인자 분기(818-893)도 `find_obj`(`object.c:134-147`, OINVIS만 거른다)로 찾은 뒤 무게·개수만 보고 꺼낸다. 단일 줍기의 `not-takeable`·임무 `quest-done`([`quests.md`](quests.md) D2)과 `모두` 꺼내기의 대상 제외(1067-1069)는 꺼내기 단일 경로에 없다.

**소지품 조회·이벤트** — `inventory:list`는 PBLIND면 "당신은 눈이 멀어서 아무것도 볼 수가 없습니다!"로 거부하고, 아니면 `inventory:snapshot{reason:'list'}`로 답한다. 스냅샷은 착용품을 포함한 라이브 인벤 전체의 `{id, name, equipped, slot}` 변환이다. 진입 스냅샷(`reason:'entry'`)은 실명과 무관하게 이름을 그대로 싣고 로그에는 쓰지 않는다(#222 D12). 클라이언트 `describeEvent`는 `reason:'list'`에서 **착용품을 먼저 거른 뒤** 이웃한 같은 이름을 "이름 N개"로 묶어 쉼표로 나열한다(`소지품: A, B 2개.`, 비었으면 `소지품: 없음.`). 계약은 [protocol-events.md](protocol-events.md)다.

### 버리기·`냥` 버리기·넣기·꺼내기·`모두` (`items/drop.ts`·`put.ts`·`take.ts`·`all.ts`·`allContainer.ts`, `ws/handlers/`, #224)

`item:drop`·`item:dropGold`·`item:put`·`item:take`와 `item:get{all}`이 아이템을 소지품·방 바닥·컨테이너 사이로 옮기고 소지품이 줄어드는 변화를 제거 델타 `inventory:removed`로 알린다(#224). 오라클은 `drop`(`command2.c:1260-1483`)과 `get`을 인자 수로 가르지만 와이어는 명령 넷으로 나눈다(D2). 어순·인자 수·`냥`·`모두` 문자열 해석은 명령 입력란 파서(#264, §텍스트 입력)가 맡고 서버는 구조화된 지목만 받는다. 판정은 `items/`의 순수 게이트가 하고(상태를 바꾸지 않는다), 핸들러(`drop.ts`·`dropGold.ts`·`put.ts`·`take.ts`, `모두` 경로 `dropAll.ts`·`putAll.ts`·`takeAll.ts`·`getAll.ts`)가 결과를 보고 상태 변경·마킹·전송을 한다. 줍기 핸들러와 네 핸들러는 `ws/itemCommandDeps.ts`의 공용 deps 묶음 하나를 쓴다(D13). 핸들러 공용 조각(반환 타입·라이브 조회와 방 해석·소지품 제거·지목 접기·라이브 배열 제자리 재구성·넣기 컨테이너 사전 검증·`모두` 줍기/꺼내기 금화 정산과 소지품 삽입)은 `ws/handlers/itemHandlerCommon.ts`, 같은 게이트 키를 공유하는 오라클 거부 문구(넣기·꺼내기 컨테이너 게이트, 버리기·넣기 임무·이벤트)는 `ws/handlers/itemRejectMessages.ts`에 모았다.

**공통 규칙**
- **은신 해제** — 버리기·`냥` 버리기·넣기는 판정 전에 `releaseStealth`로 은신을 푼다(`command2.c:1278`, 거부돼도 풀린다). 꺼내기는 712가 `get` 첫머리라 같다. `모두` 경로도 같다. 지목 필드 오류(`bad_payload`)는 지목 검증 단계라 풀지 않는다.
- **지목** — 버리기·넣을 아이템은 미착용 소지품에서만 찾는다(오라클 `first_obj`, 착용품은 대상이 아니다). 이름 지목은 `resolveCarriedObject`와 같은 매칭이고 OINVIS는 PDINVI 관찰자만 후보다. `objectId`는 소지품 `_id` 완전 일치다. 꺼낼 아이템은 클라이언트가 내용물을 볼 수 없어 이름(+서수)만 받는다. 컨테이너 탐색만 소지품(미착용) → 방 바닥 → 착용품 순이고 단계마다 서수를 새로 센다(`resolveContainer`). 컨테이너는 소지품 `_id`·바닥 instanceId·이름 중 정확히 하나로 지목한다.
- **거부** — 게임 규칙 거부는 `error{rule_rejected, 오라클 문구, correlationId: id}` 1개이고 상태·마킹·관찰 전송이 없다. 스키마가 막는 지목 조합이 핸들러에 오면 `bad_payload`, 라이브 엔트리·방을 못 찾으면 `internal`이다.
- **관찰자** — `item:observed{action}`을 본인을 뺀 같은 방 점유자에게 보낸다. 행위자가 투명(PINVIS)이면 PDINVI가 없는 관찰자에게는 생략한다(#259). `world:room`은 방 바닥 목록(`room.items`)이 실제로 바뀐 명령에서만 본인과 관찰자에게 보낸다 — 버리기·`냥` 버리기·`모두` 줍기·`모두` 버리기. 제물 방의 버리기·`모두` 버리기와, 바닥 컨테이너 내용물만 바뀌는 넣기·꺼내기는 보내지 않는다.

**버리기 게이트 (`resolveDrop`)** — 앞 게이트가 이긴다. 2~5행은 class < DM일 때만 막는다(D12). 전투·MGUARD·실명 게이트와 방 아이템 개수 상한은 없다.

| 순서 | 판정 | outcome | 문구 (문구 줄) |
|------|------|---------|------|
| 1 | 미착용 소지품에서 지목 실패(1296-1301) | `not-found` | 당신은 그런것을 갖고 있지 않습니다. (1300) |
| 2 | `questnum > 0`(1305) | `quest` | 임무 아이템은 버리지 못합니다. (1306) |
| 3 | ONEWEV(1309) | `event` | 이벤트 아이템은 버리지 못합니다. (1310) |
| 4 | 내용물 한 단계 중 `questnum > 0`(1313-1324) | `contents-quest` | 임무 아이템이 들어있으면 버리지 못합니다. (1317) |
| 5 | 내용물 한 단계 중 ONEWEV | `contents-event` | 이벤트 아이템이 들어있으면 버리지 못합니다. (1321) |
| 6 | 통과 | `drop{object, sacrifice}` | 성공 |

4·5행은 내용물을 앞에서부터 보고 항목마다 임무를 먼저, ONEWEV를 다음에 판정해 처음 걸린 항목에서 끝낸다. 손자 항목은 보지 않는다. 성공이면 방이 RDUMPR(제물 방, 방 플래그 비트 1, `RoomNode.flags`)일 때 `sacrifice: true`다(D9).

**제물 방 (D9)** — 단일 버리기는 아이템이 바닥에 남지 않고 소멸하며 소지금 +10·경험치 +2를 받는다(1336-1340). 가산은 `Number.MAX_SAFE_INTEGER`에서 멈춘다(`addCapped`). `모두` 버리기는 아이템마다 소지금 +10이고 경험치는 없다(1550). 관찰자 `item:observed{drop}`은 제물 방에서도 보낸다(오라클 방 문구 1332가 제물 처리 전에 나간다).

**`냥` 버리기 게이트 (`resolveDropGold`)** — `drop_money`(1444-1483). 다른 아이템 명령과 같이 라이브 조회·방 해석 뒤 금액 형식(안전한 정수가 아니면 `bad_payload`, 은신을 풀지 않는다)을 보고, 은신을 푼 뒤 판정한다.

| 순서 | 판정 | outcome | 문구 (문구 줄) |
|------|------|---------|------|
| 1 | `amount < 1`(1457) | `negative` | 돈의 단위는 음수가 될수 없습니다. (1458) |
| 2 | `amount > gold`(1461, 같으면 통과) | `insufficient` | 당신은 그만큼의 돈을 가지고 있지 않습니다. (1462) |
| 3 | 통과 | `drop{amount}` | 성공 |

와이어 `amount`는 스키마가 1 이상 안전 정수로 막아 1행은 순수 게이트에서만 도달한다. 성공이면 `makeMoneyItem`이 이름 `N냥`·`value N`인 금화 아이템(instanceId `drop:<newObjectId()>`)을 만들어 `room.items`의 이름 순서 자리에 넣고 소지금을 뺀다. RDUMPR 처리는 없어 제물 방에서도 바닥에 남는다.

**넣기 게이트 (`resolvePut`)** — `drop` 2인자 분기(1344-1438). `모두` 분기(1377-1384)는 2행 뒤다. 무게 게이트와 내용물 임무 검사는 없다.

| 순서 | 판정 | outcome | 문구 (문구 줄) |
|------|------|---------|------|
| 1 | 컨테이너 탐색 실패(1352-1370) | `container-not-found` | 그런 물건은 없습니다. (1368) |
| 2 | 컨테이너가 OCONTN 아님(1371-1374) | `not-container` | 그것은 담을수 있는것이 아닙니다. (1373) |
| 3 | 넣을 아이템을 미착용 소지품에서 못 찾음(1386-1391) | `object-not-found` | 당신은 그런것을 갖고 있지 않습니다. (1390) |
| 4 | 아이템이 컨테이너 자신(1393-1396) | `self` | 그것을 그것 자신한테는 넣을수 없습니다. (1395) |
| 5 | `questnum > 0` && class < DM(1398-1401) | `quest` | 임무 아이템은 버리지 못합니다. (1400) |
| 6 | ONEWEV && class < DM(1402-1405) | `event` | 이벤트 아이템은 버리지 못합니다. (1404) |
| 7 | `shotscur >= shotsmax`(1407-1410) | `full` | `<컨테이너 이름>`안에 더이상 넣을 수 없습니다. (1409) |
| 8 | 넣을 아이템이 OCONTN(1412-1415) | `nested` | 담을수 있는 물건 안에 담을 수 있는 물건은 넣을 수 없습니다. (1414) |
| 9 | 컨테이너가 OCNDES(1417-1424) | `destroy{target, object}` | 성공(소멸) |
| 10 | 통과(1426-1436) | `put{target, object}` | 성공 |

**꺼내기 게이트 (`resolveTake`)** — `get` 2인자 분기(818-893). 임무 검사가 없고 초인의 돌·MGUARD·실명 게이트(718-744)는 1인자일 때만 본다. `모두` 분기(850-857)는 2행 뒤다.

| 순서 | 판정 | outcome | 문구 (문구 줄) |
|------|------|---------|------|
| 1 | 컨테이너 탐색 실패(822-843) | `container-not-found` | 그런것은 보이지 않습니다. (841) |
| 2 | 컨테이너가 OCONTN 아님(845-848) | `not-container` | 그것은 담는 종류가 아닙니다. (846) |
| 3 | 내용물에서 이름(+서수)으로 못 찾음(858-863) | `object-not-found` | 그 안에 그런것은 없어요. (862) |
| 4a | MONEY: 소지금 가산이 안전한 정수 밖(포트 전용, #196 D12) | `overflow` | 당신은 더이상 가질 수 없습니다. |
| 4b | MONEY 통과 | `money{source}` | 성공(무게·개수 미적용) |
| 5 | 비-MONEY: `canCarry(…, 'get')` 실패(866-870) | `too-heavy` | 당신은 더이상 가질 수 없습니다. (868) |
| 6 | 통과 | `take{source}` | 성공 |

3행의 가시성 게이트(OINVIS는 PDINVI 관찰자만 후보)는 매칭 앞에 걸어 서수 슬롯을 쓰지 않는다. 5행은 컨테이너 위치로 갈린다 — 방 바닥 컨테이너는 무게·개수, 소지·착용 컨테이너는 개수(150, strict `>`)만 본다(소지·착용 컨테이너 내용물은 이미 소지 무게에 들어 있다).

**`모두`** — `item:get{all}`·`item:drop{all}`·`item:put{all}`·`item:take{all}`. `all`과 함께 온 `target`은 `모든X`의 X(이름 필터)이고 단일 지목과 같은 접두 이름 규칙(`matchesTargetName`)으로 거른다. 대상을 먼저 고정한 뒤 순서대로 개별 판정하며, 앞 성공이 바꾼 소지 상태·소지금·컨테이너 `shotscur`로 매번 다시 본다. 개별 실패는 건너뛰고 계속한다. 성공분은 상태 변경 전에 변환을 모두 끝낸 뒤 한 번에 등록·마킹·통지하고, 결과 이벤트는 이름 목록 하나로 보낸다.

- **`모두` 줍기 (`planGetAll`, `get_all_rom` 909-1030)** — 사전 게이트 `stone`·`guarded`·`blind`는 단일 줍기와 같은 문구이고(718-744, 돌 서수는 1) 걸리면 전체 거부다. 대상은 바닥 순서에서 OSCENE·ONOTAK·OHIDDN을 빼고 OINVIS는 PDINVI 관찰자만 남긴다(935-937). 개별 판정은 단일 줍기 6~10행(`judgeFloorItem`)이다. 일반 성공은 개수 +1(+OCONTN이면 `shotscur`)·무게 +`weightOf`(OWTLES면 0)를 누적하고, 금화는 소지금만 늘린다. 결과가 없으면 `empty`(여기에는 아무것도 없습니다.), 무게·개수 실패나 이미 완료한 임무만 있으면 `all-failed`(가지고 있는것이 너무 무거워 더이상 가질 수가 없습니다.)다. 같은 회차에서 앞서 고른 임무 번호도 완료한 것으로 본다([`quests.md`](quests.md) D8·D13).
- **`모두` 버리기 (`planDropAll`, `drop_all_rom` 1492-1574)** — 먼저 `check_event_obj`(`object.c:13-36`)로 미착용 소지품과 내용물 한 단계에 OEVENT 또는 `questnum`이 하나라도 있으면 `event-locked`(임무 아이템이 있어 모두 버릴 수 없습니다., 1511)로 전체 거부한다. 가시성·이름 필터·class와 무관하고 DM 예외가 없다(D12). 대상은 미착용 소지품 순서에서 OINVIS(PDINVI 아님)를 빼고 이름 필터를 건 것이다(1517). class < DM이면 `questnum`·ONEWEV를 안내 없이 건너뛴다(1531-1532, 실제로는 ONEWEV만 걸린다). 대상이 없으면 `empty`(당신은 아무것도 가지고 있지 않습니다., 1561)다.
- **`모두` 넣기 (`planPutAll`, `drop_all_obj` 1584-1683)** — 컨테이너 게이트는 단일 넣기 1·2행과 같다. 대상은 미착용 소지품 순서에서 컨테이너 자신과 OINVIS(PDINVI 아님)를 빼고 이름 필터를 건 것이다(1606-1607). 아래 행이 앞 행을 이긴다: `questnum > 0` && class < DM → 안내 없이 건너뜀(1621), ONEWEV → 계급과 무관하게 안내 없이 건너뜀(1622), OCONTN → `failed`(중첩 금지, 1623), 컨테이너가 OCNDES → `destroyed`(용량을 보지 않고 `shotscur`도 늘리지 않는다, 1627-1634), 누적 `shotscur >= shotsmax` → `failed`(1636-1639), 그 밖 → `put`(누적 +1, 1640). 넣거나 없앤 것이 없을 때 `failed`가 있으면 `all-failed`(`<컨테이너 이름>`안에 더이상 물건을 넣을 수 없습니다., 1665), 없으면 `empty`(당신은 그것 안에 넣을 물건을 아무것도 갖고 있지 않습니다., 1660)다.
- **`모두` 꺼내기 (`planTakeAll`, `get_all_obj` 1040-1144)** — 컨테이너 게이트는 단일 꺼내기 1·2행과 같다. 대상은 내용물 순서에서 OSCENE·ONOTAK·OHIDDN을 빼고 OINVIS(PDINVI 아님)를 뺀 것이다(1067-1069). 금화는 가산이 안전한 정수 밖이면 안내 없이 건너뛰고 아니면 소지금만 늘린다(무게·개수를 보지 않는다). 일반 아이템은 `canCarry(…, 'get')` 실패면 건너뛰고 안내 대상으로 센다(1084-1087). 이 무게 게이트는 컨테이너 위치와 무관하다(1084) — 소지·착용 컨테이너 내용물은 이미 소지 무게에 들어 있는데 게이트가 그 무게를 다시 더해 보므로 같은 내용물에도 단일 꺼내기(위치별 판정)보다 엄격할 수 있다. 성공 누적은 개수 +1(+OCONTN이면 `shotscur`)이고 무게는 실제로 늘어나는 만큼만 더한다(방 바닥·OWTLES 소지 컨테이너면 +`weightOf`, 그 밖은 0). 꺼낸 것이 없으면 무게·개수 실패가 있을 때 `all-failed`(가지고 있는 물건이 너무 무거워 들 수가 없습니다., 1129), 없으면 `empty`(그 안에는 아무것도 없습니다., 1124)다.

**일부 실패 안내와 전부 실패** — 성공분은 결과 이벤트로 보내고, 건너뛴 실패의 안내는 본인 반환 끝에 `error{rule_rejected}`로 붙인다(`모두` 줍기는 `world:room` 뒤). 아래 표에 없는 건너뛰기는 안내하지 않는다(오라클과 같다). 상태가 하나도 바뀌지 않는 전부 실패는 결과 이벤트 없이 `error` 하나만 보낸다.

| 경로 | 안내하는 실패 | 문구 | 안내 없이 건너뜀 |
|------|---------------|------|------------------|
| `모두` 줍기 | 무게·150개, 이미 완료한 임무([`quests.md`](quests.md) D8) | 가지고 있는것이 너무 무거워 더이상 가질 수가 없습니다. | 포트 `not-yet`(type>14), 금화 overflow |
| `모두` 꺼내기 | 무게·150개 | 가지고 있는 물건이 너무 무거워 들 수가 없습니다. | 금화 overflow |
| `모두` 버리기 | — | — | 임무·ONEWEV(class < DM) |
| `모두` 넣기 | OCONTN·용량 | `<컨테이너 이름>`안에 더이상 물건을 넣을 수 없습니다. | 임무(class < DM)·ONEWEV, OCNDES 소멸(결과 이벤트 `destroyed`로만 알린다) |

OCNDES로 전부 사라진 `모두` 넣기는 상태가 바뀌었으므로 결과 이벤트(`items: []`, `destroyed` 채움)를 보낸다(D10). 포트 `not-yet`만으로 전부 건너뛴 `모두` 줍기는 `empty` 문구를 쓴다.

**소유 문서 ↔ 바닥 아이템 변환** — 다섯 방향이고 모두 순수 함수다(입력을 변형하지 않는다).

| 방향 | 함수 | 쓰는 곳 | 규칙 |
|------|------|---------|------|
| 소유 문서 → 바닥 아이템 | `toFloorItem` | 버리기·`모두` 버리기·바닥 컨테이너에 넣기 | 소유 필드(`_id`·`owner`·`slot`·`equipped`·`schemaVersion`·`objnum`)를 버리고 `contains`를 재귀 변환한다. 플래그는 바꾸지 않는다(오라클 `drop`은 플래그를 건드리지 않는다) |
| 소유 문서 → 내장 내용물 | `toContainedObject` | 소지·착용 컨테이너에 넣기 | 소유 필드를 버리고 `contains`를 재귀 보존한다. 플래그는 바꾸지 않는다 |
| 바닥 아이템 → 소유 문서 | `toOwnedObject` | 바닥 줍기·`모두` 줍기 | 줍기 전이(`pickupTransition`) |
| 바닥 컨테이너 내용물 → 소유 문서 | `toOwnedObject` + 꺼내기 전이 | 바닥 컨테이너에서 꺼내기 | 단일은 `takeSingleTransition`, `모두`는 `takeAllTransition` |
| 내장 내용물 → 소유 문서 | `toOwnedFromContained` | 소지·착용 컨테이너에서 꺼내기 | 새 `_id`와 character 소유 필드를 붙이고 꺼내기 전이를 쓴다 |

내용물이 저장 스키마 밖(`type > 14` 등)이면 소유 문서 변환이 실패한다. 단일 꺼내기는 로그를 남기고 `error{internal}`로 끝내며 상태가 그대로다. `모두` 줍기·`모두` 꺼내기는 그 항목만 건너뛰고(컨테이너·바닥에 남는다) 남는 성공이 없으면 `error{internal}`이다.

- **D6 바닥 instanceId** — 소유 문서에서 나온 바닥 아이템은 `drop:<_id>`, 그 내용물은 `drop:<_id>:<경로>`(경로는 `0`, `0.1`)다. 바닥 컨테이너에 넣은 아이템도 같은 규칙(넣기 전 `_id`)을 쓴다. `냥` 버리기의 금화는 `drop:<newObjectId()>`다. 와이어 상한 64자 안이고 `_id`가 유일해 충돌하지 않으며, 다시 주우면 새 `_id`를 받으므로 같은 아이템이 버리기·줍기를 반복해도 충돌하지 않는다.
- **D7 꺼내기 플래그 전이** — 단일 꺼내기는 OPERMT→OPERM2만(OTEMPP·OHIDDN 유지, 872-893 `get_perm_obj`)이고, `모두` 꺼내기는 OTEMPP면 OPERM2·OTEMPP를 해제한 뒤 OPERMT→OPERM2다(1088-1093, OHIDDN 유지). 원본 두 경로의 차이를 그대로 따른다. 바닥 줍기는 OHIDDN도 해제한다(§줍기).

**이벤트 순서 (소켓별 순서 계약)** — 본인은 핸들러 반환 배열로 받고, 관찰자는 `sendToRoom`(본인 제외)으로 받는다. 제거 델타 `inventory:removed`는 결과 이벤트보다 먼저다. 계약은 [protocol-events.md](protocol-events.md)다.

| 명령 | 본인 | 관찰자 |
|------|------|--------|
| 버리기 | `inventory:removed` → `item:dropped{sacrificed:false, all:false}` → `world:room` | `item:observed{drop}` → `world:room` |
| 버리기(제물 방) | `inventory:removed` → `item:dropped{sacrificed:true}` → `character:stats` | `item:observed{drop}` |
| `냥` 버리기 | `item:droppedGold` → `character:stats` → `world:room` | `item:observed{drop, itemNames:[], amount}` → `world:room` |
| 넣기(OCNDES 포함) | `inventory:removed` → `item:put{items, containerName, destroyed}` | `item:observed{put}` |
| 꺼내기(일반) | `item:taken{gold:null}` → `inventory:added` | `item:observed{take}` |
| 꺼내기(금화) | `item:taken{gold}` → `character:stats` | `item:observed{take}` |
| `모두` 줍기 | (임무 아이템마다) `quest:completed` → `item:gotAll` → `inventory:added`×N → (금화나 임무 아이템) `character:stats` 1회 → `world:room` → (실패 안내) `error` | `item:observed{get, itemNames}` → `world:room` |
| `모두` 버리기 | `inventory:removed{ids}` → `item:dropped{all:true}` → `world:room`(제물 방이면 `character:stats`) | `item:observed{drop, itemNames}` → `world:room`(제물 방이면 `item:observed`만) |
| `모두` 넣기 | `inventory:removed{ids}` → `item:put` → (실패 안내) `error` | 컨테이너에 실제로 들어간 이름이 있을 때만 `item:observed{put, itemNames}` |
| `모두` 꺼내기 | `item:taken` → `inventory:added`×N → (금화) `character:stats` → (실패 안내) `error` | 꺼낸 일반 아이템 이름이 있을 때만 `item:observed{take, itemNames}` |

`inventory:added`는 항목마다 하나씩 정렬 삽입 위치(`index`)를 실어 삽입 순서대로 보낸다. 단일 꺼내기는 금화 이름도 `items`에 싣고, `모두` 꺼내기는 금화 이름을 빼고 `gold`로만 알린다(1112-1118). `모두` 줍기의 `items`는 금화 이름을 포함한다.

**저장 마킹 순서 (D8)** — 한 명령 안에서 "더하는 쪽 먼저, 지우는 쪽 나중"이다. 아이템이 **새로 생기는 쪽**(꺼내 새로 생긴 문서·아이템이 들어간 소지·착용 컨테이너·보상 받는 캐릭터)은 일반 seam(`markObjectDirty`·`markCharacterDirty`)으로, 아이템이 **빠지는 쪽**(소지품에서 빠지는 문서의 툼스톤 `markObjectDeleted`·내용물이 빠지는 소지·착용 컨테이너 `markObjectDirtyRelocating`)은 꼬리 이동 seam(`markDirtyRelocating`)으로 마킹한다. 일반 seam은 같은 flush에 이미 대기 중인 키의 자리를 유지하므로, 빠지는 쪽까지 일반 seam이면 앞 명령(예: 줍기)이 남긴 컨테이너 키가 앞자리에 남아 "빈 컨테이너 → 새 문서" 순으로 쓰인다. 꼬리 이동이 빠지는 쪽을 호출 시점(더하는 쪽 뒤)으로 옮긴다(`ws/itemCommandDeps.ts`). 보장 범위는 [save-policy.md](save-policy.md) §아이템 명령의 objects 마킹이다.

| 명령 | 마킹 순서 |
|------|-----------|
| 버리기 | `markObjectDeleted(아이템)` 1회(바닥은 비영속이라 더하는 마킹이 없다). 제물 방은 `markCharacterDirty` → `markObjectDeleted` |
| `냥` 버리기 | `markCharacterDirty` 1회 |
| 소지·착용 컨테이너에 넣기 | `markObjectDirty(컨테이너)` → `markObjectDeleted(아이템)` |
| 바닥 컨테이너에 넣기·OCNDES | `markObjectDeleted(아이템)` 1회(컨테이너는 비영속이거나 그대로다) |
| 꺼내기(일반) | `markObjectDirty(새 문서)` → (소유 컨테이너면) `markObjectDirtyRelocating(컨테이너)` |
| 꺼내기(금화) | `markCharacterDirty` → (소유 컨테이너면) `markObjectDirtyRelocating(컨테이너)` |
| `모두` 줍기 | 새 문서마다 `markObjectDirty`(삽입 순서) → (금화) `markCharacterDirty` |
| `모두` 버리기 | `markObjectDeleted`×N(제물 방은 `markCharacterDirty`를 먼저) |
| `모두` 넣기 | (들어간 것이 있으면) `markObjectDirty(컨테이너)` 1회 → `markObjectDeleted`×(넣음+소멸) |
| `모두` 꺼내기 | 새 문서마다 `markObjectDirty` → (금화) `markCharacterDirty` → (소유 컨테이너면) `markObjectDirtyRelocating(컨테이너)` 1회 |

최선 노력이며 #222 D16과 같은 위험 창을 받아들인다([save-policy.md](save-policy.md)). 중단되면 아이템이 사라지기보다 남는 쪽(복제 위험)을 택한 순서다. 넣기의 소유 컨테이너 문서 검증(`objectSchema`)은 상태를 바꾸기 전에 하고, 실패하면 로그를 남기고 `error{internal}`로 끝낸다(상태·마킹 없음, 꺼내기의 소유 문서 변환 실패와 같다).

**라이브 상태 갱신** — 소지품은 새 배열로 바꿔 `liveRegistry.register`한다(불변). `room.items`와 바닥 컨테이너의 `contains`·`shotscur`는 라이브 월드 그래프의 가변 객체라 제자리에서 바꾼다(줍기의 `room.items` splice와 같은 carve-out). 그래서 바닥 아이템의 `contains` 배열은 인스턴스마다 따로 있어야 한다(템플릿과 공유하면 같은 템플릿의 다른 컨테이너까지 바뀐다, #225). 버린 아이템은 `room.items`의 이름 순서 자리에 들어가고(`insertFloorItem`), 컨테이너에 넣은 물건도 내용물의 이름 순서 자리에 들어간다(바닥 컨테이너 `insertFloorItem`, 소유 컨테이너 `withContained`). 소유 컨테이너 문서는 불변으로 갱신하고 `shotscur`(내용물 수)를 맞춘다(넣기 +1, 꺼내기 −1이며 0 아래로 내려가지 않는다). 꺼낸 문서는 `insertByInventoryOrder`로 인벤 순서 위치에 넣는다.

**결정**
- **D5 단일 넣기 중첩** — 컨테이너 안에 컨테이너를 넣는 단일 넣기를 거부한다(8행). 원본 단일 경로는 문구만 내고 넣는 return 누락 버그이고 `모두` 경로(1623)는 막는다. 8행이 9행(OCNDES)보다 앞이라 OCONTN 아이템은 OCNDES 컨테이너에도 들어가지 못한다(원본은 소멸시킨다).
- **D10 OCNDES** — 넣은 아이템을 없애고(툼스톤) `shotscur`를 늘리지 않는다. 본인에게는 `item:put.destroyed`로 알리고 `inventory:removed`에 싣는다. 전부 사라져도 결과 이벤트를 보낸다. 관찰자 통지는 단일 넣기면 사라진 아이템 이름으로, `모두` 넣기면 컨테이너에 실제로 들어간 이름만으로 보내고 들어간 것이 없으면 보내지 않는다(오라클 `drop_all_obj`는 소멸분을 방 문구에 넣지 않는다).
- **D12 계급 예외** — 임무·ONEWEV의 class < DM 조건은 포트 계급 상수로 판정한다. `모두` 버리기 사전 검사(`check_event_obj`)는 DM 예외 없이 전체 거부한다.
- **D13 연결** — 아이템 명령 deps 조립은 `liveWorldWiring.ts` 밖 `ws/itemCommandDeps.ts`에 있다(800줄 상한). 공격·시전·도망·은신 명령의 조립은 `ws/combatCommandDeps.ts`가 맡는다(#260).

### 착용·벗기·무장·쥐기·장비 명령 (`items/equip.ts`·`equipAll.ts`, `ws/handlers/`, #201)

`item:wear`·`item:remove`·`item:wield`·`item:hold`·`equipment:list`가 소지품 아이템을 입고 벗고 무장하고 쥐고 착용 장비를 조회한다. 오라클 함수 다섯(`wear`·`remove_obj`·`ready`·`hold`·`equipment`, `global.c:265-271`)과 일대일인 와이어 명령이다. 판정은 `items/`의 순수 함수(`resolveWear`·`resolveRemove`·`planRemoveAll`·`resolveReady`·`resolveHold`·`planWearAll`)가 하고 상태를 바꾸지 않는다. 핸들러(`wear.ts`·`remove.ts`·`wield.ts`·`hold.ts`·`equipment.ts`)가 결과를 보고 상태 변경·마킹·전송을 하며, 착용 상태 변경·소각·튕김·관찰 통지 조각은 `ws/handlers/equipCommon.ts`, 거부 문구 표는 `ws/handlers/equipMessages.ts`, 방 바닥 이동은 `ws/handlers/carriedToFloor.ts`가 담는다. 다섯 핸들러는 아이템 명령 deps 묶음(`ItemCommandDeps`) 하나를 쓰고, 장비 조회만 라이브 레지스트리와 시계를 받는다. 이벤트 계약은 [protocol-events.md](protocol-events.md)다.

**공통 규칙**
- **은신 해제** — 입어·벗어·무장·쥐어는 지목 형태 검증 뒤 판정 전에 `releaseStealth`로 은신을 풀고(`command3.c:38·504·707·875`, 거부돼도 풀린다) 반환 엔트리로만 이어서 처리한다. `모두` 분기도 빈 결과여도 푼다. 지목 필드가 어긋나 `bad_payload`로 끊기면 풀지 않는다. 장비 조회는 풀지 않는다. 인자가 없는 입력은 명령 입력란이 서버에 보내지 않고 로컬로 거부한다.
- **지목** — 입기·무장·쥐기는 미착용 소지품에서만 찾는다(`resolveUnwornTarget`: 이름은 OINVIS를 PDINVI 관찰자에게만 보이고, id는 완전 일치에 가시성 게이트가 없다). 벗기의 이름 지목은 착용품을 슬롯 번호 순으로 보고 OINVIS 게이트(PDINVI 예외)를 매칭 앞에 건다(`resolveWornObjectVisible`, 오라클 `remove_obj` 514-530). 벗기의 id 지목과 `모두` 벗기는 게이트가 없다(`remove_all` 573-583).
- **거부** — 게임 규칙 거부는 `error{rule_rejected, 오라클 문구}` 1개이고 `id`를 `correlationId`로 반향한다. 상태·마킹·관찰 전송·전투상태 재조립이 없다. `모두` 착용·벗기의 빈 결과와 저장 전 검증 실패(`error{internal}`)도 같은 반향을 한다. 라이브 엔트리·방을 못 찾으면 `internal`이다.
- **관찰자** — `item:observed{wear|remove|wield|hold|bounce}`를 본인을 뺀 같은 방 점유자에게 보낸다. 행위자가 투명(PINVIS)이면 PDINVI가 없는 관찰자에게는 생략한다(#259). `character:stats`는 보내지 않는다(AC·THAC0은 그 이벤트에 실리지 않는다).
- **상태 변경** — 바뀐 문서마다 `{ ...doc, equipped, slot }` 새 객체로 소지품 배열의 같은 위치를 바꾼 새 배열을 만들어 `liveRegistry.register`한다(위치 불변). 저장 전에 문서마다 소지품 소속·유효 슬롯·`objectSchema`를 검사하고 하나라도 실패하면 로그와 `error{internal}`로 끝내며 상태·마킹·통지가 없다. 성공하면 등록된 전투상태를 한 번 재조립하고([combat.md](combat.md)) 문서마다 `markObjectDirty`를 부른다([save-policy.md](save-policy.md)). 캐릭터 문서는 바뀌지 않아 캐릭터 마킹이 없다.

**소지품 항목의 착용 동사 (`equipVerb`, #559)** — 서버는 소지품 항목마다 그 물건을 착용하는 명령의 종류를 싣는다. 모든 소지품 이벤트가 거치는 `toInventoryItemView`(`ws/inventoryView.ts`)가 아래 표를 위에서부터 보고 정한다. 클라이언트가 원본의 부위 표를 다시 갖지 않도록 `wearflag`가 아니라 명령의 종류를 보낸다.

| 조건 (위에서부터) | `equipVerb` |
|------|------|
| `wearflag`가 입는 부위(`isWearableFlag`) | `wear` |
| `wearflag`가 WIELD(20) | `wield` |
| `wearflag`가 HELD(17)이고, 사용 동사(`useVerb`)가 없고, 늘 거부되는 물건이 아님 | `hold` |
| 그 밖(`wearflag` 0과 범위 밖 포함) | 생략 |

- **늘 거부되는 물건** — 누가 쥐어도 원본이 거부하는 이벤트(OEVENT)·임무(`questnum > 0`)·귀속(ONEWEV) 물건과 주사위 합이 100을 넘는 물건이다(`command3.c:891-907`). `wear.ts`의 `isNeverHoldable`이 판정하고, 그 안의 두 술어를 `holdGate`도 함께 써서 둘이 어긋나지 않는다.
- **보지 않는 거부** — 직업, 종족, 성별, 레벨, 결혼, 성향, 이미 찬 칸처럼 사람이나 때에 따라 다른 거부는 보지 않는다. 명령을 보내면 서버가 아래 문구로 알린다.
- **착용한 물건** — 같은 규칙으로 싣는다.
- **쥘 수 있지만 `hold`가 아닌 것** — 무기는 `wield`이고, 물약·두루마리·막대는 HELD여도 생략한다. 글로 치는 `쥐어`는 그대로 된다.

**소지품 패널의 착용 버튼 (#559)** — 웹 클라이언트는 착용하지 않은 소지품의 행에 `equipVerb`로 고른 버튼 하나를 두고, 누르면 그 물건의 id로 명령을 보낸다. 같은 이름을 묶은 행은 묶음의 첫 물건을 보낸다.

| `equipVerb` | 버튼 | 보내는 명령 |
|------|------|------|
| `wear` | `입어` | `item:wear{objectId}` |
| `wield` | `무장` | `item:wield{objectId}` |
| `hold` | `쥐어` | `item:hold{objectId}` |

- **무기에는 `쥐어` 버튼이 없다** — 원본은 무기도 쥘 수 있지만(`command3.c:887`) 행의 착용 버튼은 하나이고, 무기를 쓰는 명령은 `무장`이다. 쥐려면 글로 친다.
- **착용한 물건** — `equipVerb`가 와도 이 버튼을 두지 않는다. 착용 장비의 행에는 `벗어`만 있다.

**거부 코드와 원문** — 판정은 코드를 돌려주고 핸들러가 명령별 표로 원문을 만든다(핸들러 안에 문구 리터럴이 없다). 표는 명령마다 `satisfies Record<<명령>RejectCode, …>`라 코드가 하나 빠지면 타입 검사가 실패하고, `equipMessages.test.ts`가 코드 집합과 원문을 고정한다. 이름이 들어가는 문구의 조사는 [이름의 받침으로 고른다](transport-shell.md#이름-뒤-조사). `<이름>`은 대상 아이템 이름, `<점유물>`은 그 슬롯에 이미 있는 아이템, `<입력>`은 사용자가 친 첫 인자다.

| 명령 | 코드 | 원문 (오라클 줄) |
|------|------|------|
| 입어 | `not-found-name` | `당신은 <입력>을/를 가지고 있지 않습니다.` (50-53) |
| 입어 | `not-found-id` | `당신은 그것을 가지고 있지 않습니다.` (포트 전용, id 지목은 입력 문자열이 없다) |
| 입어 | `not-wearable` | `<이름>은/는 입는 물건이 아닙니다.` (55-59) |
| 입어 | `mage-armor` | `도술사, 불제자들은 사용할수 없습니다.` (61-65) |
| 입어 | `male-only` / `female-only` | `<이름>은/는 남자들만 입을 수 있습니다.` / `<이름>은/는 여자들만 입을 수 있습니다.` (67-77) |
| 입어 | `level` | `당신의 능력으로는 사용할 수 없는 물건입니다.` (98-102) |
| 입어 | `married-only` | `<이름>은/는 결혼한 사람들만 입을 수 있습니다.` (105-109) |
| 입어 | `neck-full` / `finger-full` | `더이상 목에 걸 수 없습니다.` / `더이상 손가락에 낄 수 없습니다.` (111-124) |
| 입어 | `occupied-head` / `occupied` | `당신은 이미 <점유물>을/를 머리에 쓰고 있습니다.` / `당신은 이미 <점유물>을/를 입고 있습니다.` (126-136) |
| 입어 | `broken` | `<이름>은/는 부서져서 입을 수 없게 되었습니다.` (138-141) |
| 입어 | `class` / `size` | `<이름>은/는 당신의 직업에 맞지 않습니다.` / `<이름>이/가 당신 몸에 맞지 않습니다.` (162-191) |
| 입어 | `nothing-to-wear` | `당신은 입을 물건을 가지고 있지 않습니다.` (475, `모두` 착용이 입을 것을 못 찾았을 때) |
| 벗어 | `not-worn` | `당신은 그것을 입고 있지 않습니다.` (532-535, 이름·id 지목이 같다) |
| 벗어 | `cursed` | `이쿠! 그것이 몸에서 떨어지지 않습니다! 저주받은 물건 같군요.` (537-540) |
| 벗어 | `nothing-worn` | `당신은 걸치고 있는게 아무것도 없습니다.` (585-588, `모두` 벗기가 벗길 것을 못 찾았을 때. 저주품만 입고 있어도 같다) |
| 무장 | `not-found` | `당신은 그런 물건을 가지고 있지 않습니다.` (714-717) |
| 무장 | `not-wieldable` | `당신은 그것을 무장할 수 없습니다.` (719-722) |
| 무장 | `mage-weapon` | `도술사, 불제자는 사용할수 없습니다.` (724-730) |
| 무장 | `male-only` / `female-only` | `<이름>은/는 남자들만 무장할 수 있습니다.` / `<이름>은/는 여자들만 무장할 수 있습니다.` (732-742) |
| 무장 | `occupied` | `당신은 이미 <점유물>을/를 무장하고 있습니다.` (744-747) |
| 무장 | `class` / `size` | `<이름>은/는 당신의 직업에 맞지 않습니다.` / `<이름>은/는 당신의 몸 크기와 맞지 않습니다.` (750-798) |
| 무장 | `level` | `당신의 능력으로는 사용할 수 없는 무기입니다.` (820-830) |
| 무장 | `bound-other` | `다른 사람의 물건은 사용할 수 없습니다.` (831-834) |
| 쥐어 | `not-found` | `당신은 그런 것을 가지고 있지 않습니다.` (882-885) |
| 쥐어 | `not-holdable` | `당신은 그것을 쥘 수 없습니다.` (887-898·904-907, 쥘 수 없는 종류·이벤트·임무·귀속·주사위 합 100 초과가 같은 문구다) |
| 쥐어 | `held-occupied` | `당신은 이미 다른것을 쥐고 있습니다.` (900-903, 점유물 이름을 쓰지 않는다) |
| 쥐어 | `class` | `<이름>은/는 당신의 직업에 맞지 않습니다.` (911-915) |
| 장비 | `nothing-worn` | `당신은 걸치고 있는게 아무것도 없습니다.` (617-620) |
| 장비 | `blind` | `당신은 아무것도 볼수가 없습니다. 당신은 눈이 멀어 있습니다.` (621-626) |

무장은 `class`가 입어와 문구가 같지만 `size`("몸 크기와")가 달라 표를 공유하지 않는다. 지목 실패가 이름·id에서 같은 문구인 명령(벗어·무장·쥐어)은 id 지목 문구를 따로 두지 않는다.

**소각·튕김은 거부가 아니라 결과 이벤트다(D5)** — 소각은 아이템이 사라지고 튕김은 관찰자 문구가 있어 `error`로만 보내면 소지품이 어긋난다. 문구는 클라이언트가 그린다.

| 결과 | 조건(코드) | 본인 | 관찰자 | 저장·재조립 |
|------|------------|------|--------|-------------|
| 착용·무장·쥐기 성공 | 게이트 통과 | `inventory:updated` → `item:equipped` | `item:observed{wear\|wield\|hold}` | `markObjectDirty`, 재조립 1회 |
| 벗기 성공(단일·`모두`) | 지목·저주 통과 | `inventory:updated` → `item:unequipped` | `item:observed{remove}` | `markObjectDirty`(문서마다), 재조립 1회 |
| 소각(착용) | `shots`(shots 1001 초과)·`ac`(check_ac 151 초과) | `inventory:removed` → `item:burned{wear}` | 없음(오라클 방 문구 없음) | `markObjectDeleted`, 재조립 없음 |
| 소각(무장) | `dice`(주사위 합 39 초과)·`shots`(600 초과)·`shatter`(ONSHAT+OALCRT) | `inventory:removed` → `item:burned{wield}` | 없음 | `markObjectDeleted`, 재조립 없음 |
| 튕김(착용) | `alignment` | `item:bounced{wear}` | `item:observed{bounce}` | 상태·마킹 불변(D6) |
| 튕김(무장·쥐기) | `alignment` | `inventory:removed` → `item:bounced` → `world:room` | `item:observed{bounce}` → `world:room` | `markObjectDeleted`, 재조립 없음 |
| 장비 조회 | 착용품 있음, 실명 아님 | `inventory:snapshot{reason:'equipment'}` | 없음 | 없음 |

- **착용 튕김은 소지품에 남는다(D6)** — 오라클 `wear`는 `del_obj_crt` 뒤 `add_obj_crt`(147-148)라 문구("바닥에 떨어집니다")와 달리 아이템이 소지품에 그대로 있다. 포트는 상태를 바꾸지 않고 문구만 낸다. 무장·쥐기 튕김은 `add_obj_rom`(761·922)이라 방 바닥으로 간다. `toFloorItem`으로 바닥 아이템(`drop:<_id>`)을 먼저 만든 뒤 소지품에서 빼고 `room.items`의 이름 순서 자리에 넣으며(#224 버리기와 같은 가변 carve-out), 방 바닥이 비영속이라(#196 D9) 재시작하면 사라진다. 성향 값이 `-1000..+1000` 스칼라라 처치로 성향이 임계값을 넘으면 튕김이 일어나며(이 문서 §플래그 게이트 predicate), 상태 규칙은 원본대로 구현했고 단위·핸들러 테스트가 성향 값을 직접 주입해 검증한다.
- **단일 착용 소각 임계** — 입어의 shots 소각은 `shotsmax > 1001 || shotscur > 1001`이고 `questnum == 0`일 때다. AC 소각은 소각 판정을 `check_ac < 30 → 0` 리셋보다 먼저 하므로 ONEWEV도 면제하지 못하고 `questnum`만 면제한다(레벨 거부는 ONEWEV도 면제한다).

**`모두` 착용 규칙 (`planWearAll`, `wear_all` 287-477, D19)** — `wearGate`를 재사용하지 않고 `wear_all`의 순서·임계를 규칙 함수 하나씩의 배열(슬롯 앞 규칙 → 슬롯 해석 → 슬롯 뒤 규칙)로 옮긴다. 단일 게이트를 재사용하면 `모두` 착용이 아이템을 태우거나 경계값에서 결과가 달라진다. 미착용 소지품을 소지품 순서로 돌며 아래 중 하나라도 맞으면 **안내 없이 건너뛴다**. 통과하면 빈 첫 슬롯에 입히고 점유 슬롯을 누적하므로 뒤 후보의 판정은 앞서 입은 것을 본다.
- 슬롯 앞: 착용 슬롯 범위 밖·0·HELD·WIELD wearflag, PDINVI 없는 관찰자에게 OINVIS, ARMOR+ONOMAG+(MAGE|CLERIC), ARMOR의 성별 거부, ARMOR+OMARRI+미혼, `shots > 1001`(+`questnum == 0`), `check_ac > 150`(+`questnum == 0`), 레벨 게이트
- 슬롯 해석: 목·손가락 만석, 단일 슬롯 점유(`resolveSlot`이 null)
- 슬롯 뒤: `shotscur < 1`, OCLSEL, 성향(OGOODO·OEVILO), OSIZE

단일 착용과 다른 세 지점: (1) shots·AC 초과를 소각하지 않고 건너뛴다, (2) AC 임계가 `> 150`(단일은 `> 151`), (3) 성향을 튕기지 않고 건너뛰며 OSIZE에 INVINCIBLE 예외가 없다(단일은 `class < INVINCIBLE`일 때만 거부). 입은 게 없으면 `nothing-to-wear`다. 입은 것이 있으면 문서 전부를 한 번에 반영하고(재조립 1회, 문서마다 `markObjectDirty`를 소지품 순서로) 본인 `item:equipped{wear, items: 소지품 순서 이름, wearflag: null}`, 관찰자 `item:observed{wear, wearflag: null}` 1회를 보낸다. `모두` 무장·쥐기는 없다 — 오라클 `ready`·`hold`에 `모두` 분기가 없어(D10) 둘은 `모두`를 이름으로 다룬다. `모든X` 필터도 없어 와이어가 `all`과 `target`을 함께 받지 않는다.

**`모두` 벗기 (`planRemoveAll`, `remove_all` 564-597)** — 슬롯 0~19 순서로 OCURSE가 아닌 착용품을 전부 벗긴다. 저주품은 안내 없이 남고, 벗긴 게 없으면(저주품만 입은 경우 포함) `nothing-worn`이다(D8). 가시성 게이트가 없다. 단일 벗기는 OCURSE면 `cursed`로 거부한다. 입기·무장·쥐기는 저주를 보지 않는다. 데이터(`objects.json`)에 OCURSE 템플릿이 지금 0개라 저주 아이템은 시드·관리자 경로로만 생긴다. 저주는 저주해소 주문(시전·아이템·몬스터 대화)이 푼다. 착용한 저주품의 OCURSE만 꺼서 개체에 저장하고, 들고만 있는 물건은 그대로다(#405, [magic.md](magic.md) §저주해소·축지법).

**유효 슬롯 범위** — 저장 스키마는 `wearflag`·`slot` 범위를 강제하지 않고 `resolveSlot`은 범위 밖 번호를 그대로 만들 수 있어, 세 지점에서 따로 막는다. (1) 단일 착용은 `wearGate` 라우팅에서 `wearflag`가 1..MAXWEAR 밖이거나 WIELD·HELD이면 `not-wearable`로 거부한다. (2) `모두` 착용은 같은 판정을 맨 앞 규칙으로 두어 안내 없이 건너뛴다. (3) 모든 착용 상태 변경은 저장 전에 착용 문서가 `0 <= slot < MAXWEAR`이고 탈착 문서가 `slot === null`인지 확인한다. 점유 슬롯도 `isSlotted` 착용품에서만 만들어(범위 밖 slot 문서는 `ready[]`에 자리가 없다) 착용품이 서로 겹치지 않는다.

**AC 경계** — `check_ac`는 BODY면 `armor × 2`, 그 밖은 `armor × 5`다. 정수 `armor`로는 어느 쪽도 151이 되지 않아(짝수와 5의 배수) `> 150`과 `> 151`의 차이가 아이템 사례로 드러나지 않는다. BODY `armor` 75(`check_ac` 150)는 단일 소각과 `모두` 건너뜀 임계를 둘 다 넘지 않고, 76(152)은 단일이 소각하고 `모두`가 건너뛴다. 151 경계는 이름 붙인 수치 술어 `isWearAcBurn`(단일, `> 151`)과 `isWearAllAcSkip`(`모두`, `> 150`)에서만 구별해 고정한다.

**착용 거부 문구의 이름 절단** — 입어 지목 실패 문구는 사용자가 친 첫 인자를 보간한다(`%S`). 명령 입력란이 인자를 와이어 접두 상한 32자(`COMMAND_TARGET_MAX`, UTF-16 길이, 서로게이트 쌍은 쪼개지 않는다)로 먼저 자르고 그 이름으로 `target`을 보내므로 서버 문구의 `<입력>`은 항상 잘린 이름이다. 오라클도 `parse`에서 자른 `str[1]`을 찍는다. 클라이언트가 로컬로 거부하는 범위 밖 서수 문구(`당신은 <입력>을/를 가지고 있지 않습니다.`)도 같은 잘린 이름을 쓴다.

**장비 조회 (`equipment.ts`)** — 오라클 판정 순서(착용 없음 → 실명)를 따른다. 착용품은 `isSlotted`로 센다. 통과하면 `inventory:snapshot{reason:'equipment'}`에 착용품을 포함한 소지품 전체(기존 소지품 뷰)를 싣고, 클라이언트가 `착용 장비: 머리 X, 몸 Y, …` 한 줄을 그린다(`orderEquipped` 순서·라벨). 조회라 상태·마킹·관찰 전송·재조립이 없고 은신도 풀지 않는다. 인자는 보지 않는다.

**알려진 차이 (known-divergence)** — 아래 항목은 스펙의 §원본과 다른 점이다.
- **`use_output` 미출력(D18)** — 오라클은 착용·무장·쥐기 성공 뒤 아이템의 `use_output`을 출력한다. 포트 객체 속성에 필드는 있지만(#272) 착용 계열은 출력하지 않는다. 지금 이 문구를 쓰는 곳은 열쇠 풀기뿐이다([door-commands.md](door-commands.md)).
- **장비 반영 시점** — 오라클은 명령마다 재계산 호출이 다르다. `hold`는 `compute_ac`·`compute_thaco`를 부르지 않고, `ready`는 `compute_thaco`만, `wear`는 `compute_ac`만, `remove_obj`는 둘 다 부른다. 그래서 원본에서는 쥔 아이템의 `armor`가 다음 재계산까지 AC에 반영되지 않는다. 포트는 compute-on-read라 착용 집합이 바뀌는 즉시 AC·THAC0 모두 반영된다([combat.md](combat.md)).
- **벗은 아이템 위치** — 소지품 배열의 같은 자리를 유지한다. 장착 여부만 바뀌고 순서 키(이름, adjustment, `_id`)가 같아 오라클 `add_obj_crt` 재삽입과 같은 자리다.
- **저장 시점** — 오라클 착용 계열은 저장을 부르지 않는다(주기 저장·퇴장 때 영속). 포트는 명령마다 write-behind 마킹한다(save-policy 원칙).
- **id 지목** — 오라클에는 없는 소지품 id 지목(`objectId`)을 둔다. 가시성 게이트가 없고(#224 선례) 착용의 id 지목 실패 문구는 입력 문자열이 없어 `당신은 그것을 가지고 있지 않습니다.`다.
- **wearflag 5·10~16 단일 착용** — 오라클 단일 `wear`의 슬롯 배치 switch(`command3.c:193-221`)에는 이 값들의 case가 없어 게이트를 통과한 아이템이 소지품에서 빠진 채 어느 슬롯에도 들지 않고 사라진다(원본 버그). 포트는 `wear_all`과 `resolveSlot`처럼 `wearflag - 1` 칸에 착용시킨다. 현재 데이터에서 해당하는 것은 wearflag 11 템플릿 1개(id 505, 방·몬스터 배치 없음)다.
- **조사** — 서버 거부 문구와 클라이언트 결과 문구는 [이름의 받침으로 조사를 고른다](transport-shell.md#이름-뒤-조사).
- **범위 밖 서수** — #264 §3.8과 같다. 원본은 은신을 푼 뒤 실패하지만 포트는 송신하지 않아 은신이 남는다.
- **장비 조회 표시** — 원본은 여러 줄이고 포트는 로그 한 줄로 잇는다. 목록 순서·라벨은 같다(`wearSlots.ts`).
- **OWEARS·OWHELD** — 플래그로 저장하지 않고 `equipped`·`slot`으로 대체한다. OWHELD가 하던 접속 시 WIELD 무기의 HELD 칸 복원은 `slot` 영속으로 대신한다.
- **접속 시 재검증 없음** — 오라클 `init_ply`는 접속 때 착용품을 일부 게이트(shots·AC·주사위·레벨)로 다시 걸러 맞지 않으면 소지품으로 돌린다. 포트는 영속된 `equipped`·`slot`을 그대로 쓴다(진단은 `diagnoseInventory` 경고만).

원본 특이점을 그대로 따르는 것(차이 아님): 착용 튕김은 문구와 달리 소지품에 남는다(D6). `모두` 착용은 단일 착용과 AC 임계·OSIZE class 예외·소각 처리가 다르다(D19). 착용 이름 지목은 벗어만 가시성 게이트가 있고 `모두` 벗기는 없다(D9). 무장은 `모두`가 없다. WIELD 무기를 `쥐어`로 HELD 칸에 쥘 수 있다.

### 소비 아이템 사용 명령 (`ws/handlers/itemUse*.ts`, #205)

소지품의 물약·두루마리·막대를 `item:drink`(`마셔`·`먹어`)·`item:read`(`읽어`)·`item:zap`(`zap`)·`item:use`(`사용`)로 써서 담긴 주문을 아이템 경로(delivery `potion`·`scroll`·`wand`)로 발동한다. 마나·클래스·습득 게이트는 CAST에만 있어 건너뛰고, 계열별 실행기와 경로별 효과 분기는 [magic.md](magic.md) §아이템 경로 (delivery) 분기가 맡는다. 핸들러는 라우터 모듈을 import하지 않고 `HandlerResult`를 돌려준다. 문구는 원본에서 앞뒤 `\n`만 뺀 원문이다.

**아이템 지목**: `objectId` 또는 `target`(+`ordinal`) 중 최대 하나다(생략하면 서버가 1단계 문구로 거부). 주문 대상은 `castTarget`(+`castOrdinal`)·`instanceId`·`characterId` 중 최대 하나다. `item:drink`는 주문 대상 필드가 없다. 아이템 해석은 소지품(미착용) → 착용 슬롯 순서이고 id 지목은 가시성 게이트가 없다(`resolveUsedItem`).

**게이트 순서**(첫 실패에서 거부. 1~8단계와 대상·사전 게이트 거부는 부수효과가 없고 소비하지 않는다)

| 순 | 마셔 | 읽어 | zap |
|---|---|---|---|
| 1 | 지목 없음 "무엇을 먹습니까?" | "무엇을 읽습니까?" | "무엇을 사용합니까?" |
| 2 | — | PBLIND "당신은 그것을 읽을 수 있는 능력이 없습니다." | PBLIND "아무 것도 보이지 않습니다!" |
| 3 | 해석 실패 "그런것은 존재하지 않습니다." | " 그런것이 존재하지 않습니다."(앞 공백이 원문) | "그런것이 존재하지 않습니다." |
| 4 | POTION 아님 "이것은 먹는 물건이 아닙니다." | SCROLL 아님 "이것은 문서구가 아닙니다." | WAND 아님 "막대나 지팡이가 아닙니다." |
| 5 | OSPECI이면 특수 물약 후 종료 | `ndice > level` "당신의 능력으로는 <이름>의 내용을 파악하지 못해 연마할 수 없습니다." | `shotscur < 1` "모두 써버렸습니다." |
| 6 | `shotscur < 1` 또는 주문 없음 "아무것도 들어있지 않습니다." | — | — |
| 7 | RNOPOT, RSUVIV "대련장에서는 아무 것도 먹을 수 없습니다." | — | — |
| 8 | 분류(`unported` 거부) → 대상 해석 → 아이템 사전 게이트 | 같음 | 같음 |
| 9 | 성향 튕김 | 같음 | 같음 |
| 10 | OCLSEL | 같음 | 같음 |
| 11 | — | RNOMAG 또는 주문 없음 "아무런 일도 일어나지 않았습니다." | "아무런 일도 일어나지 않습니다." |
| 12 | — | 읽기 대기(`readCooldowns`) | 시전 대기(`nextCastAt`, CAST와 공유) |
| 13 | 은신 해제 | 같음 | 같음 |
| 14 | — | 읽기 대기 3초 기록 | `nextCastAt = now + 3`(직업 무관) |
| 15 | — | 명령 단계 `spell_fail` 실패 → 파괴 | 실패 → 충전 1 소모 |
| 16 | 실행(potion) | 실행(scroll) | 실행(wand) |
| 17 | 성공이면 충전 감소, 1 미만이면 파괴 | 성공이면 파괴 | 성공이면 충전 1 소모(0이어도 파괴하지 않음) |

- **8단계 직후**: 대상 해석은 계열별 기존 리졸버를 쓰고(CAST와 같은 selector 규칙), 대상 없는 디버프는 거부한다. 다른 사람을 지목하면 공격 주문은 CAST와 같은 PvP 게이트를, 디버프는 안전지대(RNOKIL)만 본다([magic.md](magic.md) §공격 주문의 사람 대상·§디버프 주문 경로). 안전지대 거부는 "이 방에선 전투가 금지되있습니다."이고 충전과 개수가 그대로다. 디버프의 안전지대 판정은 원본에 없다(#319). 이어서 `checkItemPreGates(family, delivery, caster, room)`가 경로와 무관하게 무작위 없이 거부되는 주문 안쪽 게이트를 원본 문구로 판정한다. 대상은 실명·봉합구의 `class < SUB_DM`, 이혼대법의 대련장, 백치술 두루마리, 전회복 물약 "주문이 실패했습니다.", 전회복 두루마리·막대의 습득·직업·마나(비불제자의 원본 소비 버그는 소비 없는 거부로 바꾼다)다. 원본은 이 거부를 주문 함수 안(대기 기록·`spell_fail` 뒤)에서 하므로 소비가 일어날 수 있다.
- **9~10단계**: 성향 튕김은 OGOODO 물건을 성향 < −100이, OEVILO 물건을 성향 > 100이 쓸 때이고(`isAlignmentBounced`, 착용 게이트의 ±50과 다르다) 처치로 성향이 임계값을 넘으면 발동한다. 튕기면 아이템이 방 바닥으로 가고 본인 `[inventory:removed, item:bounced{drink|read|zap}, world:room]`을 받는다(관찰자는 방 뷰만). OCLSEL은 `class < CARETAKER`일 때 막는다(착용 게이트의 INVINCIBLE 기준과 다르다). 문구는 마셔 "당신직업상 그 물건을 금하고 있기 때문에 먹을 수 없습니다.", 읽어 "이것은 당신의 직업에서 금하는 금서이기 때문에 내용을 읽을 수 없습니다.", zap "당신직업세계에서 금하는 물건이기에 사용할 수 없습니다."다.
- **명령 단계 `spell_fail`**: 읽어·zap만 굴린다(직업·레벨·지능 보너스). 마셔는 주문 안쪽 굴림만 있다.
- **소비 실패 갈래**: 효과가 `succeeded: false`(예: 은둔법 전투 중 거부, 되쓰기 재조회 실패)면 소비하지 않는다.

**특수 물약**(OSPECI, `itemUseSpecialPotion.ts`): 6~17단계를 타지 않고 pdice로 효과를 고른 뒤 효과 유무와 무관하게 통지·소비한다.

| pdice | 효과 |
|---|---|
| 1·3 | 누적 접속 시간 하루 감소(하한 0)·하루 증가(상한에서 멈춤). 나이가 한 살 바뀐다([play-time-age.md](play-time-age.md)) |
| 2 | `chaos` 토글 |
| 4 | 유효 능력치 합(`effectiveStatsAt`)이 상한 + 3 이하면 base 다섯 능력치 +1. 상한 `total_st`는 `54 + trunc(level/4) + (class > 도둑 ? 25 : 0)`에 활성 기술의 가산 활보법 15·기공집결 3·참선 3·신원법 3을 더한다. 살기충전은 능력치가 아니라 가산이 없다. 신원법은 효과 가산(+5)과 상한 가산(+3)이 달라 합이 2 차이 난다. 이전의 OQ2("가산을 0으로 둔다")는 닫혔다([class-skills.md](class-skills.md)) |
| 5 | 아이템 `value` 방으로 이동(`relocateOccupant`, 출구 없는 문맥: 출발 무음·도착 announce). 레벨 제한(hilevel·lolevel)만 보고 입장 게이트는 적용하지 않는다. 목적지가 현재 방이면 효과 없음이다 |

소비는 pdice 5만 충전 규칙(`shotscur` 감소, 1 미만이면 파괴)이고 나머지는 즉시 파괴한다. pdice 1~5가 캐릭터 문서를 확정할 때 라이브 엔트리가 없으면(세션 종료 경합) `error{internal}`만 돌려주고 소비·관찰 통지를 하지 않는다. pdice 6(PPOISN)은 데이터에 없어 이식하지 않는다.

**소비와 응답**: 마셔 성공은 본인 `[효과 이벤트, item:consumed{drink}, inventory:updated | inventory:removed]`와 관찰자 `item:observed{drink}`다. 읽어는 `item:consumed{read}` + `inventory:removed`이고 방 문구가 없다. 명령 단계 실패는 본인 `magic:cast{failed, delivery}` 뒤에 소비한다. zap은 소비 문구가 없어 `inventory:updated`만 보낸다(`InventoryItemView`에 `shotscur`가 없어 바뀐 항목만 알린다). 파괴는 `markObjectDeleted`(툼스톤)이고 착용품이면 착용에서도 빼고 전투상태를 다시 조립한다. 공격 주문 물약의 자기 대상은 관찰 통지가 없다. `use_output`은 객체 스키마에 있지만 마셔·읽어·zap은 출력하지 않는다(열쇠 풀기만 쓴다, #272).

**`읽어` 대기**: `readCooldowns`(`ws/readCooldowns.ts`)는 숨어 대기와 같은 구현의 별도 인스턴스이고 3초(`READ_COOLDOWN_SECONDS`), 메모리에만 두고 세션이 끝나도 이어진다(#426). 서버를 다시 시작하면 사라지고, 원본과 달리 나가 있는 동안에도 줄어든다. zap의 대기는 등록 전투상태의 `nextCastAt`에 쓴다(미등록이면 조립·등록 뒤 쓴다).

**`사용`**(원본 `use()`, command9.c:482-552): 지목 없음·소지품(미착용)에 없음은 "무엇을 사용하시려구요?"다. `all: true`(`사용 모두`)는 `item:wear{all}`로 위임한다. 그 밖에는 은신을 푼 뒤 타입별로 위임한다. 위임은 찾은 인스턴스의 `objectId`로 해서 서수·가시성 차이로 다른 아이템을 집지 않는다.

| 타입 | 위임 |
|---|---|
| SHARP·THRUST·BLUNT·POLE·MISSILE | `item:wield` |
| ARMOR | `item:wear` |
| LIGHTSOURCE | `item:hold` |
| POTION | `item:drink`(주문 대상은 버린다) |
| SCROLL | `item:read` |
| WAND | `item:zap` |
| KEY | 같은 인자로 문 풀기(`runUnlock`)에 위임 — 첫 인자가 출구, 둘째 인자가 열쇠(as-shipped, [door-commands.md](door-commands.md) §`사용 <열쇠>` 위임) |
| 그 밖 | "그것을 어떻게 사용하시려구요?"로 거부(은신은 풀린다) |

위임받은 명령은 1단계부터 다시 탄다. 읽어·zap은 공격 주문으로 사람을 처치하면 응답을 이미 보내고 `undefined`를 돌려주므로 `사용`도 그대로 돌려준다. 무장·착용(`모두` 포함)·쥐기·마셔가 `undefined`를 돌려주면 결함이다. 명령 type과 캐릭터 id만 오류 로그로 남기고 `error{internal}` "물건 사용을 처리할 수 없습니다"(포트 문구, 상관 키 반향)로 답한다. 바닥 OUSEFL 아이템·SP_WAR·특수 두루마리(`SP_MAPSC`)는 범위 밖이다. 게시판 읽기는 [`bulletin-boards.md`](bulletin-boards.md)가 맡는다.

### 텍스트 입력 (`packages/client/src/commandLine/`, #264)

웹 클라이언트 명령 입력란(`CommandInput`)에 친 한 줄을 오라클 `parse`·`process_cmd`·`get`·`drop` 규칙으로 해석해 위 구조화 명령으로 보낸다. 해석은 클라이언트 순수 모듈이 하고 서버·와이어는 바뀌지 않는다. 결과는 `command`(와이어 명령)·`reject`(로컬 거부 문구, 송신 없음)·`passthrough`(원문 `debug:echo`) 셋 중 하나이고, `command`는 늘 `clientCommandSchema`를 통과한다(fast-check property로 고정). `passthrough`가 될 줄이 `debug:echo`의 상한(`CHAT_TEXT_MAX`, 512자)을 넘으면 `reject`로 바꿔 "명령이 너무 깁니다."를 보인다. 그대로 두면 송신 검증이 막아 사용자는 아무것도 보지 못한다. 이 문구는 원본에 없는 포트 문구다.

| 모듈 | 역할 |
|------|------|
| `tokenizeCommandLine.ts` | 오라클 `lowercize`(`misc.c:57-68`, ASCII `A-Z`만)·`parse`(`command1.c:505-580`) |
| `oracleVerbTable.ts` | 오라클 명령표(`global.c:203-557`) 활성 345항목, `{ verb, handler }` 원본 순서 |
| `resolveVerb.ts` | `process_cmd` — 정확 일치 우선, 없으면 표 순서 첫 접두 일치(글자 단위) |
| `interpretItemCommand.ts` | `get`·`drop` 인자 해석과 로컬 거부 문구 표 `ITEM_LOCAL_REJECT` |
| `interpretEquipCommand.ts` | `wear`·`remove_obj`·`ready`·`hold`·`equipment` 인자 해석과 로컬 거부 문구 표 `EQUIP_LOCAL_REJECT`(#201). 인자 헬퍼(`truncateTarget` 등)는 `argForms.ts`를 `get`·`drop`과 공유한다 |
| `interpretItemUseCommand.ts` | `drink`·`readscroll`·`zap`·`use` 인자 해석과 로컬 거부 문구 표 `ITEM_USE_LOCAL_REJECT`(#205) |
| `interpretDoorCommand.ts` | `openexit`·`closeexit`·`unlock`·`lock`·`picklock` 인자 해석과 로컬 거부 문구 표 `DOOR_LOCAL_REJECT`(#272, [door-commands.md](door-commands.md)) |
| `interpretMovementCommand.ts` | 이동 확장(귀환·경계·눌러)과 이동 `move` — 입력 동사를 원본 정규화(`normalizeMove`)해 `world:move`로 보낸다(#342, [command-line-verbs.md](command-line-verbs.md)) |
| `interpretCoreVerbCommand.ts` | 공격·주문·연마·수련·도망·숨어·잠력격발·소지품 인자 해석과 로컬 거부 문구 표 `CORE_VERB_LOCAL_REJECT`(#342, [command-line-verbs.md](command-line-verbs.md)) |
| `interpretCommandLine.ts` | 진입점. 오라클 함수 이름 → 핸들러 표(`Map`). 이 문서가 다루는 물건 동사는 `get`·`drop`·`wear`·`remove_obj`·`ready`·`hold`·`equipment`·`drink`·`readscroll`·`zap`·`use`이고, 핵심 동사의 매핑은 [command-line-verbs.md](command-line-verbs.md)에, 그 밖의 동사는 각 명령의 기준 문서에 있다. 전체 목록은 코드의 `HANDLERS`와 `interpretCommandLine`의 분기가 기준이다 |

**토크나이저**: 끝 글자가 공백·`.`·`!`·`?`면 동사 `말`(말하기, 방 말하기 — [command-line-verbs.md](command-line-verbs.md) §말하기). 그 밖은 마지막 공백 뒤 단어가 동사, 앞부분을 공백·`#`으로 잘라 빈 조각을 버린다. 숫자 조각(`-?[0-9]*`, `-` 단독은 0)은 직전 항목에 서수가 없으면 그 서수가 되고 아니면 새 인자다. 동사 바로 뒤 숫자는 동사 값이라 `2 사과 버려`는 `사과` 1번째, `3 버려`는 인자 0개다. 서수 없는 인자는 1. 서수 슬롯이 `COMMANDMAX`(7)에 닿으면 동사 + 앞 인자 4개로 멈춘다.

**동사 해석**: `get`으로 가는 입력은 `주워`·`주`·`가져`·`꺼내`·`꺼`, `drop`은 `버려`·`버`·`넣어`·`넣`이다. `가`는 `go`의 정확 일치라 `get`이 아니다. 착용 동사는 `입어`·`입`(`wear`), `벗어`·`벗`(`remove_obj`), `무장`·`무`(`ready`), `쥐어`·`쥐`(`hold`), `장비`·`장`(`equipment`)이고 `잡`은 정확 일치 `잡`(`broadsend`)이라 `hold`가 아니다. 인자 규칙은 §착용·벗기·무장·쥐기·장비 명령과 `interpretEquipCommand.ts`가 맡는다: 첫 인자만 쓰고, 인자가 없으면 로컬 거부(입어 "뭘 입으실려구요?", 벗어 "뭘 벗고 싶으세요?", 무장 "무엇을 무장하시려구요?", 쥐어 "무엇을 쥐실려구요?"), 입어·벗어는 잘린 첫 인자가 정확히 `모두`이면 `{all: true}`(서수 버림), 무장·쥐어는 `모두`도 이름이다. `장비`는 인자를 무시하고 `equipment:list`를 보낸다. 핸들러가 없는 동사·해석 못 한 동사와 첫 글자가 `!`인 줄은 passthrough다. 말하기 줄과 `말`·`"`·`'` 동사 줄은 `chat:message{channel:'say'}`로 간다.

**아이템 사용 동사**(#205): `마셔`·`먹어`(`drink`)는 `item:drink`, `읽어`(`readscroll`)는 `item:read`, `zap`은 `item:zap`, `사용`(`use`)은 `item:use`로 보낸다. 첫 인자가 아이템 지목(이름+서수)이고 둘째 인자가 주문 대상(`castTarget`·`castOrdinal`)이다. 물약은 대상을 받지 않아 둘째 이후 인자를 버린다. 인자가 없으면 지목 없이 보내 서버가 1단계 문구로 거부하게 한다(읽어 단독의 게시판 분기는 동사 서수가 2 이상이면 `board:read`로 간다, [`bulletin-boards.md`](bulletin-boards.md)). `사용`의 첫 인자가 정확히 `모두`면 `{ type: 'item:use', all: true }`만 보낸다. 아이템 서수가 와이어 범위(1~99) 밖이면 송신하지 않고 명령별 원문으로 거부한다(마셔 "그런것은 존재하지 않습니다.", 읽어 " 그런것이 존재하지 않습니다."(앞 공백이 원문), zap "그런것이 존재하지 않습니다.", 사용 "무엇을 사용하시려구요?"). 주문 대상 서수가 범위 밖이면 담긴 주문을 알 수 없어 공격 주문 원문 "그런 것은 여기에 존재하지 않습니다."로 거부한다(원본은 주문별 문구).

**`get`·`drop` 해석** — 동사가 아니라 인자 수로 가른다. 셋째 이후 인자는 버린다. 인자는 32자(`COMMAND_TARGET_MAX`)로 자른 뒤 `냥`·`모두`·`모든` 판정을 한다. 서수 1은 생략한다.

| 동사 | 인자 | 형태 | 결과 |
|------|------|------|------|
| `get` | 0 | `주워` | reject "뭘 주우시게요?" |
| `get` | 1 | `모두`·`모든`·`모든모두` / `모든X` | `item:get{all}` / `item:get{all, target: X}` |
| `get` | 1 | `X [n]` | `item:get{target, ordinal?}` |
| `get` | 2+ | `C [m] X [n]` / `C [m] 모두`·`C [m] 모든[X]` | `item:take{target, ordinal?, …}` / `item:take{all, target?: X, …}` (`…` = `containerTarget: C, containerOrdinal?`) |
| `drop` | 0 | `버려` | reject "무엇을 버리실려구요?" |
| `drop` | 1 | `…냥`(글자 2 이상) | `atol` 금액. `< 1` reject "돈의 단위는 음수가 될수 없습니다.", 안전 정수 초과 reject "당신은 그만큼의 돈을 가지고 있지 않습니다.", 그 밖 `item:dropGold{amount}` |
| `drop` | 1 | `모두`·`모든[X]` / `X [n]` | `item:drop{all, target?}` / `item:drop{target, ordinal?}` |
| `drop` | 2+ | `X [n] C [m]` / `모두 C [m]`·`모든[X] C [m]` | `item:put{target, ordinal?, …}` / `item:put{all, target?: X, …}` (`냥`은 이름) |

`모두`·`모든X`에 붙은 서수는 범위 판정 전에 버린다. 서수가 1~99 밖(0·음수·100 이상)이면 송신하지 않고 그 지목이 실패할 때의 원본 문구로 거부한다. 컨테이너와 물건이 둘 다 범위 밖이면 컨테이너 문구다.

| 위치 | 문구 |
|------|------|
| `get` 1인자 물건 | "그런건 여기 없어요." |
| `drop` 1인자 물건·넣기 물건 | "당신은 그런것을 갖고 있지 않습니다." |
| 꺼내기 컨테이너 / 물건 | "그런것은 보이지 않습니다." / "그 안에 그런것은 없어요." |
| 넣기 컨테이너 | "그런 물건은 없습니다." |

**원본과 다른 점**: 비교는 EUC-KR 바이트가 아니라 글자 단위다(ASCII 뒤에 한글이 오는 명령표 항목은 원본에서 접두 일치하지 않는다). `COMMANDMAX` 넘침의 배열 밖 쓰기는 재현하지 않는다. 원본 20바이트 절단 대신 와이어 상한 32자로 자르고, 원본의 24바이트 절단 뒤 숫자 판정(숫자 24자 이상으로 시작하는 조각을 서수로 봄)은 재현하지 않는다. 100 이상 서수와 범위 밖 서수·금액은 은신 해제·앞선 게이트 없이 문구만 보인다. 꺼내기·넣기에서 물건 서수만 범위 밖이면 컨테이너 존재·종류 게이트를 보지 않고 물건 문구로 거부한다. `!` 반복과 "이런 명령어는 없네요" 안내는 하지 않는다(#206). 줄임말(`alias_cmd`)은 [`command-aliases.md`](command-aliases.md)가 담당한다.

**표시 경로**: `App`이 `command`면 `WsClient.send`, `reject`면 `WsClient.rejectLocally(message)`, `passthrough`면 원문 `sendEcho`를 부른다. `rejectLocally`는 송신 없이 `session.lastError`를 `{ code: 'rule_rejected', message }`로 둬 서버 아이템 거부와 같은 표시·transient 수명을 따르고, sticky 오류는 덮지 않는다. 로그에는 언제나 `알림` 줄을 남긴다([`session-entry.md`](session-entry.md#에러-표면화)). 입력란 제출은 해석 전에 명령 대기열(`useCommandQueue`)을 거쳐, 줄임말이면 펼친 조각을 차례로 이 경로에 넘긴다([`command-aliases.md`](command-aliases.md)).

### 플레이어 사망 장비 처리 (#226)

오라클 `creature.c` `die()` PLAYER 분기의 장비 단계(`creature.c:471-497`)를 사망 seam(`ws/assembleDeathSeams.ts` `firePlayerDeath`)이 처리한다. 규칙 본체는 `items/deathDrop.ts`의 순수 함수다(입력 불변). `planDeathEquipmentDrop(inventory, cause, survivalRoom)`이 계획을, `toDeathFloorItems`가 바닥 아이템을, `applyDeathDropToInventory`가 부활 소지품을 만든다.

- **사망 원인**: 죽인 몬스터(`killer`)가 있으면 `'creature'`, 없으면(DoT 사망) `'player'`다. 근접 공격으로 사람에게 죽는 PvP 사망은 별도 seam `firePvpDeath`가 원인 `'player'`를 명시한다 — 무기만 바닥 temp_perm이고 나머지 착용품은 모두 바닥으로 가며, RSUVIV 방이거나 처치자가 전쟁 상대면 장비를 유지한다([combat.md](combat.md) §PvP 사망).
- **대상 자격**: 착용 중(`equipped`이고 `0 <= slot < MAXWEAR`)이며 `questnum === 0`(음수도 임무로 보고 남긴다)이고 ONEWEV·OCURSE가 없는 아이템이다. 슬롯이 무효인 착용품은 오라클 `ready[]`에 자리가 없어 처리하지 않는다.
- **규칙 (a) 무기 칸**: WIELD 슬롯(19)의 대상이 OPERM2(비트 9)도 아니면 원인과 무관하게 **바닥**으로 가며, `toFloor` 맨 앞에 놓이고 temp_perm 대상이다. 오라클의 `F_ISSET(obj, CONTAINER)`는 타입 상수 9를 플래그 번호로 읽어 실제로는 OPERM2를 검사하므로 비트 9로 이식했다.
- **규칙 (b) 나머지 착용품**: (a)에서 처리한 것을 뺀 대상을 슬롯 0..19 오름차순(같은 슬롯이 둘 이상이면 소지품 순서)으로 돌며, `'creature'`면 **소지품으로 내리고**(같은 자리에서 `equipped:false`·`slot:null`) `'player'`면 **바닥**으로 보낸다(temp_perm 없음). 같은 슬롯 번호 문서가 둘 이상인 손상 데이터도 같은 순서로 모두 처리한다.
- **temp_perm**: (a) 무기만 대상이다. 바닥 아이템의 최상위와 `contains` 전체에 OPERM2·OTEMPP를 켠다(오라클 `temp_perm`, `creature.c:533-546`).
- **RSUVIV 방**: 사망한 방이 RSUVIV면 빈 계획이다. 장비는 그대로이고 낙하 문구와 방 뷰 통지는 그래도 나간다. 전쟁 상대에게 죽었을 때도 같다([family-guild.md](family-guild.md) §전쟁).
- **바닥 투입**: 바닥 아이템의 instanceId는 `drop:<_id>`이고 사망한 방 `room.items`에 `plan.toFloor` 순서대로 하나씩 이름 순서 자리에 들어간다(`insertFloorItem`). 부활 전투상태는 `assemblePlayerCombatState`로 다시 조립해 armor·thaco·무기를 낙하 뒤 장비로 파생한다.
- **영속**: 소지품에 남는 문서는 `markObjectDirty`, 바닥으로 간 문서는 `markObjectDeleted`다. 순서와 조건은 [save-policy.md](save-policy.md). 바닥은 비영속이라 서버를 재시작하면 떨어뜨린 장비는 사라진다.
- **통지**: 본인 `inventory:snapshot{reason:'death'}`와 사망한 방 점유자(사망자 제외)의 `world:room`이다([protocol-events.md](protocol-events.md), [combat.md](combat.md)).
- **실패 시 폴백**: 준비 단계(`prepareDeathDrops`)가 던지면 로그 1건을 남기고 장비 처리 없이 부활한다(부활·풀회복이 장비 처리보다 우선). 전투상태 재조립(`assembleRevivedCombat`)이 던지면 로그 1건을 남기고 `{ ...dead, ...carry, flags }` 스프레드로 폴백한다 — armor·thaco·무기 파생과 숙련 환산값(`bareHandProficiency` 포함)·영역(`realm`)은 사망 전 값이 남지만 부활 방·풀회복은 지킨다.
- **오라클과 다른 점**: 사망 전체 방송은 통지 지점이 `chat:notice`로 보낸다([social-chat.md](social-chat.md), [combat.md](combat.md)). 문주 사망 방송은 그 바로 뒤다([family-guild.md](family-guild.md) §전쟁). DoT 사망의 MP 회복 차이, 레벨 강등은 이 토픽 밖이다. 숙련 손실은 [combat.md](combat.md) §무기 숙련의 하향이 다룬다(대련장 조건이 장비와 같다).

## 제약사항

- **스키마**: characterSchema는 무변경이다. objectSchema는 자기기술 v2로 바뀌었고(`schemaVersion: 2`) v1 문서는 저장소 읽기 경계에서 v2로 올린다([persistence.md](persistence.md)). 슬롯(`slot`)·`equipped`는 기존 필드를 쓰고, 인챈트·소각 같은 per-instance 상태는 이제 인스턴스 속성(`adjustment`·`pdice`·`shotscur` 등)에 실을 수 있으나 그 변경 경로는 착용·인챈트 토픽이 담당한다.
- **처음에 보류했다가 연결한 것** — 인벤토리 로딩(세션 진입 시 로드, 저장 대기 중인 objects 반영), 소지품 이름 해석, `progress:study`의 객체 파괴(write-behind 삭제), 처치 드롭의 룸 배치, 금화 줍기(#196), 일반 아이템 단건 줍기·소지품 조회·인벤 스냅샷·objects write-back(#222), 버리기·`냥` 버리기·넣기·꺼내기·`모두` 4종(줍기·버리기·넣기·꺼내기)·제거 델타 `inventory:removed`(#224), 입어·벗어·무장·쥐어·장비 명령과 착용 outcome(equipped·burned·bounced)의 실 소지품 반영, 탈착 시점 저주 판정, 소지품 갱신 델타 `inventory:updated`(#201), 물약·두루마리·막대 사용 명령 4종(마셔·읽어·zap·사용)과 소비 `shotscur` 감소·파괴(effect 성공 결합, #205), 플레이어 사망 장비 낙하(#226, 위 §플레이어 사망 장비 처리), `사용 <열쇠>`의 문 풀기 위임과 열쇠 `use_output`(#272), 웹 입력란의 `item:get` 송신과 넣기·꺼내기·`냥`·`모두` 입력(#264), 소지품 조회 `inventory:list` 입력(#342, [command-line-verbs.md](command-line-verbs.md)), 몬스터 초기 소지품 생성과 그때의 `rand_enchant` 적용·저장(#225), 임무 아이템 줍기(#396, [quests.md](quests.md)), 은행 조회의 pending objects 반영(#275, [bank-items.md](bank-items.md)). 웹 클라이언트 송신 경로는 방 패널 `주워` 버튼, 소지품 패널 `버려`·`벗어` 버튼과 착용 버튼(`입어`·`무장`·`쥐어`, `InventoryItemView.equipVerb`로 고른다), 종류별 사용 버튼(물약 `마셔`·두루마리 `읽어`·막대 `사용`, `InventoryItemView.useVerb`로 고르고 대상 없이 보낸다), 터치 배치에서 싸우는 동안 추천 줄에 나오는 마지막에 마신 약의 `마셔`, 추천 버튼 `소지품`, 명령 입력란이다. 터치 배치에서는 소지품 패널의 버튼을 이어 두드리던 자리로 온 버튼이 종류나 물건의 이름이 다르면 보내지 않는다([transport-shell.md](transport-shell.md)의 "터치 화면의 입력줄 여닫기").
- **두 마킹 사이 중단의 복제 창 (수용 위험, D8)** — 아이템 명령은 더하는 쪽을 먼저 쓰므로 두 write 사이에 프로세스가 죽으면 같은 아이템이 양쪽에 남을 수 있다(예: 꺼낸 새 문서는 저장되고 컨테이너는 옛 내용물 그대로). 사라지는 쪽보다 덜 해로워 받아들인 대가이고 원자성·보상 트랜잭션은 없다([save-policy.md](save-policy.md)).
- **재구현 금지 경계**: stats-core는 소비만(computeAc/computeThaco 재구현 금지), magic은 seam 호출만(spell effect 본체 재구현 금지 — magic #84 담당), enchant는 rng 주입(Math.random 직접 호출 금지).
- **E6 보류 필드 → 명시 입력**: 결혼 상태·수치 성향·무기 숙련(proficiency[5])·ONEWEV 소유자 일치는 순수 함수의 명시 입력 인자로 받는다. 착용 경로의 Character→입력 어댑터는 연결됐다(#201) — `wearActor.ts`의 `toWearActor`가 캐릭터 문서를 착용 주체로 바꾸고(결혼 상태는 `spouseName`으로 판정한다. 착용할 때만 보므로 이혼해도 입은 것은 벗기지 않는다, [marriage.md](marriage.md)), `isBoundOwner`가 ONEWEV 소유자 일치(`keys[2] === name`)를 판정한다. 무기 숙련은 `buildStatContext`가 환산값을 `projectEquipStats`에 넘긴다([combat.md](combat.md) §무기 숙련).
- **경제·은행 범위 밖**: 금화·상점·전당포·수리·소지한도는 [economy.md](economy.md), 은행 물품 보관은 [bank-items.md](bank-items.md)에서 이식(#87). 같은 방 사람에게 물건·금화 주기(`줘`)는 [item-give.md](item-give.md). 몬스터와 물물교환(`교환`)은 [item-trade.md](item-trade.md).

## 관련 문서

- 오라클: `docs/notes/game-analysis-20260625/a8-items-economy.md` §1~6, `legacy/muhan/src/`(`command3.c`·`object.c`·`magic1.c`·`mtype.h`·`player.c`)
- 의존 스펙: `docs/specs/stats-core.md`(EffectiveStatContext 소비) · `docs/specs/magic.md`(`delivery`·아이템 경로 분기, §아이템 경로 (delivery) 분기) · `docs/specs/creature-spawn.md`(SpawnTemplateIndex 선례)

## Decisions

| Decision | Rationale |
|---|---|
| 착용 버튼을 위해 와이어에 싣는 것: 부위 번호가 아니라 명령의 종류 | `useVerb`와 같다. 클라이언트가 원본의 부위 표를 다시 갖지 않는다 |
| 착용 동사와 사용 동사: 필드를 `equipVerb`와 `useVerb`로 따로 둔다 | 쓰임이 다르고, 한 물건에 둘 다 있을 수 있다(WIELD인 물약이 데이터에 있다) |
| 늘 거부되는 `쥐어`: 버튼을 두지 않는다 | 눌러서 될 일이 없는 버튼이다. 데이터에서는 사용 동사가 없는 물건 6종(임무 4, 귀속 1, 이벤트 1)이 해당한다 |
| 사람마다 다른 거부: 버튼을 두고 서버가 까닭을 알린다 | 미리 막으면 소지품 항목이 레벨과 장비가 바뀔 때마다 달라져야 한다 |
| 무장하면 사라지는 무기: `무장` 버튼이 막거나 묻지 않는다 | 글로 쳐도 같은 원본의 규칙이다(`command3.c:800-815`). 버튼은 명령의 결과를 바꾸지 않는다 |
| `모두 입어` 버튼: 소지품 패널에 두지 않는다 | 행의 버튼은 물건 하나의 명령이다. 자주 쓰는 명령의 버튼(#559)에서 따로 다룬다 |
