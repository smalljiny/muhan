# 향상 — 초인의 체력·도력·능력치 구입 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #346 (partial)

> **Scope**: 원본 `향상`(`buy_states`, `legacy/muhan/src/command11.c:942-1105`) 한 명령. 초인(CARETAKER, 직업 10)이 경험치 1억 초과분과 금화로 최대 체력·최대 도력을 영구히 올리거나 능력치 다섯 중 하나를 1 올린다. 최대 체력·도력의 영구 가산분을 담는 캐릭터 선택 필드 두 개, 초인 최대치 resolver의 가산, 와이어 명령 1·이벤트 1·전 서버 공지 kind 1, 입력란·표시 연결을 다룬다. 이 토픽이 #346의 마지막 갈래(C)다.

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:251`에 `향상`→`buy_states`가 있고 `interpretCommandLine.ts`의 `HANDLERS`에 행이 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md:147`의 남는 passthrough 표 #346 행에 `buy_states`(향상)만 남아 있다. 명령 테이블은 `{ "향상", 149, buy_states }`(`global.c:432`)이고, 동사 해석은 접두 일치라 `향`은 앞 항목 `향로`(`move`, `global.c:206`)로 풀린다 — `향상`은 두 글자를 다 쳐야 한다(포트 `resolveVerb.ts`와 같다).

**주석 정정**: 기준 문서 §후속 자리는 이 갈래를 "영구 가산분 필드(스키마 변경), 범위 가장 큼"으로 적었다. 원본을 읽은 결과 바꾸는 필드는 `hpmax`·`mpmax`·능력치 다섯·`experience`·`gold`뿐이고, 포트에서 저장되지 않는 것은 최대 체력·도력 둘이다. 포트 초인은 수련 금지(`train.ts:154`, 원본 `command7.c:538-549`)·직업전환 잠금(C4)이라 레벨이 127에 고정되므로 가산분이 레벨업·강등·직업전환과 만나지 않는다. 범위는 예상보다 작다(§1.1.4).

토픽 이름은 기준 문서 §후속 표의 안 `caretaker-stat-boost` 대신 `stat-upgrade-purchase`를 쓴다.

#### 1.1.1 원본 판정 표 — `buy_states`(command11.c:942-1105, EUC-KR)

판정은 위에서 아래 순서다. `amt = (experience - 100000000L) / 1000000L`(C 정수 나눗셈, 0 쪽 절단).

| # | 원본 | 판정·동작 | 원문 |
|---|---|---|---|
| U1 | :951-954 | `class != CARETAKER(10)` — 인자 판정보다 먼저 | "초인만이 가능합니다." |
| U2 | :956-959 | `cmnd->num < 2`(인자 없음) | "\"체력\" 과 \"도력\" 중 어느 것을 올리시려고요?" (원문 그대로 `"체력" 과 "도력" 중 …`) |
| U3 | :961-966 | `amt < 1`(경험치 1억 1백만 미만) | "당신의 경험치로는 능력치 향상을 할 수 없습니다." |
| U4 | :968-971 | `gold < amt * 1000000` — **능력치 갈래에도** 적용 | "당신이 가진 돈으로는 능력치 향상을 할 수 없습니다." |
| U5 | :973-977 | `str[1] == "체력"` 이고 `hpmax >= 2000 && level < 128` | "더이상은 체력을 올릴수 없습니다." |
| U6 | :978-989 | 체력 구입: `experience -= amt*1e6`, `gold -= amt*1e6`, 증가량 = `2·amt + Σ_{i<amt}(mrand(0,3) + 1) − 1`, `hpmax += 증가량`, `hpcur = hpmax`(상한 `MIN(2000)`은 주석 처리돼 넘어선다) | — |
| U7 | :993-997 | `str[1] == "도력"` 이고 `mpmax >= 2000 && level < 128` | "더이상은 도력을 올릴수 없습니다." |
| U8 | :998-1009 | 도력 구입: U6과 같은 식으로 `mpmax`, `mpcur = mpmax` | — |
| U9 | :1012-1016 외 4갈래 | `str[1]`이 `힘`·`민첩`·`맷집`·`지식`·`신앙심`이고 `experience - 1e8 < 2,000,000` | "당신의 경험치로는 능력치를 올릴수 없습니다." |
| U10 | :1017-1020 외 | 그 능력치 `> 44` | "더이상 올릴수 없는 능력치입니다." |
| U11 | :1021-1026 외 | `experience -= 2,000,000`, `gold -= 1,000,000`, 능력치 `++`, `mrand(0,1)`이 참이면 `hpmax += 4` 아니면 `mpmax += 3`(현재치는 채우지 않는다) | — |
| U12 | :1094-1097 | 그 밖의 단어 — U3·U4 **뒤에** 판정 | "어떤 능력치를 올리시려고요?" |
| U13 | :1098-1100 | 성공 뒤 `ndice = 4`, `sdice = 4`, PUPDMG가 아니면 `pdice = 4` | — |
| U14 | :1101 | `broadcast_all` — 본인 포함 접속자 전원(`io.c:926-940`) | "\n### <이름>님의 능력치가 향상이 되었습니다!" |
| U15 | :1102 | 본인 | "\n축하합니다! 당신의 능력치가 올랐습니다!" |

- 능력치 갈래 순서(:1011-1092)는 `힘`(strength) → `민첩`(dexterity) → `맷집`(constitution) → `지식`(intelligence) → `신앙심`(piety)이고 다섯 갈래의 판정·비용·문구가 같다. `strcmp` 정확 일치라 `체`·`힘센` 같은 단어는 U12다.
- 실명·은신·전투·대기·방 판정이 없다. 은신을 풀지 않는다. 확인 대화가 없다(PREADI 없음).
- `amt`가 클수록 체력·도력 갈래는 1억 초과 경험치를 백만 단위로 **전부** 쓴다(남는 경험치는 1억 + 백만 미만). 양을 고르는 인자가 없다.
- 능력치 갈래의 비용은 금화 1,000,000이지만 U4 때문에 `amt × 1,000,000`(최소 2,000,000) 이상을 가져야 한다.

#### 1.1.2 원본 최대치의 수명

- 원본 `hpmax`는 저장 필드다. 승급이 초인을 `hpmax = 800`·`mpmax = 600`으로 만든다(`command7.c:620-621`). 향상은 그 위에 더한다.
- 잠력격발(PUPDMG)은 `hpmax += 100`으로 켜지고 꺼질 때 뺀다(`command7.c:557-563`, `player.c:823-829`). 그래서 U5·U7의 `hpmax`는 잠력격발 중이면 +100을 포함하고, U6의 `hpcur = hpmax`도 +100 포함값이다. 무적 이상(직업 9~)은 잠력격발을 쓸 수 있다(`combat/upDmg.ts:8`).
- 자기 강화 기술은 능력치를 직접 더하고 뺀다(`command9.c:123·182·295·414`, `player.c:376`). U10의 `> 44` 비교는 기술 가산이 들어간 값이다.
- `up_level`은 4의 배수 레벨에서 최대치를 닫힌 식으로 다시 계산해 가산분을 지운다(`player.c:806-811`). 그러나 원본 초인은 수련이 금지돼 있어(`command7.c:538-549`, 옛 `hpmax += 10` 수련은 주석 처리) 이 경로를 타지 않는다.

