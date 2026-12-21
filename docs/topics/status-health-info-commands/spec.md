# 건강·점수·정보 — 자기 상태 표시 명령 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #349

> **Scope**: #342(command-line-core-verbs)에서 뗀 입력란 동사 `건강`·`점수`(원본 `health`, `command4.c:30-108`)와 `정보`(원본 `info`·`info_2`, `command4.c:234-384`)를 옮긴다. 와이어는 기존 `info:query`에 `action:'health'`·`'info'`를 더하고 `info:result`에 같은 이름의 결과 variant 둘을 더한다(command-line-core-verbs D12 기본안 확정). 서버는 값만 싣고 클라이언트가 원본 printf 형식으로 그린다(info-commands W7 선례). 캐릭터 스키마는 바꾸지 않는다 — 스키마에 없는 값 가운데 포트에 출처(상수 포함)가 있는 묘사·무기 숙련은 서버 단일 출처 값을 싣고, 출처가 전혀 없는 누적 접속 시간·임무는 와이어에 두지 않는다(D5). `PROTOCOL_VERSION`은 브랜치 merge-base의 develop 값 + 1이다(D10). 기준 문서는 `docs/specs/info-commands.md`다.

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:101-103`에 `건강`·`점수`→`health`, `정보`→`info`가 있고 `packages/client/src/commandLine/interpretCommandLine.ts` `HANDLERS`에는 두 handler가 없어 passthrough(`debug:echo`)로 간다. `packages/client/src/commandLine/interpretCommandLine.test.ts:14·16`이 `'정보'`·`'건강'` passthrough를 고정한다. `docs/specs/command-line-verbs.md` §남는 passthrough 동사가 #349에 배정했다.

**명령 테이블** (`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`): `{ "건강", 15, health }`(:274), `{ "점수", 15, health }`(:275), `{ "정보", 16, info }`(:276). 두 함수 모두 인자(`cmnd->str[1..]`)를 읽지 않는다. DM 명령 `*정보`(:511, `dm_info`)는 범위 밖이다.

#### 1.1.1 원본 `health` (`command4.c:30-108`)

출력은 한 번의 `print` 묶음이고 원문 `\n`이 줄을 나눈다. ANSI 색 호출은 표에서 뺐다.

| # | 줄 | 원문 printf | 값 |
|---|---|---|---|
| H1 | :40-48 | `"당신은 눈이 멀어 있습니다!"` 후 `return` | `PBLIND`면 다른 출력 없이 끝 |
| H2 | :50-51 | `"%s : %s (레벨 %d)"` | 이름, `title_ply`(직업·레벨 칭호, `player.c:947`), 레벨 |
| H3 | :52-79 | `" *은신* "`·`" *중독* "`·`" *최면* "`·`" *벙어리* "`·`" *질병* "` | 같은 줄에 순서대로 덧붙임 — `PHIDDN`·`PPOISN`·`PCHARM`·`PSILNC`·`PDISEA`. 앞뒤 공백이 있어 둘이 이어지면 공백 둘 |
| H4 | :80-83 | — | `expneeded = level < MAXALVL ? needed_exp[level-1] : needed_exp[MAXALVL-2] + (level-MAXALVL+1)*5000000` (`MAXALVL` 128) |
| H5 | :86-87 | `sprintf(str,"%d/%d",hpcur,hpmax)` + `"\n [체  력] %-16s"` | 새 줄, 앞 공백 하나 |
| H6 | :88-89 | `" [도  력] %-16s"` | 같은 줄 |
| H7 | :92 | `"[방어력]: %d\n"` | `100 - armor`. 앞 공백 없음, `]` 뒤 `:` |
| H8 | :95-102 | 초인(`class == 10`): `" [향상치] %-16lu [  돈  ] %ld냥"` / 그 밖: `" [목표치] %-16lu [  돈  ] %ld냥"` | 향상치 `MAX(0, experience - 100000000)`, 목표치 `MAX(0, expneeded - experience)`, 돈 |
| H9 | :106 | `"\n 당신은 %s서 있습니다."` | `description`(묘사 명령 `description`, `command12.c:463`이 설정) |

#### 1.1.2 원본 `info`·`info_2` (`command4.c:234-384`)

`info`는 첫 화면을 찍고 `[엔터]` 대기를 건 뒤(`:304-310`, `PREADI`·`io->fn = info_2`) 다음 입력에서 `info_2`가 둘째 화면을 찍는다. `.`을 치면 `"중단되었습니다.\n"`(:331)로 끝난다. 실명 검사가 없다.

| # | 줄 | 원문 printf | 값 |
|---|---|---|---|
| I1 | :246-249 | — | `expneeded` — H4와 같은 식(`<` 비교) |
| I2 | :251-256 | — | `alstr`: `alignment < -100` → `" (악합니다)"`, `< 101` → `" (평범합니다)"`, 그 밖 `" (선합니다) "`(**끝 공백**) |
| I3 | :258-260 | — | `cnt` = 착용 슬롯 수 + `count_inv(ply, -1)`(미착용 수 + 미착용 보따리 `shotscur` 합, `MIN(200, …)`, `files1.c:90-110`) |
| I4 | :262 | `"\n[이  름] %s        [칭  호] %s\n\n"` | 이름, `title_ply` |
| I5 | :264-265 | `"[레  벨] %-20d       [종  족] %s\n"` | 레벨, `race_str` |
| I6 | :266-268 | `"[직  업] %-20s       [성  향] %s %s\n"` | `class_str`(EUC-KR 바이트 폭 20), `PCHAOS ? "악" : "선"`, `alstr` — `alstr`가 공백으로 시작해 `선  (평범합니다)`처럼 공백 둘 |
| I7 | :270-276 | `"접속시간 : "` + (`> 86400`이면 `"%d일 "`) + (`> 3600`이면 `"%d시간 "`) + `"%d분\n\n"` | `lasttime[LT_HOURS].interval`(누적 접속 초). 시간 항은 `(i % 86400)/3600`, 분 항은 `(i % 3600)/60` |
| I8 | :278-281 | `"[  힘  ] %-2d      [민  첩] %-2d      [맷  집] %-2d\n"` / `"[지  식] %-2d      [신앙심] %-2d\n\n"` | `strength`·`dexterity`·`constitution`·`intelligence`·`piety` — 자기 강화 기술(`PHASTE` 등)이 더한 값 |
| I9 | :282-285 | `"[체  력] %-5d/%-5d          [경험치] %lu ( %lu의 경험치가 필요합니다. )\n"` | hp, 경험치, `MAX(0, expneeded - experience)` — **초인도 목표치 식**(H8과 다름) |
| I10 | :286-287 | `"[도  력] %-5d/%-5d          [  돈  ] %-7lu\n"` | mp, 돈(줄 끝 채움 공백) |
| I11 | :288-289 | `"[방어력] %-5d                [소지품 무게] %d 근 (총 %d개).\n\n"` | `100 - armor`, `weight_ply`(`player.c:1071` — 미착용 비-`OWTLES` + 착용 전부), `cnt` |
| I12 | :291-296 | `"## 무기사용능력 ##\n"` / `"\n[ 도 ] %2d%%         [ 검 ] %2d%%         [ 봉 ] %2d%%\n"` / `"[ 창 ] %2d%%         [ 궁 ] %2d%%\n\n"` | `profic(ply, SHARP·THRUST·BLUNT·POLE·MISSILE)`(`player.c:1120`, `proficiency[5]` → 0-110%) |
| I13 | :298-302 | `"## 주 술  계 열 ##:\n"` / `"[ 땅 ] %2d%%      [바람] %2d%%    [ 불 ] %2d%%   [ 물 ] %2d%%\n\n"` | `mprofic(ply, EARTH·WIND·FIRE·WATER)`(`player.c:1204`) |
| I14 | :304-305 | `"[엔터]를 누르세요. 그만보시려면 [.]을 치세요: "` | 페이지 넘김 프롬프트 |
| I15 | :336-352 | `"\n주문: "` + 이름들 `", "` 연결, 끝 `", "`를 `"."`로 / 없으면 `"없음."` | 주문 0-55(`i < 56`) 중 `S_ISSET`인 `spllist[i].splstr`를 `qsort(…, strcmp)` — **EUC-KR 바이트 순** |
| I16 | :354-375 | `"당신의 현주문: "` + 라벨 `", "` 연결, 끝을 `"."`로 / 없으면 `"없음."` | 고정 순서 14개: `PBLESS` 성현진, `PLIGHT` 발광, `PPROTE` 수호진, `PINVIS` 은둔법, `PDINVI` 은둔감지, `PDMAGI` 주문감지, `PLEVIT` 부양술, `PRFIRE` 방열진, `PFLYSP` 비상술, `PRMAGI` 보마진, `PKNOWA` 선악감지, `PRCOLD` 방한진, `PBRWAT` 수생술, `PSSHLD` 지방호. "없음" 판정은 `strlen(str) == 15`(접두 EUC-KR 15바이트) |
| I17 | :377-380 | `"당신은 현재 달성한 임무가 없습니다."` / `"당신은 현재 임무 %d까지 달성하였습니다."` | 임무 비트 `Q_ISSET`가 0부터 연속으로 선 개수 |

I16의 라벨은 주문 카탈로그 이름과 두 곳이 다르다 — `은둔감지`(카탈로그 `은둔감지술`), `주문감지`(카탈로그 `주문감지술`). 원문 라벨을 쓴다.

#### 1.1.3 포트 현황 (develop 08e1e8b1, `PROTOCOL_VERSION` 54)

| 원본 값 | 포트 출처 | 비고 |
|---|---|---|
| 이름·레벨·직업·종족·돈·경험치 | `Character.name`·`level`·`class`·`race`·`gold`·`experience` | `character:stats`에 레벨·경험치·돈만 있다 |
| 칭호 | `packages/shared/src/naming/characterLabels.ts` `levelTitle(class, level)`(protocol 배럴 노출) | 사용자 칭호(`ply_titles`)는 없다(누구 선례) |
| 직업·종족 문자열 | 같은 파일 `classLabel`·`raceLabel` | |
| 상태 표지 은신·중독·벙어리·질병·실명 | `packages/server/src/character/flags.ts` `composeCharacterFlags(character, now)`의 `PHIDDN`·`PPOISN`·`PSILNC`·`PDISEA`·`PBLIND` | |
| 최면(`PCHARM`) | 전투상태 `PlayerCombatState.charmedUntil`(`packages/server/src/combat/playerState.ts:124`, 영속 안 함) | 합성 flags에 없다. `charmedUntil !== 0 && charmedUntil >= now`가 매혹 중(`packages/server/src/combat/charmList.ts` `isPlayerCharmRefused`와 같은 만료 규칙). `InfoHandlerDeps`에 `combatRegistry`가 없다 — 출처 `CastHandlerDeps.combatRegistry`(`packages/server/src/ws/handlers/combatHandlerDeps.ts:57`)에는 있다 |
| hp·mp 최대치 | `packages/shared/src/progression/maxResolvers.ts` `resolveEffectiveHpMax`·`resolveEffectiveMpMax`(잠력격발 +100) | `character:stats`·봐 부상과 같은 값 |
| 방어력 `100 - armor` | `computeAc(buildStatContext(live, flags))`(`packages/shared/src/stats/derived.ts:18`, `packages/server/src/combat/buildStatContext.ts:36`) | 원본 `compute_ac`와 같은 식(±127 클램프) |
| 능력치(유효) | `packages/server/src/combat/selfBuffModifiers.ts` `effectiveStatFromFlags(base, stat, flags)` | `character:stats.stats`는 raw다 |
| 성향·혼돈 | `Character.alignment`(−1000..1000), `PCHAOS`(`chaos`) | |
| 소지 무게 | `packages/server/src/items/carryState.ts` `carryState(live, flags).weightCarried` | `weight_ply`와 같은 규칙 |
| 소지 개수 `cnt` | 같은 파일 착용 수 + `purchaseInvCount(inventory)`(= `count_inv(-1)`, 200 상한) | |
| 주술 계열 숙련 | `packages/server/src/magic/mprofic.ts` `mprofic(class, realm, 1..4)` | 실값 |
| 무기 숙련 5종 | **스키마에 없다.** 전투는 `UNPERSISTED_PROFICIENCY`(0, `buildStatContext.ts:30`)를 쓴다 | 원본 `profic`은 숙련 0에서 모든 직업 0%다 |
| 아는 주문 | `Character.spells`(16바이트 비트), `packages/shared/src/magic/spellStore.ts` `isKnown`, `SPELL_CATALOG[i].koreanName` | 56개 이름 모두 한글 완성형 음절뿐 |
| 현재 주문 효과 14개 | 합성 flags(`projectBuffFlags`·`projectResistFlags`) | 14개 비트 모두 생산자가 있다 |
| 경험치 목표 | `packages/shared/src/progression/expCurve.ts` `neededExp(level)` | **`<=` 비교**(수련 `command7.c:590`) — 건강·정보의 `<`와 레벨 128에서만 다르다(§3.7) |
| 묘사 | **스키마에 없다.** 봐는 자신·사람 묘사를 빈 문자열로 싣는다(`packages/server/src/ws/handlers/infoLook.ts:220·241`, info-commands L-D4) | 묘사 설정 명령은 #346 |
| 누적 접속 시간 | **없다.** `Character.lastSeenTick`은 마지막 접속 틱일 뿐이다 | 누구 W4가 같은 이유로 나이 열을 뺐다 |
| 임무 비트 | **없다.** 포트에 임무 체계가 없다 | |

와이어·표시 기반:

- `info:query`(`packages/shared/src/protocol/commands.ts:403-427`)는 action 판별 유니온이고 머리 주석이 "이후 정보 하위 토픽은 action만 늘린다"고 정했다(info-commands D3).
- `info:result`(`packages/shared/src/protocol/infoEvents.ts`, 216줄)는 action 판별 유니온이다. 결과는 상관 키 없는 상태 이벤트이고 거부만 `error{rule_rejected}`가 `id`를 반향한다.
- 서버 `packages/server/src/ws/handlers/infoCommand.ts`(137줄) `createInfoHandler`가 action으로 분기하고, `packages/server/src/ws/infoDeps.ts` `InfoHandlerDeps`는 시전 deps의 Pick이다. 조립은 `assembleInfoDeps(castDeps, …)`라 `commandRegistryDeps.ts`를 바꾸지 않고 필드를 더할 수 있다.
- 클라이언트 `packages/client/src/components/describeInfoEvent.ts`가 action별로 그리고, `info:result`는 이미 `MULTILINE_EVENT_TYPES`(pre-wrap)·transient 해제·전투 로그 제외 대상이다. EUC-KR 폭 채움 `padLegacy`가 `packages/client/src/components/legacyPad.ts`에 있다.
- 서버 테스트 deps는 `packages/server/src/ws/handlers/infoCommand.testutil.ts` 한 곳에서 만들고 다른 테스트(`infoLook.board.test.ts`)는 그 값을 펼쳐 쓴다.

### 1.2 Purpose

입력란 `건강`·`점수`·`정보`가 원본 `health`·`info` 출력의 줄 구성·정렬·문구로 자기 상태를 보여 주게 한다. `정보`는 웹에서 페이지 넘김 없이 한 번에 보인다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

목표는 와이어(G1)·서버 투영(G2)·클라이언트 해석·표시(G3) 셋이고 한 의존 사슬이다. 와이어·서버만 병합하면 보낼 경로가 없고(버튼을 두지 않는다, §5), 클라이언트만 병합하면 받을 결과가 없다. 프로토콜 번호도 한 번만 올린다. 건강과 정보를 두 토픽으로 나누면 같은 파일(`commands.ts` 유니온·`infoCommand.ts` 분기·`describeInfoEvent.ts`)을 두 번 바꾸고 번호를 두 번 올리며 실소켓 검증도 두 번 한다. 그래서 한 PR로 둔다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 이 토픽만 병합해도 동작한다(새 action·새 동사 행, 기존 정보 명령 동작 불변) |
| 독립 되돌림 | 되돌리면 `건강`·`정보`가 다시 passthrough가 되고 다른 기능은 영향 없다 |
| 다른 PR과 독립 | exit-prefix-go-command(구현 중, v55 예정)·item-give-trade-burn-appraise(스펙 작성 중)와 공유 파일 자리가 겹치지 않는다(§3.6). 번호와 passthrough 테스트 행만 병합 순서로 갈린다(D10·D12) |

## 2. Goals

- **G1 와이어**: `info:query`에 `{action:'health', id?}`·`{action:'info', id?}`(strict)를 더하고 `info:result`에 `action:'health'`·`'info'` 결과 variant를 새 파일 `packages/shared/src/protocol/infoSheetEvents.ts`에 둔다. `PROTOCOL_VERSION`을 merge-base + 1로 올린다.
- **G2 서버 투영**: 건강은 실명이면 원문으로 거부하고, 그 밖은 §3.3 값 표대로 라이브 캐릭터에서 값을 모아 결과 1건을 돌려준다. 정보는 거부 없이 결과 1건이다. 판정 식(경험치 목표·성향 구간·효과 목록·주문 정렬)은 서버 순수 함수가 맡는다.
- **G3 클라이언트**: `HANDLERS`에 `health`·`info`를 더해 인자를 버리고 각 action을 보낸다. 결과는 원본 printf 형식(§3.4)으로 한 로그 행에 그린다.
- **검증 가능 완료 기준**: 원본 줄 번호를 단 출력 줄 대조 표 테스트가 §1.1.1 H2-H9·§1.1.2 I4-I6·I8-I13·I15-I17을 모두 덮고, 상태 표지 조합·0값·경계 테스트가 통과하며, 입력란 property 테스트에서 `건강`·`점수`·`정보` 줄이 `clientCommandSchema`를 통과하는 프레임만 만들고(`bad_payload` 없음), 서버 property 테스트에서 임의 캐릭터 상태의 결과가 `serverEventSchema`를 통과하며, 실소켓 통합 테스트 1개가 두 action의 결과와 실명 거부를 확인하고, 동결 파일 diff가 0이다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 변경 |
|---|---|---|
| 명령 variant 둘 | `packages/shared/src/protocol/commands.ts` | `info:query` 유니온의 `whois` variant 바로 뒤에 strict variant 둘(+약 12줄, 주석 포함) |
| 결과 스키마 둘 | 새 `packages/shared/src/protocol/infoSheetEvents.ts`(< 150) | `healthResultSchema`·`infoSheetResultSchema`·`activeEffectSchema` |
| 결과 유니온 등록 | `packages/shared/src/protocol/infoEvents.ts` | import 1줄 + `whoisResultSchema,` 바로 뒤 두 줄 + 머리말 1줄 |
| 표시용 경험치 목표 | `packages/shared/src/progression/expCurve.ts` | 새 export `neededExpForDisplay(level)`(+약 15줄). `packages/shared/src/index.ts`의 `expCurve` export 줄 바로 뒤 새 export 줄 1줄 |
| `PROTOCOL_VERSION` | `packages/shared/src/protocol/version.ts` | merge-base + 1, 이력 주석 |
| 판정 순수 함수 | 새 `packages/server/src/info/statusSheet.ts`(< 200) | `HEALTH_MESSAGES`·`healthExpGauge`·`alignmentBand`·`activeEffectsFromFlags`·`knownSpellNames`·`statusMarkers` | 정렬은 이미 `packages/shared/src/index.ts`가 노출한 `compareEucKr`를 재사용해도 된다.
| 핸들러 | 새 `packages/server/src/ws/handlers/infoSheetCommand.ts`(< 220) | `runHealth`·`runInfoSheet` — 값 수집·결과 조립 |
| 분기 연결 | `packages/server/src/ws/handlers/infoCommand.ts` | import 1줄, `switch`에 `case` 둘, 머리말 단계 1줄 |
| deps | `packages/server/src/ws/infoDeps.ts` | Pick에 `'combatRegistry'`, `assembleInfoDeps`에 1줄(시그니처 불변) |
| 테스트 deps | `packages/server/src/ws/handlers/infoCommand.testutil.ts` | `combatRegistry: h.deps.combatRegistry` 1줄 |
| 입력란 | `packages/client/src/commandLine/interpretInfoCommand.ts` | `InfoHandler`에 `'health'`·`'info'`, 갈래 2줄 |
| 핸들러 표 | `packages/client/src/commandLine/interpretCommandLine.ts` | `['whois', …]` 행 바로 뒤 2행 |
| 표시 | 새 `packages/client/src/components/describeStatusSheet.ts`(< 250) | `describeHealth`·`describeInfoSheet` |
| 표시 위임 | `packages/client/src/components/describeInfoEvent.ts` | import 1줄, `who` 분기 앞 두 줄 |

### 3.2 와이어 계약 (프로토콜 merge-base + 1)

```ts
// protocol/commands.ts — info:query 유니온, whois variant 바로 뒤
z.strictObject({ type: z.literal('info:query'), action: z.literal('health'), id: z.string().optional() }),
z.strictObject({ type: z.literal('info:query'), action: z.literal('info'), id: z.string().optional() }),

