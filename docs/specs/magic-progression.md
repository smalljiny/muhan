# magic-progression — 마법 지속·성장 (spell store·학습·성장·타이머·비-offensive effect)

> #84가 미뤄 둔 마법 계층의 나머지 절반이다(E6b-2, 이슈 #85). 플레이어 spell store, 학습/전수, realm 숙련 성장, 버프/디버프 타이머, 비-offensive effect 36종, 몬스터 self-heal을 다룬다.

## 개요

#84(`docs/specs/magic.md`)는 CAST delivery, 공격 effect 20종, 시전 게이트, 몬스터 시전 확장 지점(seam)을 이식했다. 하지만 플레이어에게 spell store가 없어서 `Caster.realm=[0,0,0,0]`·`knows=false`를 forward-compat stub으로 반환했다. 이 계층은 그 stub을 **실제 플레이어 spell store**(characterSchema v5)로 바꾼다. 또 카탈로그에 메타데이터만 있던 비-offensive 주문 36종에 실제 effect 본체를 채워 마법 계층을 완성한다.

범위는 **순수 로직 + seam**이다. 지식 비트마스크 read/write, realm 성장 산식, 버프/디버프 dur 산식, effect 핸들러는 모두 순수 함수로 이식한다. 라이브 command 라우팅(`cast`/`study`/`teach`), production boot 연결, 아이템 delivery는 후속 토픽(#106·#99·#86)에 넘긴다(당시 기준).

## 구조

| 위치 | 모듈 | 책임 |
|------|------|------|
| `packages/shared/src/schema/character.ts` | (기존 확장) | `spells`·`realm`·`buffs` 필드, `schemaVersion` 5 |
| `packages/shared/src/magic/spellStore.ts` | — | `isKnown`/`setKnown` 비트마스크 헬퍼(S_ISSET/S_SET 대응) |
| `packages/shared/src/magic/buffCatalog.ts` | — | 버프/디버프 dur 공식을 선언한 메타데이터(`BUFF_DUR_META`·`DEBUFF_DUR_META`) |
| `packages/server/src/repo/characterBackfill.ts` | (기존 확장) | `backfillCharacterV5`·`seedSpellStore`·`CURRENT_CHARACTER_SCHEMA_VERSION=5` |
| `packages/server/src/magic/caster.ts` | (기존 확장) | `toCaster(player)`가 실제 store(`state.spells`/`state.realm`)를 반환 |
| `packages/server/src/combat/playerState.ts` | (기존 확장) | `PlayerCombatState`에 `spells`·`realm` 필드를 전달(`toPlayerCombatState`가 `Character`에서 옮겨 담음) |
| `packages/server/src/magic/learning.ts` | — | `study`·`teach` 순수 함수, 전수 시전자 게이트 `checkTeachCaster`, `canTeachSpllv` 전수 등급 판정 |
| `packages/server/src/ws/handlers/teach.ts`·`ws/teachDeps.ts` | — | `progress:teach` 라이브 핸들러(#119)와 시전 deps 부분집합 조립 |
| `packages/client/src/commandLine/interpretTeachCommand.ts`·`components/describeTeachEvent.ts` | — | `가르쳐` 명령 줄 해석과 전수 결과 세 이벤트 문구(#119) |
| `packages/server/src/magic/realmGrowth.ts` | — | `realmGrowthAmount`. realm 숙련 성장량을 구하는 순수 산식 |
| `packages/server/src/magic/offensiveSpell.ts` | (기존 확장) | `applySpellDamage`가 realm 성장량을 `SpellDamageOutcome.realmGrowth`로 보고 |
| `packages/server/src/magic/spellDuration.ts` | — | `computeBuffDur`/`computeSpecialBuffDur`/`computeDebuffDur`/`grantBuff`/`isExpired`/`isBuffActive` |
| `packages/server/src/magic/dispatch.ts` | (기존 확장) | `SpellDispatch.register`/`resolve`가 family를 가리지 않음(비-offensive 등록 허용) |
| `packages/server/src/magic/buffEffects.ts` | — | 저항 버프(G5)와 타이머가 있는 버프/감지/비행/발광(G7) effect |
| `packages/server/src/magic/debuffEffects.ts` | — | 디버프 6종(G6). 결과만 보고하는(pure-report) effect |
| `packages/server/src/magic/instantEffects.ts` | — | 즉발 회복/해제/seam(G7) effect |
| `packages/server/src/combat/statusEffects.ts` | (기존 확장) | `clearPoison`/`clearDisease`/`clearBlind`. cure effect가 쓴다. 이후 blind와 대칭으로 `grantSilence`/`grantFear`/`clearSilence`/`clearFear`/`isSilenceActive`/`isFearActive`가 추가됐다(읽기만 연결, 시전 경로는 미연결. [character-flags.md](character-flags.md)) |
| `packages/server/src/magic/crtSpell.ts` | (기존 확장) | `isSelfTargetSpell`·`castSelfHeal`. 몬스터가 자기 자신을 치유(G8) |
| `packages/shared/src/oracle/` | `generators/*Fixture.ts`+`fixtures/*.json` | 골든 fixture. spell store, spllv, addrealm, buff/debuff dur |

## 스키마 (spell store)

`characterSchema`의 `schemaVersion`이 4→5로 오르면서 필드 3종이 생긴다.

- **`spells`**: `z.array(z.int().min(0).max(255)).length(16)`, required. 128비트 지식 비트마스크다(A6 §8 `spells[16]`). 비트 f는 주문번호 f를 배웠는지를 나타낸다.
- **`realm`**: `z.tuple([int,int,int,int])`(각 `min(0)`), required. 흙/바람/불/물 계열의 누적 경험치다(mstruct.h:195).
- **`buffs`**: `z.strictObject(...).partial().optional()`.
  - 키는 `SPELL_CATALOG` 전체(0-55)에서 파생한 문자열 주문번호다.
  - 값은 `{ until: z.int().min(0) }`(strictObject)이며 `interval`은 없다. 버프는 주기 효과가 아니기 때문이다.
  - `statusEffects`와 나란한 별도 필드로 두지만(D2) `until` 관례는 같다.
  - optional이며 backfill이 채우지 않는다.

`backfillCharacterV5`는 v4 이하 문서를 v5로 올릴 때 `spells`를 16바이트 0으로, `realm`을 `[0,0,0,0]`으로 채운다(`seedSpellStore()`). `buffs`는 채우지 않는다(`statusEffects` v4를 채우지 않은 선례). `schemaVersion>=5` 문서는 다시 채우지 않고 그대로 통과한다. `createCharacter` 생성 경로도 같은 `seedSpellStore()`를 써서 버전 간 어긋남을 막는다.

`isKnown(store, spellNo)`/`setKnown(store, spellNo)`(`spellStore.ts`)는 C 매크로 `S_ISSET`/`S_SET`을 그대로 옮긴 것이다. 바이트 오프셋은 `spellNo>>3`, 비트 위치는 `spellNo&7`이다. `setKnown`은 입력을 바꾸지 않고 새 `number[]`를 반환한다. 이제 `toCaster(player)`는 이 헬퍼를 실제 store에 적용해 `knows(spellNo)`를 읽고, `realm`은 `state.realm`을 그대로 반환한다. 더 이상 `[0,0,0,0]`/`false` stub이 아니다. `Caster` 계약의 필드 수(6개)는 그대로다.

## 동작

### G2 — 학습·전수

`study(char, book)`(`learning.ts`)는 비법서(SCROLL) 연마를 다음 게이트 순서로 평가한다.

1. PBLIND(실명)
2. 아이템 타입(SCROLL이 아님)
3. 레벨(`book.ndice > level`)
4. 성향(`OGOODO`이고 `alignment<-100`, 또는 `OEVILO`이고 `alignment>100`)
5. 클래스(`OCLSEL`이 켜져 있고, 해당 클래스 비트가 없고, `class<CARETAKER`)
6. `magicpower` 유효성(카탈로그 밖이면 `no-spell`)

통과하면 `setKnown(char.spells, book.magicpower-1)`을 적용한 새 store를 반환하고, 실패하면 원래 store를 그대로 반환한다.

study의 **성향 게이트는 실제 성향 값으로 동작한다.** `alignment`는 `-1000..+1000` 스칼라(생성 시 0, 몬스터 처치가 바꾼다)이고 오라클 임계값 `<-100`·`>100`을 그대로 쓴다. `OGOODO` 비법서는 성향이 -100 미만이면, `OEVILO` 비법서는 100 초과이면 연마가 거부된다. 경계값(-100·100)은 통과한다. 같은 스칼라를 읽는 게이트가 `combat/aggro.ts`·`combat/attackStats.ts`·`items/flags.ts`에도 있다([character-flags.md](character-flags.md)).

**알려진 차이(후속)**: 성향 실패 때 원본은 비법서를 방 바닥으로 보내고 화염 문구를 내지만(magic1.c:314-316) 포트는 거부만 하고 비법서를 소지품에 남긴다. 연마용 튕김 통지가 `item:bounced.action`에 없어 와이어 변경이 필요하므로 후속 이슈로 둔다.

study와 teach가 읽는 PBLIND·PSILNC는 **`characterSchema.statusEffects`에 영속된 값에서 온다.** `composeCharacterFlags`가 세 변환 결과를 OR해, 소비하는 쪽이 `F_ISSET`으로 읽는 16자 hex를 만든다([character-flags.md](character-flags.md)). `study` 연결(#120)과 `teach` 연결(#119)이 그 합성값을 게이트에 주입한다.

### `progress:study` 라이브 연결 (#120)

`ws/handlers/study.ts`가 순수 `study()`를 명령 경로에 연결한다. 핸들러는 게임 규칙을 다시 구현하지 않고 **조회, 합성, 메시지 매핑, 마킹**만 한다.

1. 행위자의 라이브 엔트리를 레지스트리에서 꺼낸다. 대상 범위는 행위자의 소지품으로 한정된다. 아이템 id를 와이어로 받지 않으므로 다른 캐릭터의 아이템에 접근할 경로가 없다.
2. `resolveCarriedObject`로 `target`·`ordinal`을 인벤토리 범위에서 해석한다([`items-equipment.md`](items-equipment.md)). 관찰자 flags는 `composeCharacterFlags(character, now)`로 합성해 넘긴다.
3. 해석된 쌍의 템플릿을 `study()`에 넘겨 게이트를 평가한다. 실패 갈래는 `Record<Failure, string>`으로 한국어 거부 메시지에 매핑해 `error{rule_rejected}`로 답한다.
4. 성공하면 라이브 엔트리를 `{ ...live, character }`로 바꾼다. 그다음 `markCharacterDirty` → `markObjectDeleted` 순서로 두 write를 마킹하고(순서 계약은 [`save-policy.md`](save-policy.md)), `progress:studied`를 본인에게 1회 보낸다. 응답은 `progress:studied` → `character:spells` → `character:stats` 순서다(아래 §배운 주문 목록).

성향 게이트가 라이브 경로에서도 동작하므로, 처치로 성향이 쌓여 임계값을 넘은 캐릭터는 해당 비법서를 연마하지 못한다(비법서 처리 차이는 위 알려진 차이).

`teach(caster, target, spellNo)`는 다음 순서로 평가한다. 1~3은 `checkTeachCaster(caster)`로 분리돼 있고 `teach()`가 첫 단계로 부른다(라이브 핸들러가 대상·주문명 해석보다 먼저 부를 수 있게 하려는 것이다).

1. PBLIND
2. PSILNC
3. base-class(`CARETAKER`/`MAGE`/`CLERIC`만 통과, `INVINCIBLE`·`SUB_DM`·`DM`은 불가)
4. 주문 존재(`spellByNo`)
5. 시전자 지식(`isKnown`)
6. `spllv` 전수 등급

`canTeachSpllv(casterClass, spllv)`는 등급별 최소 클래스를 판정한다: spllv 1(`CLERIC`↑)·2(`MAGE`↑)·3(`INVINCIBLE`↑)·4(`CARETAKER`↑)·5(`SUB_DM`↑). 그런데 base-class 게이트가 `INVINCIBLE`·`SUB_DM`을 막으므로 spllv 5 주문은 사실상 전수할 수 없다. 이 quirk는 원작 그대로 남겨 둔다. 통과하면 `setKnown(target.spells, spellNo)`을 적용한 새 store를 반환한다.

두 함수 모두 순수 함수다. 비법서 소멸·낙하 부수효과는 연마(study) 연결(#120)에서, 전수 통지는 전수(teach) 연결(#119)에서 처리한다.

### `progress:teach` 라이브 연결 (#119)

`ws/handlers/teach.ts`가 순수 `teach()`를 명령 경로에 연결한다(오라클 `가르쳐`, `magic1.c:125-249`). deps는 시전 deps의 부분집합(`teachDeps.ts` `assembleTeachDeps`)이다.

**판정 순서** — 원본은 대상을 찾기 전에 실명·침묵·클래스로 거부하므로 시전자 게이트를 해석보다 먼저 부른다. 각 거부는 원문 문구(끝 마침표 제외)의 `error{rule_rejected}` 1개이고 상태를 바꾸지 않는다.

| # | 판정 | 거부 문구 | 담당 |
|---|---|---|---|
| 1 | 실명(PBLIND) | `아무것도 보이지 않습니다!` | `checkTeachCaster` |
| 2 | 침묵(PSILNC) | `당신은 한마디도 할수 없습니다!` | `checkTeachCaster` |
| 3 | 클래스 | `도술사와 불제자만이 전수시킬 수 있는 능력이 있습니다` | `checkTeachCaster` |
| 4 | 대상(같은 방 플레이어, 서수) | `그런 사람은 존재하지 않습니다` | `resolveRoomPlayer`, 라이브 엔트리 없음 포함 |
| 5 | 주문명 없음 | `그런 주문이 존재하지 않습니다` | `spellByName` notFound |
| 6 | 주문명 모호 | `주문이름이 이상합니다` | `spellByName` ambiguous |
| 7 | 시전자 지식 | `당신은 아직 그런 주문을 터득하지 못했습니다` | `teach()` |
| 8 | 전수등급(spllv) | `그 주문을 다른 사람에게 전수시킬 수 없습니다` | `teach()` |

플래그는 `composeCharacterFlags(live.character, now)`로 명령당 1회 합성해 게이트와 리졸버 관찰자 flags에 같이 쓴다. 라이브 미등록 시전자·현재 방 없음은 `error{internal}`로 격리한다.

**성공 처리** — 판정부터 통지까지 `await`가 없어 판정과 커밋 사이에 대상 상태가 바뀌지 않는다.

1. 시전자 은신(PHIDDN) 해제 — 모든 게이트 뒤에만 한다(`magic1.c:236`).
2. 대상 라이브 엔트리를 새 `spells`로 교체한다. 자기 전수면 1의 해제 결과 엔트리에 실어 한 번만 교체한다(옛 엔트리로 되쓰면 은신이 되살아난다).
3. 대상만 write-behind 마킹(`markCharacterDirty`)한다. 시전자 문서는 spells가 바뀌지 않는다.
4. 통지 — 대상 `progress:learned`와 새 주문 목록 `character:spells`(`sendToCharacter`. 두 전송을 따로 `isolateCall`로 격리해 하나가 실패해도 다른 하나를 보내고, 전수는 되돌리지 않는다), 관찰자 `progress:teachObserved`(`broadcastToObservers`, 시전자·대상 제외, 투명한 당사자를 못 보는 관찰자는 건너뜀), 시전자 `progress:taught`(핸들러 반환값). 수신자마다 소켓이 달라 각자 보는 순서는 원본과 같다.
5. `progress:learned.teacherName`은 시전자가 대상에게 투명(`isInvisibleTo`)하면 `null`이다. 원본 `%M`이 대상의 PDINVI 여부로 "누군가"로 가리는 규칙이고, 클라는 주어를 `누군가가`로 쓴다(#229 D20 선례).

**자기 전수** — 원본 `find_crt`는 시전자 자신을 건너뛰지 않으므로 자기 이름으로 자신에게 전수할 수 있다. 이때 `progress:learned`와 `character:spells`는 송신하지 않고 반환값 `[progress:learned, character:spells, progress:taught]`로 돌려주며, 관찰자 제외는 시전자 하나다. `isInvisibleTo`가 본인을 늘 보이게 판정하므로 투명해도 자기 이름이 실린다.

**클라이언트** — `interpretTeachCommand.ts`가 `<대상>[ 서수] <주문명> 가르쳐`를 `progress:teach`로 보낸다. 인자 둘 미만이면 `누구에게 비법을 전수시키실겁니까?`, 대상 서수가 와이어 범위 밖이면 `그런 사람은 존재하지 않습니다.`로 로컬 거부한다. 결과 세 이벤트의 원문 문구는 `describeTeachEvent.ts`가 만든다(줄바꿈은 공백 하나로 잇고, 대상 문구의 `그 그` 중복은 원문대로 둔다). 클라는 `progress:learned.spells`를 읽지 않는다(주문 목록 상태가 없다).

### 배운 주문 목록 `character:spells` (#507)

서버는 캐릭터가 배운 주문 가운데 지금 걸 수 있는 종류를 이름, 묶음, 드는 도력, 걸 수 있는 대상과 함께 본인에게 보낸다. 클라이언트가 주문의 규칙을 따로 갖지 않게 하려는 것이다. 와이어 계약은 [`protocol-events.md`](protocol-events.md)에 있다.

**목록 만들기** — `ws/characterSpellsEvent.ts`의 `characterSpellsEvent(spells)`는 입력을 바꾸지 않는 순수 함수다. 주문 번호 순서로 배운 주문을 돌며 시전을 판정하는 표(`spellFamilyOf`)에서 행을 찾고, 행이 없는 주문은 뺀다. 주문 56종 가운데 50종이 표에 있고, 빙의, 귀환, 소환, 추적, 천리안, 전송은 효과가 없어 빠진다. 도력은 표의 행에서만 읽는다(공격 주문은 `mp`, 나머지는 `manaCost`). 직업, 남은 도력, 하루 횟수, 대련장처럼 때에 따라 바뀌는 조건으로는 거르지 않는다. 그런 거절은 시전할 때 서버가 판정하고 까닭을 알린다.

| 갈래 | `group` | `targets` |
|---|---|---|
| 공격 | `attack` | `creature`, `player` |
| 디버프 | `attack` | `creature`, `player` |
| 지원, 대상 하나(`single`) | `heal`. 축지법(`effect.kind`가 `teleport`)은 `aid` | `self`, `player` |
| 지원, 방 전체(`room`) | `heal` | `self` |
| 지원, 도력반(`restore`) | `heal` | `player` |
| 버프, 자신이나 사람(`selfOrPlayer`) | `aid` | `self`, `player` |
| 버프, 자신만(`selfOnly`) | `aid` | `self` |

`targets`는 서랍에서 고를 수 있는 대상의 종류이고 시전 판정 그 자체는 아니다. 공격 주문은 자신에게도 걸리지만 다치기만 하므로 `self`를 싣지 않고, 도력반은 운영자 등급만 자신에게 걸 수 있어 `self`를 싣지 않는다. 글로 친 명령은 전과 같이 판정한다.

**보내는 때** — 배운 주문이 바뀐 것을 알리는 이벤트 바로 뒤, `character:stats`보다 앞이다. 받는 사람은 늘 본인 하나다.

| 때 | 차례 |
|---|---|
| 입장(이어서 들어오기 포함) | `world:room`, `inventory:snapshot`, `character:spells`, `character:stats` |
| 연마의 응답 | `progress:studied`, `character:spells`, `character:stats` |
| 남에게 전수 | 배운 사람에게 `progress:learned`, `character:spells`. 가르친 사람의 응답은 `progress:taught` 그대로다 |
| 자신에게 전수 | 응답이 `progress:learned`, `character:spells`, `progress:taught` |

입장할 때는 배운 주문이 없어도 빈 목록을 보낸다(`ws/fsm/liveWorldEntry.ts`의 `emitEntryView`). 거절된 연마와 전수에서는 보내지 않고, 가르친 사람과 지켜본 사람도 받지 않는다. 서버에서 배운 주문을 바꾸는 명령은 연마와 전수뿐이다.

**클라이언트** — 이벤트를 받아도 로그에 줄을 쓰지 않고(`describeEvent`가 `null`), 표시 중인 일시 오류를 지우지 않는다. 받은 목록은 스냅샷의 `knownSpells`에 두고 주문 서랍과 주문 추천이 쓴다. 규칙은 [`transport-shell.md`](transport-shell.md#추천)에 있다.

### G3 — realm 숙련 성장

`realmGrowthAmount(m, exp, hpmax) = min(trunc(m*exp/max(1,hpmax)), exp)`(`realmGrowth.ts`, magic1.c:1122-1130)는 combat `deathDistribution`의 기여자 exp 공식과 형태가 같다. `offensiveSpell.applySpellDamage`(5단계)는 대상이 creature일 때만(`target.kind==='creature'`, PvE 가드) 이 함수를 호출한다. 인자는 오버킬 캡 `m`, 대상 `experience`, `hpmax`이며, 결과 성장량은 `SpellDamageOutcome.realmGrowth`로 보고한다. `offensiveSpell`은 `caster.realm[]`에 직접 쓰지 않고 성장량 스칼라만 반환한다. 플레이어 시전(#122, D13)에서는 `progress:cast` 핸들러가 몬스터 명중(`hit`)일 때만 `applyRealmGrowth(character, osp.realm, growth)`로 `character.realm[osp.realm-1]`에 더한 **새 문서**를 만들고(growth 0이면 같은 문서 참조), 되쓰기 단계에서 `markCharacterDirty`로 저장 마킹한다. 몬스터 시전자의 realm write와 `markDirty` seam 연결은 담당 이슈 미등록이다. 자기 자신이나 PLAYER(PvP)가 대상이면 이 블록에 도달하지 않으므로 성장은 0이다.

### G4 — 지속효과 타이머

버프/디버프 만료는 `statusEffects.until`과 같은 **절대 틱** 관례를 따른다. `isExpired(until, tick) = tick > until`(`spellDuration.ts`)은 `statusEffects.isActive(until>=now)`의 부정이다. 경계인 `tick===until`은 아직 활성이다. `grantBuff(character, spellNo, until)`은 `character.buffs`에 `{ [spellNo]: { until } }`을 병합한 새 `Character`를 반환한다(다시 grant하면 덮어쓴다). `isBuffActive(character, spellNo, tick)`는 `combat/statusEffects.isActive`에 그대로 위임한다.

`computeBuffDur(spellNo, input)`은 A6 §6 표준 공식 `MAX(300, 1200 + intBonus*600)`에 두 보너스를 더한다.
- 클래스 보너스: `classBonusClasses`면 `+60*trunc((level+3)/4)`.
- RPMEXT 방 보너스: `+rpmext`(표준 800, detect·fly는 600).

`gated=false`(CAST가 아님)면 고정값 1200(`NON_CAST_BUFF_DUR`)을 반환한다. `BUFF_DUR_META`에 등록된 표준 11주문(`SPROTE`·`SBLESS`·`SRFIRE`·`SRCOLD`·`SRMAGI`·`SBRWAT`·`SSSHLD`·`SKNOWA`·`SDINVI`·`SDMAGI`·`SFLYSP`) 밖의 spellNo는 throw한다.

`computeSpecialBuffDur`은 표준 공식에서 벗어나는 3주문을 따로 처리한다.
- `SINVIS`: `MAX(300,1200+B*600)` + MAGE 클래스 보너스 + rpmext 600. A6 §11-b의 MAX(300) 하한을 복원했다.
- `SLEVIT`: `MAX(300,2400+B*600)` + rpmext 800. 클래스 보너스는 없다.
- `SLIGHT`: `300 + trunc((level+3)/4)*300 + (rpmext?600:0)`. A6 §11-a의 연산자 우선순위 버그를 원래 의도한 스케일 공식으로 복원했고, gated는 무시한다.

`computeDebuffDur(spellNo, input, rng)`은 `DEBUFF_DUR_META`에 등록된 fear/silence/charm 3주문만 처리한다. 공식은 `dur = constant + (rollDie>0 ? rng(1,rollDie)*rollMult : 0) + intBonus*intMult`이고, 이어서 `targetHasPrmagi`면 `trunc(dur/2)`로 줄인다(무효화가 아니라 절반 단축). 주문별 값은 fear `600 + rng(1,30)*10 + B*150`, silence `3600` 고정(굴림 없음), charm `300 + rng(1,30)*10 + B*30`이다. 등록되지 않은 주문(befuddle, blind, drain_exp)은 throw한다. 이들은 `debuffEffects.ts`가 별도 모델로 처리한다.

이제 `SpellDispatch.register`/`resolve`(`dispatch.ts`)는 family를 가리지 않는다. `register`는 카탈로그 밖 주문번호에만 throw하고, offensive든 비-offensive든 등록하고 해석한다. 각 effect 모듈(`buffEffects`·`debuffEffects`·`instantEffects`)은 핸들러 타입이 서로 달라 각자 독립된 `SpellDispatch<H>` 인스턴스를 갖는다.

### G5 — 저항 버프

`resistBuff` family는 정확히 4주문 {`SRFIRE`·`SRMAGI`·`SRCOLD`·`SSSHLD`}(`buffEffects.ts`)이며, 각각 대응하는 P-flag(`PRFIRE`·`PRMAGI`·`PRCOLD`·`PSSHLD`)가 있다. `standardBuff`는 `computeBuffDur`로 구한 `until`을 대상 `Character.buffs`에 기록한다(`grantBuff`). `projectResistFlags(character, now)`는 활성(만료되지 않은) 저항 버프만 골라 새 hex에 `F_SET`으로 바꿔 넣는다. `combat/statusEffects.projectStatusFlags`와 같은 변환 계약이다. `SBRWAT`(수생술)은 catalog `family='buff'`라 G7에 속한다(family 필드 tie-breaker). `#84`의 저항 감산(creature만 MRMAGI를 읽음)이 플레이어 수혜자의 저항 값을 읽도록 연결한 곳은 아직 없다.

### G6 — 디버프

`debuff` family는 정확히 6주문 {`SFEARS`·`SSILNC`·`SCHARM`·`SBEFUD`·`SBLIND`·`SDREXP`}(`debuffEffects.ts`)이다. 대상(적 `Combatant`)에 대한 결과를 순수 보고용 `DebuffOutcome`으로 반환한다. 실제 write는 디버프 시전 연결(#230)이 담당한다(offensiveSpell이 realmGrowth를 보고하는 방식과 같은 선례). fear/silence/charm은 `computeDebuffDur`(G4)로 dur을 구한다.

- **fear**: dur을 굴린 뒤 대상이 `MPERMT`면 완전히 면역이다(`applied:false`). dur 굴림은 면역 판정 前에 소비된다(roll-then-guard, 오라클의 굴림 소비 횟수와 일치).
- **charm**: dur을 굴린 뒤 `caster.level < target.level`(엄격한 `<`)이거나 `MNOCHA`면 완전히 튕겨 낸다(`applied:false`).
- **silence**: dur 3600 고정.
- **befuddle**: `computeDebuffDur`에 등록되지 않아 별도 모델을 쓴다. `dur = intBonus + dice(2,6,0)`이고, 대상이 `MRMAGI||MRBEFD`면 `dur=3`(단축), 아니면 `max(5,dur)`다.
- **blind**: `MBLIND` 플래그만 붙이고 타이머는 걸지 않는다. 개안술(`rm_blind`, G7 cure)로 명시적으로 해제하기 전까지 영구 실명이다. 원본 `magic8.c`가 dur 변수를 선언만 하고 쓰지 않는 동작을 그대로 재현했다.
- **drain_exp**: 즉발(타이머와 플래그 없음). `expLoss = min(dice(L4,L4,1)*30, target.experience??0)`, `L4=trunc((level+3)/4)`.

`curse`(SCURSE=56)는 `SPELL_CATALOG`에 없어서(spllist가 SCHARM=55에서 끝남) 이 계층에서 뺀다.

### G7 — 비-offensive 즉발/버프

**타이머가 있는 10주문**(`buffEffects.ts` `TIMED_BUFF_META`):
- 표준 7 {`SBLESS`·`SPROTE`·`SBRWAT`·`SDINVI`·`SDMAGI`·`SKNOWA`·`SFLYSP`}은 `standardBuff`(`computeBuffDur`)로 처리한다.
- 예외 3 {`SINVIS`·`SLEVIT`·`SLIGHT`}은 `specialBuff`(`computeSpecialBuffDur`)로 처리한다.
- 각 주문의 P-flag(`PBLESS`·`PPROTE`·`PBRWAT`·`PDINVI`·`PDMAGI`·`PKNOWA`·`PFLYSP`·`PINVIS`·`PLEVIT`·`PLIGHT`)는 `projectBuffFlags`가 변환한다.

**즉발 16주문**(`instantEffects.ts`)은 핸들러 타입에 따라 두 dispatch로 나뉜다.

- **report 13주문**(회복 5 + seam 8, `InstantOutcome` 반환):
  - 회복:
    - `SVIGOR`(vigor): CLERIC/PALADIN 클래스 보너스 + RPMEXT.
    - `SMENDW`(mend): CLERIC≥INVINCIBLE/PALADIN 보너스 + RPMEXT.
    - `SFHEAL`(완치): `toFull:true`.
    - `SRESTO`(restore): `dice(2,10,0)`, 그리고 `rng(1,100)<60`이면 마나 완전 회복.
    - `SRVIGO`(room_vigor): `rng(1,6)+pietyBonus` + RPMEXT, AOE로 보고.
  - seam: `STELEP`(teleport)·`SRECAL`(recall)·`SSUMMO`(summon)·`SENCHA`(enchant)·`STRANO`(object_send)·`STRACK`(track)·`SLOCAT`(locate_player)·`SREMOV`(remove_curse). room/item/world write가 필요해서 `{ kind:'seam', effect }` 라벨만 보고하고 실제 write는 미룬다. `STELEP`·`SREMOV`는 이 핸들러를 거치지 않고 지원 주문 경로에서 실행한다(#405, [magic.md](magic.md) §저주해소·축지법).
- **cure 3주문**(`Character`→`Character`): `SCUREP`→`clearPoison`, `SRMDIS`→`clearDisease`, `SRMBLD`→`clearBlind`(`combat/statusEffects.ts`). `statusEffects` 필드를 해제한다. `rm_blindness`는 카탈로그에 따로 등록되지 않아 `SRMBLD`(rm_blind)로 합쳐졌다.

회복량 계산은 마나를 소비하지 않는다(마나는 시전 게이트 `gate.ts` S4가 소비한다). 마나 완전 회복(`SRESTO`)은 별도 effect(`restoredMana`)로 보고한다.

**플레이어 시전 소비처(#228)**: 위 회복 5주문과 cure 3주문의 플레이어 소비처는 `magic/castSupport.ts`의 `castSupport(caster, pietyBonus, spell, ctx, selfCast)`와 `ws/applySupportEffect.ts`다([magic.md](magic.md) §지원 주문 경로). 회복은 `healDispatch`(`instantEffects`의 report 디스패치 전용 인스턴스)를 거쳐 굴리고 효과를 와이어 `SupportEffect`로 사상한다. cure는 굴림 없이 표의 상태를 `cure` 효과로 돌려주고, `applySupportEffect`가 `CURE_CLEARERS`(`clearPoison`·`clearDisease`·`clearBlind`)로 대상 문서를 갱신한다. 플레이어 완치 일일 제한은 #232에서 구현됐다([magic.md](magic.md) §지원 주문 경로).

**플레이어 버프 시전 소비처(#229)**: 위 타이머 10주문과 저항 버프 4주문(G5)의 라이브 writer는 `magic/castBuff.ts`의 `castBuff(caster, rule, target, ctx)`와 `ws/applyBuffEffect.ts`다([magic.md](magic.md) §버프 주문 경로). `castBuff`가 `registerResistBuffs`·`registerTimedBuffs`를 담은 디스패치 하나에서 효과 핸들러를 꺼내 `grantBuff`로 `buffs[spellNo] = {until}`을 쓴 새 `Character`를 돌려주고, `applyBuffEffect`가 대상 라이브 문서의 `buffs`만 옮겨 쓴 뒤 전투상태를 다시 조립한다. 지속시간은 `computeBuffDur`·`computeSpecialBuffDur` 그대로이고 특수 3종의 A6 §11 복원값도 유지한다. 몬스터 전투 AI(`crtSpell`)는 이 디스패치를 쓰지 않고, 대화 주문 행동(`ws/handlers/talkCast.ts`)은 쓴다([monster-talk.md](monster-talk.md) §주문 행동).
- **이미 있는 소비처**: 수호진의 AC(`combat/buildStatContext.ts`), 방열·방한·수생·지방호의 위험 방 DoT(`combat/dot.ts`)와 방열·방한의 브레스 반감(`combat/specialAttack.ts`), 투명의 선공 면제(`combat/aggro.ts`)·경비 통과(`world/moveGates.ts`·`world/flee.ts`), 은둔감지의 몬스터·아이템 지목(`world/roomTargetResolvers.ts`)과 투명 출구 도망(`world/flee.ts`)이 `composeCharacterFlags`가 합성한 P-flag를 읽는다. 투명(PINVIS)은 이에 더해 방 점유자·presence·플레이어 지목·관찰자 통지의 필터가 읽고, 은둔감지(PDINVI)는 투명 점유자와 MINVIS 몬스터·OINVIS 아이템·XINVIS 출구의 표시를 연다([movement-rooms.md](movement-rooms.md) §방 표시 가시성 필터).
- **상태만 쓰는 비트**: 성현진 PBLESS(오라클 `compute_thaco` 보정도 as-shipped에서 무효), 주문감지 PDMAGI, 선악감지 PKNOWA, 부양 PLEVIT, 비행 PFLYSP는 소비처가 없다. 보마진 PRMAGI는 사람 대상 공격 주문의 감산([magic.md](magic.md) §공격 주문의 사람 대상)과 축지법 저항([movement-rooms.md](movement-rooms.md) §공간이동 목적지)이 읽는다. 발광 PLIGHT는 방 표시 광원·실명 게이트(#129, [world-view.md](world-view.md) §광원·실명 게이트)가 빛으로 읽는다. 비행·부양은 이동 게이트(#199)가 연결될 때 읽는다. 주문감지·선악감지의 표시는 후속 이슈다.
- **`mendHeal` selfCast(D12)**: `InstantEffectRequest.selfCast`(선택, 미지정 = `true`)가 `false`일 때만 원기회복의 INVINCIBLE 보너스(`2*L4` + 굴림 1회)를 뺀다. 오라클 mend는 자기 시전에만 `class>=INVINCIBLE` 항이 붙기 때문이다. 몬스터 자기치유(`crtSpell.ts`)는 미지정이라 동작이 바뀌지 않는다. 플레이어 경로는 항상 명시해 넘긴다.
- **회복 컨텍스트 `HealContext`(P6)**: 회복식(`vigorHeal`·`mendHeal`·`restoreHeal`·`roomVigorHeal`)이 읽는 것은 `ctx.rng`와 `ctx.room.flags`(RPMEXT)뿐이라 요청의 `ctx`를 `HealContext = Pick<CastContext, 'rng' | 'room'>`으로 좁혔다. 플레이어 시전은 `{ rng, room }`만 넘기면 되고, 전체 `CastContext`를 가진 몬스터 소비처는 그대로 대입된다. `InstantEffectRequest.target`도 선택 필드로 완화됐다(P2) — 회복 핸들러는 읽지 않는다.

### G8 — 몬스터 self-target 치유

`crtSpell.ts`의 `isSelfTargetSpell(spellNo)`는 {`SVIGOR`·`SMENDW`·`SFHEAL`}에만 true를 반환한다. `selectSpell`이 이 3종 중 하나를 고르고 `ospellOf(spellNo)===undefined`(비-offensive)이면 `castSelfHeal(creature, spellNo, ctx)`가 호출된다. 처리 순서는 다음과 같다.

0. 주문별 게이트(`passesSelfHealGate`): SVIGOR·SFHEAL은 `class != CLERIC && != PALADIN && < INVINCIBLE`이면 `'none'`(굴림 없음, magic2.c:40-43·magic5.c:266-270). SMENDW는 class 게이트 없이(magic2.c:481-484 주석 처리) BARBARIAN·FIGHTER·ASSASSIN일 때 `spellFail`을 굴려 실패하면 `'none'`(magic2.c mend). 막히면 회복 없이 근접이 진행된다. SVIGOR의 BARBARIAN·FIGHTER `spell_fail`은 class 게이트가 먼저 두 클래스를 막아 CAST에서 도달하지 않으므로 굴리지 않는다(D9).
1. G7 `instantDispatch`(report 핸들러)를 `gated=false`로 재사용해 회복 outcome을 구한다.
2. `applySelfHeal`이 시전자 `creature.hpcur`에 in-place로 적용한다. `toFull`이면 `hpmax`까지 완치하고, 아니면 `min(hpmax, hpcur+healed)`로 올린다.
3. `'cast'`를 반환한다(이번 라운드 근접을 대신함).

그 밖의 비-offensive 주문을 고르면 여전히 `'none'`(근접 진행)으로 처리된다.

이 경로는 오라클 self-heal의 두 부수효과를 옮기지 않는다(known-divergence).
- **마나 검사·소비(D7)**: 오라클의 마나 검사(2/4/20 미만이면 실패)와 소비, SMENDW 실패 시 마나 4 소비를 옮기지 않는다. 그래서 마나가 4 미만인 BARBARIAN·FIGHTER·ASSASSIN 몬스터도 SMENDW에서 `spell_fail`을 굴리고 회복할 수 있다(오라클은 굴림 없이 실패). 카탈로그에 치유 주문의 마나 기준 값이 없어(`OSPELL_GRID`는 공격 격자 전용) 값을 지어내지 않고는 이식할 수 없다. 담당 이슈 미등록이다.
- **SFHEAL 일일 제한(D8)**: `dec_daily(DL_FHEAL)` 제한(`class < CARETAKER`일 때만 적용)을 옮기지 않는다. 몬스터 daily 카운터 저장소가 없다. #106이 다룬다.

## 36주문 커버리지

귀속 기준은 `SPELL_CATALOG.family` 필드다. 비-offensive 총계는 활성 56 − offensive 20 = **36**이며, 4개 그룹이 중복과 누락 없이 이 수를 채운다.

| 그룹 | family | 주문 (spellNo 상수) | 수 |
|---|---|---|---|
| G5 저항 버프 | `resistBuff` | SRFIRE·SRMAGI·SRCOLD·SSSHLD | 4 |
| G6 디버프 | `debuff` | SBEFUD·SDREXP·SFEARS·SBLIND·SSILNC·SCHARM | 6 |
| G7 타이머 버프/감지/비행/발광 | `buff`+`detect`+`movement`+`utility` (타이머 보유) | SBLESS·SPROTE·SBRWAT·SDINVI·SDMAGI·SKNOWA·SFLYSP·SINVIS·SLEVIT·SLIGHT | 10 |
| G7 즉발 | `healing`+`cure`+`movement`+`utility`+`detect` (타이머 없음) | SVIGOR·SMENDW·SFHEAL·SRESTO·SRVIGO·SCUREP·SRMDIS·SRMBLD·STELEP·SRECAL·SSUMMO·SENCHA·STRANO·STRACK·SLOCAT·SREMOV | 16 |

합계 4+6+10+16 = **36**.

**family tie-breaker**(직관적인 분류와 귀속이 어긋나면 `family` 필드를 따른다):

| 주문 | catalog family | 귀속 | 사유 |
|---|---|---|---|
| SBRWAT(수생술) | `buff` | G7 타이머 | family가 `resistBuff`가 아니라서 resistBuff 4종에 들어가지 않음 |
| SLIGHT(발광) | `utility` | G7 타이머 | `utility`지만 `LT_LIGHT` 타이머가 있어 타이머 그룹에 속함 |
| SCURSE(curse, 56) | — | 제외 | `SPELL_CATALOG`에 없음(spllist가 SCHARM=55에서 끝남). handler 없음 |

## 제약사항 / 범위 밖

이 계층은 **순수 로직 + seam**만 이식한다. 다음은 명시적으로 후속 토픽이 담당한다.

- **라이브 command 라우팅**: `study`는 **연결이 끝났다**(#120, `progress:study`). `cast`는 **공격 주문 연결이 끝났다**(#122, `progress:cast` — [magic.md](magic.md) §플레이어 시전). 회복·치유 8종(해독·개안술=영구 실명 해제 포함)의 플레이어 시전은 **#228 완료**다(위 §G7 플레이어 시전 소비처). 디버프 6종은 **#230 완료**, 버프 14종은 **#229 완료**다(위 §G7 플레이어 버프 시전 소비처). 축지법·저주해소는 **#405 완료**다. 빙의·귀환·소환·추적·천리안·전송 주문의 플레이어 시전은 연결되지 않았다. `teach`는 **연결이 끝났다**(#119, `progress:teach` — 위 §`progress:teach` 라이브 연결). 아이템 사용(`read`/`drink`/`zap`/`use`)은 **#205 완료**다([items-equipment.md](items-equipment.md) §소비 아이템 사용 명령).
- **production boot 연결**(effect와 crtSpell을 라이브 tick에 조립) → 연결 완료(`world/creatureTick.ts`·`ws/liveWorldWiring.ts`의 castSpell).
- **몬스터 마나 재생**(`mpcur += MAX(1, mpmax/6)`, A6 §9) → 연결 완료(`world/autonomic.ts:95-98`, `creatureTick`이 매 tick `runAutonomic`으로 hp와 함께 재생한다). 플레이어 마나 재생은 이미 이식됐다(#81 `progression.md`).
- **아이템(scroll/potion/wand) delivery** → **#205 완료**([magic.md](magic.md) §아이템 경로 (delivery) 분기). 이 계층의 effect 순수 함수는 `delivery`를 받아 비CAST 분기(회복량·지속시간·손실량)를 낸다. 미이식 주문 6종은 연결되지 않았다.
- **self-heal 마나 검사·소비**(D7) → 담당 이슈 미등록. **SFHEAL 일일 제한** → #106(D8).
- **realm 성장 write 위치**: `realmGrowthAmount`는 순수 성장량 스칼라만 반환한다. 플레이어 시전의 write는 `applyRealmGrowth`와 핸들러의 저장 마킹이 담당한다(#122, D13). 몬스터 시전자의 `caster.realm[]` in-place write와 `markDirty` 연결은 이 계층에서 하지 않는다(담당 이슈 미등록). full-스냅샷 dirtyTracker의 last-write-wins와 충돌할 수 있는 부분은 연결할 때 조정한다.
- **영역 손실**(`realm[n-5] -= profloss/(9-n)`) → 사망·무사 도망·사람이 맞은 백치술에서 무기 숙련과 함께 줄어든다(#396). 기준은 [combat.md](combat.md) §무기 숙련의 하향이다. 이 계층의 realm 성장은 증가(+) write만 다룬다.
- **PINVIS 해제**(시전할 때 caster의 투명 해제) → 플레이어 시전은 핸들러가 한다(#229 — 공격 주문·혼동·실명·공포·봉합구, [magic.md](magic.md) §투명 해제). 이 계층의 effect 순수 함수는 풀지 않고 몬스터 시전자는 해당 없다(flags가 immutable hex). PHIDDN 해제도 시전 핸들러가 한다(#247).

## 관련 문서

- **오라클**: `docs/notes/game-analysis-20260625/a6-magic.md`(§5 realm 성장·§6 버프 타이머·§7 디버프·§8 학습전수·§9 마나·§11 구현 버그) · `legacy/muhan/src/magic1.c`(study/teach·addrealm)·`magic2~8.c`(개별 effect)
- **의존 스펙**: [magic.md](magic.md)(#84 Caster·dispatch·gate·offensiveSpell·crtSpell — 이 계층이 확장) · [progression.md](progression.md)(#81 exp 파이프·마나 재생·dirtyTracker) · [combat.md](combat.md)(#83 `statusEffects` `until` 관례·DoT) · [persistence.md](persistence.md)(characterSchema 영속·backfill)
- **후속**: self-heal 마나 연결(D7, 담당 이슈 미등록) · 몬스터 시전자 realm write(담당 이슈 미등록). 라이브 라우팅 중 `study`(#120)·`teach`(#119)·`cast`(#122·#228)는 연결이 끝났다.
- **이슈**: #85(본 토픽) · 상위 #84(magic-core) · 에픽 #36(E6 규칙 엔진)

## Decisions

| Decision | Rationale |
|---|---|
| 전수 명령 이름: `progress:teach` | 학습 계열(`progress:train`·`progress:study`)과 같은 네임스페이스다. 시전(`progress:cast`)과 달리 마나·대기시간이 없는 지식 이전이다 |
| 전수 결과 이벤트: 수신자별 세 variant(`progress:taught`·`progress:learned`·`progress:teachObserved`) | 원본이 세 수신자에게 서로 다른 문장을 보낸다. 한 variant에 역할 필드를 두면 수신자마다 필요한 필드(대상의 `spells`)가 달라 strict 스키마가 느슨해진다 |
| 전수 게이트 순서: 시전자 게이트(실명·침묵·클래스)를 `checkTeachCaster`로 분리해 대상·주문명 해석보다 먼저 평가 | 원본은 대상을 찾기 전에 실명·침묵·클래스를 거부한다. `teach()`만 부르면 해석 실패가 시전자 게이트보다 먼저 보여 거부 문구가 원본과 달라진다 |
| 자기 전수: 허용(원본 그대로) | 원본 `find_crt`는 시전자 자신을 건너뛰지 않는다(`creature.c:29-60`). 이미 아는 주문이라 비트 변화는 없지만 문구는 출력된다 |
| 전수 거부 응답: `error{rule_rejected, message}` 1개, 상태 불변 | `progress:study`·`progress:train` 선례다. 원본도 거부 시 상태를 바꾸지 않는다 |
| 전수 영속: 대상 캐릭터만 write-behind 마킹(`markCharacterDirty`) | spells는 캐릭터 문서 필드다. gold·인벤을 바꾸지 않아 다문서 순서 문제와 무관하다 |
| 대상 상태 통지: `progress:learned`에 전수 후 `spells` 전체를 싣는다 | `progress:studied`가 `spells`를 싣는 선례와 같다. 현재 클라이언트는 이 필드를 소비하지 않는다. 서랍에 쓸 목록은 바로 뒤에 오는 `character:spells`가 싣는다 |
| 전수 은신 해제: 성공 시에만 시전자 은신 해제 | 원본 `F_CLR(PHIDDN)`은 모든 게이트 뒤(`magic1.c:236`)에만 있다 |
| 전수 인자 부족: 클라이언트 로컬 거부 | 원본 `cmnd->num < 3` 검사는 서버 판정 전 입력 형태 검사다. 와이어 스키마가 `target`·`spell`을 필수로 두므로 서버는 형태 오류를 스키마 거부로 받는다 |
| 배운 주문 목록의 이벤트: `character:stats`에 넣지 않고 `character:spells`를 따로 둔다 | 스탯은 싸울 때마다 보낸다. 거의 바뀌지 않는 목록을 함께 실으면 낭비다 |
| 배운 주문 목록의 내용: 비트마스크를 해석하게 하지 않고 이름, 도력, 대상을 싣는다 | 규칙이 서버의 표 하나에만 있어야 값이 갈리지 않는다 |
| 배운 주문 목록의 효과 없는 주문: 뺀다 | 걸면 늘 거절된다. 배운 주문 전체는 정보 화면에 그대로 나온다 |
| 배운 주문 목록의 공격 주문: `targets`에 자신을 넣지 않는다 | 걸 수는 있지만 자신이 다친다. 서랍에서 잘못 누르지 않게 한다. 글로 치면 전과 같다 |
| 배운 주문 목록의 도력반: `targets`에 자신을 넣지 않는다 | 운영자 등급만 자신에게 걸 수 있다 |
| 배운 주문 목록의 직업, 도력, 하루 횟수, 대련장: 목록에서 거르지 않는다 | 때와 상황에 따라 바뀐다. 시전할 때 서버가 판정하고 까닭을 알린다 |
| 배운 주문 목록의 디버프 묶음: `attack` | 상대를 해치는 주문이고 대상도 공격 주문과 같다 |
| 배운 주문 목록의 입장 차례: `character:stats`를 입장 뷰의 마지막 이벤트로 둔다 | 전부터의 규약이고, 마지막 이벤트를 기다리는 테스트가 많다 |
