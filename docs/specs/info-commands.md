# 정보 명령 (비교·상태·시간·누구·사용자검색)

> 원본 정보 명령 가운데 한두 줄 텍스트로 답하는 `비교`(obj_compare)·`상태`(enemy_status)·`시간`(prt_time)과 접속자 목록 `누구`(who)·접속자 한 명 상세 `사용자검색`(whois)을 라이브 세션에 연결한다. 명령 계약, 명령별 판정 순서와 원문 거부 문구, 판정 식, 웹 클라이언트 입력·표시를 다룬다(#202 하위 토픽). 봐(대상)는 다른 하위 토픽이 같은 문서에 명령별 절로 더한다.

## 개요

다섯 명령 모두 부수효과가 없는 조회다. 성공하면 행위자 본인에게 `info:result` 1건을 보내고, 거부하면 `error{rule_rejected, 원문}`으로 답한다. 관찰 통지는 없다.

- 판정은 서버 순수 함수(`packages/server/src/info/`)가 맡고, 핸들러는 라이브 조회·리졸버 호출·이벤트 조립만 한다.
- 문구는 클라이언트가 만든다. 서버는 판정 결과(최소 레벨·칸 수·색 단계·시각, 누구·사용자검색은 정수 코드)만 싣는다. 거부 문구만 서버가 원문으로 보낸다.
- 명령은 `info:query` 하나에 `action`으로 가른다. 이후 정보 하위 토픽은 action만 늘린다(스펙 D3).

### 모듈

| 파일 | 패키지 | 역할 |
|---|---|---|
| `protocol/commands.ts` | shared | `info:query` action 판별 유니온(compare·status·time·who·whois) |
| `protocol/infoEvents.ts` | shared | `info:result` 스키마, `hpBarTierSchema` |
| `info/messages.ts` | server | 거부 원문 `INFO_MESSAGES` 아홉 개 |
| `naming/characterLabels.ts` | shared | 직업·종족·칭호 표 `CLASS_LABELS`·`RACE_LABELS`·`LEVEL_TITLES`, `classLabel`·`raceLabel`·`levelTitle`. protocol 배럴에서 재노출 |
| `info/whoList.ts` | server | 누구·사용자검색 순수 판정 — `isListedInWho`·`isFoundByWhois`·`isMarkedInWho`·`whoLayout`·`findWhoTarget` |
| `info/compare.ts` | server | `judgeCompare` — 방어구·무기 판정(obj_compare) |
| `info/enemyStatus.ts` | server | `computeHpBar` — 체력 막대 칸 수·색 단계(display_status) |
| `ws/infoDeps.ts` | server | `InfoHandlerDeps`·`assembleInfoDeps`·`systemWallClockMs` |
| `ws/handlers/infoCommand.ts` | server | `createInfoHandler` — 게이트 순서와 이벤트 조립 |
| `ws/handlers/infoWhoCommand.ts` | server | `runWho`·`runWhois` — 누구·사용자검색 응답 조립(`infoCommand.ts`가 위임) |
| `commandLine/interpretInfoCommand.ts` | client | 입력란 문장 → `info:query` 또는 로컬 거부 |
| `commandLine/interpretWhoCommand.ts` | client | 누구·사용자검색 입력 해석, `WHOIS_TARGET_MAX`(40) 로컬 거부 |
| `components/describeInfoEvent.ts` | client | 결과 이벤트의 로그 문구 |
| `components/describeWhoEvent.ts` | client | 누구·사용자검색 결과의 원본 열 배치 문구 |
| `components/legacyPad.ts` | client | EUC-KR 바이트 폭 `legacyWidth`·`padLegacy`, `%-N.Ns` 자르기 `truncLegacy` |
| `components/EventLog.tsx` | client | pre-wrap 보존, 체력 막대 행의 색 단계 클래스·인라인 색 |

`infoDeps.ts`와 핸들러는 라우터를 import하지 않는다(순환 방지). 조립은 `commandRegistryDeps.ts`의 `buildGameCommandDeps`가 `assembleInfoDeps(wiring.castDeps, wiring.moveDeps.tryMoveDeps.currentHour)` 한 줄로 하고, `liveWorldWiring.ts`는 바꾸지 않는다(스펙 D4).

## 명령

### 와이어 계약 요약

계약 전문은 [`transport-protocol.md`](transport-protocol.md)가 기준이다.

```
info:query { action: 'compare', target: string(max 32), ordinal?: int(1..99), id?: string }
info:query { action: 'status',  target: string(max 32), ordinal?: int(1..99), id?: string }
info:query { action: 'time', id?: string }   // strict
info:query { action: 'who',   long: boolean, id?: string }   // strict
info:query { action: 'whois', target: string(max 40), id?: string }   // strict, 빈 값 허용, 서수 없음

info:result { action: 'compare', item, kind: 'armor',  minLevel: int|null }
info:result { action: 'compare', item, kind: 'weapon', minLevel: int|null, perClass: {fighter, assassinThief, paladinRanger, others}|null }
info:result { action: 'status',  name, cells: int(0..15), tier: 'cyan'|'green'|'yellow'|'magenta'|'red' }
info:result { action: 'time',    gameHour: int(0..23), realTimeMs: int(≥0) }
info:result { action: 'who',     layout: 'wide'|'compact', players: [{ name, marked: boolean, level: int≥1, class: int, race: int, familyId: int≥1|null }] }
info:result { action: 'whois',   name, gender: 'male'|'female', level: int≥1, class: int, race: int }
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

### 누구 (who, command5.c:367)

| 순서 | 조건 | 결과 | 원문 위치 |
|---|---|---|---|
| 1 | 라이브·방 해석 실패 | `error{internal}` | — |
| 2 | 관찰자 실명(PBLIND) | "당신은 눈이 멀어 있습니다!" | c5:380 |
| 3 | 라이브 레지스트리 열람 불가(W12) | `error{internal}` | — |
| 4 | 배치 판정: 거르기 **전** 라이브 엔트리 수가 30 초과이고 `long`이 아니면 `compact`, 아니면 `wide` | — | c5:385-390 |
| 5 | 엔트리마다 같은 `now`로 P-flag를 합성해 가시성(아래 표)으로 거른다 | `info:result{action:'who'}` | c5:427-442 |

- 접속자 집합은 라이브 레지스트리 전체(link-dead 포함, W2)이고 순서는 레지스트리 삽입 순(진입 순, W3)이다.
- `marked`(`(*)`)는 대상이 PDMINV 또는 PINVIS면 켠다(c5:441-442). 보이는 행에만 붙는다.
- 각 항목은 `name`·`level`·`class`·`race`와 `familyId`(`character.family?.id ?? null`)를 싣는다.

### 사용자검색 (whois, command5.c:503)

| 순서 | 조건 | 결과 | 원문 위치 |
|---|---|---|---|
| 1 | 라이브·방 해석 실패 | `error{internal}` | — |
| 2 | `target === ''`(관찰자가 실명이어도 이 문구) | "누구를 검색하시려구요?" | c5:512-513 |
| 3 | 라이브 레지스트리 열람 불가(W12) | `error{internal}` | — |
| 4 | 이름으로 찾지 못함 | "현재 이용중이 아닙니다." | c5:517-522 |
| 5 | 대상 PDMINV, 관찰자 PBLIND, 또는 대상 PINVIS이고 관찰자에 PDINVI 없음 | "현재 이용중이 아닙니다." | c5:520-522 |
| 6 | 그 밖 | `info:result{action:'whois'}` | c5:527-536 |

- 4·5단계는 원본이 한 조건식으로 같은 문구를 내므로 순서가 결과에 영향이 없다(W8).
- `gender`는 `character.gender === MALE`(1)이면 `male`, 그 밖(2·없음)은 `female`이다(원본 PMALES가 없으면 여, c5:531).

## 판정

### 비교 판정 (`judgeCompare`)

- **방어구**(type == ARMOR): `check_ac = armor × (wearflag == BODY ? 2 : 5)`. `check_ac > 29`면 `minLevel = check_ac`, 아니면 `null`.
- **무기**(type < ARMOR): `check_dmg = ndice × sdice + pdice`에서 관찰자 직업 보정을 원본 순서대로 뺀다 — FIGHTER −7, ASSASSIN·THIEF −3, PALADIN·RANGER −2(c12:55-59).
  - 관찰자 class < INVINCIBLE: `check_dmg > 15`면 `minLevel = check_dmg × 3`, 아니면 `null`. `perClass`는 `null`.
  - 관찰자 class ≥ INVINCIBLE: `minLevel`은 언제나 `null`. `check_dmg > 15`면 `perClass = { fighter: (d−7)×3, assassinThief: (d−3)×3, paladinRanger: (d−2)×3, others: d×3 }`, 아니면 `null`. INVINCIBLE 이상은 보정 대상 직업이 아니라 `d`는 원값과 같다.
- **그 밖**(type > ARMOR): `unsupported` — 핸들러가 "무기나 방어구만 가능합니다."로 거부한다.

### 가시성 (누구·사용자검색)

관찰자 o, 대상 t. P-flag는 각자 지금 시각으로 합성한다(`composeCharacterFlags`).

| 명령 | 숨김 조건 | 원문 위치 |
|---|---|---|
| 누구 | t가 PDMINV이고 o.class < SUB_DM(11). 본인 예외 없음 | c5:430-434 |
| 누구 | t가 PINVIS, o에 PDINVI 없음, o.class < SUB_DM, t ≠ o | c5:435-437 |
| 사용자검색 | t가 PDMINV(관찰자 class 무관) | c5:520 |
| 사용자검색 | t가 PINVIS이고 o에 PDINVI 없음(본인 예외·class 예외 없음) | c5:521 |

- 은신(PHIDDN)은 두 명령 모두 보지 않는다. 은신한 사람도 목록에 나오고 검색된다.
- 압축 판정의 전체 수가 거르기 전 수라 숨은 사람 수가 배치로 드러나는 것도 원본 그대로다.

### 이름 찾기 (`findWhoTarget`)

ASCII A-Z만 소문자로 접은 뒤 완전 일치하는 첫 엔트리(삽입 순)를 고른다(W9). `String.prototype.toLowerCase`는 ASCII 밖 문자도 바꾸므로 쓰지 않는다. 접두 일치는 찾지 않는다. 원본은 입력 첫 글자를 대문자로 바꿔 저장 이름과 `strcmp`한다(c5:517-518, player.c:1291).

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

동사 표(`oracleVerbTable.ts`)의 handler `obj_compare`·`enemy_status`·`prt_time`·`who`·`whois`가 `interpretCommandLine`의 HANDLERS로 이어진다. `who`·`whois`는 `interpretInfoCommand`가 `interpretWhoCommand`로 넘긴다.

- `<아이템> [n] 비교`·`<대상> [n] 상태`: 첫 인자만 대상으로 본다(32자로 자름, 서수 1은 생략). 인자가 없으면 `target: ''`을 보내 서버가 원문으로 거부하게 한다.
- 서수가 와이어 범위(1~99) 밖이면 보내지 않고 로컬에서 거부한다(계획 P6) — 비교 "당신은 그런 것을 갖고 있지 않습니다.", 상태 "그런것은 여기에 없습니다.". 상태는 원본이 실명 검사를 먼저 하지만 로컬 거부는 그 단계를 건너뛴다(문 명령 R7과 같은 종류의 차이).
- `시간`: 인자를 모두 버리고 `{type:'info:query', action:'time'}`을 보낸다.
- `[l] 누구`(`interpretWhoCommand`): 인자가 정확히 하나이고 그 단어가 `l`일 때만 `long: true`다(토크나이저가 ASCII를 소문자로 바꾸므로 `L 누구`도 같다, command1.c:461). `l 3 누구`처럼 서수가 붙어도 인자가 하나면 `long`이다. 그 밖(`l x 누구`·`ll 누구`·`x 누구`)은 `long: false`다.
- `<이름> 사용자검색`: 첫 인자의 단어를 서수 해석 없이 `target`으로 보낸다(둘째 이후 인자·서수는 버린다). 인자가 없으면 `target: ''`. 40자(`WHOIS_TARGET_MAX`, 와이어 상한 `CHARACTER_NAME_MAX`와 테스트로 교차 단언)를 넘으면 보내지 않고 "현재 이용중이 아닙니다."로 로컬 거부한다. 원본은 이름 없음·실명·숨김을 같은 문구로 거부하므로 서버 판정을 건너뛰어도 보이는 결과는 같다.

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

- 누구·사용자검색은 `describeWhoEvent`가 아래 절의 원본 열 배치로 그린다.
- 시간: `hour > 11`이면 오후, `hour % 12 === 0`이면 12시(원본 식). 실제 시간은 사용자 시간대 24시간제이며 원본의 `ctime`·`(PST)` 표기는 쓰지 않는다(스펙 D1). 두 줄을 한 행에 `\n`으로 잇는다(계획 P4).

### 문구 — 누구·사용자검색 (`describeWhoEvent`)

결과 한 건을 줄 배열을 `\n`으로 이은 한 행으로 그린다(W7). 열 폭은 EUC-KR 바이트(`legacyWidth`, 한글 2바이트)로 세고, 직업 `%-4.4s`는 `truncLegacy`로 4바이트까지 자른 뒤 `padLegacy`로 채운다 — "권법가"→"권법", "운영자"→"운영". 폭을 넘기는 글자는 반쪽으로 자르지 않고 통째로 버린다(W6). 원본 줄 끝 공백(`]  `·`%-32s` 채움)은 지우지 않는다. 직업·종족·칭호는 shared 카탈로그(`classLabel`·`raceLabel`·`levelTitle`)로 고르고, 범위 밖 코드는 직업·종족 `?`, 칭호 빈 문자열이다. 칭호 단계는 `min(7, trunc((trunc((level+3)/4)−1)/3))`(player.c:947)다.

- **상세**(`wide`, c5:422-487): 머리줄 `%-13s     레벨  %-4s %-8s %-6s %-32s`(사용자·직업·종족·패거리·칭호), 구분선 `-`×70, 행 `{이름 %-13s}{(*)|공백3} [{레벨} ] {직업 %-4.4s} {종족 %-8s} {패거리} {칭호}`. 레벨은 100 미만이면 앞에 공백 하나와 `%02d`(`[ 05 ]`), 이상이면 `[100 ]`. 패거리는 `familyId`가 null이면 `[중립]`, 아니면 id 숫자를 `%-4.4s`로 채운 `[3   ]`(W5).
- **압축**(`compact`, c5:390-414): 머리줄 `%-14s    [레벨 직업]  %-14s    [레벨 직업]`(두 자리 모두 `사용자`), 구분선 `-`×60, 칸 `{이름 %-14s}{(*)|공백3} [{레벨}  {직업 %-4.4s}]  `을 두 칸마다 한 줄로 묶는다. 홀수면 마지막 줄에 한 칸만 둔다.
- **꼬리말**(c5:486-487): 행 뒤 빈 줄 하나와, 보이는 수가 1이 아니면 `총 {n}명의 사용자가 무한대전을 이용하고 있습니다.`, 1이면 `당신 혼자서 외로이 무한대전을 이용하고 있습니다.`. 빈 목록은 머리줄·구분선·빈 줄·꼬리말이다.
- **사용자검색**(c5:527-536): 머리줄 `%-18s  %-4s [레벨] %-4s %-20s  %-10s`(사용자·성별·직업·칭호·종족), 구분선 `-`×76, 행 `{이름 %-18s}  {' 남'|' 여' %-4s} [ {레벨 %02d} ] {직업 %-4.4s} {칭호 %-20s}  {종족 %-10s}`. 나이 열은 없다(W4).

원본 ANSI 색, 전쟁 중 패거리 줄(c5:489-491), 사용자 지정 칭호(`ply_titles`), 마지막 명령 열은 재현하지 않는다.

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
| W1 누구·사용자검색 가시성 | 원본 그대로 이식(누구의 SUB_DM 예외·PINVIS 본인 예외, 사용자검색의 예외 없음, 은신 무시) | 누구·사용자검색 스펙 D1. 두 함수의 비대칭이 원본 동작이다. PDMINV를 켜는 명령은 아직 없지만 영속 필드(`dmInvisible`)가 있어 판정은 지금 넣는다 |
| W2 접속자 집합 | 라이브 레지스트리 전체, link-dead 포함 | 스펙 D2. link-dead 캐릭터는 grace 동안 방 점유자로 남아 보이고 지목된다 |
| W3 정렬 | 레지스트리 삽입 순(진입 순) | 스펙 D3. 원본 fd 슬롯 순의 가장 가까운 근사다 |
| W4 나이 열 | 싣지 않고 머리줄·행에서 뺀다 | 스펙 D4. 포트 캐릭터에 누적 접속 시간 필드가 없다 |
| W5 패거리 열 | `familyId` 숫자, 없으면 `[중립]` | 스펙 D5. 원본 패거리 이름 표가 원본 데이터에 없다. 이름 카탈로그는 패거리 토픽(E7 #37)이 채운다 |
| W6 바이트 자르기의 반쪽 글자 | `truncLegacy`는 폭을 넘기는 글자를 통째로 버리고 `padLegacy`가 채운다 | 계획 P6. 원본 `%-4.4s`는 EUC-KR 2바이트 글자 중간을 자를 수 있지만 깨진 바이트는 웹에서 그릴 수 없다 |
| W7 문구 생성 위치·행 조립 | 서버는 정수 코드만, 클라이언트가 shared 카탈로그로 그려 줄 배열을 `\n`으로 이은 한 행으로 만든다 | 스펙 D6, 계획 P7. "문구는 클라이언트" 원칙과 이벤트 한 건 = 로그 한 행(P4) |
| W8 사용자검색 거부 판정 | 빈 target 검사를 먼저 하고, 이름 없음·대상 PDMINV·관찰자 PBLIND·숨김은 같은 문구 하나로 거부 | 계획 P3. 원본 c5:512가 인자 검사를 먼저 하고 c5:520-521의 네 조건은 같은 문구다 |
| W9 이름 비교 | ASCII A-Z만 접은 완전 일치, 첫 일치 | 계획 P4. 토크나이저 `lowercizeAscii`와 같은 범위다 |
| W10 표시 표 노출 경로 | `naming/characterLabels.ts`를 protocol 배럴에서 재노출 | 계획 P1. 브라우저 클라이언트는 `node:fs`를 끌어오지 않는 `shared/protocol`로만 값을 import한다 |
| W11 사용자검색 이름 상한(클라이언트) | `WHOIS_TARGET_MAX = 40`을 따로 두고 `clientCommandSchema`와 교차 단언 | 계획 P5. `CHARACTER_NAME_MAX`는 TS2308 충돌 때문에 protocol 배럴에 없다 |
| W12 라이브 레지스트리 열람 | `infoWhoCommand.ts`의 `listLive`가 `liveRegistry`에 `list`가 있는지 런타임에 확인하고, 없으면 `error{internal}` | `InfoHandlerDeps.liveRegistry`가 시전 묶음의 `Pick<…, 'get' \| 'register'>`라 타입에 `list`가 없다. 병렬 토픽 충돌을 피하려 `infoDeps.ts`·`commandRegistryDeps.ts`를 바꾸지 않았다. 프로덕션은 실제 레지스트리를 넘기고 통합 테스트가 이 경로를 확인한다. 정리 후보: 타입에 `list`를 넣고 가드를 지운다 |

## 관련 문서

- [`transport-protocol.md`](transport-protocol.md) — `info:query`·`info:result` 계약, `PROTOCOL_VERSION` 37
- [`door-commands.md`](door-commands.md) — 빈 인자·로컬 거부 선례
- [`shop-commands.md`](shop-commands.md) — action 판별 명령·pre-wrap 행 선례
- [`items-equipment.md`](items-equipment.md) — 소지품 해석·`은(는)` 병기 선례
