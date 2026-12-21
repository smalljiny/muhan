# 직업전환 — 수련장에서 직업 바꾸기 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #346 (partial)

> **Scope**: 이슈 #346 "성장·개인 설정 명령" 여덟 동사 가운데 **`직업전환`(원본 `change_class`, `legacy/muhan/src/command7.c:1111-1148`, 확정 `chg_class_main` `:1149-1174`, 예/아니오 대화 `change_class_ok` `:1175-1196`)** 하나만 옮긴다(첫 부분 스펙 §1.3 분할 표의 갈래 B). 수련장(RTRAIN) 방에서 그 방의 직업으로 바꾸고, 경험치 100,000을 빼고, 줄어든 경험치에 맞게 레벨을 내린다(레벨마다 기존 `downLevel`). 바뀌는 필드(`class`·`experience`·`level`·`stats`·`hpCurrent`·`mpCurrent`·`upDmg`)는 모두 캐릭터 스키마 v8에 있어 **저장 스키마를 바꾸지 않는다**(D2). 원본의 줄 입력 확인(PREADI)은 우편·게시판·대장간과 같은 **composer 갈래**가 맡고, 서버는 대화 상태 없이 확정 명령 때 게이트를 다시 본다(D6·D7). 영속·라이브 갱신은 연마와 같은 `commitRefreshedCharacter`(재조립 → register → `markCharacterDirty` 1회)다(D9). `PROTOCOL_VERSION`은 브랜치 merge-base의 develop 값 + 1이다(D12). 기준 문서는 첫 부분(item-rename-stone-memory)이 만드는 `docs/specs/growth-personal-commands.md`에 절을 더한다(D15, 병합 순서별 처리 포함).

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:197`에 `직업전환`→`change_class`가 있고 `interpretCommandLine.ts`의 `HANDLERS`에 행이 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md` 남는 passthrough 표의 #346 행에 `change_class`가 있다. 서버 핸들러·와이어 명령이 없다.

**명령 테이블**(`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`): `{ "직업전환", 86, change_class }`(:375). 다른 동사가 이 함수를 가리키지 않는다. `change_class`는 `cmnd` 인자를 읽지 않는다.

#### 1.1.1 원본 판정 표 — 진입(`change_class`, command7.c:1111-1148)

| # | 단계 | 줄 | 판정·동작 | 원문 |
|---|---|---|---|---|
| C1 | 실명 | :1119-1124 | `F_ISSET(ply, PBLIND)` — 빨간색으로 출력 | "당신은 눈이 멀어 직업전환을 할 수 없습니다!" |
| C2 | 수련장 | :1125-1128 | 방에 RTRAIN(3)이 없음 | "이 곳은 수련장이 아닙니다!" |
| C3 | 새 직업 계산 | :1129-1133 | `new_class = (bit4<<2 \| bit5<<1 \| bit6) + 1` — 방 비트 RTRAIN+1·+2·+3을 MSB부터 읽는다. 결과는 늘 1~8 | — |
| C4 | 직업 상한 | :1134-1137 | `class > 8`(무적 9·초인 10·운영자 11·관리자 12) | "당신은 직업전환을 할 수 없는 직업을 갖고 있습니다." |
| C5 | 같은 직업 | :1138-1141 | `new_class == class` | "직업전환을 하려면 자신이 수련하는곳에서는 할 수 없습니다." |
| C6 | 경험치 | :1142-1145 | `experience < 100000` | "직업전환을 하려면 경험치 10만이 필요합니다." |
| C7 | 확인 질문 | :1146 → :1181-1187 | 두 줄을 내고 PREADI를 켠 뒤 다음 입력 줄을 `change_class_ok(…, 2)`로 받는다 | "직업전환을 하려면 경험치 10만이 필요합니다." / "정말로 직업전환을 하시겠습니까?(예/아니오): " |

- 레벨·금화·성향·은신·전투·대기 검사가 없고 은신을 풀지 않는다. 방에 관찰자 통지가 없다.

#### 1.1.2 원본 판정 표 — 확인(`change_class_ok` case 2, :1188-1195)·확정(`chg_class_main`, :1149-1174)

| # | 단계 | 줄 | 판정·동작 | 원문 |
|---|---|---|---|---|
| K1 | 답 판정 | :1189-1190 | PREADI를 끄고 `strncmp(str, "예", 2)` — 원문 줄이 `예`(EUC-KR 2바이트)로 **시작**하면 확정(`예스`·`예아니오`도 확정) | — |
| K2 | 취소 | :1193-1194 | 그 밖(빈 줄·앞 공백 포함) | "직업전환이 되지 않았습니다" (마침표 없음) |
| K3 | 새 직업 재계산 | :1158-1162 | **지금 방**의 비트로 C3를 다시 계산한다. RTRAIN·C1·C4~C6을 **다시 보지 않는다** | — |
| K4 | 경험치 | :1163 | `experience -= 100000`(하한 없음) | — |
| K5 | 직업 | :1164 | `class = new_class` | — |
| K6 | 레벨 | :1165-1167 | `n = exp_to_lev(experience)`, `while(level > n) down_level(ply)` — 직업을 바꾼 **뒤** 내리므로 `down_level`은 새 직업의 `class_stats`·`level_cycle`을 쓴다 | — |
| K7 | 본인 | :1168 | | "당신의 직업이 전환되었습니다." |
| K8 | 패거리 명단 | :1169-1172 | PFAMIL이면 `edit_member(name, class, …)` | — |

- 금화를 쓰지 않는다(`goldneeded`·`expneeded`·`lv`는 선언만 있고 쓰이지 않는다).
- `down_level`(`player.c:820-848`)은 레벨당 `level--`, PUPDMG면 끄고 최대치 −100·`pdice` −5, 레벨 홀짝으로 `hpmax`/`mpmax`에서 새 직업의 `hp`/`mp` 증가분을 빼고 `hpcur = hpmax`·`mpcur = mpmax`(풀회복), 강등 전 레벨이 4의 배수면 `level_cycle[새 직업][(level-1)%10]`(여기 `level`은 `level--` 뒤의 값 — 포트 `downLevel`의 강등 전 `(gateLevel-2)%10`과 같은 인덱스)의 능력치를 1 뺀다.
- 원본 `hpmax`는 저장값이라, 레벨이 내려가지 않으면 옛 직업의 최대치가 다음 `up_level`의 닫힌 식 재계산(`player.c:806-813`)까지 남는다.

#### 1.1.3 실데이터 (`data/world/rooms.json` 2341방)

RTRAIN 방은 8개이고 각 방이 서로 다른 직업 하나를 가리킨다(C3 식, 직업 이름은 `characterLabels.ts` `CLASS_LABELS`).