// protocol/infoSheetEvents.ts
export const activeEffectSchema = z.enum([
  'bless', 'light', 'protect', 'invisible', 'detectInvisible', 'detectMagic', 'levitate',
  'resistFire', 'fly', 'resistMagic', 'knowAlignment', 'resistCold', 'breatheWater', 'earthShield',
]) // command4.c:355-368 순서 그대로

export const healthResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('health'),
  name: z.string().min(1),
  level: z.int().min(1),
  class: z.int(),
  markers: z.strictObject({
    hidden: z.boolean(), poisoned: z.boolean(), charmed: z.boolean(),
    silenced: z.boolean(), diseased: z.boolean(),
  }),
  hpCurrent: z.int().min(0), hpMax: z.int().min(0),
  mpCurrent: z.int().min(0), mpMax: z.int().min(0),
  defense: z.int(),                         // 100 - armor
  expLabel: z.enum(['goal', 'advance']),    // 목표치 | 향상치(초인)
  expValue: z.int().min(0),
  gold: z.int().min(0),
  description: z.string(),
})

export const infoSheetResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('info'),
  name: z.string().min(1),
  level: z.int().min(1),
  class: z.int(),
  race: z.int(),
  chaos: z.boolean(),
  alignmentBand: z.enum(['evil', 'neutral', 'good']),
  stats: z.tuple([z.int(), z.int(), z.int(), z.int(), z.int()]), // 힘·민첩·맷집·지식·신앙심(유효값)
  hpCurrent: z.int().min(0), hpMax: z.int().min(0),
  mpCurrent: z.int().min(0), mpMax: z.int().min(0),
  experience: z.int().min(0),
  expRemaining: z.int().min(0),
  gold: z.int().min(0),
  defense: z.int(),
  weight: z.int().min(0),
  itemCount: z.int().min(0),
  weaponProficiency: z.tuple([z.int().min(0), z.int().min(0), z.int().min(0), z.int().min(0), z.int().min(0)]), // 도·검·봉·창·궁
  realmProficiency: z.tuple([z.int().min(0), z.int().min(0), z.int().min(0), z.int().min(0)]),               // 땅·바람·불·물
  spells: z.array(z.string().min(1)).max(56), // 서버가 정렬한 이름
  effects: z.array(activeEffectSchema).max(14), // 원본 순서, 중복 없음
})
```

- 거부는 건강의 실명 하나다 — `error{rule_rejected, "당신은 눈이 멀어 있습니다!", correlationId: id}`. 라이브·방 해석 실패는 다른 정보 명령과 같이 `error{internal}`이다.
- 결과는 본인에게 핸들러 반환으로 1건, 상관 키 없음, 관찰 통지 없음(원본도 다른 사람에게 알리지 않는다).
- 칭호·직업·종족 문자열, 상태 표지·효과 라벨, 성향 문구, 줄 배치는 클라이언트가 그린다. `spells`만 이름 배열로 싣는다 — 아이템 이름처럼 데이터이고, 정렬 기준(EUC-KR 바이트 순)이 판정에 속하기 때문이다(D3).
- 하위 비호환: 판별 유니온 action 추가로 구버전이 거부한다 — 버전을 올려 핸드셰이크에서 막는다.

### 3.3 서버 흐름과 값 표

`createInfoHandler`의 기존 단계(시각 1회 `deps.now()` → `resolveLiveScope`)를 지난 뒤 `case 'health'`·`'info'`가 `infoSheetCommand.ts`로 위임한다. 두 명령 모두 상태를 바꾸지 않는다(마킹·rng 없음).

**건강 단계**

1. `flags = composeCharacterFlags(character, now)`.
2. `PBLIND` → `ruleRejected(HEALTH_MESSAGES.blind, id)`(:44).
3. 아래 값으로 `info:result{action:'health'}`.

**정보 단계**: 실명 검사 없이 `flags`를 합성하고 결과를 만든다.

| 필드 | 값 | 원본 |
|---|---|---|
| `name`·`level`·`class`·`race`·`gold` | `Character` 그대로 | H2·I4-I6 |
| `markers.hidden`·`poisoned`·`silenced`·`diseased` | `F_ISSET(flags, PHIDDN·PPOISN·PSILNC·PDISEA)` | H3 |
| `markers.charmed` | `deps.combatRegistry.get(characterId)`의 `charmedUntil !== 0 && charmedUntil >= now`. 전투상태가 없으면 false | H3 `PCHARM` |
| `hpCurrent`·`mpCurrent` | `Character.hpCurrent`·`mpCurrent` | H5·I9 |
| `hpMax`·`mpMax` | `resolveEffectiveHpMax/MpMax(character, now)` | H5·I9 |
| `defense` | `100 - computeAc(buildStatContext(live, flags))` | H7·I11 |
| `expLabel`·`expValue` (건강) | `healthExpGauge(class, level, experience)`: class === `CARETAKER`(10) → `advance`, `max(0, experience − 100000000)` / 그 밖 → `goal`, `max(0, neededExpForDisplay(level) − experience)` | H4·H8 |
| `experience`·`expRemaining` (정보) | `experience`, `max(0, neededExpForDisplay(level) − experience)` — 초인도 같은 식 | I1·I9 |
| `description` (건강) | 빈 문자열 `''` — 봐의 자신·사람 묘사와 같은 값(D6) | H9 |
| `chaos` | `F_ISSET(flags, PCHAOS)` | I6 |
| `alignmentBand` | `alignmentBand(alignment)`: `< −100` evil, `< 101` neutral, 그 밖 good | I2 |
| `stats` | 다섯 칸 각각 `effectiveStatFromFlags(character.stats[k], key, flags)`(`strength`·`dexterity`·`constitution`·`intelligence`·`piety`) | I8 |
| `weight` | `carryState(live, flags).weightCarried` | I11 |
| `itemCount` | 착용 수 + `purchaseInvCount(live.inventory)` | I3 |
| `weaponProficiency` | 다섯 칸 모두 `UNPERSISTED_PROFICIENCY`(0) — 원본 `profic`의 숙련 0 값이 모든 직업 0이라 그대로 싣는다(D5) | I12 |
| `realmProficiency` | `mprofic(class, realm, 1..4)` | I13 |
| `spells` | `knownSpellNames(character.spells)` — 주문번호 0-55 중 `isKnown`인 `koreanName`을 EUC-KR 바이트 순으로 정렬 | I15 |
| `effects` | `activeEffectsFromFlags(flags)` — 14개 비트를 원본 순서로 걸러 낸 키 | I16 |

- `neededExpForDisplay(level)` = `level < 128 ? needed_exp[level − 1] : needed_exp[126] + (level − 127) × 5000000`. 기존 `neededExp`와 레벨 128에서만 다르다(105,000,000 대 190,000,000, §3.7).
- `knownSpellNames`의 정렬: 카탈로그 56개 이름은 모두 한글 완성형 음절이고 KS X 1001 완성형 2350자는 유니코드와 같은 가나다 순이라, UTF-16 코드 단위 비교(`Array.prototype.sort` 기본)가 원본 `strcmp`(EUC-KR 바이트)와 같은 결과다. 테스트가 이 전제(이름의 모든 글자가 `가`-`힣`)와 56개 전체 정렬 결과를 iconv로 만든 리터럴과 대조한다.
- `HEALTH_MESSAGES`는 `info/statusSheet.ts`에 둔다(`info/messages.ts`는 병행 토픽이 같이 늘리는 충돌 지점이라 쓰지 않는다 — info-commands L-P6 선례).

### 3.4 표시 (`describeStatusSheet.ts`)

결과 한 건을 줄 배열을 `\n`으로 이은 한 행으로 그린다(info-commands W7·P4). 원문 처음·끝의 `\n`은 로그 행 구분이 대신한다. 줄 끝 채움 공백은 지우지 않는다. 숫자 `%-Nd`·`%-Ns`(ASCII)는 `padEnd`, `%2d`는 `padStart`, `%lu`·`%ld`·`%d`는 채움 없음. 한글이 들어가는 폭 지정은 정보의 직업 `%-20s` 하나이고 `padLegacy`(EUC-KR 바이트)로 채운다. ANSI 색은 그리지 않는다(누구 선례).

**건강** (네 줄)

| 줄 | 형식 | 원본 |
|---|---|---|
| 1 | `{name} : {levelTitle(class, level)} (레벨 {level})` + 켜진 표지마다 ` *은신* `·` *중독* `·` *최면* `·` *벙어리* `·` *질병* ` 순서로 덧붙임 | :50-79 |
| 2 | ` [체  력] {pad16(hpCurrent/hpMax)} [도  력] {pad16(mpCurrent/mpMax)}[방어력]: {defense}` | :86-92 |
| 3 | ` [목표치] {pad16(expValue)} [  돈  ] {gold}냥` (`advance`면 `[향상치]`) | :95-102 |
| 4 | ` 당신은 {description}서 있습니다.` | :106 |

**정보** (한 행, 페이지 넘김 없음 — D4)

| 줄 | 형식 | 원본 |
|---|---|---|
| 1 | `[이  름] {name}        [칭  호] {title}` | :262 |
| 2 | (빈 줄) | :262 |
| 3 | `[레  벨] {padEnd20(level)}       [종  족] {raceLabel}` | :264 |
| 4 | `[직  업] {padLegacy(classLabel, 20)}       [성  향] {chaos ? '악' : '선'} {alstr}` — `alstr`는 I2의 세 문자열(앞 공백·good의 끝 공백 포함) | :266 |
| — | 접속시간 줄은 그리지 않는다(D5) | :270-276 |
| 5 | (빈 줄) | :276 |
| 6-7 | I8 두 줄(`%-2d` = `padEnd(2)`) | :278-281 |
| 8 | (빈 줄) | :281 |
| 9-11 | I9·I10·I11 세 줄(`%-5d` = `padEnd(5)`, `%-7lu` = `padEnd(7)`) | :282-289 |
| 12 | (빈 줄) | :289 |
| 13-16 | `## 무기사용능력 ##`, 빈 줄, I12 두 줄(`%2d%%` = `padStart(2)` + `%`) | :291-296 |
| 17 | (빈 줄) | :296 |
| 18-19 | `## 주 술  계 열 ##:`, I13 한 줄 | :298-302 |
| 20 | (빈 줄) — I13 끝 `\n\n`과 `info_2` 첫 `\n` 사이의 프롬프트(:305)를 빼고 빈 줄 하나로 합친다 | :302·:336 |
| 21 | `주문: {spells.join(', ')}.`, 빈 배열이면 `주문: 없음.` | :336-352 |
| 22 | `당신의 현주문: {labels.join(', ')}.`, 빈 배열이면 `당신의 현주문: 없음.` | :354-375 |
| 23 | `당신은 현재 달성한 임무가 없습니다.` (고정 — D5) | :379 |

