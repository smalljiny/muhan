# 아이템·장비 (items)

> `data/world/objects.json` object 템플릿 인덱스 위에서 착용 게이트(wear/ready/hold)·파생 스탯 변환·rand_enchant·소비 아이템 magic 배달을 순수 함수 + 확장 지점(seam)으로 재현하는 서버 아이템 계층. `packages/server/src/items/`.

## 개요

무한의 모든 아이템은 `object` 구조체 하나(type 0~14)로 표현되며, 착용은 오라클의 `ready[20]` 슬롯 배열에 포인터를 꽂고 다층 게이트(직업·성별·성향·크기·레벨)를 통과하는 방식이다. 이 계층은 그 규칙(무엇을)을 오라클(`command3.c`·`object.c`·`magic1.c`·`mtype.h`) 충실로 이식하되, 구현 방식(어떻게)은 순수 함수 + seam으로 재설계한다.

계층 경계는 **순수 로직 + 조회 인덱스 + seam**이다. 아이템 인스턴스는 템플릿 번호 없이 오라클 `struct object`의 게임 속성을 모두 싣는 **자기기술 값**이다(#222). 방 바닥 줍기(금화·일반 아이템)·소지품 조회·objects write-back은 연결됐고, 착용·버리기·넣기·꺼내기·WS 착용 명령 파싱·실 인벤 이동(착용 outcome)은 연결 보류(§제약사항)로 둔다. 이 계층은 입력을 받아 새 값(불변)이나 판별 outcome을 반환하는 순수 함수를 제공한다. `objectSchema`는 v2(자기기술)로 바뀌었고 v1 문서는 저장소 읽기 경계에서 승격한다([`persistence.md`](persistence.md)).

## 구조 / 스키마

### 모듈 (`packages/server/src/items/`)

| 모듈 | 책임 |
|------|------|
| `taxonomy.ts` | object 타입 상수 0~14·`isWeapon(type)`·wearflag 슬롯 상수(BODY=1…WIELD=20, MAXWEAR=20)·**`WIELD_SLOT`(=WIELD−1, 0-based 19)**·`routeWearCommand`·`resolveSlot` |
| `flags.ts` | object 플래그 비트 상수·게이트 predicate(성별·성향·직업·크기·저주·결혼·귀속·enchant) + 종족/성별 상수 |
| `objectTemplate.ts` | `ObjectStats`·`ObjectTemplate` 타입, `buildObjectTemplateIndex(raw)` → `ReadonlyMap<objnum, ObjectTemplate>`·`loadObjectTemplates(worldRoot?)` 부팅 seam. 인덱스는 v1 승격의 출처다(페어링에는 쓰지 않는다) |
| `objectPairing.ts` | `projectStats(instance)`(인스턴스 → `ObjectStats` 투영)·`pairObject`·`pairObjects` — `EquippedPair` 생성의 단일 출처 |
| `carriedTargetResolver.ts` | `resolveCarriedObject` — 소지품 스코프 이름·서수 대상 해석(오라클 `find_obj` 2단 스캔) |
| `inventoryIntegrity.ts` | `isSlotted`(착용 슬롯 유효성 조건의 단일 출처)·`diagnoseInventory` — 착용인데 slot 무효인 인스턴스를 가려내는 순수 진단 |
| `get.ts` | `resolveGet` — 방 바닥 줍기 판정 게이트(금화·일반 아이템, 상태를 바꾸지 않는다) |
| `carryState.ts` | `carryState(live, flags)`·`toWeightNode` — 오라클 `weight_ply`·`count_inv(-1)` 공식의 소지 무게·개수 산출 |
| `toOwnedObject.ts` | `toOwnedObject(item, characterId, id)` — 바닥 아이템 → 소유 문서(v2) 변환(오라클 `get` 플래그 전이) |
| `inventoryOrder.ts` | `insertById` — 라이브 인벤을 `_id` 바이트 사전순 위치에 삽입하고 `{ inventory, index }`(새 배열과 삽입 위치)를 돌려준다. 위치 판정의 단일 출처라 호출부가 다시 찾지 않는다 |
| `equipStats.ts` | `projectEquipStats` — 착용 객체 → `EffectiveStatContext` 기여 필드 compute-on-read 변환. **`findWieldedPair`** — 착용 WIELD 무기 선택의 단일 출처 |
| `wear.ts` | `wearGate`(방어구)·`readyGate`(무기 장착)·`holdGate`(쥠) 다층 게이트 순수 함수 |
| `enchant.ts` | `randEnchant(rng)` 확률 순수 함수(rng 주입) |
| `consume.ts` | `deliverConsumable` — POTION/SCROLL/WAND magic 배달 분류 seam |
| `index.ts` | 공개 배럴 |

### 자기기술 아이템 인스턴스 (#222)

오라클 `struct object`(`mstruct.h:112`)에는 템플릿 번호가 없고, 방 파일과 플레이어 파일은 구조체 전체를 저장한다. 포트도 같은 모델을 따른다. 인스턴스가 속성을 모두 싣고 템플릿을 참조하지 않는다. 이름 대조로 `objnum`을 붙이는 방식은 방·몬스터 소지품 8,622개 중 같은 이름 템플릿이 없는 976개(11%)를 연결하지 못하고 일부는 수치가 바뀌어 채택하지 않았다.

```
ObjectProperties (shared)          — 오라클 struct object의 게임 속성 전부(use_output 제외, 19필드)
  ├─ ItemInstance (월드 그래프)    = { instanceId, ...ObjectProperties, contains: ItemInstance[] }
  └─ OwnedObject (objectSchema v2) = { _id, owner, slot, equipped, objnum?, schemaVersion: 2,
                                       ...ObjectProperties, contains: ContainedObject[] }
                                     ContainedObject = { ...ObjectProperties, contains: ContainedObject[] }

ObjectStats    = Omit<ObjectProperties, 'description' | 'shotscur'>   — 출처 없는 스탯(keys는 readonly)
ObjectTemplate = ObjectStats & { objnum: number; description: string } — objects.json 조회 인덱스
EquippedPair   = { instance: ObjectInstance, template: ObjectStats }   — template = projectStats(instance)
```

- `ObjectProperties`는 `name`·`description`·`keys`·`type`·`value`·`weight`·`adjustment`·`shotsmax`·`shotscur`·`ndice`·`sdice`·`pdice`·`armor`·`wearflag`·`magicpower`·`magicrealm`·`special`·`questnum`·`flags`다. 모두 **필수**다 — 소비처가 누락 분기를 따로 두지 않도록 생산 경로(월드 그래프 로더·금화 드롭·테스트 팩토리)가 전부 채운다. 변환기가 방 아이템(중첩 `contains`·내장 몬스터 소지품 포함)에 `weight`·`adjustment`·`shotsmax`·`shotscur`·`ndice`·`sdice`·`pdice`·`armor`·`wearflag`·`magicpower`·`magicrealm`·`special`·`questnum` 13필드를 싣고, 월드 그래프 로더가 raw → 인스턴스로 복사한다([`world-view.md`](world-view.md)).
- 템플릿은 "새 인스턴스를 찍는 틀"로만 쓴다(오라클 `load_obj`). 현재 용도는 v1 문서 승격과 금화 드롭 교차 테스트이고, 후속 몬스터 소지품 생성이 쓴다.
- 내용물(`contains`)은 별도 문서가 아니라 소유 문서 안에 내장한다(재귀).
- **금화 드롭 필드 구분**(오라클 `load_obj(0)` 뒤 이름·value만 바꾸는 동작, `combat/deathDistribution.ts`): `name`은 런타임 `"${gold}냥"`, `value`는 몬스터 gold이고, `description`·`keys`·`type`·`weight`·`shotsmax`·`shotscur`·그 밖의 속성·`flags`는 템플릿 0(`objects.json` id 0 미러, 교차 테스트)이다. 이전에는 드롭이 type·value·flags만 가졌고 이제 `description`·`weight`·`shotsmax`·`shotscur`도 템플릿 0 값을 싣는다.

### ObjectTemplate·ObjectStats (런타임 타입)

`ObjectStats`는 `ObjectProperties`에서 표시용 `description`과 런타임 가변값 `shotscur`를 뺀 투영 타입이다. 페어링·착용 스탯 계산이 읽는 단일 형태이며 템플릿과 인스턴스 투영(`projectStats`) 모두 이 형태를 만든다. `keys`는 별칭 배열(예 `["단도","도","단"]`)로, 오라클 `EQUAL`(`mtype.h:579`)이 `name` + `key[0..2]` 4필드를 검사하므로 이름 리졸버가 성립하려면 스탯이 별칭을 실어야 한다.

`ObjectTemplate = ObjectStats & { objnum, description }`은 objectSchema(인스턴스 문서)와 별개인 런타임 조회 타입이다. `description`은 v1 문서 승격([`persistence.md`](persistence.md))이 템플릿에서 가져오므로 인덱스가 싣는다. `shotscur`는 여전히 싣지 않는다(인스턴스 소유). `world/spawn.ts`의 `SpawnTemplateIndex` 관례(필요 필드만 복사해 raw 번들과 분리, `ReadonlyMap` 반환, `loadWorldFile` seam)를 미러링한다.

`buildObjectTemplateIndex`는 `type > 14`(게시판 엔트리 type 100~120, 18개)를 인덱스에서 제외한다. `data/world/objects.json` 709 엔트리 → 기준 691 엔트리. `flags`는 hex 문자열 비트필드(예 `"0800000000000000"`)로 그대로 보존한다.

### 착용 슬롯 인덱싱

`object.slot`은 0-based(`wearflag − 1`, 0~19)로 objectSchema의 기존 `slot`(nullable int)·`equipped`(boolean) 필드에 저장한다. 오라클의 `ready[20]` 포인터 배열·OWEARS/OWHELD 착용 플래그는 `equipped:true` + `slot`으로 **대체**하며, 별도 flag 영속 필드를 두지 않는다.

다중 슬롯 부위는 `resolveSlot(wearflag, occupied)`이 first-free 0-based 인덱스(만석이면 null)를 반환한다: NECK(wearflag 4)는 슬롯 3·4(2칸), FINGER(wearflag 9)는 슬롯 8~15(8칸), 그 외 단일 부위는 슬롯 `wearflag − 1` 하나. 오라클 `command3.c` `switch(wearflag)` 구조를 그대로 이식한다.

## 동작

### 플래그 게이트 predicate (`flags.ts`)

flags(hex string) 위에서 `world/hexFlags.js`의 `F_ISSET`으로 비트를 판정하는 순수 predicate substrate다. 게이트 순서·ARMOR type 검사·INVINCIBLE 전역 우회 조립은 소비자(`wear.ts`) 담당이며, 이 모듈은 predicate만 제공한다.

- `genderAllowed(flags, gender)` — ONOFEM(여성 거부)·ONOMAL(남성 거부). 오라클 명명 역전 반영(gender 1=남/2=여).
- `alignmentAllowed(flags, alignment)` — OGOODO+성향<−50 거부, OEVILO+성향>50 거부. **알려진 차이(known-divergence)로 동작하지 않음** — `alignment` 실 값 범위가 `[0,2]`(생성 인터뷰 1|2 + backfill 중립 sentinel 0)라 두 조건이 항상 거짓이고 성향 착용 제한이 걸리지 않는다. 오라클 임계값을 현 값 범위에 맞춰 "고치면" 오라클 상수가 소실되므로 보존한다 — E6 성향 시스템([#123](https://github.com/smalljiny/muhan/issues/123))이 `-1000..+1000`을 도입하면 코드 변경 없이 동작한다([character-flags.md](character-flags.md)).
- `sizeAllowed(flags, race)` — `i = OSIZE1?2:0 + OSIZE2?1:0`; 1=소형(GNOME/HOBBIT/DWARF)·2=중형(HUMAN/ELF/HALFELF/ORC)·3=대형(HALFGIANT)·0=무제한. INVINCIBLE 우회는 담지 않는다(호출자가 외부 래핑).
- `classAllowed(flags, class)` — ONOMAG+(MAGE|CLERIC) 거부 + OCLSEL 게이트 융합. 게이트 순서상 ONOMAG·OCLSEL이 분리 검사되어야 하므로 착용 게이트는 이 융합 predicate를 쓰지 않고 아래 `oclselBlocks`를 쓴다.
- `oclselBlocks(flags, class)` — OCLSEL 세트 + (OCLSEL+class) 비트 없음 + class<INVINCIBLE이면 거부(true). 세 게이트가 공유해 INVINCIBLE 우회를 단일 출처로 둔다.
- `isCursed`(OCURSE)·`isPersonalBound`(ONEWEV)·`isMarriageGated`(OMARRI)·`needsRandEnchant`(ORENCH) — 단순 비트 조회. OCURSE는 `world/hexFlags.js`에서 재사용한다(중복 정의 없음).

### 착용 게이트 (`wear.ts`)

세 게이트 모두 오라클 순서대로 첫 실패에서 즉시 판별 outcome을 반환하는 순수 함수다. E6 보류 필드(결혼 상태·수치 성향·무기 숙련·ONEWEV 소유자 일치)는 명시 입력 인자(`WearActor`·`isBoundOwner`)로 받는다. outcome은 `equipped`(slot·equipped 설정된 새 인스턴스, 불변)·`rejected`·`burned`(밸런스 소각)·`bounced`(성향 반발) 판별 유니온이다.

- **`wearGate`(방어구, `command3.c` wear 52~194)**: 라우팅(WIELD/HELD/미착용 거부) → ①ONOMAG(type===ARMOR) → ②성별(type===ARMOR) → ③shots 소각(`>1001`, questnum==0) → ④레벨/AC(`check_ac`=armor×5·BODY armor×2; `>151 && questnum==0`→burned; `<30`→0; `class<INVINCIBLE && questnum==0 && !ONEWEV && level<check_ac`→rejected) → ⑤결혼(type===ARMOR) → ⑥슬롯 점유 → ⑦파손(shotscur<1) → ⑧성향→bounced → ⑨OCLSEL → ⑩OSIZE. AC 소각은 `<30→0` 리셋 이전에 검사하며, ONEWEV은 레벨 거부만 면제하고 소각은 면제하지 않는다.
- **`readyGate`(무기 장착 WIELD, `command3.c` ready 691~)**: ①WIELD 아님 거부 → ②마법사 무거운무기 제한(SHARP/THRUST + dice합>14 + questnum==0 + !ONEWEV + MAGE/CLERIC — 플래그 없는 dice 규칙) → ③성별(SHARP/THRUST 조건부) → ④WIELD 슬롯 점유 → ⑤OCLSEL → ⑥성향→bounced → ⑦OSIZE → ⑧dice 소각(`>39`, questnum==0 && !ONEWEV) → ⑨shots 소각(`>600`, !ONEWEV만 — questnum 무관, ⑧과 비대칭) → ⑩ONSHAT+OALCRT 소각 → ⑪레벨(check_dmg=dice합; FIGHTER−7·ASSASSIN/THIEF−3·PALADIN/RANGER−2; `check_dmg>15 && !ONEWEV && level<check_dmg×3 && questnum==0`) → ⑫ONEWEV 귀속(isBoundOwner 불일치 거부).
- **`holdGate`(쥠 HELD, `command3.c` hold 860~)**: ①HELD/WIELD 아님 거부 → ②이벤트템/임무템(OEVENT‖questnum>0) → ③귀속템/임무템(ONEWEV‖questnum>0) → ④HELD 슬롯 점유 → ⑤강력무기(dice합>100) → ⑥OCLSEL → ⑦성향→bounced. 통과 시 type 무관하게 equipped=true + HELD 슬롯(16)을 무조건 설정한다(오라클 `type<ARMOR` 분기는 drop된 OWHELD 플래그 전용).

저주(OCURSE)는 세 착용 게이트가 검사하지 않는다 — 오라클에서 저주는 탈착(remove) 시점에 작용한다. `isCursed` predicate는 탈착 enforcement substrate로만 제공되고 그 연결은 보류된다.

### 파생 스탯 변환 (`equipStats.ts`)

`projectEquipStats(equipped, weaponProficiency)`가 착용 (ObjectInstance, ObjectStats) 쌍 집합을 `EffectiveStatContext` 기여 부분집합(`equipArmor`·`weaponAdjustment`·`weaponProficiency`)으로 compute-on-read 변환한다. stats-core `computeAc`/`computeThaco`는 재구현하지 않고 이 변환값을 읽는다.

- `instance.equipped === true`인 쌍만 집계한다 — 오라클 `compute_ac`(player.c:980)가 착용 슬롯 배열 `ready[]`만 순회하므로, 호출자가 전 인벤을 넘겨도 미착용 아이템이 AC/THAC0를 오염시키지 않는다.
- `equipArmor` = Σ `template.armor`(부호 유지 — 저주 장비 음수·방패 포함, WIELD 무기 armor도 포함하는 것이 오라클 충실).
- `weaponAdjustment` = `findWieldedPair`가 고른 착용 무기의 `template.adjustment`(슬롯 번호로 판정 — HELD 무기 오인 방지, WIELD 미착용이면 0).

**WIELD 판정을 복제하지 않는다(#121).** 슬롯 좌표 `WIELD_SLOT`은 원산지인 `taxonomy.ts`가 담당하고(wearflag는 1-based, `ObjectInstance.slot`은 0-based라 −1 파생), 선택 자체는 `findWieldedPair(equipped)`가 단독 담당한다. 이유는 명중 보정(`weaponAdjustment`)과 무기 피해 서술자(`combat/assemblePlayerCombatState`의 `WeaponDamage`)가 **서로 다른 모듈에서 만들어지면서 같은 아이템을 설명해야** 하기 때문이다. 각자 판정을 복제하면 그 일치가 두 구현의 우연한 동형성에 기대게 되고, 한쪽에 조건이 하나 붙는 날(부서진 무기 제외 등) 조용히 갈린다 — 두 모듈 각자는 자기 안에서 일관되므로 어느 테스트도 그 갈라짐을 잡지 못한다. 후보가 여럿이면 입력 순서상 첫 매치이며 `pairObjects`가 인벤 순서를 보존한다.
- `weaponProficiency`는 명시 입력 인자를 그대로 변환 결과에 싣는다(Character.proficiency[5] 어댑터는 E6 보류).

### rand_enchant (`enchant.ts`)

`randEnchant(rng)`가 rng 주입 순수 함수로 확률표를 재현한다. `rng`는 `(min,max)=>number`(포함 구간) 주입이며 `Math.random`을 직접 호출하지 않는다(shared `makeSeededRng`+`nextIntInRange`로 재현 가능). `draw = rng(1,100)`(포함 구간)에 대해 `draw>98`={99,100}→+3(**2%**)·`draw>90`→+2(8%)·`draw>50`→+1(40%)·`draw≤50`→무변화(50%). `EnchantResult`(`enchanted`·`adjustment`·`pdiceDelta`)만 반환하고 per-instance 적용·`MAX(pdice, adjustment)` 후처리는 연결 보류한다. 오라클 실소스 `object.c:258`가 기준이며, 스펙 초안의 "+3 3%"는 off-by-one 옮겨 적기 오차(합 101%)로 포팅 원칙에 따라 오라클 실값 2%를 구현한다.

### 소비 아이템 배달 (`consume.ts`)

`deliverConsumable`이 POTION(6)·SCROLL(7)·WAND(8)를 magic dispatch에 배달할 수 있는지 **분류만** 한다. `spellNo = magicpower − 1`이며, `evaluateGate(caster, req, gated=false)`로 시전 자격 게이트(마나·클래스·knowledge)를 우회한다 — 오라클의 마나·knowledge 게이트는 `how==CAST`일 때만 동작하므로 소비 경로(how≠CAST)는 이를 묻지 않는다(`applyCastGate`가 아닌 `evaluateGate`를 써 마나 write-through 없음). 핸들러 형태 H는 dispatch에서 제네릭 미확정이라 실행하지 않고 `dispatch.resolve`로 분류만 한다.

결과는 exhaustive outcome union이다: `noop`(비소비 type)·`depleted`(shotscur<1, 오라클 drink 가드)·`no-spell`(magicpower<1, resolve 이전 특수 처리)·`deferred`(NOT_IMPLEMENTED, 비-offensive #85 보류)·`unresolved`(undefined, offensive 미등록 — 핸들러는 magic S5 등록)·`delivered`(핸들러 resolve 성공). `magicpower<1`을 resolve 이전에 걸러 spellNo=−1이 `unresolved`와 혼동되지 않게 한다.

`shotscur` 감소·객체 파괴는 이 seam이 수행하지 않는다 — 오라클 drink/readscroll/zap은 spell fn 성공(`if(n)`)일 때만 `shotscur--`하는데(magic1.c:647·476·802), 순수 seam은 핸들러를 실행하지 못해 성공을 관찰할 수 없으므로 감소를 결정할 수 없다. charge 감소·파괴는 effect 성공을 관찰하는 연결 계층 담당이며, 이 seam은 입력 인스턴스를 변형하지 않는다.

### 인스턴스 투영과 쌍 결합 (`objectPairing.ts`)

v2 인스턴스는 자기기술이라 결합이 템플릿 인덱스를 조회하지 않는다. `projectStats(instance)`가 인스턴스 자신의 속성에서 `ObjectStats`를 골라 복사하고(`description`·`shotscur` 제외, `keys` 배열은 새로 복사), `pairObject`(단수)·`pairObjects`(복수)가 이를 `EquippedPair.template` 자리에 둔다. `projectStats`는 필드를 하나씩 골라 복사하므로 입력이 `_id`·`owner`·`contains`·`instanceId` 같은 더 넓은 객체여도 결과에 새지 않는다. `template` 필드 이름은 그대로라 `equipStats`·`wear` 게이트·`findWieldedPair`는 바뀌지 않는다. 타입만 `ObjectTemplate`에서 `ObjectStats`로 좁혔다.

- `objnum`이 없는 인스턴스도 그대로 쌍이 된다. 복수형이 인스턴스를 드롭하는 일이 없고 **입력 순서를 보존**한다(이전에는 템플릿 미해석 인스턴스를 조용히 드롭했다).
- `instance`는 입력 참조 그대로, `template`은 매번 새로 만든 투영 객체다(입력 불변).
- 템플릿 값을 인스턴스에 복사하는 경로는 v1 승격 하나뿐이고 저장소 읽기 경계에서 일어난다. 승격할 템플릿이 없는 v1 문서는 라이브 상태에 들어오기 전에 걸러진다([`persistence.md`](persistence.md)).
- 착용 여부 필터는 여기서 하지 않는다 — 결합은 착용·미착용을 구분하지 않는 순수 조회이고 필터는 소비자 책임이다.
- 소비자(전투 스탯 조립 `combat/assemblePlayerCombatState.ts`·소지 판정 `combat/buildStatContext.ts`·학습 핸들러·소지품 대상 해석)는 같은 속성 입력에서 같은 결과를 낸다. `buildStatContext(live, flags)`는 전투 조립의 인라인 `EffectiveStatContext` 조립을 추출한 함수이며 PPROTE 판정에 P-flag hex(`flags`)를 받는다.

### 소지품 대상 해석 (`carriedTargetResolver.ts`)

`resolveCarriedObject(inventory, query, observerFlags, ordinal?)`가 오라클 `find_obj`의 **2단 스캔**을 이식한다: 1단은 미착용 소지품, 2단은 착용품(`ready[]` 슬롯 순서)이다. 매칭은 `name` + `keys` 별칭 대조([`name-matching.md`](name-matching.md))이고, 가시성 게이트는 관찰자가 `PDINVI`(투명 감지)를 들면 무조건 통과, 아니면 아이템의 `OINVIS`가 없어야 한다.

서수 기준은 오라클과 divergence가 있다(인벤 순서 근거는 [`live-world-foundation.md`](live-world-foundation.md), 추적 [#142](https://github.com/smalljiny/muhan/issues/142)). 오라클 파서가 서수 미지정 시 `val[1]=1`을 넣으므로(`command1.c:505-580`) 와이어 스키마도 `ordinal`을 `min 1`로 강제한다 — `ordinal === 0` 갈래는 라이브 경로에서 도달 불가하지만 오라클 조건(`!obj_ptr || !val`)을 문자 그대로 이식해 단위 테스트가 그 동작을 고정한다.

2단 스캔 자격은 `equipped === true`이면서 `0 <= slot < MAXWEAR`인 것으로 제한한다(오라클 루프가 그 밖의 번호에 도달할 수 없다). `equipped === true`인데 slot이 무효인 인스턴스는 1단에서도 빠져 **이름으로 지목 불가**가 된다. 조회 동작은 그대로 두고, 세션 진입 시 진단이 경고로 남긴다(아래). 슬롯 유효성 조건 `isSlotted`는 `inventoryIntegrity.ts`에 있고 이 스캔과 진단이 같이 쓴다.

### 세션 진입 결합 진단 (`inventoryIntegrity.ts`)

`diagnoseInventory(instances)`는 인벤토리에서 데이터 정합 실패를 가려 `{ invalidSlot }`으로 돌려주는 순수 함수다. `invalidSlot`은 `equipped === true`인데 `slot`이 `null`이거나 `[0, MAXWEAR)` 밖인 인스턴스이고 입력 순서를 보존한다. **"템플릿 미해석" 진단(`unresolved`)은 없다** — v2 인스턴스는 자기기술이라 해석할 템플릿이 없고, v1 문서의 승격 실패는 저장소 읽기 경계가 경고로 남기고 조회에서 제외한다([`persistence.md`](persistence.md)).

호출 지점은 세션 **최초 입장** 하나다(`ws/liveWorldWiring.ts` 진입 래퍼의 `place` → `ws/inventoryIntegrityLog.ts`). 최초 입장 판정은 래퍼가 전투상태 carry에 쓰는 것과 같은 기준(등록된 전투상태 없음)이고, 진단 대상은 라이브 레지스트리에 실제로 등록된 엔트리의 인벤토리다. 경고 로그 1건 `{ characterId, count, items: [{ _id, objnum, slot }] }`을 남기고(`objnum`은 선택 출처 표시라 없을 수 있다), `items`는 앞 20개까지만 싣는다(초과분은 `count`로만 드러난다). 목록이 비면 로그가 없다. grace 안 재접속은 전투상태가 유지되므로 반복하지 않고, 축출·종결 뒤의 새 진입은 다시 남긴다. 진단이나 로그가 실패하면 `{ err, step: 'inventoryIntegrity', characterId }` error 로그 1건을 남기고 진입을 계속한다. 조회 경로(2단 스캔의 탈락)의 동작은 바꾸지 않으며, `objectSchema`의 slot 범위 검증도 추가하지 않았다 — 저장된 문서가 범위를 벗어나 있으면 로드 자체가 실패해 진입이 막히기 때문이다.

### 줍기 (`items/get.ts`, `ws/handlers/get.ts`, #196·#222)

`item:get{target?, ordinal?, instanceId?, id?}`(`target`·`instanceId` 중 정확히 하나)가 방 바닥의 금화(MONEY, type 10, #196)와 일반 아이템(#222)을 단건으로 줍는다. 판정은 순수 게이트 `resolveGet`이 하고(상태를 바꾸지 않는다), 핸들러가 결과를 보고 상태 변경·전송을 한다. 오라클 `get`(`command2.c:694-816`)의 1개 줍기 분기를 따른다. 결과는 거부 8종(`stone`·`guarded`·`blind`·`not-found`·`not-takeable`·`not-yet`·`overflow`·`too-heavy`)과 성공 2종(`money{item}`·`object{item}`)이다.

**게이트 표** — 앞 게이트가 이긴다. 모든 게이트는 상태 변경 전에 판정한다. 거부는 핸들러가 상태 변경·영속 마킹·성공 이벤트 없이 `error{code: rule_rejected, message, correlationId: id}`로 답한다.

| 순서 | 판정 | outcome | 문구 |
|------|------|---------|------|
| 0 | `target` 빈 문자열, `target`·`instanceId` 둘 다 있거나 둘 다 없음 등 페이로드 스키마 위반 | 라우터 거부 `error{bad_payload, correlationId: id}`, 핸들러 미호출 | — |
| 1 | 같은 서수의 `초인의 돌` 아이템 value가 1001이고 class < CARETAKER(10) | `stone` | 초인의 돌의 힘이 당신이 무언가를 줍는것을 방해합니다. |
| 2 | 방에 MGUARD 몬스터(첫 번째)가 있고 class < CARETAKER | `guarded` | `<몬스터 이름>이(가) 당신이 어떤것을 줍는 것을 방해합니다.` (조사 선택 유틸이 없어 `이(가)` 병기) |
| 3 | 관찰자 flags에 PBLIND | `blind` | 그런 건 보이지 않습니다. |
| 4 | 대상 해석 실패(이름 지목은 `resolveRoomItem`, id 지목은 `resolveRoomItemById`), 또는 선택된 아이템이 OINVIS | `not-found` | 그런건 여기 없어요. |
| 5 | ONOTAK 또는 OSCENE | `not-takeable` | 주을 수 있는 물건이 아닙니다. |
| 6a | MONEY(type 10): `value`가 0 이상의 안전한 정수가 아니거나 `gold + value > Number.MAX_SAFE_INTEGER` | `overflow` (포트 전용) | 당신은 더이상 가질 수 없습니다. |
| 6b | MONEY 통과 | `money{item}` | 성공(#196 그대로, 무게·개수 미적용) |
| 7 | 비-MONEY: `type > 14`(게시판 엔트리 등, 저장 스키마 범위 밖) | `not-yet` (포트 전용, #222 D10) | 아직 주울 수 없는 물건입니다. |
| 8 | 비-MONEY: `canCarry(carrier, toWeightNode(item), 'get')`가 false | `too-heavy` | 당신은 더이상 가질 수 없습니다. |
| 9 | 비-MONEY: `questnum > 0` | `not-yet` (포트 전용, #222 D5) | 아직 주울 수 없는 물건입니다. |
| 10 | 통과 | `object{item}` | 성공 |

- 6a·6b행(MONEY 분기)은 무게 게이트 앞에서 갈린다 — #196의 "MONEY 무게·개수 미적용"을 유지하기 위해서다(#222 D7). 7~10행은 비-MONEY 분기이고 금액(value)을 보지 않는다.
- 8행 무게·개수는 오라클 `command2.c:772-776`을 따른다. `canCarry`는 개수 150과 무게 `maxWeight`(`20 + 힘×10`, 바바리안은 `((level+3)/4)×10` 추가) 상한을 둘 다 strict `>`로 판정하고, 줍는 아이템의 OWTLES 내용물은 `weightOf`가 뺀다. 소지 상태 `carryState(live, flags)`는 줍기 **전** 값이라 오라클 그대로 151번째까지 들어간다.
  - `weightCarried` = 미착용 비-OWTLES 아이템의 `weightOf` 합 + 착용 아이템 전부의 `weightOf` 합(`weight_ply`: 착용품은 OWTLES여도 센다).
  - `invCount` = 착용 수 + 미착용 수 + 미착용 OCONTN 아이템의 `shotscur` 합(`count_inv(-1)`; 오라클의 `MIN(200, …)` 상한은 150 판정에 영향이 없어 생략).
  - `context` = `buildStatContext(live, flags)` — 전투와 같은 힘·클래스·레벨.
  - OWTLES(비트 7)·OCONTN(비트 6)·OTEMPP(비트 8)는 `world/hexFlags.ts`에 있다.
- 4행: `resolveRoomItem`은 관찰자가 PDINVI일 때만 OINVIS 아이템을 후보(서수 슬롯)로 센다. 선택된 아이템이 OINVIS면 `resolveGet`이 거부하므로 투명 아이템은 누구도 주울 수 없다.
- OHIDDN은 대상 해석이 검사하지 않아 숨은 아이템도 이름을 알면 주울 수 있다.
- 서수 기준은 `room.items` 배열 순서다(#137 서수 divergence 상속).
- **id 지목 경로** — `GetInput.selector`는 이름(`{kind:'name', query, ordinal?}`)과 개체 id(`{kind:'instance', instanceId}`) 중 하나다. 판정 순서는 ① 돌 → ② 경비 → ③ 실명 → ④ 대상 해석이고, 4행의 대상 해석만 갈린다(이름은 `resolveRoomItem`, id는 `resolveRoomItemById`의 완전 일치). 5행 이후 판정은 두 경로가 같다. 1~3행이 대상 해석 앞이므로 경비·실명 상태에서는 방에 없는 id도 `guarded`·`blind`로 거부된다. id 경로의 돌 판정은 사용자가 친 서수가 없어 서수 1 기준이다. 스키마가 막는 지목 조합이 핸들러에 오면 라우터와 같은 문구의 `bad_payload`로 끊는다.
- 관찰자 flags는 핸들러가 `composeCharacterFlags`로 1회 합성해 돌·대상 해석·실명 판정에 같은 스냅샷을 쓴다.

**금화 성공 경로(#196)** — (1) `pickupMoney`로 `gold`를 가산하고(D14), (2) `room.items`에서 그 인스턴스를 참조 동일성으로 제거하고, (3) 새 `character`로 라이브 레지스트리에 재등록하고, (4) `markCharacterDirty`를 1회 부른다. 가산을 먼저 해서 던지더라도 방 아이템이 사라지지 않게 한다. 이어서 같은 방 다른 점유자에게 `item:observed` → `world:room`(단 줍는 사람이 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 점유자에게 `item:observed`는 보내지 않고 `world:room`만 보낸다, #259), 본인에게 `item:gotGold` → `character:stats` → `world:room`을 보낸다(계약은 [transport-protocol.md](transport-protocol.md)). 금화 드롭이 이제 템플릿 0의 속성을 싣지만 줍기 판정·가산·이벤트는 그대로다.

**일반 아이템 성공 경로(#222)** — 실패할 수 있는 준비를 모두 끝낸 뒤에만 상태를 바꾼다.
1. 새 `_id`(Mongo ObjectId 16진 문자열)를 만들고 `toOwnedObject`로 소유 문서(v2)를 만든 뒤 `objectSchema`로 검증한다. 최상위 게이트를 통과해도 내용물이 저장 스키마 밖(`type > 14` 등)이면 변환이 실패한다 — 이때는 로그를 남기고 `error{internal}`로 끝내며 방·인벤·마킹·전송은 그대로다.
2. `room.items`에서 참조로 제거 → 라이브 인벤의 `_id` 정렬 위치에 삽입(`insertById`, 새 배열과 삽입 위치 `index`) → `markObjectDirty(doc)` 1회. 이 세 단계는 던지지 않는다. 캐릭터 문서는 바뀌지 않아 `markCharacterDirty`는 부르지 않는다.
3. 관찰자에게 `item:observed` → `world:room`(`sendToRoom`, 본인 제외. 줍는 사람이 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 관찰자에게 `item:observed`는 생략한다, #259), 본인에게 핸들러 반환 `[item:got, inventory:added, world:room]`. `inventory:added.index`는 2단계 `insertById`가 돌려준 삽입 위치다(핸들러 안에서는 방 위치와 구분해 `insertedAt`으로 받는다).

**소유 문서 변환과 인벤 순서(`toOwnedObject`·`insertById`)** — 변환은 오라클 `get` 성공 처리 순서대로 최상위 플래그를 바꾼다: (1) OTEMPP면 OPERM2·OTEMPP 해제, (2) OPERMT면 OPERM2 설정·OPERMT 해제(`get_perm_obj`의 플래그 부분), (3) OHIDDN 해제. 결과 문서는 `owner = {type:'character', id}`, `slot: null`, `equipped: false`, `objnum` 없음, `schemaVersion: 2`이고 속성은 필드를 하나씩 골라 복사한다(`instanceId` 같은 런타임 필드가 새지 않는다). `contains`는 재귀 변환하되 **내용물의 플래그는 바꾸지 않는다**(오라클은 최상위에만 적용). 라이브 인벤과 저장소 조회는 모두 `_id` UTF-8 바이트 사전순(`compareIdBytes`)이고, 줍기는 끝에 붙이지 않고 정렬 위치에 삽입한다. 그래서 `seed-book` 같은 기존 id와 새 ObjectId가 섞여도 재접속 전후로 순서·서수가 같다. 제품 계약은 "재접속 전후 순서·서수가 같다"까지이고 "획득 순서"는 보장하지 않는다. 오라클 이름 정렬 순서는 #137이다.

**결정**
- **D1 줍기 범위** — 금화(#196)와 일반 아이템(#222, 단건)을 수령한다. 이전의 objnum 연결 필요성은 자기기술 인스턴스(§자기기술 아이템 인스턴스)로 해소됐고, 저장 경로는 objects 통합 라우트([save-policy.md](save-policy.md)), 인벤 이벤트는 `inventory:*`([transport-protocol.md](transport-protocol.md))가 담당한다.
- **D2 type 출처** — 변환기가 원본 `type`을 방 아이템(중첩 `contains`·내장 몬스터 소지품 포함)에 실어 `ItemInstance.type`으로 복사한다(필수 필드). 이름이나 id 접미사(`:gold`)로 추정하지 않는다.
- **D14 금화 가산** — 성공 경로의 가산은 기존 `pickupMoney`를 재사용해 금화 규칙을 한 곳에 둔다. `pickupMoney`는 음수·비정수만 막고 합산 범위를 검사하지 않으며 위반 시 던지므로, 6a행 `overflow` 게이트(D12)가 상태 변경 전에 먼저 거른다.

**알려진 차이 (known-divergence)** — 아래 `#196` 표지는 금화 줍기 토픽의 결정 번호이고 `#222` 표지는 일반 아이템 줍기 토픽의 결정 번호다.
- **#222 D4 인벤 순서** — 오라클은 이름·adjustment 정렬 삽입(`add_obj_crt`, `player.c:857-899`)이지만 포트는 `_id` 바이트 사전순이다. 새 `_id`가 ObjectId라 획득 순서가 아니다. 이름 정렬은 #137(KS X 1001 정렬)과 함께 다룬다.
- **#222 D5 퀘스트 아이템** — `questnum > 0`이면 `not-yet`으로 거부한다(9행). 캐릭터에 퀘스트 비트(`quests`)와 `quest_exp` 표가 없어, 퀘스트 시스템 없이 줍게 하면 완수 판정("이미 당신은 임무를 완수하였습니다.")·경험치 지급을 빠뜨린다.
- **#222 D6 영구 아이템 재생성** — `get_perm_obj`의 플래그 전이만 하고 방 슬롯 재생성 시각은 다루지 않는다. 방 바닥은 비영속이라 재부팅하면 `rooms.json`의 영구 아이템이 다시 나타난다(오라클의 주기적 재생성에 가깝다).
- **#222 D8 소지품 묶음** — 서버가 묶음을 만들지 않고 클라이언트가 이웃한 같은 이름을 묶는다. adjustment가 와이어에 없어 이름이 같고 adjustment가 다른 아이템도 묶인다(adjustment는 PDMAGI 관찰자 전용 정보).
- **#222 D14 소지품 OINVIS** — 스냅샷과 소지품 표시는 OINVIS를 거르지 않는다. 오라클 `inventory`는 PDINVI가 없으면 OINVIS를 숨긴다(`command2.c:1209-1239`). 스냅샷은 상태 동기화라 관찰자 플래그로 거르면 PDINVI가 바뀔 때마다 재전송이 필요하다(대상 17개).
- **#222 D10 `type > 14`** — 저장 스키마 `type`은 0..14라 방 바닥 `type > 14`(게시판 엔트리)는 `not-yet`으로 거부한다(대부분 ONOTAK·OSCENE이라 5행에서 먼저 걸린다).
- **#196 D5 무게·개수 게이트(MONEY)** — MONEY에는 적용하지 않는다(#222 D7로 유지). MONEY는 인벤에 들어가지 않는다. 일반 아이템만 무게·개수를 판정한다.
- **#196 D6 `모두` 줍기** — 지원하지 않는다. `모두`·`모든…`은 이름 질의로 처리돼 대개 `not-found`가 된다(버리기·넣기·꺼내기와 함께 후속 이슈).
- **#196 D7 OPERMT·OTEMPP** — 금화는 사라지므로 플래그 해제가 관측 불가다. 일반 아이템은 소유 문서 변환에서 전이한다. 영구 아이템 재생성은 위 #222 D6이다.
- **PHIDDN 해제(#247)** — 줍기는 인자 검증 뒤·대상 해석 전에 `releaseStealth`로 줍는 사람의 은신을 푼다(`command2.c:712`). 대상 판정이 거부돼도 풀리고, 지목이 없어 `bad_payload`로 끊기면 풀지 않는다. OHIDDN(아이템)은 소유 문서 변환에서 해제한다.
- **#196 D9 방 바닥 비영속** — 방 바닥을 저장하지 않는다(`roomStateSchema`에 items 없음). 처치 드롭은 재부팅 시 사라진다. 주운 일반 아이템은 소유 문서로 저장된다.
- **#196 D13 연결되는 MONEY 경로** — (1) 방 바닥 MONEY(`rooms.json` `items`), (2) 라이브 몬스터 인벤 드롭, (3) 몬스터 `gold`에서 만드는 금화 드롭 세 경로로 한정한다. 내장 몬스터의 초기 소지품을 라이브 인스턴스로 바꾸는 경로는 없다(후속 이슈).

**소지품 조회·이벤트** — `inventory:list`는 PBLIND면 "당신은 눈이 멀어서 아무것도 볼 수가 없습니다!"로 거부하고, 아니면 `inventory:snapshot{reason:'list'}`로 답한다. 스냅샷은 착용품을 포함한 라이브 인벤 전체의 `{id, name, equipped, slot}` 투영이다. 진입 스냅샷(`reason:'entry'`)은 실명과 무관하게 이름을 그대로 싣고 이벤트 로그에는 쓰지 않는다(#222 D12). 클라이언트 `describeEvent`는 `reason:'list'`에서 **착용품을 먼저 거른 뒤** 이웃한 같은 이름을 "이름 N개"로 묶어 쉼표로 나열한다(`소지품: A, B 2개.`, 비었으면 `소지품: 없음.`). 계약은 [transport-protocol.md](transport-protocol.md)다.

## 제약사항

- **스키마**: characterSchema는 무변경이다. objectSchema는 자기기술 v2로 바뀌었고(`schemaVersion: 2`) v1 문서는 저장소 읽기 경계에서 승격한다([persistence.md](persistence.md)). 슬롯(`slot`)·`equipped`는 기존 필드를 쓰고, 인챈트·소각 같은 per-instance 상태는 이제 인스턴스 속성(`adjustment`·`pdice`·`shotscur` 등)에 실을 수 있으나 그 변경 경로는 착용·인챈트 토픽이 담당한다.
- **연결 보류(Non-goal)** — **연결됨**: 인벤토리 로딩(세션 진입 시 로드, 저장 대기 중인 objects 반영), 소지품 이름 해석, `progress:study`의 객체 파괴(write-behind 삭제), 처치 드롭의 룸 배치, 금화 줍기(#196), 일반 아이템 단건 줍기·소지품 조회·인벤 스냅샷·objects write-back(#222). **여전히 보류**: 버리기·넣기·꺼내기·`모두` 줍기·제거 델타(후속 이슈 B), 몬스터 초기 소지품 생성(후속 이슈 C), 플레이어 사망 장비 낙하(후속 이슈 D), 퀘스트 아이템 줍기(#222 D5), 웹 입력창의 `item:get`·`inventory:list` 송신(#194), 착용/소비 WS 명령("입다"/"무장"/"마시다"/"벗다") 파싱·라우팅(#201), 착용 outcome(equipped/burned/bounced)의 실 인벤 이동, 소비 shotscur 감소(effect 성공 결합), 탈착(remove) 시점 저주 enforcement, rand_enchant per-instance 적용·저장. 은행 조회의 pending objects 반영도 은행 서비스가 연결되지 않아 범위 밖이다.
- **재구현 금지 경계**: stats-core는 소비만(computeAc/computeThaco 재구현 금지), magic은 seam 호출만(spell effect 본체 재구현 금지 — magic #84 담당), enchant는 rng 주입(Math.random 직접 호출 금지).
- **E6 보류 필드 → 명시 입력**: 결혼 상태·수치 성향·무기 숙련(proficiency[5])·ONEWEV 소유자 일치는 순수 함수의 명시 입력 인자로 받고, Character→입력 어댑터 연결은 보류한다.
- **경제·은행 범위 밖**: 금화·상점·전당포·수리·소지한도는 [economy.md](economy.md), 은행 물품 보관은 [bank-items.md](bank-items.md)에서 이식(#87). 거래(trade 물물교환)는 보류.

## 관련 문서

- 오라클: `docs/notes/game-analysis-20260625/a8-items-economy.md` §1~6, `legacy/muhan/src/`(`command3.c`·`object.c`·`magic1.c`·`mtype.h`·`player.c`)
- 의존 스펙: `docs/specs/stats-core.md`(EffectiveStatContext 소비) · `docs/specs/magic.md`(caster delivery seam·gate `gated=false`) · `docs/specs/creature-spawn.md`(SpawnTemplateIndex 선례)