| 방 | 이름 | 직업 |
|---|---|---|
| 1019 | 자객객잔 | 1 자객 |
| 1015 | 국술관 | 2 권법가 |
| 1036 | 영불사 | 3 불제자 |
| 1017 | 검무관 | 4 검사 |
| 1034 | 도선관 | 5 도술사 |
| 1053 | 연무관 | 6 무사 |
| 1038 | 포도청 | 7 포졸 |
| 1055 | 도귀당 | 8 도둑 |

경험치 곡선(`needed_exp`)에서 100,000은 레벨 37 문턱(`needed_exp[35]`)이다. `exp_to_lev`로 보면 경험치 100,000인 레벨 37 캐릭터는 전환 뒤 경험치 0·**레벨 1**이 되고, 120,000이면 25, 200,000이면 37, 1,000,000이면 61(62에서 1 내려감), 5,000,000이면 90(변화 없음)이다.

#### 1.1.4 포트 현황 (develop c51d316d, `PROTOCOL_VERSION` 62)

- **최대치는 저장하지 않는다.** `resolveHpMax`·`resolveMpMax`(`shared/src/progression/maxResolvers.ts`)가 `class`·`level` 닫힌 식(`computeHpMax`·`computeMpMax`, 원본 `up_level`의 재계산 식)으로 매번 파생하고, 잠력격발 활성이면 유효 최대치가 +100이다. 직업을 바꾸면 최대치는 그 자리에서 새 직업 식이 된다.
- **강등 함수가 있다.** `shared/src/progression/levelUp.ts` `downLevel(char, now)` — 강등 전 레벨이 4의 배수면 `level_cycle[char.class]` 능력치 −1, 활성 잠력격발 해제(원본 PUPDMG, progression D14), 새 최대치로 `hpCurrent`·`mpCurrent` 클램프(풀회복 아님, progression D4). 머리말이 "현재 프로덕션 호출처는 0건 … 호출처가 생기면(전직 등) 별도 작업 없이 원본과 맞는다"고 적었다. 전제 `level >= 2`.
- **레벨 역산이 있다.** `shared/src/progression/expCurve.ts` `expToLevel`(원본 `exp_to_lev`, `misc.c:472-481`).
- **수련 직업 비트 해석이 있다.** `server/src/progression/train.ts` `checkLocation`(모듈 내부)이 `(class-1)`의 비트 i를 방 비트 `RTRAIN+3-i`와 대조한다 — C3과 같은 사상이다. `RTRAIN`(3)은 export돼 있다.
- **연마 핸들러가 선례다.** `ws/handlers/train.ts` — 등록 전투상태 hp·mp를 얹은 입력(`applyVitals`) → `composeCharacterFlags`로 PBLIND 판정 → 결과 문서를 `commitRefreshedCharacter`(전투상태 재조립 → 라이브 register → `markCharacterDirty`)로 확정 → `character:stats` 덧붙임. deps(`TrainHandlerDeps`)는 `liveRegistry`·`resolveRoom`·`combatRegistry`·`markCharacterDirty`·`now`(+선택 `announce`)이고 `wiring.trainDeps`로 조립된다.
- **사망은 레벨을 내리지 않는다**(progression D7). 경험치를 `expFloor(level) = neededExp(level-2)`까지만 깎으므로 포트 캐릭터는 `expToLevel(experience) = level - 1`인 상태로 있을 수 있다.
- **직업은 라이브 표시 상태가 아니다.** `character:stats`에 `class`가 없고, 직업은 `누구`·`건강`·`정보`·입장 공지가 그때그때 라이브 문서에서 읽는다. 클라이언트에 직업별 UI가 없다.
- **착용 직업 제한(OCLSEL)은 착용 시점에만 본다**(`items/wear.ts` ⑨, `items/flags.ts` `classAllowed`). 이미 착용한 물건을 다시 검사하는 경로가 없다.
- **패거리는 이식되지 않았다**(`command-line-verbs.md` 남는 표의 family-marriage-follow 행). PFAMIL·`edit_member`가 없다.
- **composer**: `client/src/commandLine/composer.ts`(113줄)가 시작 이벤트 표·갈래 표를 두고 `mail`·`board`·`forge` 세 갈래가 있다. 대장간 갈래의 확인 단계가 `line.startsWith('예')`로 확정한다([smithy-forge.md](../../docs/specs/smithy-forge.md) §입력란·composer).

### 1.2 Purpose

입력란 `직업전환`이 원본 판정 순서·문구대로 동작하고, 확인 `예` 뒤 직업·경험치·레벨·능력치가 원본 식대로 바뀌며, 그 결과가 전투상태·라이브 문서에 바로 반영되고 저장돼 재접속 뒤에도 남게 한다.

### 1.3 Mergeable Unit Check