효과 라벨 표 `ACTIVE_EFFECT_LABELS`(I16 14개, 원본 라벨 — `은둔감지`·`주문감지` 포함)는 `describeStatusSheet.ts`에 원문 줄 번호와 함께 둔다. 각 문구 상수에 원본 줄 번호 주석을 단다.

### 3.5 입력란 해석

| 입력 | 결과 |
|---|---|
| `건강`·`점수`·`사과 3 건강`·`건` 등 handler `health`로 풀리는 줄 | `{ type: 'info:query', action: 'health' }` |
| `정보`·`정보 아무거나` | `{ type: 'info:query', action: 'info' }` |

인자·서수·동사 값을 모두 버린다(원본 두 함수가 `cmnd`의 인자를 읽지 않는다). 로컬 거부는 없다(와이어가 받지 못하는 형태가 없다). 동사 접두 해석(`건`이 `health`로 풀리는지)은 기존 `resolveVerb`를 그대로 따른다.

### 3.6 파일 상한·병행 토픽

**병행 토픽 자리** — 항목 추가만 하고 기존 줄을 바꾸거나 지우지 않는다(예외: 아래 passthrough 테스트 행).

| 파일 | 이 토픽 자리 | exit-prefix-go-command (구현 중, v55 예정) | item-give-trade-burn-appraise (스펙 작성 중) |
|---|---|---|---|
| `packages/shared/src/protocol/commands.ts` | `info:query` 유니온 안 `whois` strictObject 바로 뒤 | import `movementCommands` 줄 뒤, `pushCommandSchema,` 뒤 | 물건 명령 자리. `info:query`에 action을 더한다면 `compare` 앞 또는 별도 자리를 써야 한다 |
| `packages/shared/src/protocol/infoEvents.ts` | 파일 머리 import 1줄, 유니온의 `whoisResultSchema,` 바로 뒤 | 무변경 | 같은 규칙(`compareResultSchema` 앞 등) |
| `packages/shared/src/protocol/version.ts` | 상수·이력 주석(D10) | 같은 상수 — 나중 병합 쪽이 다시 매긴다 | 같다 |
| `packages/shared/src/index.ts` | `expCurve.js` export 줄 바로 뒤 새 줄 | 무변경 | — |
| `packages/client/src/commandLine/interpretCommandLine.ts` | `HANDLERS`의 `['whois', …]` 바로 뒤 2행 | `['move', …]` 뒤 1행 | 물건 handler 행(`give` 등) — `whois` 뒤를 쓰지 않는다 |
| `packages/client/src/commandLine/interpretCommandLine.test.ts` | passthrough 표의 `'정보'` 행을 `'*정보'`(DM 트랙, 계속 passthrough)로 바꾸고 `'건강'` 행을 지운다 | 같은 표의 `'문 가'` 행을 지운다 — **이웃 행이라 충돌한다**(D12) | — |
| `docs/specs/command-line-verbs.md` | 남는 passthrough 표의 #349 행 삭제, 범위 줄(:7)·Decisions 행의 "#349로 떼어" 문장에 이관 결과 1문장 | #350 행 삭제, `go` 매핑 행 | #343 행 |
| `docs/specs/transport-protocol.md` | `info:query` 절에 1줄, `info:result` 절에 2줄, 직전 bump 문단·bump 이력 1줄 | 같은 이력 목록 — 나중 병합 쪽이 정리 | — |