#### 1.1.3 포트 현황 (develop 566142bd, `PROTOCOL_VERSION` 66)

- 캐릭터 스키마 v8(`packages/shared/src/schema/character.ts` 220줄, `z.strictObject`). 선택 필드를 backfill·버전 변경 없이 더한 선례가 여섯 번 있다 — 성격 플래그(character-flags D2), `upDmg`, `selfBuffs`, `trapPrepare`, `aliases`(command-aliases D14), `title`·`description`(커밋 5ffcba49, growth-personal-commands §칭호·묘사 결정). 마지막으로 버전을 올린 것은 v7→v8(커밋 67f5270a, 성향 범위 제약 + `backfillCharacterV8`이 범위 밖 값을 0으로 되돌림) — 기존 값이 새 스키마를 통과하지 못할 때만 올렸다.
- 최대 체력·도력은 저장하지 않는다. `progression/maxResolvers.ts`의 `resolveHpMax`·`resolveMpMax`(초인은 800·600 고정, 그 밖은 닫힌 식)가 단일 소비 지점이고, 유효 최대치 `resolveEffectiveHpMax`·`resolveEffectiveMpMax`가 잠력격발 +100을 더한다. 서버 소비처(재생·DoT·사망·치유·`character:stats`·건강·봐·자동 도주·잠력격발·직업전환·승급·레벨업)는 모두 캐릭터 문서 전체를 넘긴다(`grep resolve(Effective)?(Hp|Mp)Max\(` 비테스트 21곳 확인).
- 초인은 레벨 127 고정이다 — 수련 거부 `caretaker-forbidden`(`train.ts:154`), 직업전환 거부 C4(`class-locked`), 사망은 레벨을 유지한다(progression.md). 그래서 U5·U7의 `level < 128`은 포트에서 늘 참이다.
- 능력치는 영속 `stats` 5-튜플(`StatIndex` 힘·민첩·맷집·지식·신앙심)이고 유효 능력치는 `effectiveStatsAt(char, now)`(base + 활성 자기 강화 기술)다.
- 플레이어 주사위는 저장 필드가 없고 전투 상태 변환이 직업에서 정한다(`prestige.ts` 머리말 "초인의 4d4+4"). U13은 초인에게 이미 그 값이라 포트에서 할 일이 없다.
- 전 서버 공지는 `chat:notice`(`protocol/chatEvents.ts` kind 판별 union: arrived·departed·died·levelUp·prestige)와 `createWorldAnnouncer`(`ws/worldNotice.ts`)다. 수련 핸들러가 `announce(event, 본인 제외)` 뒤 본인 응답 끝에 같은 공지를 싣는다.
- 굴림 seam은 `WorldMrand`(`world/worldRng.ts`, `[min,max]` 양끝 포함)이고 부팅의 `defaultCombatRng`를 넘긴다(`hideWiring.ts` 선례).
- 캐릭터 한 문서를 바꾸는 명령의 확정은 `commitRefreshedCharacter`(재조립 → register → `markCharacterDirty` 1회)다(직업전환·수련).
- 마킹 스냅샷 키 인벤토리 가드: `packages/server/src/world/markCharacterDirty.test.ts:547-593` `EXPECTED_KEYS`(스칼라 필드는 이 목록만 고친다).

#### 1.1.4 가산분이 기존 계산에 닿는 곳

| 경로 | 초인에게 일어나는가 | 이 토픽의 처리 |
|---|---|---|
| 레벨업(`levelUp.ts`)·수련(`train.ts`)·승급 | 없음 — 초인 수련 금지. 승급은 무적 → 초인 한 번이고 그때 가산분은 없다 | 바꾸지 않는다(동결) |
| 강등(`downLevel`)·직업전환(`classChange.ts`) | 없음 — 직업전환 C4가 초인을 거부, 사망은 레벨 유지 | 바꾸지 않는다(동결) |
| 재생·DoT·사망 부활·치유·잠력격발 켜기/만료·건강·봐·`character:stats`·자동 도주 | 있음 | `resolveHpMax`·`resolveMpMax` 초인 갈래가 가산분을 더하면 문서 전체를 넘기는 모든 소비처가 그대로 따른다. 소비처 코드는 바꾸지 않는다 |

### 1.2 Purpose

입력란 `<단어> 향상`이 원본 판정 순서·문구대로 동작하고, 초인이 산 최대 체력·도력·능력치가 저장돼 재접속·재시작 뒤에도 남으며, 성공이 전 서버 공지로 보인다. 이 PR로 #346의 여덟 동사가 모두 이식된다.

### 1.3 Mergeable Unit Check

#### #346 갈래 상태

