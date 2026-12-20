# 정보 명령 (비교·상태·시간·봐)

> 원본 정보 명령 가운데 한두 줄 텍스트로 답하는 `비교`(obj_compare)·`상태`(enemy_status)·`시간`(prt_time)을 라이브 세션에 연결한다. 명령 계약, 명령별 판정 순서와 원문 거부 문구, 판정 식, 웹 클라이언트 입력·표시를 다룬다(#202 첫 하위 토픽). 둘째 하위 토픽이 `봐`(look)를 §봐로 더했다. 누구는 이후 하위 토픽이 같은 문서에 명령별 절로 더한다.

## 개요

네 명령 모두 부수효과가 없는 조회다. 성공하면 행위자 본인에게 `info:result` 1건을 보내고, 거부하면 `error{rule_rejected, 원문}`으로 답한다. 관찰 통지는 봐가 생물을 볼 때만 있다(`info:observed`, §봐).

- 판정은 서버 순수 함수(`packages/server/src/info/`)가 맡고, 핸들러는 라이브 조회·리졸버 호출·이벤트 조립만 한다.
- 문구는 클라이언트가 만든다. 서버는 판정 결과(최소 레벨·칸 수·색 단계·시각)만 싣는다. 거부 문구만 서버가 원문으로 보낸다.
- 명령은 `info:query` 하나에 `action`으로 가른다. 이후 정보 하위 토픽은 action만 늘린다(스펙 D3).

### 모듈

| 파일 | 패키지 | 역할 |
|---|---|---|
| `protocol/commands.ts` | shared | `info:query` action 판별 유니온(compare·status·time·look) |
| `protocol/infoEvents.ts` | shared | `info:result` 스키마(look은 kind 중첩 유니온), `info:observed`, `hpBarTierSchema` |
| `protocol/roomView.ts` | shared | 공용 `roomViewShape`·`roomViewSchema` — `world:room`과 봐 방 결과가 같이 쓴다 |
| `info/messages.ts` | server | 거부 원문 `INFO_MESSAGES` 여섯 개 |
| `info/compare.ts` | server | `judgeCompare` — 방어구·무기 판정(obj_compare) |
| `info/enemyStatus.ts` | server | `computeHpBar` — 체력 막대 칸 수·색 단계(display_status) |
| `info/lookMessages.ts` | server | 봐 거부 원문 `LOOK_MESSAGES` 다섯 개(계획 P6) |
| `info/lookItem.ts` | server | `judgeLookItem` — 묘사·광채·내용물·무기 종류·내구도 |
| `info/lookCreature.ts` | server | 부상·`consider`·거울·광채 판정 순수 함수 |
| `ws/infoDeps.ts` | server | `InfoHandlerDeps`·`assembleInfoDeps`·`systemWallClockMs` |
| `ws/handlers/infoCommand.ts` | server | `createInfoHandler` — 게이트 순서와 이벤트 조립, look은 `runLook`에 위임 |
| `ws/handlers/infoLook.ts` | server | `runLook` — 봐 판정 순서·결과 조립·관찰 통지 |
| `commandLine/interpretInfoCommand.ts` | client | 입력란 문장 → `info:query` 또는 로컬 거부 |
| `components/describeInfoEvent.ts` | client | 결과 이벤트의 로그 문구, look·`info:observed`는 위임 |
| `components/describeLookEvent.ts` | client | 봐 결과와 관찰 통지의 원문 문구 |
| `components/EventLog.tsx` | client | pre-wrap 보존, 체력 막대 행의 색 단계 클래스·인라인 색 |

`infoDeps.ts`와 핸들러는 라우터를 import하지 않는다(순환 방지). 조립은 `commandRegistryDeps.ts`의 `buildGameCommandDeps`가 `assembleInfoDeps(wiring.castDeps, wiring.moveDeps.tryMoveDeps.currentHour, wiring.resolveRoomById)` 한 줄로 하고, `liveWorldWiring.ts`는 바꾸지 않는다(스펙 D4).

## 명령

### 와이어 계약 요약

계약 전문은 [`transport-protocol.md`](transport-protocol.md)가 기준이다.

```
info:query { action: 'compare', target: string(max 32), ordinal?: int(1..99), id?: string }
info:query { action: 'status',  target: string(max 32), ordinal?: int(1..99), id?: string }
info:query { action: 'time', id?: string }   // strict
info:query { action: 'look',    target: string(max 32), ordinal?: int(1..99), id?: string }   // 빈 target = 인자 없는 봐

info:result { action: 'compare', item, kind: 'armor',  minLevel: int|null }
info:result { action: 'compare', item, kind: 'weapon', minLevel: int|null, perClass: {fighter, assassinThief, paladinRanger, others}|null }
info:result { action: 'status',  name, cells: int(0..15), tier: 'cyan'|'green'|'yellow'|'magenta'|'red' }
info:result { action: 'time',    gameHour: int(0..23), realTimeMs: int(≥0) }
info:result { action: 'look', kind: 'room',     view: RoomView }
info:result { action: 'look', kind: 'item',     name, description, goodGlow, evilGlow, contents|null, weaponClass|null, condition|null }
info:result { action: 'look', kind: 'creature', subject, name, mirror, male, description, glow|null, wound|null, angry, fighting|null, consider|null, equipment[] }
info:observed { actor: string, mirror: bool, target: string|null }   // mirror면 target null, 아니면 null = 투명 대상(누군가)
```

- compare·status의 빈 `target`은 스키마가 받는다. 인자 생략은 서버가 원문으로 거부한다.
- time에 `target`·`ordinal`이 오면 라우터가 스키마 위반으로 `error{bad_payload}`를 돌려준다(`id`가 있으면 `correlationId`로 반향).
- 거부는 `error{rule_rejected, message: INFO_MESSAGES 원문}`이고 `id`를 `correlationId`로 반향한다(계획 P7). `info:result`는 상관 키를 싣지 않는다.
- 라이브 상태·방을 해석하지 못하면 `error{internal}`이다.

### 비교 (`obj_compare`, command12.c:20)

게이트 순서(첫 거부에서 멈춘다):

| 순서 | 조건 | 결과 | 원문 위치 |
|---|---|---|---|
| 1 | 라이브·방 해석 실패 | `error{internal}` | — |
| 2 | `target === ''` | "무엇을 비교하시려고요?" | c12:31 |
| 3 | 미착용 소지품에서 찾지 못함(`resolveUnwornObject`, 투명 OINVIS는 관찰자에게 PDINVI가 있어야 보인다) | "당신은 그런 것을 갖고 있지 않습니다." | c12:38 |
| 4 | 무기·방어구가 아님(type > ARMOR) | "무기나 방어구만 가능합니다." | c12:78 |
| 5 | 그 밖 | `info:result{action:'compare'}` | c12:47·50·63·65·67·71·74 |

비교는 **미착용 소지품만** 찾는다(계획 P1). 같은 이름이 착용품에만 있으면 3단계에서 거부한다.

### 상태 (`enemy_status`, command8.c:1339)

| 순서 | 조건 | 결과 | 원문 위치 |
|---|---|---|---|
| 1 | 라이브·방 해석 실패 | `error{internal}` | — |
| 2 | 실명(PBLIND) — 인자 검사보다 먼저 | "아무것도 보이지 않습니다!" | c8:1353 |
| 3 | `target === ''` | "누구의 상태를 보시겠습니까?" | c8:1359 |
| 4 | 방 몬스터에서 찾지 못함(`resolveRoomCreature`, 투명 필터 포함) | "그런것은 여기에 없습니다." | c8:1368 |
| 5 | 그 밖 | `info:result{action:'status'}` | creature.c:897 |

방 안의 사람은 찾지 않는다. 원본이 `first_mon`만 본다(스펙 D2).

### 시간 (`prt_time`, command8.c:309)

라이브·방 해석만 거친다. `gameHour`는 이동 deps의 게임 시각(`tryMoveDeps.currentHour`), `realTimeMs`는 벽시계 seam `wallClockMs`(프로덕션 `Date.now()`)다(계획 P8).

### 봐 (`look`, command2.c:34)

판정 순서(첫 일치에서 멈춘다). 라이브·방 해석 실패는 다른 명령과 같이 `error{internal}`이다.

| 순서 | 조건 | 결과 | 원문 위치 |
|---|---|---|---|
| 1 | `target === ''` | 현재 방 `kind:'room'`(`projectRoomView`, 관찰자 기준). 실명 검사 없음 | room.c:503 |
| 2 | 관찰자 합성 P-flag(`composeCharacterFlags` 1회)에 PBLIND | "당신은 눈이 멀어 있습니다!" | c2:57 |
| 3 | 출구(`findExit`, 접두·서수, XNOSEE 제외, PDINVI 없으면 XINVIS 제외) | XCLOSD → "그 출구는 닫혀 있습니다." / `deps.resolveRoomById(targetRoomId)`가 없거나 현재 방 → "지도가 없습니다." / 대상 방 RONMAR·RONFML → "그 방은 볼 수가 없습니다." / 그 밖 → 대상 방 `kind:'room'` | c2:61-86 |
| 4 | 소지품(`resolveCarriedObject`, 미착용 → 착용, OINVIS는 PDINVI 필요) → 방 바닥(`resolveRoomItem`) | `kind:'item'`(`judgeLookItem`) | c2:88-158 |
| 5 | 인자가 정확히 `나`면 자신, 아니면 방 몬스터(`resolveRoomCreature`) | `kind:'creature'`, subject `self`·`monster` + 관찰 통지 | c2:162-226 |
| 6 | 방 사람(`resolveRoomPlayer` → 라이브 조회) | `kind:'creature'`, subject `player` + 관찰 통지 | c2:228-266 |
| 7 | 그 밖 | "그런 건 보이지 않습니다." | c2:270 |

- 우선순위 결과: 출구 이름과 아이템 이름이 겹치면 출구, 소지품이 바닥보다, 미착용이 착용보다, `나`가 같은 이름 몬스터보다, 몬스터가 사람보다 먼저다.
- 거부는 `error{rule_rejected, LOOK_MESSAGES 원문}`이고 `id`를 `correlationId`로 반향한다.
- 관찰 통지 `info:observed{actor, mirror, target}`는 생물 결과(5·6) 뒤에만 같은 방 본인 제외 점유자에게 보낸다. 거울이면 `mirror: true`·`target: null`. 행위자가 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 점유자에게 보내지 않는다(`actorObservedFor`, #259). 대상이 사람이고 수신자에게 투명(`isInvisibleTo`)하면 그 수신자 몫은 `target: null`로 이름을 가린다 — 원본 `%M`(crt_str, misc.c:138-140)의 "누군가"다. 몬스터 대상은 가리지 않는다(원본 crt_str 몬스터 갈래). 행위자 이름이 해석되지 않으면 생략하고, 전송은 `isolateCall`로 격리해 실패해도 본인 결과를 막지 않는다.
- deps: `InfoHandlerDeps`는 시전 deps의 `resolveRoomPlayer`·`resolveCharacterName`·`resolveActorFlags`·`sendToRoom` 인스턴스와 `resolveRoomById`(`wiring.resolveRoomById`, `assembleShopDeps` 선례)를 더 싣는다. 시전 deps의 `resolveRoom`은 characterId로 현재 방을 찾는 함수라 출구 대상 방 해석에 쓰지 않는다. 시그니처는 `assembleInfoDeps(castDeps, currentHour, resolveRoomById, wallClockMs = systemWallClockMs)`다.

## 판정

### 비교 판정 (`judgeCompare`)

- **방어구**(type == ARMOR): `check_ac = armor × (wearflag == BODY ? 2 : 5)`. `check_ac > 29`면 `minLevel = check_ac`, 아니면 `null`.
- **무기**(type < ARMOR): `check_dmg = ndice × sdice + pdice`에서 관찰자 직업 보정을 원본 순서대로 뺀다 — FIGHTER −7, ASSASSIN·THIEF −3, PALADIN·RANGER −2(c12:55-59).
  - 관찰자 class < INVINCIBLE: `check_dmg > 15`면 `minLevel = check_dmg × 3`, 아니면 `null`. `perClass`는 `null`.
  - 관찰자 class ≥ INVINCIBLE: `minLevel`은 언제나 `null`. `check_dmg > 15`면 `perClass = { fighter: (d−7)×3, assassinThief: (d−3)×3, paladinRanger: (d−2)×3, others: d×3 }`, 아니면 `null`. INVINCIBLE 이상은 보정 대상 직업이 아니라 `d`는 원값과 같다.
- **그 밖**(type > ARMOR): `unsupported` — 핸들러가 "무기나 방어구만 가능합니다."로 거부한다.

### 체력 막대 (`computeHpBar`)

- `st = hpcur > 0 && hpmax > 0 ? hpcur / hpmax × 15 : 0`. JS 배정밀도로 계산하고 원본 `(float)` 캐스트를 흉내 내지 않는다(계획 P3 — 원본 빌드의 FPU 평가 방식을 정할 수 없다).
- `cells = clamp(ceil(st), 0, 15)`. 원본 `for(tes=0; tes<st; tes++)`가 실수 `st`를 넘을 때까지 돌므로 올림과 같다.
- `tier`는 자르기 **전** `st`로 고른다: `> 12` cyan, `> 10` green, `> 7` yellow, `> 4` magenta, 그 밖 red(creature.c:906-916). `st > 15`도 cyan이다.

예: 81/100 → 13칸 cyan, 50/100 → 8칸 yellow, 1/3 → 5칸 magenta, 0/100·hpmax 0 → 0칸 red.

원본과의 차이:

- **막대 폭**: 원본은 공백을 `for(tes=0; tes<15-st; tes++)`(creature.c:932)로 세어 `st`가 정수가 아니면 `=` `ceil(st)`개와 공백 `ceil(15−st)`개, 모두 16칸이 된다(81/100이면 `=` 13개·공백 3개). 이 포트는 와이어에 칸 수만 싣고 클라이언트가 공백을 `15 − cells`개로 그려 폭을 언제나 15칸으로 맞춘다(스펙 §3.2).
- **비정상 `hpmax`**: 원본은 `hpcur > 0`이고 `hpmax == 0`이면 0 나눗셈이 +inf가 되어 cyan 15칸, `hpmax < 0`이면 red 단계에 `st < 0 → 15`로 15칸을 그린다. 이 포트는 두 경우 모두 `st = 0`(0칸 red)으로 둔다(스펙 §3.3의 방어적 식).

### 봐 아이템 판정 (`judgeLookItem`)

- `description`은 원문 그대로 싣는다(빈 문자열 대체 문구는 클라이언트).
- 광채: 관찰자 PKNOWA일 때만 OGOODO → `goodGlow`, OEVILO → `evilGlow`(둘 다 가능).
- `contents`: OCONTN일 때만 배열. `list_obj`(object.c:174)대로 OHIDDN·OSCENE은 늘, OINVIS는 PDINVI 없는 관찰자에게 뺀 이름이며 같은 이름을 묶지 않는다.
- `weaponClass`: `type ≤ MISSILE`일 때 SHARP `sharp`·THRUST `thrust`·BLUNT `blunt`·POLE `pole`·MISSILE `missile`.
- `condition`: 무기·ARMOR·LIGHTSOURCE·WAND·KEY에서 `shotscur < 1` → `broken`, `shotscur ≤ trunc(shotsmax/10)` → `worn`.

### 봐 생물 판정 (`lookCreature.ts`)

- `computeMonsterWound(hp, hpmax)`(몬스터·자신): C 정수 나눗셈 경계 `t9 > hp > t8` light, `t8 > hp > t6` several, `t6 > hp > t4` many, `t4 > hp > t2` serious, `hp < t2` dying(`tN = trunc(hpmax×N/10)`), 경계값은 null(c2:201-215).
- `computePlayerWound(hp, hpmax)`: `hp < trunc(hpmax×3/10)`이면 light(c2:262).
- 자신·사람의 `hpmax`는 `resolveEffectiveHpMax(character, now)`(잠력격발 가산 반영)이고 `hp`는 `hpCurrent`다(계획 P4). 화면의 체력 표시(`character:stats`)와 같은 값이다.
- `computeConsider(o, t) = clamp(trunc(o/4) − trunc(t/4), −4, 4)`(creature.c:676-678). 자신은 0, 사람은 null.
- `isMirrorName(crt, ply) = ply.startsWith(crt)`(c2:168 `strncmp`). 자신은 늘 거울이다.
- 광채: 몬스터·자신은 PKNOWA이고 성향 ≠ 0이면 음수 red·양수 blue. 사람은 PKNOWA이고 `−100 ≤ 성향 < 101`이면 blue — 원본 안쪽 `< −100` 갈래에 도달하지 않는 쿼크를 보존한다(스펙 D7).
- 몬스터 `description`은 인스턴스 값(`CreatureInstance.description`), 사람·자신은 빈 문자열(스펙 D4). `male`은 몬스터 MMALES, 사람·자신은 `gender === 1`.
- 몬스터 `angry`는 `enemies`에 관찰자가 있음, `fighting`은 `enemies[0]`이 관찰자면 `{you}`, 이름이 해석되면 `{name}`, 아니면 null. 장비는 사람·자신만 `wornInSlotOrder`(몬스터는 포트에 착용 슬롯이 없어 빈 배열).

## 표시

### 입력 (`interpretInfoCommand`)

동사 표(`oracleVerbTable.ts`)의 handler `obj_compare`·`enemy_status`·`prt_time`이 `interpretCommandLine`의 HANDLERS로 이어진다.

- `<아이템> [n] 비교`·`<대상> [n] 상태`: 첫 인자만 대상으로 본다(32자로 자름, 서수 1은 생략). 인자가 없으면 `target: ''`을 보내 서버가 원문으로 거부하게 한다.
- 서수가 와이어 범위(1~99) 밖이면 보내지 않고 로컬에서 거부한다(계획 P6) — 비교 "당신은 그런 것을 갖고 있지 않습니다.", 상태 "그런것은 여기에 없습니다.". 상태는 원본이 실명 검사를 먼저 하지만 로컬 거부는 그 단계를 건너뛴다(문 명령 R7과 같은 종류의 차이).
- `시간`: 인자를 모두 버리고 `{type:'info:query', action:'time'}`을 보낸다.
- `봐`·`보다`·`조사`(handler `look`): 인자가 없으면 `target: ''`(현재 방), 첫 인자만 대상이다(`나 봐`는 자신). 서수 범위 밖은 "그런 건 보이지 않습니다."로 로컬 거부한다(`INFO_LOCAL_REJECT.lookNotFound`).

### 로그 문구 (`describeInfoEvent`)

`describeEvent`는 위임만 한다. 이름 뒤 조사 `%I%j "0"`은 착용 문구 선례대로 `은(는)`으로 병기한다.

| 결과 | 문구 |
|---|---|
| armor, minLevel n | `{I}은(는) {n} 레벨부터 입을 수 있습니다.` |
| armor, null | `{I}은(는) 누구나 입을 수 있습니다.` |
| weapon, minLevel n | `{I}은(는) {n} 레벨부터 무장할 수 있습니다.` |
| weapon, null·perClass null | `{I}은(는) 누구나 무장할 수 있습니다.` |
| weapon, perClass | `{I}은(는) 검사는 {f}레벨, 자객 도둑은 {a}레벨, 무사 포졸은 {p}레벨,` + 줄바꿈 + `권법가 불제자 도술사는 {o}레벨부터 사용할 수 있습니다.` |
| status | `{이름} : [` + `=`×cells + 공백×(15−cells) + `]` |
| time | `현재 시간: {오전\|오후} {h}시.` + 줄바꿈 + `실제 시간: {YYYY-MM-DD HH:mm:ss}.` |

- 시간: `hour > 11`이면 오후, `hour % 12 === 0`이면 12시(원본 식). 실제 시간은 사용자 시간대 24시간제이며 원본의 `ctime`·`(PST)` 표기는 쓰지 않는다(스펙 D1). 두 줄을 한 행에 `\n`으로 잇는다(계획 P4).

### 봐 문구 (`describeLookEvent`)

`describeInfoEvent(event, selfCharacterId)`는 look 결과와 `info:observed`를 `describeLookEvent`에 위임한다. 원문은 EUC-KR 원본에서 옮기고 상수마다 원문 줄 번호를 단다. 여러 줄은 한 행에 `\n`으로 잇는다.

- **room**(계획 P3, `display_rom` room.c:551-710 순서): ① `== {name} ==`(빈 이름은 `== 이름 없는 곳 ==`, 방 패널과 같은 라벨) ② 빈 줄 ③ `longDesc`(빈 문자열이면 생략) ④ `[ 출구 : a, b ]`(없으면 `[ 출구 : 없음  ]`, `없음` 뒤 공백 둘) ⑤ 관찰자 본인을 뺀 점유자 `{a, b}님이 서 있습니다.`(0명이면 생략) ⑥ 몬스터 이름 한 줄씩(묶음 없음) ⑦ `{a, b}이(가) 놓여져 있습니다.`(0개면 생략).
- **item**: 묘사(빈 문자열 → "특별한 점이 없습니다.") → 광채 줄 → `내용물: a, b.`(빈 배열이면 생략) → `{name}은(는) {무기 문구}` → 내구도 줄.
- **creature**: 거울 "당신은 거울을 들고 자신을 봅니다." 또는 `당신은 {name}을(를) 봅니다.` → 묘사(몬스터 빈 문자열 → "특별한 것은 보이지 않습니다.", 자신·사람 → `{그|그녀}는 {description}서 있습니다.`) → 광채 → 부상 → 적의 → 교전(`{name}와(과)`) → `consider` 문구(null이면 생략) → 장비 `[{label}] {name}`(`WEAR_SLOT_ORDER` 순서).
- **info:observed**: `mirror` → `{actor}이(가) 거울을 들고 자신을 바라 봅니다.`, 아니면 `{actor}이(가) {target}을(를) 봅니다.`(`target`이 null이면 `누군가`).
- `info:observed`는 transient 오류를 해제하지 않고(`errorLifetime.ts` `false`) 전투 로그 대상이 아니다(`combatLogFilter.ts` `false`).

### 이벤트 로그 (`EventLog`)

- `info:result`는 `MULTILINE_EVENT_TYPES`에 들어 있어 행의 `<code>`에 `white-space: pre-wrap`이 걸린다. 두 줄 안내와 체력 막대의 정렬 공백이 보존된다.
- status 행의 `<li>`에만 클래스 `hp-bar-<tier>`와 인라인 글자색을 건다(계획 P5). 클라이언트에 스타일시트가 없어 클래스는 계약 훅이고 색은 `HP_BAR_TIER_COLOR`(cyan `darkcyan`, green `green`, yellow `darkgoldenrod`, magenta `darkmagenta`, red `red`)가 맡는다. 원본(`display_status`, creature.c:910-940)은 이름·`[`·`]`를 흰색으로 두고 막대 안의 `=`와 공백만 단계 색으로 칠한다. 이 포트는 스펙 §3.2대로 행 전체에 색을 걸어 type 라벨·이름·괄호까지 같은 색이 된다(원본과의 표시 차이).
- `info:result`는 transient 오류를 해제하고 전투 로그 대상이 아니다.

## 결정

| ID | 결정 | 근거 |
|---|---|---|
| D1 실제 시간 | 서버 epoch ms, 클라이언트 로컬 시각 표시, `(PST)` 없음 | 원본 PST는 서버 소재지 표기였다. 웹 사용자는 자기 시간대가 자연스럽다 |
| D2 상태 대상 | 방 몬스터만 | 원본이 `first_mon`만 찾는다 |
| D3 명령 묶음 | `info:query` 한 variant + action | 상점·몬스터 상점 선례. 이후 하위 토픽이 action만 늘린다 |
| D4 조립 위치 | 새 모듈 `ws/infoDeps.ts` | `liveWorldWiring.ts` 800줄 상한 |
| P1 비교 탐색 범위 | **미착용 소지품만** 찾는다. 착용품만 이름이 맞으면 "당신은 그런 것을 갖고 있지 않습니다." | 원본 `obj_compare`(command12.c:35)가 `find_obj(ply_ptr, ply_ptr->first_obj, …)`로 미착용 목록만 본다 |
| P2 compare 결과 형태 | strictObject 하나 + `kind` + `refine` 둘 | 판별 유니온은 같은 `action` 값을 두 멤버에 둘 수 없다. 3단 유니온은 클라이언트 type 리터럴 수집 테스트를 깬다 |
| P3 체력 막대 산술 | JS 배정밀도, `Math.fround` 없음 | `(float)` 캐스트 결과가 원본 빌드의 FPU 평가 방식에 따라 달라진다 |
| P4 시간 행 | 두 줄을 `\n`으로 이어 한 행 | 이벤트 한 건은 로그 한 행이다 |
| P5 체력 막대 색 | `hp-bar-<tier>` 클래스 + 인라인 글자색 | 클라이언트에 스타일시트가 없다 |
| P6 서수 범위 밖 | 클라이언트 로컬 거부 | 문 명령·몬스터 상점 선례 |
| P7 상관 키 | 세 variant 모두 `id?`, 거부 `error`만 반향 | 기존 명령 공통 관례 |
| P8 벽시계 | `wallClockMs` seam, 게임 시각은 이동 deps의 `currentHour` | 시전 deps의 `now`는 월드 틱이라 epoch ms를 줄 수 없다 |

봐(둘째 하위 토픽) 결정:

| ID | 결정 | 근거 |
|---|---|---|
| L-D1 `(xN)` 묶음 | 방 패널과 봐 방 결과 모두 몬스터를 개체마다 한 줄로 둔다 | 방 패널은 개체마다 `공격` 버튼과 `instanceId`를 단다. 같은 방이 두 모양으로 보이지 않게 한다 |
| L-D2 방 목록 문구 | 방 목록은 이름, 원본 묘사는 `봐 <몬스터>` | 묘사 문장은 버튼 행 라벨로 길다([`world-view.md`](world-view.md)) |
| L-D3 게시판·지도 두루마리 | 일반 아이템 묘사로 처리 | 게시판은 #37, 지도 파일은 이식되지 않았다 |
| L-D4 사람 묘사·결혼 | 사람 `description`은 빈 문자열, PMARRI 문구 없음 | 포트 캐릭터에 묘사·결혼 상태가 없다 |
| L-D5 몬스터 묘사 | `CreatureInstance.description` 선택 필드, 팩토리가 늘 채운다 | 인라인 리터럴 픽스처가 많다(`keys`·`carry` 선례) |
| L-D6 프로토콜 | 봐 계약 추가로 `PROTOCOL_VERSION`을 38로 올린다(#296이 먼저 37을 써서 병합 때 한 번 더 올렸다). 병렬 토픽과 겹치면 나중에 병합하는 쪽이 한 번 더 올린다 | 명령·이벤트 variant가 늘어난다(상위 D4) |
| L-D7 사람 정렬 쿼크 | 사람 광채·부상 조건을 원본 그대로 | 오라클 이식 원칙 |
| L-P1 결과 스키마 | `action:'look'` 멤버를 `kind` 중첩 판별 유니온으로, creature에만 `refine` 하나 | 세 kind의 필드 집합이 겹치지 않는다 |
| L-P3 방 빈 값 | 빈 이름 `이름 없는 곳`, 빈 설명·사람·아이템 줄 생략, 출구 없음 `없음  ` | 원본은 이름 줄만 늘 찍고 나머지는 조건부다 |
| L-P4 부상 hpmax | `resolveEffectiveHpMax(character, now)` | 저장 hpmax가 없고, 스탯 통지·재생과 같은 유효 최대치를 써 화면과 어긋나지 않는다 |
| L-observed 대상 가림 | 투명한 대상 사람은 감지 못 하는 수신자에게 `target: null`("누군가"), 몬스터는 가리지 않는다. 거울은 `mirror` 필드로 따로 싣는다 | 원본 `crt_str`(misc.c:138-140)이 수신자마다 투명 플레이어를 "누군가"로 찍는다. null을 "누군가"로 쓰는 `chat:said` 화자 관례와 맞춘다 |
| L-exit 비밀 출구 엿보기 | 출구 엿보기는 XSECRT를 거르지 않는다(`findExit`은 XNOSEE와, 관찰자 PDINVI가 없을 때 XINVIS만 거른다) | 원본 `find_ext`(room.c:736-762)와 같다 |
| L-P6 거부 원문 위치 | 서버 `info/lookMessages.ts`, 클라이언트 `INFO_LOCAL_REJECT.lookNotFound` | `info/messages.ts`는 병렬 토픽이 같이 늘리는 충돌 지점이다 |

봐 비범위: 누구·사용자검색, 게시판 목록, 지도 두루마리 파일, 광원·어둠 방 게이트와 인자 없는 봐의 실명 문구(#129), 방 목록의 몬스터 교전 줄, `(xN)` 묶음과 방 목록 묘사 문장, 이름 서수 정렬(#137), 묘사 설정 명령.

## 관련 문서

- [`transport-protocol.md`](transport-protocol.md) — `info:query`·`info:result`·`info:observed` 계약, `PROTOCOL_VERSION` 38
- [`world-view.md`](world-view.md) — `RoomView`·몬스터 목록 표시 규칙
- [`door-commands.md`](door-commands.md) — 빈 인자·로컬 거부 선례
- [`shop-commands.md`](shop-commands.md) — action 판별 명령·pre-wrap 행 선례
- [`items-equipment.md`](items-equipment.md) — 소지품 해석·`은(는)` 병기 선례