이 토픽은 #346 분할의 갈래 B 하나다(첫 부분 스펙 §1.3 후속 토픽 표 순서 2).

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 새 명령 두 개·이벤트 두 개·composer 갈래 하나를 더할 뿐이고 기존 명령 동작을 바꾸지 않는다. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 되돌리면 `직업전환`이 passthrough로 돌아간다. 이미 바뀐 캐릭터 문서는 스키마 안의 값(`class` 1~8)이라 그대로 읽힌다 |
| 다른 PR과 독립 | 된다. item-rename-stone-memory(#346 갈래 A, 구현 중)와 공유 파일 삽입 자리가 변경되지 않은 줄 둘 이상 떨어져 있다(§3.8). 겹치는 것은 `PROTOCOL_VERSION` 숫자(D12), `command-line-verbs.md` 남는 표 #346 행(두 토픽 모두 같은 줄을 고친다), 기준 문서 `growth-personal-commands.md`(D15)이고 나중에 병합하는 쪽이 푼다 |
| 결합 근거 | 목표 G1~G5는 하나의 의존 사슬이다 — 시작 명령(G1)은 composer 갈래(G4)가 없으면 쓸모없고, 확정 명령(G2)은 시작·composer 없이 입력란에서 닿지 않는다. 나누면 반쪽 대화가 배포된다 |

## 2. Goals

- **G1 진입 판정**: `직업전환`이 1.1.1 표 순서·문구대로 거부하거나, 통과하면 본인에게 확인 질문 두 줄을 보이고 composer 확인 갈래를 연다. 상태는 바뀌지 않는다.
- **G2 확정**: 확인 줄이 `예`로 시작하면 확정 명령 하나가 가고, 서버가 지금 방에서 진입 게이트를 다시 본 뒤 1.1.2 K3~K7대로 직업·경험치·레벨(·능력치·잠력격발)을 바꾸고 "당신의 직업이 전환되었습니다."와 갱신된 스탯을 보낸다. 그 밖의 줄은 클라이언트에서 "직업전환이 되지 않았습니다"로 끝난다.
- **G3 라이브·영속**: 결과 문서로 전투상태를 다시 조립하고(명중표·최대치가 새 직업 기준) 라이브 문서를 교체하고 `markCharacterDirty` 1회로 저장한다. 재접속 뒤에도 남는다. 저장 스키마는 바뀌지 않는다.
- **G4 와이어·입력란·composer·표시**: 명령 `progress:classChangeOpen`·`progress:classChange`, 이벤트 `progress:classChangeComposing`·`progress:classChanged`를 새 파일 두 개에 두고 `PROTOCOL_VERSION`을 merge-base develop + 1로 올린다. 입력란 동사, composer `classChange` 갈래, 표시 문구를 더한다.
- **G5 기준 문서**: `docs/specs/growth-personal-commands.md`에 직업전환 절을 두고(D15), `transport-protocol.md`·`command-line-verbs.md`·`progression.md`를 고친다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 (새 파일 줄 수 상한) | 내용 |
|---|---|---|
| 명령 스키마·문구 표 | 새 `packages/shared/src/protocol/classChangeCommands.ts`(< 90) | `classChangeOpenCommandSchema`·`classChangeCommandSchema`, `CLASS_CHANGE_TEXT`(원문 문구 단일 출처) |
| 이벤트 스키마 | 새 `packages/shared/src/protocol/classChangeEvents.ts`(< 50) | `classChangeComposingEventSchema`·`classChangedEventSchema` |
| 순수 판정·적용 | 새 `packages/server/src/progression/classChange.ts`(< 150) | `CLASS_CHANGE_EXP_COST`(100,000)·`CLASS_CHANGE_MAX_CLASS`(8), `trainingRoomClass(room)`, `judgeClassChange(char, room, flags)`, `applyClassChange(char, newClass, now)` |
| 핸들러 | 새 `packages/server/src/ws/handlers/classChange.ts`(< 170) | `ClassChangeHandlerDeps`, `createClassChangeHandler` — 두 타입을 한 팩토리가 가른다(forge 선례) |
| 등록 | `router.ts` `classChange?` 필드·등록 블록, `commandRegistryDeps.ts` 조립 1줄(`wiring.trainDeps` 참조 그대로) | — |
| 입력란 | `packages/client/src/commandLine/interpretCoreVerbCommand.ts`에 `'change_class'` 갈래, `interpretCommandLine.ts` `HANDLERS` 1행 | 인자 없는 동사(수련 선례) |
| composer 갈래 | 새 `packages/client/src/commandLine/composerClassChange.ts`(< 60), 표 등록은 `composer.ts` | `ClassChangeComposerState`·`startClassChangeComposer`·`classChangeComposerBranch` |
| 표시 | 새 `packages/client/src/components/describeClassChangeEvent.ts`(< 40) | 이벤트 2개 문구 |
| 기준 문서 | `docs/specs/growth-personal-commands.md` 절 추가(또는 생성, D15) | §5 |

### 3.2 와이어

```text
// classChangeCommands.ts — 둘 다 인자가 없다(progress:train 선례). 새 직업은 서버가 지금 방에서 정한다(D8)
progress:classChangeOpen { id? }   // 진입 판정 C1~C6, 통과하면 progress:classChangeComposing
progress:classChange     { id? }   // 확정 — C1~C6을 지금 방에서 다시 본 뒤 적용

// classChangeEvents.ts — 상태 이벤트라 correlationId 없음
progress:classChangeComposing {}   // 본인. composer classChange 갈래를 연다
progress:classChanged         {}   // 본인. 바뀐 수치는 뒤이은 character:stats가 싣는다
```

- 거부는 `error{rule_rejected, 원문, correlationId: id}` 1건이고 상태를 바꾸지 않는다.
- 확정 성공 응답 순서: `progress:classChanged` → `character:stats`(연마의 `progress:trained` → `character:stats` 선례). 직업 값은 싣지 않는다 — 클라이언트에 직업 라이브 상태가 없다(1.1.4).
- 분류 표: `CLEARS_TRANSIENT_ERROR`는 두 이벤트 모두 true(본인 조작 결과). `COMBAT_LOG_TYPES`는 둘 다 false.
- **번호**: `PROTOCOL_VERSION` = 브랜치 merge-base의 develop 값 + 1. develop이 앞서면 develop을 병합한 뒤 develop + 1로 다시 매긴다. 숫자는 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`에만 쓴다(이 스펙·기준 문서·`events.ts` 주석에는 쓰지 않는다). 재번호 때 `transport-protocol.md` 상단의 "직전 bump" 행은 "그 전 bump"로 내리고 새 "직전 bump" 행을 더하며, 이력 목록에 한 줄을 더한다.

### 3.3 순수 로직 — `progression/classChange.ts`

```text
trainingRoomClass(room: {flags: number[]}): number
  // C3: (hasFlag(RTRAIN+1)<<2 | hasFlag(RTRAIN+2)<<1 | hasFlag(RTRAIN+3)) + 1. RTRAIN 여부는 보지 않는다.

judgeClassChange(char, room, flags: string):
  | { ok: false, reason: 'blind'|'not-training-room'|'class-locked'|'same-class'|'insufficient-exp' }
  | { ok: true, newClass: 1..8 }
  // 순서 C1 → C2 → C4 → C5 → C6 (C3 계산은 C2 뒤)

applyClassChange(char, newClass, now): Character
  // K4·K5: { ...char, experience: char.experience - 100000, class: newClass }
  // K6:    n = expToLevel(experience); while (level > n) c = downLevel(c, now)
  // 마무리: hpCurrent·mpCurrent를 resolveEffectiveHpMax/MpMax(c, now)로 클램프(올리지 않는다)
```

- `judgeClassChange`는 입력을 바꾸지 않고, `applyClassChange`는 새 `Character`를 돌려준다(train·levelUp 선례). 마킹·register는 핸들러가 한다.
- `trainingRoomClass`는 `train.ts`의 `checkLocation`과 같은 사상이다. `train.ts`는 고치지 않고, 두 해석이 같다는 것을 property 테스트로 고정한다(§3.10).
- 강등 루프는 `level > n`에서만 돌므로 `downLevel`의 전제 `level >= 2`를 늘 만족한다(`n >= 1`).
- 레벨이 내려가지 않아도 최대치가 새 직업 식으로 바뀌므로 마무리 클램프가 필요하다. 활성 잠력격발이 남아 있으면(강등이 없었으면) 유효 최대치(+100) 기준으로 클램프해 보너스를 지우지 않는다.

### 3.4 서버 흐름 — `progress:classChangeOpen`

deps `ClassChangeHandlerDeps`는 `liveRegistry`(`get`·`register`)·`resolveRoom`(by-character)·`combatRegistry`·`markCharacterDirty`·`now`다 — `TrainHandlerDeps`에서 `announce`를 뺀 모양이고 `wiring.trainDeps`를 참조 그대로 쓴다(D10). `rng`·`releaseStealth`·`sendToRoom`·대기 저장소는 없다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | narrow → `now` 1회 → 라이브 조회(없으면 `error{internal}`) → 방 해석(없으면 `error{internal}`) | — |
| 1 | 입력 = 등록 전투상태가 있으면 `applyVitals(live.character, 등록 상태)`, 없으면 `live.character`. 플래그 = `composeCharacterFlags(입력, now)` | — |
| 2 | `judgeClassChange` 거부 → `error{rule_rejected, 원문}` 1건 | :1119-1145 |
| 3 | 통과 → 본인 `progress:classChangeComposing` 1건. 상태·마킹 불변 | :1146·:1181-1187 |

### 3.5 서버 흐름 — `progress:classChange`

| 단계 | 동작 | 원본 |
|---|---|---|
| 0~2 | `progress:classChangeOpen` 0~2단계를 지금 방·지금 문서로 다시 탄다(D7) | :1158-1162(재계산) |
| 3 | `applyClassChange(입력, newClass, now)` | :1163-1167 |
| 4 | `commitRefreshedCharacter(deps, live, 결과, now)` — 전투상태 재조립(던지면 라우터가 `error{internal}`로 격리, 문서·전투상태·대기열 불변) → 새 전투상태 hp·mp 동기 → 라이브 register → `markCharacterDirty` 1회 | — |
| 5 | 본인 `[progress:classChanged, characterStatsEvent(결과, now)]` | :1168 |

- 은신을 풀지 않고 `world:room`·관찰자 통지·전 서버 공지를 보내지 않는다(원본에 없다).
- 착용 물건은 그대로 둔다(D11). 주문 지식(`spells`)·계열 숙련(`realm`)·자기 강화 기술 상태(`selfBuffs`)·일일 카운터·금화·성향은 바꾸지 않는다(원본이 건드리지 않는다).

### 3.6 입력란·composer

**입력란** — `interpretCoreVerbCommand('change_class', parsed)`가 인자와 무관하게 `progress:classChangeOpen`을 보낸다(원본이 `cmnd`를 읽지 않는다, 수련·도망 선례). 로컬 거부가 없다. `HANDLERS` 행은 `['train', …]` 바로 뒤.

**composer `classChange` 갈래**(`composerClassChange.ts`) — 상태 `{kind: 'classChange'}` 하나(단계 없음).

| 상태 | 입력 줄 | effect | 다음 |
|---|---|---|---|
| idle | `progress:classChangeComposing` 수신 | — | `classChange` |
| `classChange` | `예`로 시작(`line.startsWith('예')`, 앞 공백 없이 — 원본 `strncmp(str,"예",2)`) | send `progress:classChange{}` | idle |
| `classChange` | 그 밖(빈 줄·` 예` 포함) | notice "직업전환이 되지 않았습니다" | idle |

- 자리표시는 `": "`(원본 프롬프트 끝), hint는 `''`다 — 질문 두 줄은 `progress:classChangeComposing` 이벤트 로그 행에 한 번 나온다(대장간 종류 질문 선례, smithy-forge R2-1).
- 새 시작 이벤트가 진행 중 갈래를 덮고, 연결·세션 단계·캐릭터가 바뀌면 idle로 돌아가며, 활성 중 줄은 별칭·대기열·해석을 거치지 않는다 — `useComposer` 공통 규칙이다([mail.md](../../docs/specs/mail.md) §composer 계약). `useComposer.ts`·`App.tsx`는 바꾸지 않는다.
- `composer.ts` 변경은 `ComposerState` 합집합 1항, `ComposerStartType` 1항, `COMPOSER_START_TABLE` 1행, `COMPOSER_BRANCHES` 1행, import·재노출 각 1줄, 머리 주석 1줄이다.

### 3.7 표시 (`describeClassChangeEvent.ts`)

원문의 앞뒤 `\n`과 프롬프트 끝 `": "`는 버리고 두 줄은 공백 하나로 잇는다(incinerate·forge 선례).

| 이벤트 | 문구 |
|---|---|
| `progress:classChangeComposing` | `직업전환을 하려면 경험치 10만이 필요합니다. 정말로 직업전환을 하시겠습니까?(예/아니오)` |
| `progress:classChanged` | `당신의 직업이 전환되었습니다.` |

거부 원문 5개(C1·C2·C4·C5·C6), 확인 질문 두 줄, 취소 문구, 성공 문구의 단일 출처는 shared `CLASS_CHANGE_TEXT`다. 서버 거부 문구 사상은 `Record<reason, string>`로 빠짐없이 강제한다(연마 `REJECT_MESSAGES` 선례). 원본의 빨간색(ANSI)은 옮기지 않는다(연마 실명 문구 선례).

### 3.8 공유 파일 자리·동결·줄 수

이 토픽은 아래 자리에 항목 추가만 한다(수정으로 적은 줄 제외). 모든 자리는 item-rename-stone-memory(#346 갈래 A)의 삽입 지점(제련(#345) 항목 바로 뒤, 입력란 `ply_aliases` 분기 뒤·`HANDLERS` 끝)과 변경되지 않은 줄 둘 이상 떨어져 있다. 행 번호는 develop c51d316d 기준이다.

| 파일 | 이 토픽 자리 | item-rename-stone-memory 자리 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | import: `import * as boardCommands …`(:20) 바로 뒤 1줄. union: 끝 `boardCommands.boardDeleteCommandSchema,`(:741) 바로 뒤 주석 1줄 + 2줄 | import `forgeCommands`(:26) 뒤, union `forgeMakeCommandSchema,`(:565) 뒤 |
| `packages/shared/src/protocol/events.ts` | import: `import * as skillEvents …`(:53) 바로 뒤 1줄. union: 끝 `boardEvents.boardObservedEventSchema,`(:730) 바로 뒤 주석 1줄 + 2줄 | import `forgeEvents`(:57) 뒤, union `forgeObservedEventSchema,`(:635) 뒤 |
| `packages/shared/src/protocol/index.ts` | 파일 끝 `} from './boardEvents.js'`(:356) 뒤 새 export 블록 2개 | `} from './forgeEvents.js'`(:242) 뒤 |
| `packages/shared/src/protocol/version.ts` | `PROTOCOL_VERSION` 수정 1줄 + 이력 주석 | 같은 줄(번호 경합, D12) |
| `packages/server/src/ws/router.ts` | import: `createTrainHandler`(:6) 바로 뒤 2줄. 필드: `readonly train?`(:150) 바로 뒤 주석 + 필드. 등록: `progress:train` 블록(:257-259) 바로 뒤 새 `if (deps?.classChange …)` 블록 | import `ForgeHandlerDeps`(:51) 뒤, 필드 `forge?`(:175) 뒤, 등록 `forge` 블록(:327-331) 뒤 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 조립: `train: …`(:88) 바로 뒤 1줄(`classChange: wiring.trainDeps,`). import 없음 | import `assembleForgeDeps`(:10) 뒤, 조립 `forge:`(:108) 뒤 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | `HANDLERS`: `['train', …]`(:112) 바로 뒤 1행. import 없음 | import `interpretTeachCommand`(:36) 뒤, `ply_aliases` 분기(:160) 뒤, `HANDLERS` 끝 `['del_board', …]`(:130) 뒤 |
| `packages/client/src/commandLine/interpretCoreVerbCommand.ts` | `CoreVerbHandler` 합집합에 `'change_class'`, switch `case 'train'` 뒤 2줄, 머리 주석 "인자 없는 동사" 목록 1줄 | 건드리지 않음 |
| `packages/client/src/commandLine/composer.ts` | §3.6 마지막 항목 | 건드리지 않음(동결) |
| `packages/client/src/components/describeEvent.ts` | import: `describeAccountEvent`(:155) 바로 뒤 1줄. 분기: `progress:trained` 블록(:242-244) 바로 뒤 2줄 | import `describeForgeEvent`(:161) 뒤, 분기 `forgeText`(:257-258) 뒤 |
| `packages/client/src/transport/errorLifetime.ts` | `'progress:taught': true,`(:45) 바로 뒤 주석 1줄 + 2행 | `'forge:observed': false,`(:78) 뒤 |
| `packages/client/src/components/combatLogFilter.ts` | `'progress:teachObserved': false,`(:127) 바로 뒤 주석 1줄 + 2행 | `'forge:observed': false,`(:150) 뒤 |
| `packages/client/src/transport/errorLifetime.test.ts` | `CLEARING_TYPES`의 `'progress:taught',`(:36) 바로 뒤 2행 | `forge:*` 근처 |
| `packages/client/src/components/combatLogFilter.test.ts` | `EXPECTED` `'progress:teachObserved': false,`(:98) 바로 뒤 2행, `FIXTURES` `'progress:trained'` 블록 뒤(`'progress:studied'` 앞) 2행 | `EXPECTED` `forge:observed`(:119) 뒤, `FIXTURES` `forge:observed`(:552) 뒤 |
| `packages/shared/src/progression/levelUp.ts` | `downLevel` JSDoc의 "현재 프로덕션 호출처는 0건" 두 줄을 직업전환 호출처로 고친다(주석만) | 건드리지 않음 |

**동결 파일(merge-base 대비 diff 0)**: `packages/shared/src/schema/character.ts`, `packages/server/src/repo/characterBackfill.ts`, `packages/shared/src/progression/`의 `levelUp.ts` 밖 전부(`expCurve.ts`·`maxResolvers.ts`·`tables.ts`·`upDmg.ts`·`prestige.ts`), `packages/shared/src/stats/**`, `packages/server/src/progression/train.ts`·`death.ts`, `packages/server/src/ws/handlers/train.ts`, `commitRefreshedCharacter.ts`, `refreshCombatState.ts`, `characterStatsEvent.ts`, `liveWorldWiring.ts`·`liveWorldWiringBundle.ts`, `packages/server/src/combat/**`, `packages/server/src/character/flags.ts`, `packages/server/src/world/hexFlags.ts`·`door.ts`, `packages/server/src/items/**`, `packages/server/src/save/**`, `packages/client/src/commandLine/composerMail.ts`·`composerBoard.ts`·`composerForge.ts`·`useComposer.ts`·`oracleVerbTable.ts`·`tokenizeCommandLine.ts`, `packages/client/src/App.tsx`, `packages/client/src/components/EventLog.tsx`, `packages/client/src/transport/wsClient.ts`, `packages/shared/src/naming/**`, item-rename-stone-memory의 새 파일 전부(`renameRemember*`), `data/world/**`, `docs/specs/save-policy.md`(D9).

기존 테스트 파일 수정은 버전 숫자 단언(`version.test.ts`·`index.test.ts`), 이벤트 타입을 망라하는 표 테스트(`errorLifetime.test.ts` `CLEARING_TYPES`, `combatLogFilter.test.ts` `EXPECTED`·`FIXTURES` 두 표), 입력란 동사 표 테스트에 `직업전환` 행 추가만 허용하고, 수정한 파일과 사유를 PR 본문에 적는다.

**기존 파일 줄 수 상한**(B = merge-base 줄 수, 착수 때 다시 잰다. 아래 B는 develop c51d316d 값, 코드 상한 800):

| 파일 | B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 747 | B + 4 |
| `packages/shared/src/protocol/events.ts` | 755 | B + 4 |
| `packages/shared/src/protocol/index.ts` | 356 | B + 16 |
| `packages/shared/src/protocol/version.ts` | 73 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | 13·129 | B + 0(숫자 수정) |
| `packages/shared/src/progression/levelUp.ts` | 89 | B + 1 |
| `packages/server/src/ws/router.ts` | 521 | B + 8 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 135 | B + 2 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 163 | B + 1 |
| `packages/client/src/commandLine/interpretCoreVerbCommand.ts` | 102 | B + 6 |
| `packages/client/src/commandLine/composer.ts` | 113 | B + 12 |
| `packages/client/src/components/describeEvent.ts` | 724 | B + 3 |
| `packages/client/src/transport/errorLifetime.ts` | 268 | B + 3 |
| `packages/client/src/components/combatLogFilter.ts` | 185 | B + 3 |
| `packages/client/src/transport/errorLifetime.test.ts` | 237 | B + 2 |
| `packages/client/src/components/combatLogFilter.test.ts` | 626 | B + 4(`EXPECTED` 2행 + `FIXTURES` 2행) |
| `docs/specs/transport-protocol.md` | 935 | B + 8 |
| `docs/specs/command-line-verbs.md` | 187 | B + 2 |
| `docs/specs/progression.md` | 실측 | B + 2 |

item-rename-stone-memory와 합친 최대치(그 토픽 브랜치 실측 증가 + 이 표 상한): `commands.ts` 755, `events.ts` 765, `describeEvent.ts` 730, `router.ts` 538 — 모두 800 아래다. 새 파일은 모두 400줄 미만이다(§3.1 상한, 테스트 파일 포함).

### 3.9 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 확정 때 게이트 | 다시 보지 않는다. 대화 중 소환 등으로 수련장 밖에 있으면 RTRAIN 없는 방 비트로 직업 1(자객)이 되고, 경험치가 줄었으면 음수가 된다 | C1~C6을 지금 방·문서로 다시 보고 거부한다(D7). 새 직업은 원본처럼 지금 방에서 다시 계산한다(D8) |
| 대화 중 다른 행동 | PREADI 동안 명령을 받지 않는다 | 입력란은 composer가 잡지만 행동 막대·방 패널 버튼은 composer를 거치지 않는다(대장간과 같다) |
| 최대 체력·도력 | 저장값. 강등 때 새 직업 증가분을 빼고, 강등이 없으면 옛 직업 최대치가 다음 레벨업까지 남는다 | `class`·`level` 닫힌 식이라 그 자리에서 새 직업 식이 된다(D3). 원본도 다음 `up_level`에서 같은 식으로 다시 맞추므로 도착점이 같다 |
| 강등 회복 | `down_level`이 체력·도력을 최대치로 채운다 | `downLevel`은 새 최대치로 클램프만 한다(progression D4). 강등이 없어도 새 최대치로 클램프한다 |
| 미뤄진 강등 | 사망이 `down_level`로 레벨을 맞춰 두므로 `level == exp_to_lev(exp)` | 사망이 레벨을 유지해(progression D7) `expToLevel(exp) = level-1`일 수 있다. 전환이 원본 식(`while level > n`)을 그대로 쓰므로 그 1레벨도 함께 내려간다 |
| 패거리 명단 | PFAMIL이면 `edit_member`로 직업 갱신 | 패거리 미이식이라 생략(D13) |
| 확인 질문 줄 | 두 줄 + 프롬프트 `": "` | 이벤트 로그 한 행(두 문장을 공백으로 잇고 `": "`는 입력란 자리표시) |
| 색 | 실명 거부가 빨간색 | 색 없음 |

### 3.10 테스트 계획

**원본 줄 번호 대조 표**(`it.each`, 행마다 원본 줄을 이름에 넣는다 — 서버 순수 함수·핸들러 각각):

| 행 | 원본 | 입력·상태 | 기대 |
|---|---|---|---|
| C1 | :1119-1124 | 실명(PBLIND) 검사 4·방 1015·경험치 200,000 | "당신은 눈이 멀어 직업전환을 할 수 없습니다!" — 실명이 수련장 판정보다 먼저(비수련장에서도 실명 문구) |
| C2 | :1125-1128 | 방 1001(광장), 실명 아님 | "이 곳은 수련장이 아닙니다!" |
| C3 | :1129-1133 | 실데이터 RTRAIN 8방 | 1.1.3 표의 직업 |
| C4 | :1134-1137 | 무적(9)·초인(10)·운영자(11)·관리자(12) in 1015 | "당신은 직업전환을 할 수 없는 직업을 갖고 있습니다." — 같은 직업 판정보다 먼저 |
| C5 | :1138-1141 | 권법가(2) in 1015 | "직업전환을 하려면 자신이 수련하는곳에서는 할 수 없습니다." — 경험치 판정보다 먼저(경험치 0이어도 이 문구) |
| C6 | :1142-1145 | 경험치 99,999 / 100,000 | 거부 "직업전환을 하려면 경험치 10만이 필요합니다." / 통과 |
| C7 | :1146·:1181-1187 | 통과 | `progress:classChangeComposing` 1건, register·마킹 0회 |
| K1 | :1190 | composer `예`·`예스`·`예아니오`·` 예`·`아니오`·`` | send / send / send / 취소 / 취소 / 취소 |
| K2 | :1193-1194 | composer 취소 | notice "직업전환이 되지 않았습니다", 송신 0 |
| K3 | :1158-1162 | 확정 직전 방을 1017로 바꿈(검사 4, 원래 2로 열었음) | 새 직업 4 |
| K4·K6 | :1163-1167 | 레벨 37·경험치 100,000·검사 → 1015 | 경험치 0·레벨 1·직업 2 |
| K6 | :1165-1167 | 레벨 62·경험치 1,000,000 / 레벨 90·경험치 5,000,000 | 레벨 61 / 90(변화 없음) |
| K6 능력치 | player.c:842-847 | 레벨 40→37(강등 전 40이 4의 배수) | `level_cycle[새 직업][(40-2)%10]` 능력치 −1, 옛 직업 표가 아님 |
| K6 잠력격발 | player.c:826-831 | 활성 잠력격발 + 강등 1회 / 강등 0회 | 해제 / 유지(유효 최대치 +100 유지) |
| K7 | :1168 | 성공 | `[progress:classChanged, character:stats]` 순서, stats의 `hpMax`·`mpMax`가 새 직업 식 |
| 재검사 | (포트) | 열고 나서 실명·방 이동·경험치 감소 | 확정이 C1·C2·C6 원문으로 거부, 상태 불변 |

**경계**: 경험치 99,999·100,000·100,001, 레벨 1(강등 없음, `downLevel` 미호출)·2, `expToLevel(exp-100000) = level`·`level-1`, hp가 새 최대치보다 큼·작음, 등록 전투상태 있음·없음(전투상태 hp가 문서보다 낮을 때 입력이 전투상태 값), 잠력격발 만료 경계(`until == now`).

**fast-check property**:
- server `trainingRoomClass`: 임의 방 플래그 배열과 직업 1~8에 대해 "RTRAIN이 있고 `trainingRoomClass(room) === class`"이면 `train()`이 `class-mismatch`·`not-training-room`으로 거부하지 않고, 아니면 둘 중 하나로 거부한다(수련 해석과 같은 사상).
- server `applyClassChange`: 임의 캐릭터(직업 1~8, 레벨 1~100, 경험치 ≥ 100,000)·새 직업에 대해 `class === newClass`, `experience === old - 100000`, `level === min(old.level, expToLevel(experience))`, 능력치 합 감소량 = 건너간 4의 배수 레벨 중 `level_cycle[newClass]` 슬롯이 0이 아닌 수, `hpCurrent ≤ resolveEffectiveHpMax(결과, now)`(mp 대칭), 그 밖 필드는 참조까지 같다(`stats`·`hpCurrent`·`mpCurrent`·`upDmg`·`level`·`class`·`experience` 제외).
- server 핸들러: 임의 상태에 대해 거부면 register·마킹·전투상태 등록 0회, 성공이면 register 1회·`markCharacterDirty` 1회이고 마킹된 문서가 응답 `character:stats`의 원천 문서와 같다.
- client composer: 임의 문자열 줄에 대해 `startsWith('예')`면 effect가 `send progress:classChange` 하나, 아니면 notice 하나이고 둘 다 idle로 끝나며, send의 command는 `clientCommandSchema`를 통과한다.

**실데이터**(`classChange.realData.test.ts`): RTRAIN 방이 정확히 8개이고 1.1.3 표(방 번호 → 직업)와 같으며 직업 1~8이 한 번씩 나온다.

**마킹 순서**(`classChange.markOrder.test.ts`): 전투상태 재조립 → register → `markCharacterDirty` 1회, 객체 마킹 0회. 재조립이 던지면 register·마킹 0회.

**실소켓 통합**(`classChangeLiveWorld.integration.test.ts`, Mongo 하네스 `mongoSocketHarness.testutil.ts` — 동결, 인자 변경 없음, `trainUpDmgLiveWorld.integration.test.ts` 선례): ① 검사(4)·레벨 37·경험치 100,000 캐릭터가 방 1015에서 `progress:classChangeOpen` → `progress:classChangeComposing` → `progress:classChange` → `progress:classChanged`·`character:stats`(레벨 1·경험치 0) 순서 → 같은 세션 `progress:train`이 권법가 수련장 1015에서 직업 불일치로 거부되지 않음(라이브 반영) → 연결을 닫고 저장 문서의 `class` 2·`level` 1·`experience` 0 → 재접속 진입 스탯이 같은 값. ② 방 1017(검무관)에서 같은 캐릭터 → C5 문구, 저장 문서 불변. ③ `progress:classChange`를 열지 않고 바로 보내도 게이트를 탄다(조작 프레임).

**라우터·입력란·표시**: `router.classChange.test.ts`(필드가 있을 때만 두 타입 등록), `commandRegistryDeps` 테스트(`classChange`가 `wiring.trainDeps`와 같은 참조), `interpretCoreVerbCommand.test.ts`(`직업전환`·`아무거나 직업전환` → `progress:classChangeOpen`), `composerClassChange.test.ts`·`.property.test.ts`, `describeClassChangeEvent.test.ts`(두 문구 원문 고정), `classChangeCommands.test.ts`·`classChangeEvents.test.ts`(strict 형태, 여분 키 거부).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | #346 갈래 B(직업전환) 하나만 옮긴다. 향상·칭호·칭호삭제·묘사·메모는 첫 부분 스펙 §1.3 후속 표대로 따로 간다 | 첫 부분 스펙의 분할 그대로다. 직업전환만 스키마 변경 없이 캐릭터 문서를 바꾼다 |
| D2 스키마 | 캐릭터 저장 스키마를 바꾸지 않는다. `schemaVersion` 불변, backfill 없음 | 바뀌는 `class`·`experience`·`level`·`stats`·`hpCurrent`·`mpCurrent`·`upDmg`가 모두 v8 필드다. `class`는 `z.int()`라 결과 1~8을 그대로 받는다 |
| D3 최대치(첫 부분 §1.3 B①) | 원본의 저장 `hpmax` 증감을 재현하지 않고 닫힌 식(`resolveHpMax`·`resolveMpMax`)이 새 직업 기준으로 바로 계산하게 둔다 | 포트는 최대치를 저장하지 않는다(maxResolvers D2). 원본 `up_level`도 매 레벨업마다 같은 닫힌 식으로 다시 맞추므로(`player.c:806-813`) 도착점이 같고, 차이는 "다음 레벨업 전까지 옛 직업 최대치"라는 과도 상태뿐이다. 이를 재현하려면 최대치 저장 필드가 필요해 D2를 깬다 |
| D4 강등 | `expToLevel(experience)`보다 높은 동안 기존 `downLevel(char, now)`을 반복한다. 직업을 먼저 바꾸고 내린다 | 원본 K5·K6 순서 그대로라 능력치 감소가 새 직업 `level_cycle`을 쓴다. `downLevel`은 이 호출처를 위해 이미 원본(PUPDMG 해제 포함)과 맞춰져 있다 |
| D5 현재 체력·도력 | 강등이 있으면 `downLevel`의 클램프, 마지막에 새 유효 최대치로 한 번 더 클램프한다. 올리지 않는다 | 포트 레벨 변화의 공통 규칙(progression D4 — 재생이 채운다)이다. 강등 없이 최대치만 줄어도 `hpCurrent ≤ 최대치` 불변식을 지킨다. 활성 잠력격발이 남으면 유효 최대치 기준이라 보너스를 지우지 않는다 |
| D6 확인 대화 이식 | composer `classChange` 갈래: `progress:classChangeOpen` → `progress:classChangeComposing` → 확인 줄이 `예`로 시작하면 `progress:classChange` 하나. 서버는 대화 상태를 갖지 않는다. 확인 인자 방식(`직업전환 예` 한 줄, 또는 `progress:classChange{confirm}`)은 쓰지 않는다 | 원본은 판정을 먼저 하고 질문을 **다음 입력 줄**로 받는다(PREADI). 포트의 PREADI 대응이 composer다(우편·게시판·대장간 선례). 한 줄 확인 인자는 원본에 없는 입력 형태이고, 경험치가 모자란 사람에게 질문 전에 거부하는 순서(C6 → C7)를 지키려면 어차피 진입 명령이 따로 있어야 한다 |
| D7 확정 재검사 | `progress:classChange`가 C1·C2·C4·C5·C6을 지금 상태로 다시 보고 같은 원문으로 거부한다 | 원본은 다시 보지 않아 대화 중 이동·사망 때 직업 1·음수 경험치가 생긴다(1.1.2 K3·K4). 포트는 행동 막대로 대화 중 이동할 수 있고 조작 프레임도 막아야 한다(smithy-forge D4·게시판 D5 선례). 정상 흐름의 결과는 원본과 같다 |
| D8 새 직업 결정 위치 | 확정 명령에 직업을 싣지 않고 서버가 확정 시점 방에서 `trainingRoomClass`로 정한다 | 원본도 확정 때 지금 방에서 다시 계산한다(:1158-1162). 와이어에 직업을 받으면 조작 프레임으로 다른 직업을 고를 수 있다 |
| D9 영속·라이브 | `commitRefreshedCharacter`(전투상태 재조립 → hp·mp 동기 → register → `markCharacterDirty` 1회). `save-policy.md`는 고치지 않는다 | 연마와 같은 캐릭터 한 문서 경로다. 명중표·최대치·무게 한도가 직업에서 파생되므로 전투상태 재조립이 필요하다. 캐릭터 1회 마킹은 연마처럼 별도 마킹 순서 행이 필요 없고, 같은 표에 item-rename-stone-memory가 행을 더하므로 건드리지 않아 충돌을 피한다 |
| D10 deps | `ClassChangeHandlerDeps`(`liveRegistry`·`resolveRoom`·`combatRegistry`·`markCharacterDirty`·`now`)를 핸들러 파일에 두고 `commandRegistryDeps.ts`가 `wiring.trainDeps`를 참조 그대로 싣는다. `rng`·대기·`releaseStealth`·`sendToRoom`·`announce`는 없다 | 연마와 같은 원재료다. 새 deps 조립 파일이 필요 없다. 원본에 무작위·관찰자·공지·은신 해제가 없다 |
| D11 착용 물건 직업 제한(OCLSEL) | 착용·무장·쥔 물건을 그대로 둔다. 다시 검사하거나 벗기지 않는다 | 원본이 검사하지 않고, 포트도 직업 제한을 착용 시점에만 본다(`wear.ts`). 다음에 벗었다 다시 입으면 새 직업으로 판정된다 |
| D12 번호 | `PROTOCOL_VERSION` = merge-base develop + 1(지금은 62 + 1). item-rename-stone-memory도 같은 수를 쓰고 있어 나중에 병합하는 쪽이 develop + 1로 다시 매긴다. 재번호 때 `transport-protocol.md`의 "직전 bump" 행을 "그 전 bump"로 내리고 새 행과 이력 줄을 더한다 | 줘·태워·검색 추적·제련·엿봐 훔쳐와 같은 규칙이다 |
| D13 패거리 명단 | `edit_member`(PFAMIL)를 옮기지 않는다(첫 부분 §1.3 B④) | 패거리가 이식되지 않아 갱신할 명단이 없다. 패거리 토픽(family-marriage-follow)이 명단을 만들 때 직업을 라이브 문서에서 읽으면 따로 갱신할 필요가 없다 — 기준 문서 §후속 자리에 적는다 |
| D14 와이어 이름 | 명령 `progress:classChangeOpen`·`progress:classChange`, 이벤트 `progress:classChangeComposing`·`progress:classChanged`. 새 파일 `classChangeCommands.ts`·`classChangeEvents.ts` | 레벨·경험치를 바꾸는 성장 명령이라 연마(`progress:train`)와 같은 네임스페이스다. 열기·확정·허락 이벤트의 짝은 대장간(`forge:open`·`forge:make`·`forge:composing`) 선례다. `commands.ts`·`events.ts`가 800줄 상한에 가까워 새 파일에 둔다 |
| D15 기준 문서 | `docs/specs/growth-personal-commands.md`(#346 전체 기준 문서, item-rename-stone-memory D15)에 §직업전환 절을 더하고 §후속 표의 갈래 B 행을 "이식됨"으로 고친다. 문서 단계 착수 때 develop에 이 파일이 **있으면** 절만 더하고, **없으면** 첫 부분 D15의 머리(제목·범위 문단·§후속 자리 표)와 §직업전환 절만으로 새로 만든다 — 그 경우 나중에 병합하는 item-rename-stone-memory가 add/add 충돌을 풀며 두 절을 합친다 | 이슈 하나에 기준 문서 하나(thief-search-skills D15 선례). 두 토픽 병합 순서가 정해져 있지 않아 문서 단계에서 develop 상태로 고른다 |
| D16 입력란 | `interpretCoreVerbCommand`에 `'change_class'` 갈래를 더하고 `HANDLERS`에 `['train', …]` 바로 뒤 1행. 인자는 버리고 로컬 거부는 없다 | 원본이 `cmnd`를 읽지 않는 인자 없는 동사다(수련·도망·잠력격발 선례). 새 해석 파일·import가 필요 없고 공유 파일 변경이 1행이다 |
| D17 확인 판정 | `line.startsWith('예')`(앞 공백 없이, 원문 줄). 빈 줄도 취소 | 원본 `strncmp(str,"예",2)`와 같고 대장간 확인 단계와 같은 규칙이다 |
| D18 문구 | 원문 그대로 — 취소 문구의 마침표 없음, C5의 띄어쓰기("수련하는곳에서는"), 확인 질문 앞 줄이 C6 거부 문구와 같은 문장인 것까지 | 완료 기준이 "원본 판정·문구"다 |

## 5. Non-goals

- 향상·칭호·칭호삭제·묘사·메모(첫 부분 스펙 §1.3 후속 토픽). 명명·기억은 item-rename-stone-memory.
- 패거리 명단 갱신(`edit_member`) — 패거리 미이식(D13).
- 원본 저장 `hpmax`의 과도 상태 재현(D3), 강등 풀회복(D5).
- 사망 시 레벨 강등(progression D7) 변경 — 이 토픽은 사망 경로를 바꾸지 않는다.
- 착용 물건 재검사·자동 벗기(D11), 주문 지식·계열 숙련·자기 강화 기술 상태 정리.
- 직업전환 비용(금화) — 원본에 없다.
- 행동 막대·메뉴 버튼(#62), composer 초안 보존, 직업 값의 라이브 표시 이벤트.
- 연마(`train.ts`)의 직업 비트 해석을 새 헬퍼로 바꾸는 리팩터 — 동결하고 property로 같음만 고정한다.

## 6. Open Questions

없음. 작성 중 나온 질문은 결정으로 닫았다.

- 최대치가 새 직업 식으로 바로 바뀌는 차이를 받아들이는가(첫 부분 §1.3 B①) → 받아들인다(D3).
- 수련장 직업 비트 해석을 연마와 같은 헬퍼로 쓰는가(B②) → 새 순수 함수로 두고 연마와 같은 사상임을 property로 고정한다. `train.ts`는 동결(§3.3·§3.8·§5).
- 확인을 composer로 옮기고 확정에서 게이트를 다시 보는가(B③) → 그렇다(D6·D7).
- 패거리 명단을 생략하는가(B④) → 생략한다(D13).
- 확정 명령에 직업을 싣는가 → 싣지 않는다(D8).
- 착용 직업 제한을 다시 보는가 → 보지 않는다(D11).
- 마킹 순서 표를 고치는가 → 고치지 않는다(D9).
- 기준 문서가 develop에 없을 때 → 머리와 절만으로 만든다(D15).

## 7. Related Documents

- 원본: `legacy/muhan/src/command7.c:1110-1196`(`change_class`·`chg_class_main`·`change_class_ok`), `player.c:770-848`(`up_level`·`down_level`), `misc.c:472-481`(`exp_to_lev`), `global.c:375`(동사), `global.c:63·78·129`(`class_str`·`level_cycle`·`needed_exp`), `mtype.h:94-105`(직업 번호)·`:307`(RTRAIN)·`:374`(PREADI)·`:400`(PFAMIL), `io.c:290-501`(PREADI 입력 경로)
- 첫 부분 스펙: `git show b22bf353:docs/topics/item-rename-stone-memory/spec.md` §1.3(분할 표·갈래 B 먼저 정할 점)·§3.8(공유 파일 자리)·D15(기준 문서)
- [`docs/specs/progression.md`](../../docs/specs/progression.md) — `downLevel`·D4(현재치 클램프)·D7(사망 레벨 유지)·D14(잠력격발 해제), 수련 직업 비트, 승급
- [`docs/specs/smithy-forge.md`](../../docs/specs/smithy-forge.md) — composer 갈래·확정 재검사(D2·D4)·`예` 확인 단계·두 줄 잇기
- [`docs/specs/mail.md`](../../docs/specs/mail.md) §composer 계약 — 갈래 추가 자리, `useComposer` 공통 규칙
- [`docs/specs/help-welcome.md`](../../docs/specs/help-welcome.md)·[`docs/specs/thief-search-skills.md`](../../docs/specs/thief-search-skills.md) — 최근 기준 문서 형식, 이슈 하나 기준 문서 하나
- [`docs/specs/transport-protocol.md`](../../docs/specs/transport-protocol.md) — 와이어 명령·이벤트·번호 이력
- [`docs/specs/command-line-verbs.md`](../../docs/specs/command-line-verbs.md) — 인자 없는 동사 표, 남는 passthrough 표
- [`docs/specs/save-policy.md`](../../docs/specs/save-policy.md) — 캐릭터 전체 스냅샷 마킹 규칙
- [`docs/specs/items-equipment.md`](../../docs/specs/items-equipment.md) — 착용 직업 제한(OCLSEL)
- 이슈 #346, #62(메뉴·초안), 병행 토픽 item-rename-stone-memory(#346 갈래 A)