| 갈래 | 동사 | 상태 |
|---|---|---|
| A 명명·기억 | 명명, 기억 | 완료(PR #377, PROTOCOL 63) |
| B 직업전환 | 직업전환 | 완료(PR #379, PROTOCOL 64) |
| D 칭호·묘사 | 칭호, 칭호삭제, 묘사 | 완료(PR #383, PROTOCOL 65) |
| E 메모 | 메모 | 완료(PR #385, PROTOCOL 66) |
| **C 향상(이 토픽)** | 향상 | 이 스펙 |

#### 목표와 결합 근거

목표는 G1(판정·적용), G2(저장 필드·최대치 가산), G3(입력란·공지·표시)이다. 셋은 의존 사슬이다 — G2 없이 G1의 체력·도력 구입은 저장할 곳이 없고, G3 없이 G1은 입력란에서 닿을 수 없다(버튼도 없다). G2만 먼저 병합하면 쓰는 코드가 없는 필드가 생긴다. 한 단위로 둔다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 새 명령 하나·이벤트 하나·공지 kind 하나를 더하고, 가산분이 없는 캐릭터의 최대치는 바이트 단위로 같다. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 단, 되돌린 빌드의 strict `characterSchema`는 모르는 키 `hpMaxBonus`·`mpMaxBonus`를 거부하므로 배포 **전에** `$unset`한다(§3.9). 산 능력치(`stats`)는 기존 필드라 남는다 |
| 다른 PR과 독립 | 된다. 병행 `name-invisible-char-hardening`(#304·#378·#384)과 겹치는 것은 `growth-personal-commands.md`의 다른 절과 (그 토픽이 번호를 올릴 경우) `PROTOCOL_VERSION`뿐이다(§3.8). 이 토픽은 `chatText.ts`·자유 텍스트 경로를 건드리지 않는다 |

## 2. Goals

- G1 `향상`: U1~U15 판정 순서·비용·증가량·문구를 원문 그대로 재현한다. 판정 입력은 유효 최대치(잠력격발 포함)·유효 능력치(자기 강화 기술 포함)다.
- G2 최대 체력·도력 가산분을 캐릭터 선택 필드 `hpMaxBonus`·`mpMaxBonus`에 저장하고 초인의 기본 최대치(800·600)에 더한다. `schemaVersion` 8 유지, backfill 없음. 가산분이 없는 캐릭터와 초인이 아닌 캐릭터의 최대치는 그대로다.
- G3 입력란 `<단어> 향상`이 와이어 명령을 보내고, 성공은 본인에게 공지·축하 문구, 다른 접속자에게 공지로 보인다. 정상 입력란 줄은 `bad_payload`를 만들지 않는다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 새/수정 |
|---|---|---|
| 원문 문구 표 `STAT_UPGRADE_TEXT`, 단어 열거 `statUpgradeTargetSchema`(`hp`·`mp`·`strength`·`dexterity`·`constitution`·`intelligence`·`piety`·`unknown`), 단어 → 열거 표 `STAT_UPGRADE_WORDS`, 명령 스키마 `statUpgradeCommandSchema` | `packages/shared/src/protocol/statUpgradeCommands.ts` | 새(< 90줄) |
| 이벤트 스키마 `statUpgradedEventSchema` | `packages/shared/src/protocol/statUpgradeEvents.ts` | 새(< 30줄) |
| 공지 kind `statUpgrade` | `packages/shared/src/protocol/chatEvents.ts` — `prestige` variant 뒤 | 수정(+4) |
| 저장 필드 `hpMaxBonus`·`mpMaxBonus` | `packages/shared/src/schema/character.ts` — `description` 뒤 | 수정(+4) |
| 초인 최대치 가산 | `packages/shared/src/progression/maxResolvers.ts` — `resolveHpMax`·`resolveMpMax` 초인 갈래와 `Pick` 타입 | 수정(+≤8) |
| 순수 판정·적용 `judgeStatUpgrade`·`applyStatUpgrade`, 상수 | `packages/server/src/progression/statUpgrade.ts` | 새(< 170줄) |
| 핸들러 `createStatUpgradeHandler`·`StatUpgradeHandlerDeps` | `packages/server/src/ws/handlers/statUpgrade.ts` | 새(< 140줄) |
| deps 조립 `assembleStatUpgradeDeps(trainDeps, castDeps)` — 수련 deps 참조 + 공지 송신기 + `mrand: defaultCombatRng` | `packages/server/src/ws/statUpgradeDeps.ts` | 새(< 40줄) |
| 등록 | `router.ts` 선택 묶음 `statUpgrade?`(있을 때만 등록), `commandRegistryDeps.ts` 조립 1줄 | 수정 |
| 입력란 `interpretStatUpgradeCommand(parsed)` | `packages/client/src/commandLine/interpretStatUpgradeCommand.ts` | 새(< 40줄) |
| 표시 `describeStatUpgradeEvent` | `packages/client/src/components/describeStatUpgradeEvent.ts` | 새(< 30줄) |
| 공지 문구 | `packages/client/src/components/describeSocialEvent.ts` `describeNotice` 케이스 1개 | 수정(+2) |

### 3.2 저장 필드

```ts
// character.ts — description 뒤
// 최대 체력·도력 영구 가산분(선택) — 원본 향상(buy_states)이 저장 hpmax·mpmax에 더한 양. 초인 기본 최대치(800·600)에 더한다.
// 키 부재 = 0. 줄어드는 경로가 없어 $set만으로 충분하다. backfill·schemaVersion bump 없음.
hpMaxBonus: z.int().min(0).optional(),
mpMaxBonus: z.int().min(0).optional(),
```

- 두 스칼라라 `snapshotCharacter` 복사 목록을 바꾸지 않고 `markCharacterDirty.test.ts` `EXPECTED_KEYS`에 두 키만 더한다(칭호·묘사 선례). `characterPatchSchema`는 `partial()` 파생이라 고칠 것이 없다.
- 저장 스키마는 정수·하한만 본다. 상한을 두지 않는다 — 원본도 상한이 없고(:986 `MIN` 주석 처리), 상한을 두면 이미 산 값이 읽기에서 거부될 수 있다(#338 교훈).

```ts
// maxResolvers.ts — 초인 갈래만 바뀐다
export function resolveHpMax(char: Pick<Character, 'class' | 'level' | 'hpMaxBonus'>): number {
  if (char.class === CARETAKER) return CARETAKER_HP_MAX + (char.hpMaxBonus ?? 0)
  return computeHpMax(closedFormContext(char.class, char.level))
}
// resolveMpMax 대칭. resolveEffectiveHpMax·Mp의 Pick에도 'hpMaxBonus'·'mpMaxBonus'를 더한다.
```

- `hpMaxBonus`는 선택 키라 `Pick`에 넣어도 `{ class, level }` 리터럴을 넘기는 기존 테스트가 그대로 컴파일된다.
- 초인이 아닌 직업에는 더하지 않는다(D3).

### 3.3 와이어

```text
progress:statUpgrade  { target?, id? }   // target: statUpgradeTargetSchema. 키 부재 = 인자 없음(U2)
progress:statUpgraded {}                  // 본인 상태 이벤트(correlationId 없음), 문구는 U15
chat:notice { notice: { kind: 'statUpgrade', name } }   // U14
```

- 클라이언트가 첫 인자 단어를 열거로 바꿔 보낸다(`체력`→`hp`, `도력`→`mp`, `힘`→`strength`, `민첩`→`dexterity`, `맷집`→`constitution`, `지식`→`intelligence`, `신앙심`→`piety`, 그 밖→`unknown`). 자유 텍스트가 와이어에 없어 이름 금지 문자·공백 경로가 생기지 않는다. `unknown`을 서버로 보내는 이유는 U12가 U3·U4 **뒤**라 거부 문구를 서버가 골라야 하기 때문이다.
- 거부는 `error{rule_rejected, 원문, correlationId: id}` 1건이고 상태·굴림·마킹이 없다. 라이브 미등록은 `error{internal}`.
- 성공 응답 순서: 본인 `[chat:notice{statUpgrade}, progress:statUpgraded, character:stats]`(U14 → U15). 다른 접속자에게는 `announce(공지, 본인 제외)`.
- 클라이언트 분류: `CLEARS_TRANSIENT_ERROR` `progress:statUpgraded` true, `COMBAT_LOG_TYPES` false, 스트림 채널 `game`(희소 표 기본값 — `streamChannel.ts`는 바꾸지 않는다). 공지는 기존 `chat:notice` 분류(`notice` 채널)를 그대로 탄다.
- 판별 union variant 둘(명령·이벤트)과 공지 kind 하나를 더해 `PROTOCOL_VERSION`을 66 → 67로 올린다(D12).

### 3.4 순수 규칙 — `progression/statUpgrade.ts`

```text
STAT_UPGRADE_EXP_FLOOR = 100_000_000   STAT_UPGRADE_UNIT = 1_000_000
STAT_UPGRADE_VITAL_CAP = 2000          STAT_UPGRADE_VITAL_CAP_LEVEL = 128
STAT_UPGRADE_STAT_CAP = 44             STAT_UPGRADE_STAT_EXP_COST = 2_000_000
STAT_UPGRADE_STAT_GOLD_COST = 1_000_000 STAT_UPGRADE_STAT_HP = 4  STAT_UPGRADE_STAT_MP = 3

judgeStatUpgrade(char, target | undefined, now)
  → { ok: false, reason: 'not-caretaker' | 'missing-target' | 'insufficient-exp' | 'insufficient-gold'
                        | 'hp-capped' | 'mp-capped' | 'stat-insufficient-exp' | 'stat-capped' | 'unknown-target' }
  | { ok: true, kind: 'vital', vital: 'hp' | 'mp', units }      // units = amt
  | { ok: true, kind: 'stat', index: StatIndex }
applyStatUpgrade(char, judgement, mrand, now) → Character
```

- 판정 순서 U1 → U2 → U3 → U4 → (target 갈래) U5/U7 · U9 → U10 · U12. `units = Math.trunc((experience − 1e8) / 1e6)`.
- U5·U7은 `resolveEffectiveHpMax(char, now) >= 2000 && level < 128`(잠력격발 중 +100 포함 — 원본 저장 `hpmax`와 같은 값). U10은 `effectiveStatsAt(char, now)[index] > 44`.
- 체력·도력 적용: `experience −= units·1e6`, `gold −= units·1e6`, `gain = 2·units − 1 + Σ_{i<units}(mrand(0,3) + 1)`(굴림 `units`회, 순서대로), 가산분 += gain, 그 현재치 = 새 **유효** 최대치(U6 `hpcur = hpmax`). 다른 현재치는 그대로다.
- 능력치 적용: `experience −= 2e6`, `gold −= 1e6`, `stats[index] + 1`(새 튜플), `mrand(0,1) === 1`이면 `hpMaxBonus += 4` 아니면 `mpMaxBonus += 3`. 현재치는 바꾸지 않는다(U11).
- 입력을 바꾸지 않고 새 `Character`를 돌려준다. 거부 판정은 굴림을 호출하지 않는다. 마킹·register는 핸들러가 한다.
- U13(주사위)은 옮기지 않는다 — 포트 주사위는 직업에서 파생되고 초인은 이미 4·4·4다(D9).

### 3.5 서버 흐름 — `createStatUpgradeHandler`

deps `StatUpgradeHandlerDeps` = `TrainHandlerDeps`(`liveRegistry`·`resolveRoom`·`combatRegistry`·`markCharacterDirty`·`now`·`announce`) + `mrand: WorldMrand`. `resolveRoom`은 쓰지 않지만 수련 deps를 참조 그대로 싣기 위해 타입에 남는다(직업전환 선례는 `announce`를 뺀 같은 묶음).

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | `now` 1회 → 라이브 조회(없으면 `error{internal}`) | — |
| 1 | 입력 = 등록 전투상태가 있으면 `applyVitals(live.character, 등록 상태)`, 없으면 `live.character` | — |
| 2 | `judgeStatUpgrade(입력, command.target, now)` 거부 → `error{rule_rejected, 원문}` 1건 | :951-1097 |
| 3 | `applyStatUpgrade(입력, 판정, deps.mrand, now)` | :978-1092 |
| 4 | `commitRefreshedCharacter(deps, live, 결과, now)` — 재조립(능력치·최대치가 바뀐다) → register → `markCharacterDirty` 1회. 던지면 라우터가 `error{internal}`로 격리, 문서 불변 | — |
| 5 | `deps.announce?.(공지, 본인 id)` — 확정 뒤, 수신자 단위 격리 | :1101 |
| 6 | 본인 `[공지, progress:statUpgraded, characterStatsEvent(결과, now)]` | :1101-1102 |

은신은 풀지 않고 방 관찰자 통지는 없다. 마킹은 캐릭터 문서 1회라 `save-policy.md` 마킹 순서 표에 행을 두지 않는다(수련·직업전환과 같다).

### 3.6 입력란 (`interpretStatUpgradeCommand.ts`)

- `HANDLERS`에 `['buy_states', (parsed) => interpretStatUpgradeCommand(parsed)]`.
- 첫 인자가 없으면 `progress:statUpgrade{}`(target 키 없음), 있으면 `parsed.args[0].word`를 `STAT_UPGRADE_WORDS`로 열거화(없으면 `unknown`)해 `{ target }`. 둘째 이후 인자·서수·동사 값은 버린다(원본은 `str[1]`만 읽는다).
- **로컬 거부가 없다.** 인자 없음(U2)도 서버로 보낸다 — 원본은 직업(U1)을 먼저 보므로 초인이 아닌 사람은 인자 없이 쳐도 "초인만이 가능합니다."를 받아야 한다.
- 토크나이저는 ASCII만 소문자화하므로 한글 단어는 원문 그대로 비교된다.

### 3.7 표시

- `describeStatUpgradeEvent`: `progress:statUpgraded` → "축하합니다! 당신의 능력치가 올랐습니다!"(앞 줄바꿈 버림).
- `describeSocialEvent.ts` `describeNotice`: `case 'statUpgrade': return \`### ${notice.name}님의 능력치가 향상이 되었습니다!\``(앞 줄바꿈 버림, `prestige` 케이스 바로 뒤). `switch`가 kind 전수라 누락은 컴파일 오류다.
- 거부 원문 9개·성공·공지 문구의 단일 출처는 `STAT_UPGRADE_TEXT`이고, 서버 거부 사유 → 문구 사상은 `Record`로 빠짐없이 강제한다. 공지 문구는 클라이언트 `describeNotice` 안에 두고(기존 kind 관례) `STAT_UPGRADE_TEXT.notice` 템플릿과 같은지 테스트가 고정한다.
- 최대치·능력치 변화는 `character:stats`가 상태 막대·건강 화면에 이미 반영한다. 새 표시 자리는 없다.

### 3.8 공유 파일 자리·동결·줄 수

공유 파일 삽입 자리는 **메모(offline-memo-notes) 항목 바로 뒤**다. 사전순 표(`streamChannel.test.ts` `EXPECTED`)는 사전순 자리에 둔다. 행 번호는 develop 566142bd 실측이고 착수 때 다시 잰다.

| 파일 | 이 토픽 자리 |
|---|---|
| `packages/shared/src/protocol/commands.ts` | import `memoWriteCommandSchema`(:30) 뒤 1줄, union `memoWriteCommandSchema,`(:574) 뒤 주석 1 + 1줄 |
| `packages/shared/src/protocol/events.ts` | import `memoEvents`(:61) 뒤 1줄, union `memoDeliveredEventSchema,`(:645) 뒤 주석 1 + 1줄 |
| `packages/shared/src/protocol/index.ts` | `export { memoViewSchema, … } from './memoEvents.js'`(:271) 뒤 export 블록 둘 |
| `packages/shared/src/protocol/chatEvents.ts` | `prestige` variant(:188-191) 뒤 4줄 |
| `packages/shared/src/protocol/version.ts` | 이력 주석 67 문단 + `PROTOCOL_VERSION = 67` |
| `packages/shared/src/schema/character.ts` | `description: …`(:215) 뒤 주석 2 + 필드 2 |
| `packages/shared/src/progression/maxResolvers.ts` | 두 resolver 초인 갈래·`Pick` 넷, 머리말 주석 1줄 |
| `packages/server/src/ws/router.ts` | import `createMemoHandler`·`MemoHandlerDeps`(:56-57) 뒤 2줄, 필드 `memo?`(:186-187) 뒤 주석 1 + 1줄, 등록 `memo` 블록(:361-363) 뒤 3줄 |
| `packages/server/src/ws/commandRegistryDeps.ts` | import `assembleMemoDeps`(:12) 뒤 1줄, `memo:`(:115) 뒤 1줄 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import `interpretMemoCommand`(:40) 뒤 1줄, `HANDLERS` `['change_class', …]`(:116) 뒤 1행 — 메모는 `HANDLERS` 행이 없고(:168 원문 분기) 이 명령은 `parsed`만 쓰므로 표 행이 관례다 |
| `packages/client/src/components/describeEvent.ts` | import `describeMemoEvent`(:165) 뒤 1줄, `memoText` 분기(:269-270) 뒤 2줄 |
| `packages/client/src/components/describeSocialEvent.ts` | `case 'prestige'`(:78-79) 뒤 2줄 |
| `packages/client/src/components/combatLogFilter.ts` | `'memo:delivered': false,`(:164) 뒤 주석 1 + 1행 |
| `packages/client/src/transport/errorLifetime.ts` | `'memo:delivered': false,`(:92) 뒤 주석 1 + 1행 |

**기존 테스트 파일 수정 예외** — 아래만 허용하고, 수정한 파일과 사유를 PR 본문에 적는다.
- 버전 숫자: `version.test.ts`(:5-6 이름·단언 2줄), `index.test.ts`(:97 숫자 1줄).
- 키 인벤토리: `markCharacterDirty.test.ts` `EXPECTED_KEYS`에 `'hpMaxBonus'`·`'mpMaxBonus'` 2행(사전순).
- 이벤트 타입 전수 표: `errorLifetime.test.ts` `CLEARING_TYPES`(`'memo:written',` :62 뒤 1행), `combatLogFilter.test.ts` `EXPECTED`(:131 뒤 주석 1 + 1행)·`FIXTURES`(`'memo:delivered'` 객체 :587-590 뒤 1행), `streamChannel.test.ts` `EXPECTED`(사전순 `'progress:…'` 자리 1행 `'progress:statUpgraded': 'game'`).
- 그 밖의 기존 테스트는 고치지 않는다. 기존 픽스처는 두 필드가 없어 최대치가 그대로다. 새 공지 kind·가산분 단언은 새 테스트 파일에 둔다.

**동결 파일(merge-base 대비 diff 0)**: `packages/server/src/repo/characterBackfill.ts`·`characterSchemas.ts`, `packages/server/src/world/markCharacterDirty.ts`·`liveCharacterEntry.ts`, `packages/server/src/ws/liveWorldWiring.ts`·`liveWorldWiringBundle.ts`·`worldNotice.ts`·`characterStatsEvent.ts`·`commitRefreshedCharacter.ts`, `packages/server/src/ws/handlers/train.ts`·`classChange.ts`·`upDmg.ts`·`memo.ts`·`titleDescription.ts`·`renameRemember.ts`·`infoSheetCommand.ts`·`infoLook.ts`, `packages/server/src/progression/train.ts`·`classChange.ts`·`death.ts`·`regen.ts`, `packages/server/src/combat/**`, `packages/shared/src/progression/levelUp.ts`·`prestige.ts`·`upDmg.ts`·`selfBuffs.ts`, `packages/shared/src/stats/**`, `packages/shared/src/protocol/chatText.ts`·`memo*`·`titleDescription*`·`renameRemember*`·`classChange*`·`payloads.ts`, `packages/client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`interpretCoreVerbCommand.ts`·`composer*.ts`·`useComposer.ts`, `packages/client/src/components/streamChannel.ts`·`EventLog.tsx`, `packages/client/src/App.tsx`, `packages/client/src/transport/wsClient.ts`, `data/world/**`, `docs/specs/save-policy.md`.

**기존 파일 줄 수 상한**(B = merge-base 줄 수, 아래는 develop 566142bd 실측, 코드 상한 800):

| 파일 | B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 764 | B + 3 |
| `packages/shared/src/protocol/events.ts` | 773 | B + 3 |
| `packages/shared/src/protocol/index.ts` | 420 | B + 16 |
| `packages/shared/src/protocol/chatEvents.ts` | 193 | B + 5 |
| `packages/shared/src/protocol/version.ts` | 88 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | 13·129 | B + 0 |
| `packages/shared/src/schema/character.ts` | 220 | B + 4 |
| `packages/shared/src/progression/maxResolvers.ts` | 94 | B + 8 |
| `packages/server/src/ws/router.ts` | 553 | B + 7 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 141 | B + 2 |
| `packages/server/src/world/markCharacterDirty.test.ts` | 660 | B + 2 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 172 | B + 2 |
| `packages/client/src/components/describeEvent.ts` | 736 | B + 3 |
| `packages/client/src/components/describeSocialEvent.ts` | 87 | B + 2 |
| `packages/client/src/components/combatLogFilter.ts` | 199 | B + 2 |
| `packages/client/src/components/combatLogFilter.test.ts` | 664 | B + 3 |
| `packages/client/src/transport/errorLifetime.ts` | 282 | B + 2 |
| `packages/client/src/transport/errorLifetime.test.ts` | 247 | B + 1 |
| `packages/client/src/components/streamChannel.test.ts` | 331 | B + 1 |
| `docs/specs/growth-personal-commands.md` | 672 | B + 110 |
| `docs/specs/transport-protocol.md` | 949 | B + 3 |
| `docs/specs/command-line-verbs.md` | 194 | B + 2 |
| `docs/specs/persistence.md` | 217 | B + 2 |
| `docs/specs/progression.md`·`stats-core.md` | 128·134 | 각 B + 1 |
| `docs/specs/social-chat.md` | 191 | B + 2 |
| `docs/glossary.md` | 172 | B + 1 |

800줄에 가까운 `commands.ts`(764)·`events.ts`(773)·`describeEvent.ts`(736)는 본문을 새 파일에 두고 등록 몇 줄만 더한다(분리 파일 패턴, #380 마지막 항목). 끝나도 767·776·739다. 새 파일은 테스트 파일 포함 모두 400줄 미만이다.

**병행 `name-invisible-char-hardening`(#304·#378·#384)과 겹치는 지점**

| 파일 | 그 토픽(예상) | 이 토픽 | 처리 |
|---|---|---|---|
| `packages/shared/src/protocol/chatText.ts`·`chatText.test.ts` | 이름 금지 문자 집합 확대, 테스트 import 정리 | 건드리지 않음(동결) | 겹침 없음 |
| `interpretRenameRememberCommand.ts`·`renameRemember*`·`titleDescription*`·`playerTitle.ts`·`infoEvents.ts`·`infoSheetEvents.ts` | 공백 이름 경로·칭호 공백·주석 정정 | 건드리지 않음 | 겹침 없음 |
| `docs/specs/growth-personal-commands.md` | §명명·§칭호·묘사의 알려진 차이·테스트 위치 | 머리글(:1-5), §구성 요소 앞 도입, 새 §향상 절(§후속 자리 앞), §후속 표 5행 | 다른 절이라 줄 충돌이 없다. 머리글 문단을 그 토픽도 고치면 나중에 병합하는 쪽이 두 내용을 모두 남긴다 |
| `packages/shared/src/protocol/version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` | 번호를 올리지 않을 예정 | 66 → 67 | 그 토픽이 올리게 되면 **나중에 병합하는 쪽**이 재번호한다 — 상단 "직전 bump" 행은 맨 앞 단어만 "그 전 bump"로 바꾸고 새 행을 그 위에 더하며, 아래 이력 목록은 두 행을 모두 남긴다. `version.test.ts`는 이름·단언 2줄 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 고칠 수 있음(정규화 진입점) | import 1줄·`HANDLERS` 1행 | 자리가 떨어져 있다. 충돌하면 두 쪽을 모두 남긴다 |
| `packages/shared/src/protocol/index.ts` | 새 export가 생길 수 있음(`chatText.js` 줄 :272) | `memoEvents.js` 줄(:271) 뒤 | 인접 — 그 토픽이 :272를 고치면 줄 충돌이 날 수 있다. 내 블록을 :271과 :272 **사이**에 두고 :272를 바꾸지 않는다. 충돌하면 두 쪽을 모두 남긴다 |

### 3.9 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 최대치 저장 | `hpmax`·`mpmax` 저장 필드에 직접 더한다 | 초인 기본 최대치(800·600) + 가산분 필드. 초인이 레벨 127에 고정돼 값은 같다 |
| 레벨 경로의 가산분 | `up_level` 4의 배수 레벨이 닫힌 식으로 지운다 | 초인은 수련·직업전환이 막혀 그 경로가 없다. 초인 밖 직업은 가산분을 읽지 않는다 |
| 주사위 U13 | `ndice=sdice=4`, PUPDMG가 아니면 `pdice=4` | 저장 필드가 없고 초인 주사위가 이미 4·4·4라 할 일이 없다 |
| 공지 수신 | `broadcast_all` 한 번이 본인 포함 전원 | 본인 제외 `announce` + 본인 응답 첫 이벤트로 같은 공지(수련 선례). 순서는 공지 → 축하로 같다 |
| 굴림 횟수 | `amt`(32비트 `long` 경험치라 최대 2,047회) | `units`회. 경험치가 안전 정수라 상한이 없다 — 현실 값(수십억 미만)에서 수천 회다(§5) |
| 줄바꿈·색 | 공지·축하 앞 `\n` | 버린다. 색 없음 |
| 입력 단어 | `str[1]` 원문을 `strcmp` | 클라이언트가 같은 일곱 단어를 열거로 바꾼다. 결과는 같다 |

**되돌림 절차** — 되돌린 빌드의 strict `characterSchema`는 모르는 키를 거부한다. 배포 **전에** 지운다(산 최대치는 사라지고 산 능력치는 남는다).

```js
db.characters.updateMany(
  { $or: [{ hpMaxBonus: { $exists: true } }, { mpMaxBonus: { $exists: true } }] },
  { $unset: { hpMaxBonus: '', mpMaxBonus: '' } },
)
```

### 3.10 테스트 계획

**원본 줄 번호 대조 표**(`statUpgrade.test.ts`, `it.each`, 행 이름에 원본 줄을 넣는다. 핸들러 테스트는 같은 표에서 응답·마킹을 단언한다):

| 행 | 원본 | 입력·상태 | 기대 |
|---|---|---|---|
| U1 | :951-954 | 무적(9)·운영자(11), 인자 없음·`hp` | "초인만이 가능합니다." — U2보다 먼저 |
| U2 | :956-959 | 초인, target 없음, 경험치 0 | 인자 문구 — U3보다 먼저 |
| U3 | :961-966 | 경험치 100,999,999 / 101,000,000 | 거부 / 통과(units 1) |
| U4 | :968-971 | 경험치 150,000,000(units 50), 금화 49,999,999 / 50,000,000 | 거부 / 통과. `strength`·`unknown`에도 같은 거부 |
| U5 | :973-977 | 가산분 1199(최대 1999) / 1200(2000) / 1100 + 잠력격발 활성(유효 2000) | 통과 / 거부 / 거부 |
| U6 | :978-989 | units 1·2·50, 굴림 전부 0 / 전부 3 | 증가 2·5·149 / 5·11·299, 경험치·금화 −units·1e6, `hpCurrent` = 새 유효 최대치, `mpCurrent` 불변, 굴림 `mrand(0,3)` units회 |
| U7·U8 | :993-1009 | U5·U6의 도력 대칭 | 대칭 |
| U9 | :1012-1016 | 경험치 101,999,999 / 102,000,000, `strength` | 거부 / 통과 |
| U10 | :1017-1020 | 힘 44 / 45 / base 42 + 기공집결(+3) 활성 | 통과 / 거부 / 거부 |
| U11 | :1021-1026 | 다섯 능력치 각각, `mrand(0,1)` 1 / 0 | 그 칸만 +1, 경험치 −2e6, 금화 −1e6, `hpMaxBonus` +4 / `mpMaxBonus` +3, 현재치 불변 |
| U12 | :1094-1097 | `unknown`, 경험치 부족 / 금화 부족 / 충분 | U3 문구 / U4 문구 / "어떤 능력치를 올리시려고요?" |
| U14·U15 | :1101-1102 | 성공 | 본인 `[chat:notice{statUpgrade,name}, progress:statUpgraded, character:stats]`, 다른 접속자 공지 1건 |

**경계**: units 경계(경험치 1e8+1e6−1·1e8+1e6), 금화 정확히 `units·1e6`, 최대치 1999·2000, 능력치 44·45, 경험치가 정확히 1e8+2e6, 가산분 키 부재와 0이 같음, 초인 아닌 캐릭터에 가산분 키가 있어도 최대치 불변.

**fast-check property**:
- `applyStatUpgrade` 체력·도력: 임의 units(1~3000)·굴림열에 대해 증가량 ∈ [3·units − 1, 6·units − 1], 적용 뒤 `experience ∈ [1e8, 1e8 + 1e6)`, 금화 = 전 − units·1e6, 바뀐 키는 `experience`·`gold`·가산분 하나·현재치 하나뿐(나머지 참조 동일).
- `judgeStatUpgrade`: 임의 캐릭터·target에 대해 거부면 `applyStatUpgrade`를 부르지 않고 굴림 0회(핸들러 property: register·마킹 0회), 통과면 register·마킹 각 1회이고 마킹 문서가 register 문서와 같다.
- `resolveHpMax`·`resolveMpMax`: 가산분 없는 임의 `{class, level}`에서 변경 전 식과 같다(회귀), 초인이면 800/600 + 가산분.
- 입력란: 동사가 `향상`인 임의 줄(임의 유니코드·공백·금지 문자 섞음)의 결과는 `clientCommandSchema`를 통과하는 `progress:statUpgrade`다 — 로컬 거부·`bad_payload` 없음.

**마킹 순서**(`statUpgrade.markOrder.test.ts`, 실 `DirtyTracker`): 재조립 → register → `markCharacterDirty` 1회 → 공지.

**라우터**(`router.statUpgrade.test.ts`): 묶음이 있을 때만 `progress:statUpgrade`가 등록된다.

**스키마**(`character.statUpgrade.test.ts`): 키 부재·0·큰 값 통과, 음수·소수 거부, `schemaVersion` 8 문서 그대로 파싱. `statUpgradeCommands.test.ts`·`statUpgradeEvents.test.ts`: strict, 여분 키 거부, 열거 밖 값 거부, 원문 문구. `chatNotice.statUpgrade.test.ts`: 새 kind 통과·strict.

**실소켓 통합**(`statUpgradeLiveWorld.integration.test.ts`, `mongoSocketHarness.testutil.ts`·`wsTestClient.testutil.ts` — 동결, `classChangeLiveWorld.integration.test.ts` 선례): ① 초인 A(경험치 103,000,000·금화 10,000,000)와 B 접속. A `progress:statUpgrade{target:'strength'}` → 능력치 +1, A 응답 세 이벤트, B가 공지 1건, 경험치 101,000,000·금화 9,000,000(U11 — 경험치 −2e6·금화 −1e6이라 1억 초과가 남는다). ② A `{target:'hp'}` → 1억 초과분 1,000,000을 모두 써(units 1) 잔여 경험치 100,000,000, `character:stats.hpMax` > 800. ③ A 연결을 닫고 저장 문서의 `hpMaxBonus`·`stats`·`experience`·`gold` 확인 → 재접속 → `character:stats.hpMax`가 같다. ④ 무적 B의 `{}` → "초인만이 가능합니다.". 통합 테스트는 굴림을 주입하지 않는다(하네스·부팅 조립 동결, `mrand`는 `defaultCombatRng` 고정). 굴림에 의존하지 않는 불변식 — `hpMax > 800`, 증가량이 `[3·amt−1, 6·amt−1]` 안, 저장 `hpMaxBonus`와 재접속 `hpMax`(= 800 + `hpMaxBonus`) 일치 — 으로 검증하고, 굴림 값별 결과는 seam을 받는 순수 규칙·핸들러 단위 테스트가 맡는다.

**입력란·표시**: `interpretStatUpgradeCommand.test.ts`(일곱 단어·그 밖·인자 없음·둘째 인자 무시), `describeStatUpgradeEvent.test.ts`(축하 문구), `describeSocialEvent.statUpgrade.test.ts`(공지 문구가 `STAT_UPGRADE_TEXT.notice`와 같음).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | 원본 `향상` 한 명령만. 표시 연결은 공지 kind 하나와 이벤트 문구 하나뿐이고 새 화면 자리는 없다 | 17:00 병합 제약. 최대치·능력치 표시는 기존 `character:stats`·건강이 resolver를 통해 이미 보인다 |
| D2 저장 필드와 스키마 버전 | 선택 스칼라 `hpMaxBonus`·`mpMaxBonus`(`int().min(0).optional()`)를 `description` 뒤에 더하고 `schemaVersion` 8을 유지한다. backfill 없음 | 기존 문서가 모두 새 스키마를 통과한다(키 부재 = 0). 버전을 올린 유일한 근거(v7→v8)는 기존 값이 새 제약을 못 통과할 때였다. 칭호·묘사·줄임말 등 여섯 선례와 같다 |
| D3 가산 위치 | `resolveHpMax`·`resolveMpMax`의 **초인 갈래**에서만 더한다. 소비처 21곳은 바꾸지 않는다 | 원본 가산분은 초인의 저장 `hpmax`에만 생긴다. 소비처가 모두 문서 전체를 넘겨 resolver 한 곳으로 끝난다. 초인 밖 직업의 계산은 바이트 단위로 그대로라 회귀 범위가 초인 갈래뿐이다 |
| D4 레벨업·강등·직업전환 | 바꾸지 않고 동결한다. 원본 `up_level`의 가산분 소거를 재현하지 않는다 | 초인은 수련 금지·직업전환 C4 거부·사망 레벨 유지로 레벨이 127에 고정되어 그 경로가 없다(§1.1.4) |
| D5 판정 입력 | 최대치 상한(U5·U7)은 유효 최대치(잠력격발 +100 포함), 능력치 상한(U10)은 유효 능력치(자기 강화 기술 포함)로 본다. 증가는 가산분·base `stats`에 한다 | 원본은 잠력격발·자기 강화 기술이 저장값을 직접 바꾸므로 비교 값에 가산이 들어 있다. 끝나면 원본도 가산만 빠지고 산 양이 남는다 |
| D6 체력 구입 뒤 현재치 | 새 **유효** 최대치를 대입한다 | 원본 `hpcur = hpmax`의 `hpmax`는 잠력격발 중이면 +100을 포함한다 |
| D7 판정 순서·문구 | U1~U15 원문 그대로. 인자 문구의 큰따옴표·"올릴수" 띄어쓰기·"향상이 되었습니다" 포함 | 완료 기준이 원본 판정·문구다 |
| D8 와이어 형태 | `progress:statUpgrade{target?, id?}`, target은 일곱 단어 + `unknown` 열거. 이벤트 `progress:statUpgraded{}`, 공지 `chat:notice` kind `statUpgrade` | 직업 판정(U1)이 인자 판정(U2)보다, 경험치·금화(U3·U4)가 모르는 단어(U12)보다 먼저라 서버가 순서를 지켜야 한다. 열거라 자유 텍스트 정규화(#304) 경로가 생기지 않는다. 직업전환 `progress:` 네임스페이스와 수련 공지 선례 |
| D9 주사위 U13 | 옮기지 않는다 | 포트에 플레이어 주사위 저장 필드가 없고 초인 주사위는 이미 4·4·4다(`prestige.ts` 머리말) |
| D10 영속 순서와 dirty | `commitRefreshedCharacter`(재조립 → register → `markCharacterDirty` 1회) 뒤 공지. `save-policy.md`에 행을 두지 않는다 | 수련·직업전환과 같은 캐릭터 한 문서 경로. 능력치가 명중표에 들어가 전투상태 재조립이 필요하다 |
| D11 굴림 | deps `mrand: WorldMrand`(부팅 `defaultCombatRng`). 체력·도력 `mrand(0,3)` units회, 능력치 `mrand(0,1)` 1회. 거부는 굴림 0회 | 원본 굴림 순서·범위. `hideWiring` 선례 |
| D12 프로토콜 번호 | 66 → 67. 병합 직전 develop + 1, 앞서면 다시 매긴다. `version.ts` 이력 문단, `transport-protocol.md` 상단 새 "직전 bump" 행(기존 행 맨 앞 단어를 "그 전 bump"로) + 아래 이력 목록 1줄, `version.test.ts` 이름·단언 2줄, `index.test.ts` 1줄 | 판별 union variant 둘과 공지 kind 하나가 구버전 거부를 만든다. #383·#385 재번호 규칙 |
| D13 deps | `assembleStatUpgradeDeps(trainDeps, castDeps)` = 수련 deps 참조 + `createWorldAnnouncer(castDeps)` + `mrand`. 새 파일 `statUpgradeDeps.ts`, `commandRegistryDeps.ts` 1줄 | 같은 원재료다. 메모 deps 조립 파일 선례. `liveWorldWiring.ts`는 동결 |
| D14 입력란 | `HANDLERS` `buy_states` 행, 로컬 거부 없음, 첫 인자만 열거화 | U1이 U2보다 먼저다. 원본은 `str[1]`만 읽는다 |
| D15 확인 대화 | 두지 않는다 | 원본에 PREADI·질문이 없다 |
| D16 공지 수신자 | 다른 접속자는 `announce(본인 제외, refuseNoBroadcast:false)`, 본인은 응답 첫 이벤트 | 원본 `broadcast_all`은 잡담 거부와 무관하게 본인 포함 전원. 수련 공지 선례(social-chat D15) |
| D17 Closes | PR 본문에 `Closes #346`, `Refs #206`. #346 진행 표 C행을 완료로 고친다 | 이 PR로 여덟 동사 모두 원본 판정·문구와 대조 표 테스트를 갖춰 #346 완료 기준이 충족된다. 남은 LOW 지적은 별도 이슈(#378·#380·#384·#386)가 추적한다. #206은 에픽이라 다른 이슈가 남아 Refs로 둔다. 기본 브랜치가 develop이라 병합 때 자동으로 닫힌다 |
| D18 기준 문서 | `growth-personal-commands.md`에 §향상 절(구성 요소·판정 표·와이어·서버 흐름·저장·알려진 차이·결정·테스트 위치)을 §후속 자리 앞에 더한다. 3행 머리글을 "여덟 동사가 모두 이식돼 있다"로 고치고(#380 첫 항목 — "나머지 여섯 동사" 정정), §후속 표 5행을 "이식됨 — §향상"으로. `persistence.md` 필드 2행, `progression.md`·`stats-core.md`의 "800/600 고정" 문장에 가산분 1구, `social-chat.md` 공지 표 1행, `command-line-verbs.md` 남는 표에서 #346 행 삭제, glossary 1행 | 기준 문서가 동사 갈래를 소유한다. #380 머리글 항목은 이 PR에서 닫는다(PR 본문에 적는다) |

## 5. Non-goals

- 원본 전수(`trans_exp`, :896-940, 명령 테이블에서 주석 처리됨)·결혼 등 같은 파일의 다른 명령.
- 레벨업·강등·직업전환·승급·주사위 계산 변경, 초인 레벨 경로(수련·128레벨 이상) 개방.
- 굴림 횟수 상한(units 클램프). 원본 32비트 경험치에서는 2,047회가 최대이고, 포트 현실 값에서 수천 회라 성능 문제가 없다. 경험치 상한을 두는 일은 진행(progression) 토픽 몫이다.
- 기존 원본 플레이어 파일의 `hpmax`를 가산분으로 옮기는 변환(포트는 플레이어 파일을 변환하지 않는다).
- 새 표시 화면·행동 막대 버튼·확인 대화, 색.
- 병행 토픽의 이름·자유 텍스트 정규화(#304·#378·#384).

## 6. Open Questions

모두 결정으로 닫았다.

| # | 질문 | 결정 | 근거 |
|---|---|---|---|
| Q1 | 가산분을 선택 필드로 둘지, v9 + backfill로 올릴지 | 선택 필드, v8 유지(D2) | 기존 문서가 모두 통과하고 키 부재가 0과 같다. backfill이 할 일이 없다 |
| Q2 | 가산분을 모든 직업 최대치에 더할지 | 초인 갈래만(D3) | 원본 가산분은 초인만 만든다. 다른 직업에 더하면 원본 `up_level` 소거와 어긋나는 경로를 새로 연다 |
| Q3 | 상한 2000·능력치 44를 base로 볼지 유효값으로 볼지 | 유효값(D5) | 원본 저장값이 잠력격발·자기 강화 기술 가산을 포함한다 |
| Q4 | 인자 없음을 입력란에서 거부할지 | 서버로 보낸다(D14) | U1이 먼저라 초인이 아닌 사람은 다른 문구를 받아야 한다 |
| Q5 | 모르는 단어를 와이어에 어떻게 싣는가 | 열거 `unknown`(D8) | 서버가 U3·U4 뒤에 U12를 판정해야 하고, 자유 텍스트는 정규화 경로를 만든다 |
| Q6 | 공지를 새 이벤트로 둘지 `chat:notice` kind로 둘지 | kind `statUpgrade`(D8·D16) | 기준 문서 §후속 ④와 수련 공지 선례. 채널 분류(`notice`)를 그대로 탄다 |
| Q7 | 주사위 4·4·4를 옮길지 | 옮기지 않는다(D9) | 저장 필드가 없고 초인 값과 같다 |
| Q8 | `Closes #346`이 맞는가 | 맞다(D17) | 완료 기준 충족, 잔여 지적은 별도 이슈 |

## 7. Related Documents

- `docs/specs/growth-personal-commands.md` — #346 기준 문서(§직업전환·§칭호·묘사·§메모·§후속 자리)
- `docs/specs/progression.md`·`docs/specs/stats-core.md` — 최대치 compute-on-read, 초인 승급·수련 금지
- `docs/specs/up-damage.md` — 잠력격발 +100과 유효 최대치
- `docs/specs/class-skills.md` — 자기 강화 기술 유효 능력치
- `docs/specs/social-chat.md` — `chat:notice`·전 서버 공지(D15)
- `docs/specs/persistence.md`·`docs/specs/save-policy.md` — 캐릭터 스키마 필드, 선택 키 `$set` 형태 보존
- `docs/specs/transport-protocol.md` — `PROTOCOL_VERSION` 이력
- `docs/specs/command-line-verbs.md` — 남는 passthrough 표
- 이전 토픽 스펙: `git show b0291fe9:docs/topics/title-description-commands/spec.md`
- 원본: `legacy/muhan/src/command11.c:942-1105`(`buy_states`), `global.c:206·432`, `command7.c:538-549·557-563·607-635`, `player.c:770-848`, `command9.c:123·182·295·414`, `io.c:926-940`, `mtype.h:102-103`
- 이슈: #346, #206, #380(머리글 항목), 병행 #304·#378·#384
