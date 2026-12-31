# 정보 명령 (비교·상태·시간·봐·누구·사용자검색·건강·정보)

> 원본 정보 명령 가운데 한두 줄 텍스트로 답하는 `비교`(obj_compare)·`상태`(enemy_status)·`시간`(prt_time)을 라이브 세션에 연결한다. 명령 계약, 명령별 판정 순서와 원문 거부 문구, 판정 식, 웹 클라이언트 입력·표시를 다룬다(#202 첫 하위 토픽). 둘째 하위 토픽이 `봐`(look)를 §봐로, 셋째 하위 토픽이 접속자 목록 `누구`(who)와 접속자 한 명 상세 `사용자검색`(whois)을 명령별 절로 더했다. #349가 자기 상태 화면 `건강`·`점수`(health)와 `정보`(info)를 더했다.

## 개요

여덟 명령 모두 부수효과가 없는 조회다. 성공하면 행위자 본인에게 `info:result` 1건을 보내고, 거부하면 `error{rule_rejected, 원문}`으로 답한다. 관찰 통지는 봐가 생물을 볼 때만 있다(`info:observed`, §봐).

- 판정은 서버 순수 함수(`packages/server/src/info/`)가 맡고, 핸들러는 라이브 조회·리졸버 호출·이벤트 조립만 한다.
- 문구는 클라이언트가 만든다. 서버는 판정 결과(최소 레벨·칸 수·색 단계·시각, 누구·사용자검색은 정수 코드)만 싣는다. 거부 문구만 서버가 원문으로 보낸다.
- 명령은 `info:query` 하나에 `action`으로 가른다. 이후 정보 하위 토픽은 action만 늘린다(스펙 D3).
- 감정(`info_obj`, #343)도 `info:query` action `appraise`로 실린다. 판정 순서·문구·와이어 상세는 [`item-burn-appraise.md`](item-burn-appraise.md)가 담당한다.
- 도움말·환영(`help`·`welcome`, #347)도 `info:query` action `help`·`welcome`으로 실린다. 판정 순서·자원·와이어 상세는 [`help-welcome.md`](help-welcome.md)가 담당한다.

### 모듈

| 파일 | 패키지 | 역할 |
|---|---|---|
| `protocol/commands.ts` | shared | `info:query` action 판별 유니온(compare·status·time·look·who·whois·health·info) |
| `protocol/infoEvents.ts` | shared | `info:result` 스키마(look은 kind 중첩 유니온), `info:observed`, `hpBarTierSchema` |
| `protocol/roomView.ts` | shared | 공용 `roomViewShape`·`roomViewSchema` — `world:room`과 봐 방 결과가 같이 쓴다 |
| `info/messages.ts` | server | 거부 원문 `INFO_MESSAGES` 아홉 개 |
| `naming/characterLabels.ts` | shared | 직업·종족·칭호 표 `CLASS_LABELS`·`RACE_LABELS`·`LEVEL_TITLES`, `classLabel`·`raceLabel`·`levelTitle`. protocol 배럴에서 재노출 |
| `info/whoList.ts` | server | 누구·사용자검색 순수 판정 — `isListedInWho`·`isFoundByWhois`·`isMarkedInWho`·`whoLayout`·`findWhoTarget` |
| `info/compare.ts` | server | `judgeCompare` — 방어구·무기 판정(obj_compare) |
| `info/appraise.ts`·`ws/handlers/infoAppraise.ts` | server | 감정(info_obj) 판정 `judgeAppraise`와 `runAppraise` 위임 — 상세는 [`item-burn-appraise.md`](item-burn-appraise.md) |
| `info/enemyStatus.ts` | server | `computeHpBar` — 체력 막대 칸 수·색 단계(display_status). 공격이 맞은 결과도 쓴다 |
| `info/lookMessages.ts` | server | 봐 거부 원문 `LOOK_MESSAGES` 다섯 개(계획 P6) |
| `info/lookItem.ts` | server | `judgeLookItem` — 묘사·광채·내용물·무기 종류·내구도 |
| `info/lookCreature.ts` | server | 부상·`consider`·거울·광채 판정 순수 함수 |
| `ws/infoDeps.ts` | server | `InfoHandlerDeps`·`assembleInfoDeps`·`systemWallClockMs` |
| `ws/handlers/infoCommand.ts` | server | `createInfoHandler` — 게이트 순서와 이벤트 조립, look은 `runLook`, who·whois는 `runWho`·`runWhois`, health·info는 `runHealth`·`runInfoSheet`에 위임 |
| `ws/handlers/infoLook.ts` | server | `runLook` — 봐 판정 순서·결과 조립·관찰 통지 |
| `ws/handlers/infoWhoCommand.ts` | server | `runWho`·`runWhois` — 누구·사용자검색 응답 조립 |
| `protocol/infoSheetEvents.ts` | shared | 건강·정보 결과 `healthResultSchema`·`infoSheetResultSchema`, 현재 주문 효과 열거 `activeEffectSchema`. 유니온 등록은 `infoEvents.ts` |
| `info/statusSheet.ts` | server | 건강·정보 판정 — `HEALTH_MESSAGES`·`healthExpGauge`·`alignmentBand`·`activeEffectsFromFlags`·`knownSpellNames`·`statusMarkers`. 경험치 목표는 shared `neededExpForDisplay` |
| `ws/handlers/infoSheetCommand.ts` | server | `runHealth`·`runInfoSheet`(값 수집)과 순수 조립 `buildHealthResult`·`buildInfoSheetResult` |
| `components/describeStatusSheet.ts` | client | 건강·정보 결과의 원본 printf 형식 문구, 효과 라벨 `ACTIVE_EFFECT_LABELS` |
| `commandLine/interpretInfoCommand.ts` | client | 입력란 문장 → `info:query` 또는 로컬 거부 |
| `commandLine/interpretWhoCommand.ts` | client | 누구·사용자검색 입력 해석, `CHARACTER_NAME_MAX`(40) 초과 로컬 거부 |
| `components/describeInfoEvent.ts` | client | 결과 이벤트의 로그 문구, look·`info:observed`·who·whois·health·info는 위임 |
| `components/describeLookEvent.ts` | client | 봐 결과와 관찰 통지의 원문 문구 |
| `components/describeWhoEvent.ts` | client | 누구·사용자검색 결과의 원본 열 배치 문구 |
| `components/legacyPad.ts` | client | EUC-KR 바이트 폭으로 칸을 채우는 `padLegacy`·`padLegacyStart`. 폭 `legacyByteWidth`와 `%-N.Ns` 자르기 `truncateLegacyBytes`는 shared `naming/legacyByteWidth.ts`에 있다 |
| `components/GameLogRow.tsx` | client | pre-wrap 보존, 체력 막대 줄의 색 단계 클래스·인라인 색 |

`infoDeps.ts`와 핸들러는 라우터를 import하지 않는다(순환 방지). 조립은 `commandRegistryDeps.ts`의 `buildGameCommandDeps`가 `assembleInfoDeps(wiring.castDeps, wiring.moveDeps.tryMoveDeps.currentHour, wiring.resolveRoomById)` 한 줄로 하고, `liveWorldWiring.ts`는 바꾸지 않는다(스펙 D4).

## 명령

### 와이어 계약 요약

계약 전문은 [`protocol-commands.md`](protocol-commands.md)·[`protocol-events.md`](protocol-events.md)가 기준이다.

```
info:query { action: 'compare', target: string(max 32), ordinal?: int(1..99), id?: string }
info:query { action: 'appraise', target: string(max 32), ordinal?: int(1..99), id?: string }   // 빈 target 허용
info:query { action: 'status',  target: string(max 32), ordinal?: int(1..99), id?: string }
info:query { action: 'time', id?: string }   // strict
info:query { action: 'look',    target: string(max 32), ordinal?: int(1..99), id?: string }   // 빈 target = 인자 없는 봐
info:query { action: 'who',   long: boolean, id?: string }   // strict
info:query { action: 'whois', target: string(max 40), id?: string }   // strict, 빈 값 허용, 서수 없음
info:query { action: 'health', id?: string }   // strict, 인자 없음
info:query { action: 'info', id?: string }     // strict, 인자 없음
info:query { action: 'help', topic: string(max 32), handler: string(1..32)|null, id?: string }   // strict, 상세는 help-welcome.md
info:query { action: 'welcome', id?: string }  // strict, 인자 없음

info:result { action: 'compare', item, kind: 'armor',  minLevel: int|null }
info:result { action: 'compare', item, kind: 'weapon', minLevel: int|null, perClass: {fighter, assassinThief, paladinRanger, others}|null }
info:result { action: 'appraise', item, shotscur, category, weaponClass|null, dice|null, armor|null, traits[≤6] }   // 상세는 item-burn-appraise.md
info:result { action: 'status',  name, cells: int(0..15), tier: 'cyan'|'green'|'yellow'|'magenta'|'red' }
info:result { action: 'time',    gameHour: int(0..23), realTimeMs: int(≥0) }
info:result { action: 'look', kind: 'room',     view: RoomView }
info:result { action: 'look', kind: 'item',     name, description, goodGlow, evilGlow, contents|null, weaponClass|null, condition|null }
info:result { action: 'look', kind: 'creature', subject, name, mirror, male, description, glow|null, wound|null, angry, fighting|null, consider|null, equipment[], spouse? }
info:observed { actor: string, mirror: bool, target: string|null }   // mirror면 target null, 아니면 null = 투명 대상(누군가)
info:result { action: 'who',     layout: 'wide'|'compact', players: [{ name, marked: boolean, level: int≥1, class: int, race: int, familyId: int≥1|null, familyName: string|null }], war?: { first: string, second: string } }   // 전쟁이 없으면 war 키가 없다
info:result { action: 'whois',   name, gender: 'male'|'female', level: int≥1, class: int, race: int, age: int≥18 }
info:result { action: 'health', name, level, class, markers{hidden,poisoned,charmed,silenced,diseased}, hpCurrent, hpMax, mpCurrent, mpMax, defense, expLabel: 'goal'|'advance', expValue, gold, description }
info:result { action: 'info', name, level, class, race, chaos, alignmentBand, stats[5], hp·mp, experience, expRemaining, gold, defense, weight, itemCount, weaponProficiency[5], realmProficiency[4], spells: string[≤56], effects[≤14], questProgress: int(0..128), playedSeconds: int(0..2147483647) }
info:result { action: 'help'|'welcome', lines: string[≤200] }   // 상세는 help-welcome.md
```

- compare·status의 빈 `target`은 스키마가 받는다. 인자 생략은 서버가 원문으로 거부한다.
- time에 `target`·`ordinal`이 오면 라우터가 스키마 위반으로 `error{bad_payload}`를 돌려준다(`id`가 64자 이하 문자열이면 `correlationId`로 반향).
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
| 1 | `target === ''` | 현재 방을 가 본 방으로 기록한 뒤(보일 때만, [`region-map.md`](region-map.md) §기록) 현재 방 `kind:'room'`(`projectRoomView`, 관찰자 기준). 실명이거나 빛 없는 어두운 방이면 방 뷰 변환기의 시야 게이트가 가린 뷰(`obscured`)다 — 거부가 아니라 성공 결과다 | room.c:503, 520-547 |
| 2 | 관찰자 합성 P-flag(`composeCharacterFlags` 1회)에 PBLIND | "당신은 눈이 멀어 있습니다!" | c2:57 |
| 3 | 출구(`findExit`, 접두·서수, XNOSEE 제외, PDINVI 없으면 XINVIS 제외) | XCLOSD → "그 출구는 닫혀 있습니다." / `deps.resolveRoomById(targetRoomId)`가 없거나 현재 방 → "지도가 없습니다." / 대상 방 RONMAR·RONFML → "그 방은 볼 수가 없습니다." / 그 밖 → 대상 방 `kind:'room'`(엿본 방은 기록하지 않는다). 시야는 대상 방 기준으로 판정한다(대상 방의 어둠·그 방 점유자의 빛, 관찰자 본인의 빛·종족·직업). 실명이면 2번에서 이미 거부된다 | c2:61-86 |
| 4 | 소지품(`resolveCarriedObject`, 미착용 → 착용, OINVIS는 PDINVI 필요) → 방 바닥(`resolveRoomItem`) | `kind:'item'`(`judgeLookItem`) | c2:88-158 |
| 5 | 인자가 정확히 `나`면 자신, 아니면 방 몬스터(`resolveRoomCreature`) | `kind:'creature'`, subject `self`·`monster` + 관찰 통지 | c2:162-226 |
| 6 | 방 사람(`resolveRoomPlayer` → 라이브 조회) | `kind:'creature'`, subject `player` + 관찰 통지 | c2:228-266 |
| 7 | 그 밖 | "그런 건 보이지 않습니다." | c2:270 |

- 우선순위 결과: 출구 이름과 아이템 이름이 겹치면 출구, 소지품이 바닥보다, 미착용이 착용보다, `나`가 같은 이름 몬스터보다, 몬스터가 사람보다 먼저다.
- 거부는 `error{rule_rejected, LOOK_MESSAGES 원문}`이고 `id`를 `correlationId`로 반향한다.
- 관찰 통지 `info:observed{actor, mirror, target}`는 생물 결과(5·6) 뒤에만 같은 방 본인 제외 점유자에게 보낸다. 거울이면 `mirror: true`·`target: null`. 행위자가 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 점유자에게 보내지 않는다(`actorObservedFor`, #259). 대상이 사람이고 수신자에게 투명(`isInvisibleTo`)하면 그 수신자 몫은 `target: null`로 이름을 가린다 — 원본 `%M`(crt_str, misc.c:138-140)의 "누군가"다. 몬스터 대상은 가리지 않는다(원본 crt_str 몬스터 갈래). 행위자 이름이 해석되지 않으면 생략하고, 전송은 `isolateCall`로 격리해 실패해도 본인 결과를 막지 않는다.
- deps: `InfoHandlerDeps`는 시전 deps의 `resolveRoomPlayer`·`resolveCharacterName`·`resolveActorFlags`·`sendToRoom` 인스턴스와 `resolveRoomById`(`wiring.resolveRoomById`, `assembleShopDeps` 선례)를 더 싣는다. 시전 deps의 `resolveRoom`은 characterId로 현재 방을 찾는 함수라 출구 대상 방 해석에 쓰지 않는다. 시그니처는 `assembleInfoDeps(castDeps, currentHour, resolveRoomById, wallClockMs = systemWallClockMs)`다.
### 누구 (who, command5.c:367)

| 순서 | 조건 | 결과 | 원문 위치 |
|---|---|---|---|
| 1 | 라이브·방 해석 실패 | `error{internal}` | — |
| 2 | 관찰자 실명(PBLIND) | "당신은 눈이 멀어 있습니다!" | c5:380 |
| 3 | 배치 판정: 거르기 **전** 라이브 엔트리 수가 30 초과이고 `long`이 아니면 `compact`, 아니면 `wide` | — | c5:385-390 |
| 4 | 엔트리마다 같은 `now`로 P-flag를 합성해 가시성(아래 표)으로 거른다 | `info:result{action:'who'}` | c5:427-442 |

- 접속자 집합은 라이브 레지스트리 전체(link-dead 포함, W2)이고 순서는 레지스트리 삽입 순(진입 순, W3)이다.
- `marked`(`(*)`)는 대상이 PDMINV 또는 PINVIS면 켠다(c5:441-442). 보이는 행에만 붙는다.
- 각 항목은 `name`·`level`·`class`·`race`와 `familyId`(`character.family?.id ?? null`)를 싣는다.
- `familyName`은 패거리 표 캐시(`family/familyDirectory.ts`)에서 찾은 이름을 보내는 이름으로 바꾼 값이다. 해체한 패거리도 이름을 싣고, 소속이 없거나 표에 없는 번호면 null이다([`family-guild.md`](family-guild.md)).

### 사용자검색 (whois, command5.c:503)

| 순서 | 조건 | 결과 | 원문 위치 |
|---|---|---|---|
| 1 | 라이브·방 해석 실패 | `error{internal}` | — |
| 2 | `target === ''`(관찰자가 실명이어도 이 문구) | "누구를 검색하시려구요?" | c5:512-513 |
| 3 | 이름으로 찾지 못함 | "현재 이용중이 아닙니다." | c5:517-522 |
| 4 | 대상 PDMINV, 관찰자 PBLIND, 또는 대상 PINVIS이고 관찰자에 PDINVI 없음 | "현재 이용중이 아닙니다." | c5:520-522 |
| 5 | 그 밖 | `info:result{action:'whois'}` | c5:527-536 |

- 3·4단계는 원본이 한 조건식으로 같은 문구를 내므로 순서가 결과에 영향이 없다(W8).
- `gender`는 `character.gender === MALE`(1)이면 `male`, 그 밖(2·없음)은 `female`이다(원본 PMALES가 없으면 여, c5:531).

### 건강·점수 (`health`, command4.c:30)

| 순서 | 조건 | 결과 | 원문 위치 |
|---|---|---|---|
| 1 | 라이브·방 해석 실패 | `error{internal}` | — |
| 2 | 행위자 실명(PBLIND, 합성 flags) | "당신은 눈이 멀어 있습니다!"(`HEALTH_MESSAGES.blind`) | c4:44 |
| 3 | 그 밖 | `info:result{action:'health'}` — 아래 §건강·정보 값 표 | c4:50-106 |

### 정보 (`info`, command4.c:234)

실명 검사 없이 늘 `info:result{action:'info'}` 1건이다. 원본 `info`·`info_2` 두 화면을 결과 하나에 싣는다(H-D4). 두 명령 모두 상태를 바꾸지 않는다(마킹·rng·송신 없음).

### 건강·정보 값 표

`(건강)`·`(정보)` 표시가 없는 행은 두 결과에 같이 쓴다.

| 필드 | 값 | 원본 |
|---|---|---|
| `name`·`level`·`class`·`race`·`gold` | `Character` 그대로 | c4:50·262-266 |
| `markers` (건강) | 은신·중독·벙어리·질병은 합성 flags `PHIDDN`·`PPOISN`·`PSILNC`·`PDISEA`. 최면은 `combatRegistry`의 `charmedUntil`이 0이 아니고 `now` 이상(전투상태 없으면 false, H-D7) | c4:52-79 |
| `hpMax`·`mpMax` | `resolveEffectiveHpMax/MpMax(character, now)`(잠력격발 +100) | c4:86·282 |
| `defense` | `100 - computeAc(buildStatContext(live, flags))` | c4:92·288 |
| `expLabel`·`expValue` (건강) | `healthExpGauge`: 초인(class 10) → `advance`, `max(0, experience − 100000000)` / 그 밖 → `goal`, `max(0, neededExpForDisplay(level) − experience)` | c4:80-102 |
| `expRemaining` (정보) | `max(0, neededExpForDisplay(level) − experience)` — 초인도 같은 식 | c4:246-249·282-285 |
| `description` (건강) | 캐릭터 묘사 저장값(송출 정규화, 없으면 `''`, H-D6) — [`growth-personal-commands.md`](growth-personal-commands.md) §칭호·묘사 | c4:106 |
| `title` (건강·정보) | 고른 칭호 원문(없으면 키 없음) — 그리기는 `displayTitle` | c4:51·262 |
| `chaos`·`alignmentBand` | `PCHAOS`, `alignmentBand(alignment)`: `< −100` evil, `< 101` neutral, 그 밖 good | c4:251-256·266 |
| `stats` | 다섯 칸 `effectiveStatFromFlags`(자기 강화 기술 가산 포함) | c4:278-281 |
| `weight`·`itemCount` | `carryState(live, flags).weightCarried`, 착용 수 + `purchaseInvCount(inventory)`(200 상한) | c4:258-260·288 |
| `weaponProficiency` | 도·검·봉·창·궁 다섯 칸의 환산값 `profic(class, weaponProficiency[i])`(%) — 전투와 같은 값이다([`combat.md`](combat.md) §무기 숙련) | c4:291-296 |
| `realmProficiency` | `mprofic(class, realm, 1..4)`(땅·바람·불·물) | c4:298-302 |
| `spells` | `knownSpellNames`: 주문번호 0-55 중 아는 `koreanName`을 EUC-KR 바이트 순으로 정렬(카탈로그 이름이 모두 완성형 음절이라 기본 정렬과 같다) | c4:336-352 |
| `effects` | `activeEffectsFromFlags`: 14비트(`PBLESS`…`PSSHLD`)를 원본 순서로 거른 키 | c4:354-375 |
| `questProgress` | `questProgress(character)`: 1번부터 끊기지 않고 완료한 임무 개수([`quests.md`](quests.md)) | c4:377-380 |
| `playedSeconds` (정보) | `character.playedSeconds ?? 0`(초). 읽기 전에 정산하지 않아 최대 20초 늦다([`play-time-age.md`](play-time-age.md)) | c4:270-276 |

`neededExpForDisplay(level)`(`shared/progression/expCurve.ts`)는 원본 `level < 128` 비교라 수련의 `neededExp`(`<=`, c7:590)와 레벨 128에서만 다르다(105,000,000 대 190,000,000).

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

`상태` 명령과 공격이 맞은 결과의 `targetHealth`([`combat.md`](combat.md) §대상의 체력 막대)가 함께 쓴다. 칸 수의 상한 `HP_BAR_CELLS_MAX`(15)와 색 단계 `hpBarTierSchema`는 `shared/protocol/healthBar.ts`에 있다.

- `st = hpcur > 0 && hpmax > 0 ? hpcur / hpmax × 15 : 0`. JS 배정밀도로 계산하고 원본 `(float)` 캐스트를 흉내 내지 않는다(계획 P3 — 원본 빌드의 FPU 평가 방식을 정할 수 없다).
- `cells = clamp(ceil(st), 0, 15)`. 원본 `for(tes=0; tes<st; tes++)`가 실수 `st`를 넘을 때까지 돌므로 올림과 같다.
- `tier`는 자르기 **전** `st`로 고른다: `> 12` cyan, `> 10` green, `> 7` yellow, `> 4` magenta, 그 밖 red(creature.c:912-922). `st > 15`도 cyan이다.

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
- 몬스터 `description`은 인스턴스 값(`CreatureInstance.description`), 사람·자신은 캐릭터 묘사 저장값(L-D4). `male`은 몬스터 MMALES, 사람·자신은 `gender === 1`.
- 몬스터 `angry`는 `enemies`에 관찰자가 있음, `fighting`은 `enemies[0]`이 관찰자면 `{you}`, 이름이 해석되면 `{name}`, 아니면 null. 장비는 사람·자신만 `wornInSlotOrder`(몬스터는 포트에 착용 슬롯이 없어 빈 배열).
- 자신·사람이 기혼이면 creature 결과에 선택 키 `spouse`(배우자 이름)를 싣고, 클라이언트가 첫 줄 바로 뒤에 `{그|그녀}는 {spouse}님과 결혼한 기혼자입니다.`를 그린다(c2:178·240). 미혼과 몬스터는 키가 없다([`marriage.md`](marriage.md)).

## 표시

### 입력 (`interpretInfoCommand`)

동사 표(`oracleVerbTable.ts`)의 handler `obj_compare`·`enemy_status`·`prt_time`·`look`·`who`·`whois`·`health`·`info`가 `interpretCommandLine`의 HANDLERS로 이어진다. `who`·`whois`는 `interpretInfoCommand`가 `interpretWhoCommand`로 넘긴다.

- `<아이템> [n] 비교`·`<대상> [n] 상태`: 첫 인자만 대상으로 본다(32자로 자름, 서수 1은 생략). 인자가 없으면 `target: ''`을 보내 서버가 원문으로 거부하게 한다.
- 서수가 와이어 범위(1~99) 밖이면 보내지 않고 로컬에서 거부한다(계획 P6) — 비교 "당신은 그런 것을 갖고 있지 않습니다.", 상태 "그런것은 여기에 없습니다.". 상태는 원본이 실명 검사를 먼저 하지만 로컬 거부는 그 단계를 건너뛴다(문 명령 R7과 같은 종류의 차이).
- `시간`: 인자를 모두 버리고 `{type:'info:query', action:'time'}`을 보낸다.
- `봐`·`보다`·`조사`(handler `look`): 인자가 없으면 `target: ''`(현재 방), 첫 인자만 대상이다(`나 봐`는 자신). 서수 범위 밖은 "그런 건 보이지 않습니다."로 로컬 거부한다(`INFO_LOCAL_REJECT.lookNotFound`).
- `[l] 누구`(`interpretWhoCommand`): 인자가 정확히 하나이고 그 단어가 `l`일 때만 `long: true`다(토크나이저가 ASCII를 소문자로 바꾸므로 `L 누구`도 같다, command1.c:461). `l 3 누구`처럼 서수가 붙어도 인자가 하나면 `long`이다. 그 밖(`l x 누구`·`ll 누구`·`x 누구`)은 `long: false`다.
- `<이름> 사용자검색`: 첫 인자의 단어를 서수 해석 없이 `target`으로 보낸다(둘째 이후 인자·서수는 버린다). 인자가 없으면 `target: ''`. 40자(와이어 상한과 같은 `CHARACTER_NAME_MAX`)를 넘으면 보내지 않고 "현재 이용중이 아닙니다."로 로컬 거부한다. 원본은 이름 없음·실명·숨김을 같은 문구로 거부하므로 서버 판정을 건너뛰어도 보이는 결과는 같다.

### 로그 문구 (`describeInfoEvent`)

`describeEvent`는 위임만 한다. 이름 뒤 조사 `%I%j "0"`은 [이름의 받침으로 고른다](transport-shell.md#이름-뒤-조사).

| 결과 | 문구 |
|---|---|
| armor, minLevel n | `{I}은/는 {n} 레벨부터 입을 수 있습니다.` |
| armor, null | `{I}은/는 누구나 입을 수 있습니다.` |
| weapon, minLevel n | `{I}은/는 {n} 레벨부터 무장할 수 있습니다.` |
| weapon, null·perClass null | `{I}은/는 누구나 무장할 수 있습니다.` |
| weapon, perClass | `{I}은/는 검사는 {f}레벨, 자객 도둑은 {a}레벨, 무사 포졸은 {p}레벨,` + 줄바꿈 + `권법가 불제자 도술사는 {o}레벨부터 사용할 수 있습니다.` |
| status | `{이름} : [` + `=`×cells + 공백×(15−cells) + `]` |
| time | `현재 시간: {오전\|오후} {h}시.` + 줄바꿈 + `실제 시간: {YYYY-MM-DD HH:mm:ss}.` |

- 누구·사용자검색은 `describeWhoEvent`가 아래 절의 원본 열 배치로 그린다.
- 시간: `hour > 11`이면 오후, `hour % 12 === 0`이면 12시(원본 식). 실제 시간은 사용자 시간대 24시간제이며 원본의 `ctime`·`(PST)` 표기는 쓰지 않는다(스펙 D1). 두 줄을 한 행에 `\n`으로 잇는다(계획 P4).

### 봐 문구 (`describeLookEvent`)

`describeInfoEvent(event, selfCharacterId)`는 look 결과와 `info:observed`를 `describeLookEvent`에 위임한다. 원문은 EUC-KR 원본에서 옮기고 상수마다 원문 줄 번호를 단다. 여러 줄은 한 행에 `\n`으로 잇는다.

- **room**(계획 P3, `display_rom` room.c:551-710 순서): ① `== {name} ==`(빈 이름은 `== 이름 없는 곳 ==`, 머리글, 로그의 방 띠와 같은 문구) ② 빈 줄 ③ `longDesc`(빈 문자열이면 생략) ④ `[ 출구 : a, b ]`(없으면 `[ 출구 : 없음  ]`, `없음` 뒤 공백 둘) ⑤ 관찰자 본인을 뺀 점유자 `{a, b}님이 서 있습니다.`(0명이면 생략) ⑥ 몬스터 이름 한 줄씩(묶음 없음) ⑦ `{a, b}이/가 놓여져 있습니다.`(0개면 생략).
- **item**: 묘사(빈 문자열 → "특별한 점이 없습니다.") → 광채 줄 → `내용물: a, b.`(빈 배열이면 생략) → `{name}은/는 {무기 문구}` → 내구도 줄.
- **creature**: 거울 "당신은 거울을 들고 자신을 봅니다." 또는 `당신은 {name}을/를 봅니다.` → 묘사(몬스터 빈 문자열 → "특별한 것은 보이지 않습니다.", 자신·사람 → `{그|그녀}는 {description}서 있습니다.`) → 광채 → 부상 → 적의 → 교전(`{name}과/와`) → `consider` 문구(null이면 생략) → 장비 `[{label}] {name}`(`WEAR_SLOT_ORDER` 순서).
- **info:observed**: `mirror` → `{actor}이/가 거울을 들고 자신을 바라 봅니다.`, 아니면 `{actor}이/가 {target}을/를 봅니다.`(`target`이 null이면 `누군가`).
- `info:observed`는 transient 오류를 해제하지 않고(`errorLifetime.ts` `false`) 전투 탭 대상이 아니다(`combatLogFilter.ts` `false`).
### 문구 — 누구·사용자검색 (`describeWhoEvent`)

결과 한 건을 줄 배열을 `\n`으로 이은 한 행으로 그린다(W7). 열 폭은 EUC-KR 바이트(`legacyByteWidth`, 한글 2바이트)로 세고, 직업 `%-4.4s`는 `truncateLegacyBytes`로 4바이트까지 자른 뒤 `padLegacy`로 채운다 — "권법가"→"권법", "운영자"→"운영". 폭을 넘기는 글자는 반쪽으로 자르지 않고 통째로 버린다(W6). 원본 줄 끝 공백(`]  `·`%-32s` 채움)은 지우지 않는다. 직업·종족은 shared 카탈로그(`classLabel`·`raceLabel`)로 고르고 범위 밖 코드는 `?`다. 칭호는 `displayTitle`이 그린다. 고른 칭호가 있으면 그것을, 없으면 직업·레벨 칭호(`levelTitle`, 범위 밖 직업은 빈 문자열)를 쓴다. 직업·레벨 칭호의 단계는 `min(7, trunc((trunc((level+3)/4)−1)/3))`(player.c:958-960)다.

- **상세**(`wide`, c5:422-487): 머리줄 `%-13s     레벨  %-4s %-8s %-6s %-32s`(사용자·직업·종족·패거리·칭호), 구분선 `-`×70, 행 `{이름 %-13s}{(*)|공백3} [{레벨} ] {직업 %-4.4s} {종족 %-8s} {패거리} {칭호}`. 레벨은 100 미만이면 앞에 공백 하나와 `%02d`(`[ 05 ]`), 이상이면 `[100 ]`. 패거리는 `familyName` 앞 4바이트를 `[%-4.4s]`로 그리고, null이면 `[중립]`이다(W5).
- **압축**(`compact`, c5:390-414): 머리줄 `%-14s    [레벨 직업]  %-14s    [레벨 직업]`(두 자리 모두 `사용자`), 구분선 `-`×60, 칸 `{이름 %-14s}{(*)|공백3} [{레벨}  {직업 %-4.4s}]  `을 두 칸마다 한 줄로 묶는다. 홀수면 마지막 줄에 한 칸만 둔다.
- **꼬리말**(c5:486-487): 행 뒤 빈 줄 하나와, 보이는 수가 1이 아니면 `총 {n}명의 사용자가 무한대전을 이용하고 있습니다.`, 1이면 `당신 혼자서 외로이 무한대전을 이용하고 있습니다.`. 빈 목록은 머리줄·구분선·빈 줄·꼬리말이다.
- **전쟁 줄**(c5:489-491): 패거리 전쟁 중이면 꼬리말 다음 줄에 `<first> 패거리와 <second> 패거리가 전쟁중입니다.`를 그린다. `first`가 선전포고를 받아들인 패거리다. 압축과 상세가 같다([`family-guild.md`](family-guild.md) §전쟁).
- **사용자검색**(c5:527-536): 머리줄 `%-18s  %-4s [레벨] %-4s %-20s  %-4s  %-10s`(사용자·성별·직업·칭호·나이·종족), 구분선 `-`×76, 행 `{이름 %-18s}  {' 남'|' 여' %-4s} [ {레벨 %02d} ] {직업 %-4.4s} {칭호 %-20s}  {나이 %-4d}  {종족 %-10s}`. 네 자리를 넘는 나이는 원본처럼 자르지 않는다(W4).

원본 ANSI 색, 마지막 명령 열은 재현하지 않는다. 사용자 지정 칭호(`ply_titles`)는 선택 키 `title`로 싣고 상세 목록만 35바이트에서 자른다([`growth-personal-commands.md`](growth-personal-commands.md) §칭호·묘사).

### 문구 — 건강·정보 (`describeStatusSheet`)

입력은 `건강`·`점수`→`{action:'health'}`, `정보`→`{action:'info'}`이고 인자·서수를 모두 버린다(원본 두 함수가 인자를 읽지 않는다, 로컬 거부 없음). 결과는 줄 배열을 `\n`으로 이은 한 행이다. 원문 printf의 공백·괄호를 그대로 두고 줄 끝 채움 공백을 지우지 않는다. 숫자·ASCII `%-Nd`·`%-Ns`는 `padEnd`, `%2d`는 `padStart`이고 한글 폭 지정은 정보의 직업 `%-20s` 하나라 그것만 `padLegacy`로 채운다. 직업·종족은 shared 카탈로그를 쓰고, 칭호는 `displayTitle`이 고른 칭호를 먼저, 없으면 직업·레벨 칭호를 그린다. ANSI 색은 없다.

| 화면 | 줄 형식(원본 위치) |
|---|---|
| 건강 1 | `{name} : {칭호} (레벨 {level})` + 켜진 표지마다 ` *은신* `·` *중독* `·` *최면* `·` *벙어리* `·` *질병* `(c4:50-79) |
| 건강 2-4 | ` [체  력] {hp/hpMax %-16s} [도  력] {mp/mpMax %-16s}[방어력]: {defense}`, ` [목표치\|향상치] {expValue %-16} [  돈  ] {gold}냥`, ` 당신은 {description}서 있습니다.`(c4:86-106) |
| 정보 1-4 | `[이  름]`·`[칭  호]`, 빈 줄, `[레  벨] %-20d`·`[종  족]`, `[직  업] %-20s`·`[성  향] {악\|선} {alstr}`(`alstr`는 앞 공백, good은 끝 공백까지 원문, c4:262-268) |
| 정보 5 | `접속시간 : [{일}일 ][{시간}시간 ]{분}분`. 일은 누적 초가 86400보다 클 때만, 시간은 3600보다 클 때만 붙는다(c4:270-276) |
| 정보 6-13 | 빈 줄, 능력치 두 줄(`%-2d`), 빈 줄, 체력·경험치/도력·돈/방어력·소지품 무게 세 줄(`%-5d`·`%-7lu`), 빈 줄(c4:276-289) |
| 정보 14-20 | `## 무기사용능력 ##`, 빈 줄, 숙련 두 줄(`%2d%%`), 빈 줄, `## 주 술  계 열 ##:`, 주술 한 줄(c4:291-302) |
| 정보 21-24 | 빈 줄(프롬프트 대신), `주문: a, b.`, `당신의 현주문: a, b.`(빈 목록은 `없음.`), `당신은 현재 달성한 임무가 없습니다.` 또는 `당신은 현재 임무 N까지 달성하였습니다.`(c4:336-380, N은 `questProgress`) |

효과 라벨은 원문(c4:355-368) 순서·문구이고 `은둔감지`·`주문감지`는 카탈로그 이름과 다르다.

원본과의 차이:

| 차이 | 원본 | 포트 |
|---|---|---|
| 페이지 넘김 | 프롬프트(c4:305)와 중단 경로가 있다 | 없다. 두 화면을 한 행에 싣는다(H-D4) |
| 묘사·고른 칭호 | 묘사는 캐릭터 구조체, 고른 칭호는 줄임말 파일에서 읽는다 | 캐릭터 문서의 저장값을 싣는다([`growth-personal-commands.md`](growth-personal-commands.md) §칭호·묘사) |
| 최면 | `PCHARM` 플래그를 본다(c4:62). 만료 때 지우고(player.c:572-575), 남은 시간은 접속 중에만 준다(player.c:121-126) | 다시 로그인해도 만료까지 이어지고(#426), 서버를 다시 시작하면 꺼진다 |

접속시간 줄, 임무 줄, 무기 숙련은 원본과 같다. 접속시간 줄은 원본의 `>` 비교를 그대로 옮겨 꼭 3600초면 `0분`, 꼭 86400초면 `0시간 0분`이다. 임무 줄은 1번부터 이어서 완료한 개수를 싣고(c4:377-380, [`quests.md`](quests.md)), 무기 숙련은 전투와 같은 환산값을 싣는다(c4:291-296).

### 로그 (`GameLogRow`)

- `info:result`는 `MULTILINE_EVENT_TYPES`에 들어 있어 줄의 `<code>`에 `white-space: pre-wrap`이 걸린다. 두 줄 안내와 체력 막대의 정렬 공백이 보존된다.
- status 줄의 `<li>`에만 클래스 `hp-bar-<tier>`와 인라인 글자색을 건다(계획 P5). 클래스는 테스트가 단계를 확인하는 훅이고, 색은 `healthTier.ts`의 `HEALTH_TIER_COLOR`가 `tokens.css`의 체력 색 변수로 정한다([`DESIGN.md`](../../DESIGN.md)의 "체력 색"). 원본(`display_status`, creature.c:910-940)은 이름·`[`·`]`를 흰색으로 두고 막대 안의 `=`와 공백만 단계 색으로 칠한다. 이 포트는 스펙 §3.2대로 문장 전체에 색을 걸어 이름·괄호까지 같은 색이 된다(원본과의 표시 차이).
- `info:result`는 transient 오류를 해제하고 전투 탭 대상이 아니다.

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
| W4 나이 열 | 서버가 `ageFromPlayedSeconds`로 구한 나이를 필수 필드 `age`로 싣고 칭호와 종족 사이에 그린다 | 투표·결혼의 판정과 화면의 나이가 어긋나지 않는다([`play-time-age.md`](play-time-age.md)) |
| W5 패거리 열 | 해소 | 패거리 표가 생겨 원본처럼 이름을 그린다([`family-guild.md`](family-guild.md)) |
| W6 바이트 자르기의 반쪽 글자 | `truncateLegacyBytes`는 폭을 넘기는 글자를 통째로 버리고 `padLegacy`가 채운다 | 계획 P6. 원본 `%-4.4s`는 EUC-KR 2바이트 글자 중간을 자를 수 있지만 깨진 바이트는 웹에서 그릴 수 없다 |
| W7 문구 생성 위치·행 조립 | 서버는 정수 코드만, 클라이언트가 shared 카탈로그로 그려 줄 배열을 `\n`으로 이은 한 행으로 만든다 | 스펙 D6, 계획 P7. "문구는 클라이언트" 원칙과 이벤트 한 건 = 로그 한 행(P4) |
| W8 사용자검색 거부 판정 | 빈 target 검사를 먼저 하고, 이름 없음·대상 PDMINV·관찰자 PBLIND·숨김은 같은 문구 하나로 거부 | 계획 P3. 원본 c5:512가 인자 검사를 먼저 하고 c5:520-521의 네 조건은 같은 문구다 |
| W9 이름 비교 | ASCII A-Z만 접은 완전 일치, 첫 일치 | 계획 P4. 토크나이저 `lowercizeAscii`와 같은 범위다 |
| W10 표시 표 노출 경로 | `naming/characterLabels.ts`를 protocol 배럴에서 재노출 | 계획 P1. 브라우저 클라이언트는 `node:fs`를 끌어오지 않는 `shared/protocol`로만 값을 import한다 |
| W11 사용자검색 이름 상한(클라이언트) | `shared/protocol`의 `CHARACTER_NAME_MAX`를 쓰고 `clientCommandSchema`와 교차 단언 | 와이어·저장·클라이언트의 상한 정의가 하나다(#394) |
| W12 라이브 레지스트리 열람 | `InfoHandlerDeps.liveRegistry`가 `list`를 싣는다. 출처인 시전·공격 묶음(`AttackHandlerDeps`)과 공유 부품(`HideWiringParts`)의 `liveRegistry` Pick에 `list`를 더하는 타입만의 변경이고, 조립 모듈(`liveWorldWiring.ts`·`infoDeps.ts`·`commandRegistryDeps.ts`)은 그대로다 | 조립이 이미 같은 실제 레지스트리 인스턴스(`bundle.liveRegistry`)를 넘겨 런타임 동작은 바뀌지 않는다. 런타임 가드보다 타입으로 보장하는 편이 조립 오류를 컴파일 시점에 잡는다 |

봐(둘째 하위 토픽) 결정:

| ID | 결정 | 근거 |
|---|---|---|
| L-D1 `(xN)` 묶음 | 방 패널과 봐 방 결과 모두 몬스터를 개체마다 한 줄로 둔다 | 방 패널은 개체마다 `공격`이나 `대화` 버튼과 `instanceId`를 단다. 같은 방이 두 모양으로 보이지 않게 한다 |
| L-D2 방 목록 문구 | 방 목록은 이름, 원본 묘사는 `봐 <몬스터>` | 묘사 문장은 버튼 행 라벨로 길다([`world-view.md`](world-view.md)) |
| L-D3 지도 두루마리 | 일반 아이템 묘사로 처리(`special` 4 게시판은 게시판 목록으로 간다, [`bulletin-boards.md`](bulletin-boards.md)) | 지도 파일은 이식되지 않았다 |
| L-D4 사람 묘사·결혼 | 사람·자신 `description`은 캐릭터 묘사 저장값, 기혼자는 PMARRI 문구를 그린다 | 묘사는 #346이 이식했다([`growth-personal-commands.md`](growth-personal-commands.md) §칭호·묘사). 결혼 상태는 #37이 `spouseName`으로 더했다([`marriage.md`](marriage.md)) |
| L-D5 몬스터 묘사 | `CreatureInstance.description` 선택 필드, 팩토리가 늘 채운다 | 인라인 리터럴 fixture가 많다(`keys`·`carry` 선례) |
| L-D6 프로토콜 | 봐 계약 추가로 `PROTOCOL_VERSION`을 38로 올린다(#296이 먼저 37을 써서 병합 때 한 번 더 올렸다). 병렬 토픽과 겹치면 나중에 병합하는 쪽이 한 번 더 올린다 | 명령·이벤트 variant가 늘어난다(상위 D4) |
| L-D7 사람 성향 쿼크 | 사람 광채·부상 조건을 원본 그대로 | 오라클 이식 원칙 |
| L-P1 결과 스키마 | `action:'look'` 멤버를 `kind` 중첩 판별 유니온으로, creature에만 `refine` 하나 | 세 kind의 필드 집합이 겹치지 않는다 |
| L-P3 방 빈 값 | 빈 이름 `이름 없는 곳`, 빈 설명·사람·아이템 줄 생략, 출구 없음 `없음  ` | 원본은 이름 줄만 늘 찍고 나머지는 조건부다 |
| L-P4 부상 hpmax | `resolveEffectiveHpMax(character, now)` | 저장 hpmax가 없고, 스탯 통지·재생과 같은 유효 최대치를 써 화면과 어긋나지 않는다 |
| L-observed 대상 가림 | 투명한 대상 사람은 감지 못 하는 수신자에게 `target: null`("누군가"), 몬스터는 가리지 않는다. 거울은 `mirror` 필드로 따로 싣는다 | 원본 `crt_str`(misc.c:138-140)이 수신자마다 투명 플레이어를 "누군가"로 찍는다. null을 "누군가"로 쓰는 `chat:said` 화자 관례와 맞춘다 |
| L-exit 비밀 출구 엿보기 | 출구 엿보기는 XSECRT를 거르지 않는다(`findExit`은 XNOSEE와, 관찰자 PDINVI가 없을 때 XINVIS만 거른다) | 원본 `find_ext`(room.c:736-762)와 같다 |
| L-P6 거부 원문 위치 | 서버 `info/lookMessages.ts`, 클라이언트 `INFO_LOCAL_REJECT.lookNotFound` | `info/messages.ts`는 병렬 토픽이 같이 늘리는 충돌 지점이다 |

봐 비범위: 누구·사용자검색, 지도 두루마리 파일, 방 목록의 몬스터 교전 줄, `(xN)` 묶음과 방 목록 묘사 문장, 묘사 설정 명령.

건강·정보(#349) 결정:

| ID | 결정 | 근거 |
|---|---|---|
| H-D1 와이어 | `info:query` action `health`·`info`(strict, `id?`만)와 `info:result` 결과 둘. `PROTOCOL_VERSION` 56(병합 직전 develop 55 + 1, develop이 앞서면 develop + 1로 다시 매긴다) | D3 확장 규칙. 판별 union variant 추가로 구버전이 거부한다 |
| H-D2 문구 위치 | 서버는 값만, 판정 식(경험치 목표·성향 구간·효과 목록·주문 정렬·최면 만료)은 서버 순수 함수, 줄은 클라이언트 | W7 선례 |
| H-D3 주문 목록 | 서버가 EUC-KR 바이트 순으로 정렬한 이름 배열 | 정렬이 원본 판정(`qsort strcmp`)이고 주문 카탈로그는 protocol 배럴 밖이다 |
| H-D4 페이지 넘김 | 결과 1건을 로그 한 행으로, 프롬프트 줄과 `.` 중단 경로 없음 | 웹 로그는 스크롤된다. 엔터 대기 상태를 만들지 않는다 |
| H-D5 스키마에 없는 값 | 캐릭터 스키마 불변. 무기 숙련은 전투와 같은 0(#396에서 저장 필드 `weaponProficiency`의 환산값으로 대체됨, [`combat.md`](combat.md) §무기 숙련), 접속시간 줄은 필수 필드 `playedSeconds`로 그리고(PT-1), 임무 줄은 0 갈래 고정(임무 줄은 #396에서 필수 필드 `questProgress`로 대체됨, [`quests.md`](quests.md)) | 출처가 없는 값을 지어내지 않는다. 접속시간의 출처는 [`play-time-age.md`](play-time-age.md)에 있다. 체계가 생기면 필드·번호를 더한다 |
| H-D6 묘사 | 건강 결과의 `description`에 캐릭터 묘사 저장값을 싣는다 | #346이 서버만 바꿔 채웠다([`growth-personal-commands.md`](growth-personal-commands.md) §칭호·묘사). 봐 L-D4와 같다 |
| H-D7 최면 출처 | `InfoHandlerDeps.combatRegistry`(시전 deps 같은 인스턴스)의 `charmedUntil` | 플레이어 매혹은 합성 flags가 아니라 전투상태에 있다. 만료 규칙은 `isPlayerCharmRefused`와 같다 |
| H-D8 값 출처·목표치 식 | 최대치·방어력·무게·개수·능력치·주술 숙련은 기존 모듈을 재사용하고 새 식은 `neededExpForDisplay`(`<`)·`alignmentBand`·`healthExpGauge`뿐 | 상태 패널·전투와 같은 수가 나와야 한다. 원본 health·info와 수련의 비교가 달라 함수를 따로 둔다 |
| H-D9 실명 원문 위치 | `info/statusSheet.ts`의 `HEALTH_MESSAGES` | `info/messages.ts`는 병행 토픽 충돌 지점이다(L-P6) |
| H-D10 표지 묶음 | `gatherSheetSources`가 `statusMarkers`를 한 번 불러 묶음째 넘긴다. 최면 판정 함수를 따로 떼지 않는다 | 표지를 두 번 만들 까닭이 없고 함수가 늘지 않는다 |

접속시간·나이(#478) 결정:

| ID | 결정 | 근거 |
|---|---|---|
| PT-1 싣는 값 | `정보`는 누적 초, `사용자검색`은 나이를 싣는다 | 문구는 클라이언트가 만든다. 남에게는 원본이 보이던 것보다 자세한 값을 주지 않는다 |
| PT-2 정각의 문구 | 원본의 `>` 비교를 그대로 옮긴다 | 꼭 3600초면 `0분`으로 보이지만 다음 누적에서 풀린다. 원본 형식을 따르는 규칙을 이 줄에서만 바꿀 이유가 없다 |
| PT-3 필수 키 | `playedSeconds`와 `age`를 선택 키로 두지 않는다 | 서버가 늘 값을 안다. 없을 수 있는 키로 두면 클라이언트에 빈 갈래가 생긴다 |

## 관련 문서

- [`protocol-commands.md`](protocol-commands.md)(`info:query`)·[`protocol-events.md`](protocol-events.md)(`info:result`·`info:observed`) — 와이어 계약
- [`help-welcome.md`](help-welcome.md) — 도움말·환영(`info:query` action `help`·`welcome`) 판정·자원·와이어
- [`world-view.md`](world-view.md) — `RoomView`·몬스터 목록 표시 규칙
- [`door-commands.md`](door-commands.md) — 빈 인자·로컬 거부 선례
- [`shop-commands.md`](shop-commands.md) — action 판별 명령·pre-wrap 행 선례
- [`items-equipment.md`](items-equipment.md) — 소지품 해석·착용 문구
