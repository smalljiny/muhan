# 정보 명령 (비교·상태·시간)

> 원본 정보 명령 가운데 한두 줄 텍스트로 답하는 `비교`(obj_compare)·`상태`(enemy_status)·`시간`(prt_time)을 라이브 세션에 연결한다. 명령 계약, 명령별 판정 순서와 원문 거부 문구, 판정 식, 웹 클라이언트 입력·표시를 다룬다(#202 첫 하위 토픽). 봐(대상)·누구는 이후 하위 토픽이 같은 문서에 명령별 절로 더한다.

## 개요

세 명령 모두 부수효과가 없는 조회다. 성공하면 행위자 본인에게 `info:result` 1건을 보내고, 거부하면 `error{rule_rejected, 원문}`으로 답한다. 관찰 통지는 없다.

- 판정은 서버 순수 함수(`packages/server/src/info/`)가 맡고, 핸들러는 라이브 조회·리졸버 호출·이벤트 조립만 한다.
- 문구는 클라이언트가 만든다. 서버는 판정 결과(최소 레벨·칸 수·색 단계·시각)만 싣는다. 거부 문구만 서버가 원문으로 보낸다.
- 명령은 `info:query` 하나에 `action`으로 가른다. 이후 정보 하위 토픽은 action만 늘린다(스펙 D3).

### 모듈

| 파일 | 패키지 | 역할 |
|---|---|---|
| `protocol/commands.ts` | shared | `info:query` action 판별 유니온(compare·status·time) |
| `protocol/infoEvents.ts` | shared | `info:result` 스키마, `hpBarTierSchema` |
| `info/messages.ts` | server | 거부 원문 `INFO_MESSAGES` 여섯 개 |
| `info/compare.ts` | server | `judgeCompare` — 방어구·무기 판정(obj_compare) |
| `info/enemyStatus.ts` | server | `computeHpBar` — 체력 막대 칸 수·색 단계(display_status) |
| `ws/infoDeps.ts` | server | `InfoHandlerDeps`·`assembleInfoDeps`·`systemWallClockMs` |
| `ws/handlers/infoCommand.ts` | server | `createInfoHandler` — 게이트 순서와 이벤트 조립 |
| `commandLine/interpretInfoCommand.ts` | client | 입력란 문장 → `info:query` 또는 로컬 거부 |
| `components/describeInfoEvent.ts` | client | 결과 이벤트의 로그 문구 |
| `components/EventLog.tsx` | client | pre-wrap 보존, 체력 막대 행의 색 단계 클래스·인라인 색 |

`infoDeps.ts`와 핸들러는 라우터를 import하지 않는다(순환 방지). 조립은 `commandRegistryDeps.ts`의 `buildGameCommandDeps`가 `assembleInfoDeps(wiring.castDeps, wiring.moveDeps.tryMoveDeps.currentHour)` 한 줄로 하고, `liveWorldWiring.ts`는 바꾸지 않는다(스펙 D4).

## 명령

### 와이어 계약 요약

계약 전문은 [`transport-protocol.md`](transport-protocol.md)가 기준이다.

```
info:query { action: 'compare', target: string(max 32), ordinal?: int(1..99), id?: string }
info:query { action: 'status',  target: string(max 32), ordinal?: int(1..99), id?: string }
info:query { action: 'time', id?: string }   // strict

info:result { action: 'compare', item, kind: 'armor',  minLevel: int|null }
info:result { action: 'compare', item, kind: 'weapon', minLevel: int|null, perClass: {fighter, assassinThief, paladinRanger, others}|null }
info:result { action: 'status',  name, cells: int(0..15), tier: 'cyan'|'green'|'yellow'|'magenta'|'red' }
info:result { action: 'time',    gameHour: int(0..23), realTimeMs: int(≥0) }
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

## 표시

### 입력 (`interpretInfoCommand`)

동사 표(`oracleVerbTable.ts`)의 handler `obj_compare`·`enemy_status`·`prt_time`이 `interpretCommandLine`의 HANDLERS로 이어진다.

- `<아이템> [n] 비교`·`<대상> [n] 상태`: 첫 인자만 대상으로 본다(32자로 자름, 서수 1은 생략). 인자가 없으면 `target: ''`을 보내 서버가 원문으로 거부하게 한다.
- 서수가 와이어 범위(1~99) 밖이면 보내지 않고 로컬에서 거부한다(계획 P6) — 비교 "당신은 그런 것을 갖고 있지 않습니다.", 상태 "그런것은 여기에 없습니다.". 상태는 원본이 실명 검사를 먼저 하지만 로컬 거부는 그 단계를 건너뛴다(문 명령 R7과 같은 종류의 차이).
- `시간`: 인자를 모두 버리고 `{type:'info:query', action:'time'}`을 보낸다.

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

## 관련 문서

- [`transport-protocol.md`](transport-protocol.md) — `info:query`·`info:result` 계약, `PROTOCOL_VERSION` 35
- [`door-commands.md`](door-commands.md) — 빈 인자·로컬 거부 선례
- [`shop-commands.md`](shop-commands.md) — action 판별 명령·pre-wrap 행 선례
- [`items-equipment.md`](items-equipment.md) — 소지품 해석·`은(는)` 병기 선례