**동결 파일(diff 0)**: `packages/server/src/ws/plugin.ts`, `packages/server/src/ws/router.ts`, `packages/server/src/ws/commandRegistryDeps.ts`, `packages/server/src/ws/liveWorldWiring.ts`, `packages/server/src/ws/liveWorldWiringBundle.ts`, `packages/server/src/ws/handlers/combatHandlerDeps.ts`, `packages/server/src/ws/handlers/infoLook.ts`, `packages/server/src/ws/handlers/infoWhoCommand.ts`, `packages/server/src/info/messages.ts`, `packages/server/src/info/lookMessages.ts`, `packages/server/src/character/flags.ts`, `packages/server/src/combat/buildStatContext.ts`, `packages/server/src/combat/selfBuffModifiers.ts`, `packages/server/src/combat/charmList.ts`, `packages/server/src/items/carryState.ts`, `packages/server/src/magic/mprofic.ts`, `packages/server/src/repo/characterBackfill.ts`, `packages/shared/src/schema/character.ts`, `packages/shared/src/protocol/events.ts`, `packages/shared/src/protocol/index.ts`, `packages/shared/src/naming/characterLabels.ts`, `packages/shared/src/magic/catalog.ts`, `packages/client/src/components/describeEvent.ts`, `packages/client/src/components/EventLog.tsx`, `packages/client/src/components/legacyPad.ts`, `packages/client/src/components/describeWhoEvent.ts`, `packages/client/src/transport/errorLifetime.ts`, `packages/client/src/transport/wsClient.ts`, `packages/client/src/components/combatLogFilter.ts`, `packages/client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`argForms.ts`·`interpretCommandLine.property.test.ts`, 기존 테스트 `packages/server/src/ws/handlers/infoCommand.*.test.ts`·`infoLook*.test.ts`·`packages/server/src/ws/infoLiveWorld.integration.test.ts`·`infoWhoLiveWorld.integration.test.ts`·`packages/shared/src/protocol/commands.info.test.ts`·`infoEvents.test.ts`·`packages/shared/src/progression/expCurve.test.ts`·`packages/client/src/components/describeInfoEvent.test.ts`·`packages/client/src/commandLine/interpretInfoCommand.test.ts`, `legacy/muhan`, `data/world`, `packages/port`.

**기존 파일 상한**(B = 브랜치 merge-base 값, develop 08e1e8b1 참고값):

| 파일 | 참고 B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 697 | B + 14 |
| `packages/shared/src/protocol/infoEvents.ts` | 216 | B + 4 |
| `packages/shared/src/protocol/version.ts` | 45 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | 13·129 | 기대 번호 1줄씩만 바꾼다 |
| `packages/shared/src/progression/expCurve.ts` | 61 | B + 18 |
| `packages/shared/src/index.ts` | 143 | B + 1 |
| `packages/server/src/ws/handlers/infoCommand.ts` | 137 | B + 8 |
| `packages/server/src/ws/infoDeps.ts` | 73 | B + 4 |
| `packages/server/src/ws/handlers/infoCommand.testutil.ts` | 120 | B + 1 |
| `packages/client/src/commandLine/interpretInfoCommand.ts` | 58 | B + 8 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 143 | B + 2 |
| `packages/client/src/commandLine/interpretCommandLine.test.ts` | 104 | B − 1(행 교체 1·삭제 1만) |
| `packages/client/src/components/describeInfoEvent.ts` | 93 | B + 5 |
| `docs/specs/info-commands.md` | 318 | B + 80 |
| `docs/specs/command-line-verbs.md` | 179 | B + 3 |
| `docs/specs/transport-protocol.md` | 908 | B + 5 |

**새 파일은 모두 400줄 미만**(테스트 포함): `infoSheetEvents.ts`(< 150), `info/statusSheet.ts`(< 200), `infoSheetCommand.ts`(< 220), `describeStatusSheet.ts`(< 250), 테스트 각 < 400(§3.8).

### 3.7 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 페이지 넘김 | `info`가 프롬프트(:305)를 찍고 엔터를 기다린 뒤 `info_2`, `.`이면 "중단되었습니다." | 결과 1건을 한 행으로 그린다. 프롬프트 줄과 중단 경로가 없다(D4) |
| 접속시간 줄 | `lasttime[LT_HOURS].interval`로 `N일 N시간 N분` | 그리지 않는다 — 누적 접속 시간 필드가 없다(D5, 누구 W4와 같다) |
| 임무 줄 | 연속 임무 비트 수로 두 문구 중 하나 | 늘 "당신은 현재 달성한 임무가 없습니다." — 임무 체계가 없다(D5) |
| 무기 숙련 | `proficiency[5]`로 직업별 표(`player.c:1120-1200`) | 늘 0% — 숙련 영속 필드가 없고 전투도 0을 쓴다(D5) |
| 묘사 | 묘사 명령이 정한 문자열 | 빈 문자열 — "당신은 서 있습니다."(D6, 봐의 "그는 서 있습니다."와 같은 상태) |
| 사용자 칭호 | `ply_titles`가 있으면 그 칭호(`player.c:952-954`) | 늘 직업·레벨 칭호(누구 선례) |
| 최면 수명 | `PCHARM`은 저장되는 플래그 | 전투상태 `charmedUntil`이라 재접속하면 꺼진다(PvP 매혹 스펙 D12) |
| ANSI 색 | 표지·체력·돈 줄마다 색 | 색 없음(누구 선례) |
| 레벨 128 목표치 | 건강·정보는 `<` 비교라 105,000,000 | 같다(`neededExpForDisplay`). 수련(`neededExp`, `<=`)의 190,000,000과 다르지만 원본도 두 곳이 다르다 |
| 빈 주문 효과 판정 | `strlen(str) == 15`(EUC-KR 바이트) | 효과 배열이 비었는지로 판정 — 결과 같다 |
| `%-20s` 직업 채움 | EUC-KR 바이트 폭 | `padLegacy`로 같은 폭(누구 W6과 같이 반쪽 글자는 생기지 않는다 — 직업 이름이 20바이트보다 짧다) |

### 3.8 테스트 전략

- **원본 대조 표 테스트** 새 `packages/client/src/components/describeStatusSheet.test.ts`(< 400): 행마다 `// command4.c:<줄>` 주석과 iconv 출력에서 옮긴 리터럴 기대 줄. 건강 4줄(H2·H5-H9), 정보 23줄(§3.4 표)을 고정 입력 하나씩으로 전체 문자열 대조. `ACTIVE_EFFECT_LABELS` 14개 순서·문구 단언.
- **표시 경계**(같은 파일): 상태 표지 0개·1개·5개 전부(이어진 표지 사이 공백 둘), 초인 `[향상치]`, 0값(hp 0/0·돈 0·경험치 0·숙련 0 → ` 0%`·110 → `110%`), 16자 넘는 `hp/hpmax`(채움 없이 그대로), 음수 방어력, 성향 세 구간과 good의 끝 공백·`악`/`선` 조합, 주문·효과 빈 배열 `없음.`, 주문 1개(`주문: 회복.`), 범위 밖 직업·종족 코드(`?`, 칭호 빈 문자열 — 기존 카탈로그 규칙).
- **서버 순수 함수** 새 `packages/server/src/info/statusSheet.test.ts`(< 300): `alignmentBand` 경계(−101·−100·100·101), `healthExpGauge`(초인 경험치 1억 미만 → 0, 일반 목표 초과 → 0), `activeEffectsFromFlags` 14비트 순서, `knownSpellNames`(빈 store, 0·55번, 56번 이상 비트 무시, 56개 전부 — iconv로 EUC-KR 정렬해 만든 리터럴과 대조, 모든 이름이 `가`-`힣`뿐인지 단언), `statusMarkers`. `HEALTH_MESSAGES.blind` 원문(:44).
- **표시용 경험치 목표** 새 `packages/shared/src/progression/expCurve.display.test.ts`(< 100): 레벨 1·127·128·129·200에서 `neededExpForDisplay`가 원본 식과 같고, 128에서만 `neededExp`와 다름을 단언.
- **핸들러** 새 `packages/server/src/ws/handlers/infoCommand.sheet.test.ts`(< 400, `infoCommand.testutil.ts` 사용): 건강 실명 거부(`correlationId` 반향, 다른 필드 없음), 각 표지(중독·벙어리·질병·은신은 상태 필드로, 최면은 `combatRegistry`의 `charmedUntil` — 0·과거·현재·미래), 잠력격발 중 hpMax +100, 착용 방어구·`PPROTE`의 `defense`, 자기 강화 기술 중 유효 능력치, 보따리 내용물이 든 `itemCount`와 `OWTLES` 무게, realm 값의 `realmProficiency`, 정보는 실명이어도 결과. 라이브·방 해석 실패 → `internal`.
- **property(bad_payload 없음)**: 새 `packages/client/src/commandLine/interpretCommandLine.sheet.property.test.ts`(< 80) — 임의 인자 줄 + `건강`/`점수`/`정보`의 결과가 늘 `kind:'command'`이고 `clientCommandSchema.safeParse` 성공이며 고정 프레임과 같다. 새 `packages/server/src/info/statusSheet.property.test.ts`(< 200) — 임의 hp·mp·경험치·레벨·직업·성향·주문 store·flags 조합에서 두 결과 조립이 `serverEventSchema`를 통과한다(fast-check, 핸들러 조립 함수를 직접 부른다).
- **스키마** 새 `packages/shared/src/protocol/infoSheetEvents.test.ts`(< 300): 두 명령의 최소형 통과·알 수 없는 키(`target` 등) 거부, 두 결과의 최소형 통과·음수 hp·튜플 길이·`effects` 열거 밖 값·`spells` 빈 이름 거부.
- **입력란** 새 `packages/client/src/commandLine/interpretInfoCommand.sheet.test.ts`(< 100): §3.5 표 전 행. `interpretCommandLine.test.ts` passthrough 행 교체(D12).
- **실소켓 통합 1개** 새 `packages/server/src/ws/infoSheetLiveWorld.integration.test.ts`(< 300, `infoLiveWorld.integration.test.ts` 모양): 주문 둘을 알고 보호 버프가 걸린 캐릭터가 `info:query{action:'health'}` → 결과 값(이름·hp·`defense`), `{action:'info', id}` → `spells` 정렬·`effects`·`itemCount`, 실명 상태로 `{action:'health', id}` → `error{rule_rejected, '당신은 눈이 멀어 있습니다!', correlationId}`.
- **회귀**: 동결 테스트 파일 diff 0 + 통과(§3.6).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 와이어 묶음 | `info:query`에 `action:'health'`·`'info'`(strict, `id?`만)를 더하고 `info:result`에 같은 action 결과 둘을 둔다(command-line-core-verbs D12 기본안 확정). 새 네임스페이스·명령 타입을 만들지 않는다 | info-commands D3("이후 정보 하위 토픽은 action만 늘린다")와 `commands.ts` 정보 명령 주석이 정한 확장 규칙이다. 라우터·deps 조립·클라이언트의 `info:result` 표시 등록(pre-wrap·transient·전투 로그)을 그대로 쓴다 |
| D2 문구 생성 위치 | 서버는 값과 정수 코드만 싣고 클라이언트가 원본 printf 형식으로 줄을 만든다. 판정 식(경험치 목표·성향 구간·효과 목록·주문 정렬·최면 만료)은 서버 순수 함수 | info-commands "문구는 클라이언트" 원칙과 W7(누구·사용자검색) 선례. 칭호·직업·종족 카탈로그가 이미 protocol 배럴에 있다. 판정을 서버에 두면 클라이언트는 표시 규칙만 시험한다 |
| D3 주문 목록 형태 | `spells`는 서버가 EUC-KR 바이트 순으로 정렬한 이름 배열. 주문 카탈로그를 클라이언트에 노출하지 않는다 | 정렬 순서가 원본 판정(`qsort strcmp`)이고, 카탈로그는 protocol 배럴 밖이라 노출하면 배럴(동결)을 바꿔야 한다. 이름은 아이템 이름처럼 데이터다 |
| D4 페이지 넘김 | 정보는 결과 1건, 로그 한 행으로 두 화면을 모두 그린다. 프롬프트 줄은 빼고 그 자리의 빈 줄들을 빈 줄 하나로 합친다. 중단(`.`)·`PREADI` 대기 상태를 만들지 않는다 | 웹 로그는 스크롤되므로 화면 길이 제한이 없다. 엔터 대기를 옮기면 composer 같은 입력 가로채기 상태가 하나 더 생기고 대기 중 다른 명령과의 순서 문제가 생긴다. 이벤트 한 건 = 로그 한 행(info-commands P4) |
| D5 스키마에 없는 값 | 캐릭터 스키마를 바꾸지 않는다. 포트에 출처가 있는 값은 서버가 싣는다 — 묘사는 빈 문자열(D6), 무기 숙련은 `UNPERSISTED_PROFICIENCY`(0). 출처가 전혀 없는 값은 와이어에 두지 않는다 — 접속시간 줄은 그리지 않고(누구 W4), 임무 줄은 0 갈래 문구로 고정한다 | 숙련 0은 전투가 실제로 쓰는 값이라 0%가 포트의 참값이고, 영속 필드가 생기면 서버만 바뀐다. 누적 접속 시간을 지금 채우려면 영속 필드와 저장 경로(save·flush)를 바꿔야 해 이 토픽 범위를 넘는다. 0분을 그리면 거짓 값이다. 임무 체계가 없으니 "달성한 임무가 없습니다"는 참이다. 두 값은 체계가 생길 때 필드·번호를 더한다 |
| D6 묘사와 #346의 경계 | 건강 결과에 `description` 필드를 두고 지금은 `''`를 싣는다. 묘사 영속 필드·설정 명령(`묘사`)·봐(`infoLook.ts`)와 건강 두 곳의 빈 문자열을 실제 값으로 바꾸는 일은 #346 몫이다 | 와이어 필드를 지금 두면 #346이 번호를 올리지 않고 서버만 바꾼다. 빈 묘사는 봐의 자신·사람 결과(info-commands L-D4)와 같은 상태라 두 명령이 어긋나지 않는다 |
| D7 최면 출처 | `InfoHandlerDeps`에 `combatRegistry`를 더해(시전 deps 같은 인스턴스) `charmedUntil !== 0 && charmedUntil >= now`로 판정한다. 전투상태가 없으면 false | 포트의 플레이어 매혹은 합성 flags가 아니라 전투상태에 있다(PvP 매혹 D12). 만료 규칙은 `isPlayerCharmRefused`와 같다. `assembleInfoDeps`가 `castDeps`에서 꺼내므로 `commandRegistryDeps.ts`·wiring은 그대로다 |
| D8 값 출처 단일화 | hp·mp 최대치는 `resolveEffective*Max`, 방어력은 `computeAc(buildStatContext)`, 무게·개수는 `carryState`·`purchaseInvCount`, 능력치는 `effectiveStatFromFlags`, 주술 숙련은 `mprofic`을 재사용한다. 새 식은 `neededExpForDisplay`·`alignmentBand`·`healthExpGauge`뿐이다 | 상태 패널·전투·줍기와 같은 수가 나와야 한다. 원본도 같은 필드(`hpmax`·`armor`·`weight_ply`)를 읽는다 |
| D9 경험치 목표 식 | 새 `neededExpForDisplay(level)`(`<` 비교)를 `expCurve.ts`에 두고 기존 `neededExp`(`<=`)는 그대로 둔다 | 원본 `health`·`info`(:80·:246)는 `level < MAXALVL`, 수련(`command7.c:590`)은 `level <= MAXALVL`이라 레벨 128에서 값이 다르다. 원시 `needed_exp` 표를 배럴에 노출하지 않는 기존 방침(`shared/src/index.ts:50-52`)을 지키려면 함수로 감싼다 |
| D10 와이어 번호 | `PROTOCOL_VERSION` = 브랜치 merge-base의 develop 값 + 1(이 문서 시점 develop 54. exit-prefix-go-command가 먼저 병합되면 56). 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다. 고칠 곳: `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`info-commands.md` | 우편 D11·게시판 D14·exit-prefix D13과 같은 규칙. 완료 기준은 숫자 대신 `BASE_V + 1`로 대조한다 |
| D11 입력란 | `HANDLERS`에 `['health', …]`·`['info', …]`를 `['whois', …]` 바로 뒤에 두고 `interpretInfoCommand`가 인자를 버린 고정 프레임을 돌려준다. 로컬 거부 없음 | 원본 두 함수는 인자를 읽지 않는다. 정보 동사 해석이 모인 모듈이다. 와이어가 받지 못하는 형태가 없으므로 command-line-verbs 로컬 거부 경계(필수 인자·서수 범위)에 해당하지 않는다 |
| D12 passthrough 테스트 행 | `interpretCommandLine.test.ts`의 `'정보'` 행을 `'*정보'`(DM 트랙 `dm_info`, 계속 passthrough)로 바꾸고 `'건강'` 행을 지운다. 토픽 브랜치는 exit-prefix-go-command 병합 뒤 develop에서 만든다. 먼저 만들었다면 develop 병합 때 그 PR의 `'문 가'` 삭제와 함께 두 행을 정리한다 (스펙 확정 시점 develop 9a33e9ce에는 exit-prefix-go-command가 이미 병합돼 `PROTOCOL_VERSION` 55이고 `'문 가'` 행도 지워졌다 — 이 토픽은 56으로 시작하며 그 충돌은 없다.) | 기존 단언은 #349 미이식을 고정한 것이라 이 토픽이 뒤집는다. 같은 표의 이웃 행을 두 토픽이 바꿔 git이 충돌로 본다. 표 자체의 의도(passthrough 사례 보존)는 `'*정보'`로 유지한다(command-line-core-verbs D17 선례) |
| D13 거부 원문 위치 | 건강 실명 문구는 새 `info/statusSheet.ts`의 `HEALTH_MESSAGES`에 둔다 | `info/messages.ts`는 병행 토픽이 같이 늘리는 충돌 지점이다(info-commands L-P6). 봐의 같은 문구(`LOOK_MESSAGES`, c2:57)와 원문 위치가 달라 상수를 공유하지 않는다 |
| D14 병행 토픽 경계 | §3.6 자리만 쓰고 기존 줄을 바꾸거나 지우지 않는다(D12 행 예외). 동결 파일 diff 0 | exit-prefix는 이동 항목 자리를, #343은 물건 명령 자리를 쓴다. 이 토픽은 정보 명령 항목(`whois`) 바로 뒤만 쓴다 |
| D15 기준 문서 | `info-commands.md`에 "건강·점수 (`health`)"·"정보 (`info`)" 절(값 표·줄 형식 표·차이 표), 모듈 표 4행, 와이어 계약 요약 4줄, H-D 결정 행을 더하고 제목·Scope 줄에 두 명령을 더한다. `command-line-verbs.md`는 #349 행 삭제·범위 문장 갱신, `transport-protocol.md`는 계약 줄·bump 이력만 | 정보 명령 계약·판정·표시의 단일 출처가 `info-commands.md`다. `transport-protocol.md`는 800줄을 넘어 계약 한 줄과 링크만 둔다 |
| D16 골든 fixture 없음 | 원본 줄 번호 대조 표·경계 테스트·property·실소켓 통합으로 고정한다 | 새 산술은 비교·뺄셈뿐이고 숙련·방어력·무게 식은 기존 모듈(골든·대조 테스트가 이미 있음)을 그대로 쓴다 |

## 5. Non-goals

- **행동 막대·상태 패널 버튼** — 두 명령은 입력란 전용이다. 상태 패널(`character:stats`)의 필드·표시는 바꾸지 않는다.
- **묘사 영속 필드·`묘사` 명령** — #346. 이 토픽은 와이어 필드만 두고 빈 문자열을 싣는다(D6).
- **누적 접속 시간·임무 체계·무기 숙련 영속** — 각자 체계가 생길 때 필드와 번호를 더한다(D5).
- **사용자 칭호(`칭호` 명령, `ply_titles`)** — #346.
- **DM `*정보`(`dm_info`)** — DM·빌더 명령 트랙.
- **엔터 대기 페이지 넘김·중단 경로** — D4.
- **ANSI 색 재현** — 누구 선례.

## 6. Open Questions

없음 — 와이어 형태(D1), 문구 위치(D2·D3), 페이지 넘김(D4), 스키마에 없는 값(D5·D6), 번호(D10)를 결정으로 닫았다.

## 7. Related Documents

- 기준 문서: `docs/specs/info-commands.md`(정보 명령 계약·판정·표시, W4·W7·L-D4·L-P6 선례), `docs/specs/command-line-verbs.md`(입력란 동사·남는 passthrough 표), `docs/specs/transport-protocol.md`, `docs/specs/character-flags.md`(P-flag 합성), `docs/specs/stats-core.md`(`computeAc`), `docs/specs/magic-progression.md`(`mprofic`·realm), `docs/specs/progression.md`(`neededExp`), `docs/specs/class-skills.md`(자기 강화 기술 능력치 가산), `docs/specs/items-equipment.md`(소지 무게·개수)
- 병행 토픽: exit-prefix-go-command(`feature/exit-prefix-go-command`, v55 예정 — `interpretCommandLine.test.ts`·`version.ts`·`transport-protocol.md` 공유), item-give-trade-burn-appraise(#343, 스펙 작성 중)
- 선행 스펙: `git show b69c55da:docs/topics/command-line-core-verbs/spec.md` D12
- 포트 코드: `packages/shared/src/protocol/commands.ts:395-427`, `packages/shared/src/protocol/infoEvents.ts`, `packages/server/src/ws/handlers/infoCommand.ts`, `packages/server/src/ws/infoDeps.ts`, `packages/server/src/ws/handlers/infoCommand.testutil.ts`, `packages/server/src/character/flags.ts`, `packages/server/src/combat/buildStatContext.ts`, `packages/server/src/combat/charmList.ts`, `packages/server/src/items/carryState.ts`, `packages/server/src/magic/mprofic.ts`, `packages/shared/src/progression/expCurve.ts`, `packages/shared/src/progression/maxResolvers.ts`, `packages/shared/src/magic/spellStore.ts`, `packages/shared/src/naming/characterLabels.ts`, `packages/client/src/commandLine/interpretInfoCommand.ts`, `packages/client/src/commandLine/interpretCommandLine.ts`, `packages/client/src/commandLine/oracleVerbTable.ts:101-103`, `packages/client/src/components/describeInfoEvent.ts`, `packages/client/src/components/legacyPad.ts`
- 원본(EUC-KR): `legacy/muhan/src/command4.c:30-108`(health), `command4.c:234-384`(info·info_2), `global.c:274-276`(명령표)·`:63-68`(`class_str`·`race_str`)·`:129-`(`needed_exp`), `player.c:947-961`(title_ply)·`:971-990`(compute_ac)·`:1071-1092`(weight_ply)·`:1120-1200`(profic)·`:1204-1261`(mprofic), `files1.c:90-110`(count_inv), `command7.c:590-593`(수련의 `<=` 비교), `mtype.h:135-145·390`
- 이슈: #349, #342, #346, #343, #206
