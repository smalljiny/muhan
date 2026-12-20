# 직업 자기 강화 기술(활보법·신원법·기공집결·살기충전·참선) 연결 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #206 (partial)

> **Scope**: 에픽 #206 "명령 어휘 이식"의 **직업 스킬** 줄에 있는 15개 동사를 조사해 이식된 것(`숨어`·`잠력격발`)과 남은 것을 가르고, 남은 13개를 세 토픽으로 나눈다(§1.3). 이 스펙은 그 첫 토픽으로, 시간제 자기 강화 기술 다섯 개(`활보법`·`신원법`·`기공집결`·`살기충전`·`참선`)를 이식한다. 다섯 기술은 잠력격발(#249)과 같은 뼈대(클래스 → 사용 중 → 대기 → 굴림 → 시간제 효과 → 만료 통지)를 쓰고, 효과가 능력치(민첩·신앙심·힘·지식)와 THAC0를 바꾼다. 포트에는 아직 능력치 수정 항이 하나도 없으므로(`combat/assemblePlayerCombatState.ts` D1), 이 토픽이 **유효 능력치 투영**(base + 활성 기술의 가산)을 처음 들인다. 와이어는 새 `skill:` 네임스페이스로 명령 1개·이벤트 3개를 더하고 `PROTOCOL_VERSION`을 병합 시점 develop + 1로 올린다(D14).

## 1. Overview

### 1.1 Background

**15개 동사는 웹 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts`에 원본 순서대로 있고(`숨어`→`hide` :120, `기습`→`backstab` :143, `교란`→`circle` :148, `맹공`→`bash` :149, `방혼술`→`turn` :165, `활보법`→`haste` :171, `신원법`→`pray` :172, `기공집결`→`power` :198, `살기충전`→`accurate` :199, `흡성대법`→`absorb` :200, `참선`→`meditate` :201, `혈도봉쇄`→`magic_stop` :202, `차기`→`kick` :209, `독살포`→`poison_mon` :210, `잠력격발`→`up_dmg` :211), 해석 핸들러 표(`commandLine/interpretCommandLine.ts:23-68`)에는 하나도 없다. 그래서 입력란에 치면 모두 `debug:echo`로 간다. `숨어`·`잠력격발`은 행동 막대 버튼(`components/ActionBar.tsx`)으로만 송신된다.

**명령 테이블과 이식 현황** (`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`). 클래스 번호는 `mtype.h:94-105`(자객 1·권법가 2·불제자 3·검사 4·도술사 5·무사 6·포졸 7·도둑 8·무적 9·초인 10), 한글 이름은 `shared/src/naming/characterLabels.ts`(`class_str`, `global.c:63`)다. "≥무적"은 `class >= INVINCIBLE`(무적·초인·운영자·관리자)이다.

| 동사 | global.c | 함수 (파일:줄) | 클래스 | 대기 슬롯 | 효과 요약 | 포트 | 토픽 |
|---|---|---|---|---|---|---|---|
| `숨어` | :293 (26) | `hide` c5:741-836 | 전 클래스(성공률·대기가 도둑·자객·포졸 우대) | LT_HIDES(14) 5/15초 | 자기 은신 PHIDDN, 인자가 있으면 물건 숨기기 | **이식됨** `world:hide`(#247, v20). 물건 숨기기는 미이식 | — |
| `잠력격발` | :389 (99) | `up_dmg` c9:202-254 | ≥무적 | LT_UPDMG(42) 1200/240초 | PUPDMG 120초 | **이식됨** `combat:upDmg`(#249, v21) | — |
| `활보법` | :344 (64) | `haste` c9:89-138 | 포졸·≥무적 | LT_HASTE(16) | 민첩 +15 | 미이식 | **1 (이 스펙)** |
| `신원법` | :345 (65) | `pray` c9:147-195 | 불제자·무사·≥무적 | LT_PRAYD(19) | 신앙심 +5 | 미이식 | **1** |
| `기공집결` | :376 (87) | `power` c9:261-310 | 검사·≥무적 | LT_POWER(37) | 힘 +3 | 미이식 | **1** |
| `살기충전` | :377 (88) | `accurate` c9:319-372 | 자객·도둑·≥무적 | LT_SLAYE(38) | THAC0 −3 | 미이식 | **1** |
| `참선` | :379 (90) | `meditate` c9:380-429 | 무사·불제자·≥무적 | LT_MEDIT(39) | 지식 +3 | 미이식 | **1** |
| `기습` | :316 (45) | `backstab` c7:342-522 | 도둑·자객·≥무적 | LT_ATTCK(3) 1~2초, 실패 ×2 | 은신 상태여야 명중 가능, 도/검 무기, 피해 ×(도둑 2~3, 그 외 5), 플레이어 대상 가능 | 미이식 | 2 |
| `교란` | :321 (50) | `circle` c8:340-477 | 검사·권법가·≥무적 | LT_ATTCK 2/3초 | 대상 MBEFUD, LT_BEFUD 6~9/6~12초 | 미이식 | 2 |
| `맹공` | :322 (51) | `bash` c8:487-703 | 검사·권법가·≥무적 | LT_ATTCK 1초 | 피해 + 대상 MBEFUD 5~8초 | 미이식 | 2 |
| `차기` | :387 (97) | `kick` c8:1157-1336 | 권법가·≥무적 | LT_KICK(43) 2초 | 피해 | 미이식 | 2 |
| `혈도봉쇄` | :380 (91) | `magic_stop` c7:1203-1304 | 포졸·≥무적 | LT_TURNS(15) 20초 + LT_ATTCK 갱신 | 몬스터만, 피해 + 대상 LT_SPELL(주문 봉쇄) | 미이식 | 3 |
| `독살포` | :388 (98) | `poison_mon` c7:1308-1411 | 자객·≥무적 | LT_TURNS 15초 + LT_ATTCK | 몬스터만, MPOISN + 피해 | 미이식 | 3 |
| `방혼술` | :338 (62) | `turn` m3:155-274 | 불제자·무사·≥무적 | LT_TURNS 30초 + LT_ATTCK | 언데드(MUNDED)만, 즉사 또는 hp 절반 | 미이식 | 3 |
| `흡성대법` | :378 (89) | `absorb` m3:283-398 | 도술사·≥무적 | LT_TURNS 30초 + LT_ATTCK | 몬스터 hp 흡수(언데드면 자기 도력 0) | 미이식 | 3 |

(c5 = `command5.c`, c7 = `command7.c`, c8 = `command8.c`, c9 = `command9.c`, m3 = `magic3.c`. 이식 여부는 `grep -rn`으로 확인했다 — 남은 13개 동사의 한글·함수 이름은 `oracleVerbTable.ts` 밖의 프로덕션 코드에 없고, `활보법`·`기공집결`·`참선`·`신원법`은 특수 물약 주석(`ws/handlers/itemUseSpecialPotion.ts:31`)에, `turn`·`absorb`는 끝 게이트 주석(`world/quitGate.ts:21`)에 "미이식"으로만 나온다.)

#### 1.1.1 오라클 판정 표 — 다섯 기술의 공통 뼈대

다섯 함수는 같은 틀이다. `circle = (level+3)/4`(C 정수 나눗셈)다.

| 순서 | 조건 | 결과 |
|---|---|---|
| 1 클래스 | 허용 클래스가 아니고 `class < INVINCIBLE` | 클래스 거부 문구, 끝 |
| 2 사용 중 | 기술 비트가 켜짐 | 사용 중 문구, 끝 |
| 2a 무기 (살기충전만) | `!ready[WIELD-1]` | "장비하고 있는 무기가 없습니다!", 끝 |
| 3 대기 | `t - lasttime[LT_x].ltime < 쿨다운` | `"%d분 %02d초 기다리세요."`(남은 `쿨다운 - t + ltime`초), 끝 |
| 4 성공률 | — | `chance = MIN(85, circle*20 + bonus[능력치])` — 능력치는 **그 시점의 값**(다른 기술로 오른 값 포함) |
| 5 굴림 | `mrand(1,100) <= chance` | 성공 6 / 실패 7 |
| 6 성공 | — | 본인 문구, 방 방송(`broadcast_rom`, 본인 제외), 비트 켜기, 능력치 가산, `ltime = t`, `interval = 지속` |
| 7 실패 | — | 본인 문구, 방 방송, `ltime = t - 590`(대기 = 쿨다운 − 590초) |
| 8 | — | `compute_ac` (활보법은 민첩이 AC에 들어가므로 의미가 있고, 나머지는 효과 없음) |

거부(1~3)는 대기를 소모하지 않고 굴리지 않는다. 마나 소모, 실명·전투·침묵 검사, 은신 해제가 없다(다섯 함수 모두 `F_CLR(PHIDDN)`이 없다).

**기술별 값**

| 기술 | 함수 | 1 클래스 (줄) | 2 비트 | 3 쿨다운 (줄) | 4 능력치 (줄) | 6 가산 (줄) | 6 지속(초) (줄) | 7 실패 대기 |
|---|---|---|---|---|---|---|---|---|
| 활보법 | `haste` | 포졸 (:98-101) | PHASTE(19) :103 | 600 (:111) | 민첩 (:117) | 민첩 +15 (:123) | `120 + 60*(circle/5)` (:125-126) | 10 (:132) |
| 신원법 | `pray` | 불제자·무사 (:156-160) | PPRAYD(22) :162 | 600 (:170) | 신앙심 (:176) | 신앙심 +5 (:182) | 300 (:184) | 10 (:190) |
| 기공집결 | `power` | 검사 (:270-273) | PPOWER(52) :275 | 600 (:283) | 민첩 (:289) | 힘 +3 (:295) | `120 + 60*(circle/5)` (:297-298) | 10 (:304) |
| 살기충전 | `accurate` | 자객·도둑 (:328-332) | PSLAYE(53) :334 | 700 (:345) | 민첩 (:351) | THAC0 −3 (:357) | `150 + 60*(circle/5)` (:359-360) | **110** (:366) |
| 참선 | `meditate` | 무사·불제자 (:389-393) | PMEDIT(54) :395 | 700 (:402) | 신앙심 (:408) | 지식 +3 (:414) | `150 + 60*(circle/5)` (:416-417) | **110** (:423) |

살기충전의 무기 검사는 사용 중 검사 뒤, 대기 검사 앞이다(:338-341). 대기 슬롯 번호는 `mtype.h:177·180·197-199`, 비트 번호는 `mtype.h:364·367·397-399`다.

**문구** (끝의 `\n`은 뺐다. 성공 본인 문구가 두 줄인 것은 `\n`으로 나뉜 원문이다)

| 기술 | 클래스 거부 | 사용 중 | 성공 본인 | 성공 방송 | 실패 본인 | 실패 방송 |
|---|---|---|---|---|---|---|
| 활보법 | "포졸만 사용할 수 있는 기술입니다." | "당신은 지금 활보법을 사용중입니다." | "당신의 동작이 좀더 민첩해진것 같습니다." | "%M이 활보법을 사용하였습니다." | "활보법이 실패하였습니다." | "%M이 활보법을 써봅니다." |
| 신원법 | "불제자와 무사만이 신께 기원할 수 있습니다." | "당신은 이미 신에게 빌었습니다." | "당신은 매우 신앙심이 깊어지는 것을 느낄 수 있습니다." | "%M이 신에게 기원합니다." | "당신의 기원에 대한 신의 응답이 없습니다." | "%M이 신에게 기원합니다." |
| 기공집결 | "검사만 사용할 수 있는 기술입니다." | "당신은 지금 기공집결을 사용중입니다." | "당신은 가부좌를 틀고 기를 모으기 시작합니다." / "온몸으로 기가 퍼져나가는것을 느낍니다." | "%M이 가부좌를 틀고 앉아 기를 모읍니다." | "기공집결이 실패하였습니다." | "%M이 기공집결을 시도합니다." |
| 살기충전 | "자객 도둑만 사용할 수 있는 기술입니다." | "당신은 지금 살기충전을 사용중입니다." | "당신은 당신의 무기에 피를 먹입니다." / "무기에 살기가 감도는 것을 느낍니다." | "%M이 그의 무기에 피를 먹입니다." | "살기충전이 실패하였습니다." | "%M이 그의 무기에 살기충전을 시도합니다." |
| 참선 | "무사 불제자만 사용할 수 있는 기술입니다." | "당신은 벌써 참선을 했습니다." | "당신은 자리에 앉아 참선에 들어갑니다." / "새롭게 사물을 바라보는 눈이 뜨였습니다." | "%M이 자리에 앉아 참선을 행합니다." | "참선도중 주화입마에 빠졌습니다." | "%M이 참선을 하다가 주화입마에 빠졌습니다." |

신원법은 성공·실패 방송이 같다(:180·:188).

**만료** — `update_ply`(`player.c:348-`)가 20초마다(`update.c:49`) 접속자마다 `t > ltime + interval`이면 문구를 내고 비트를 끄고 가산을 되돌린다. 처리 순서는 활보법 → 기공집결 → 잠력격발 → 살기충전 → 참선 → 신원법이다.

| 기술 | 줄 | 문구 | 되돌림 |
|---|---|---|---|
| 활보법 | player.c:360-369 | "당신의 몸이 느려졌습니다." | 민첩 −15, `compute_ac` |
| 기공집결 | :370-379 | "당신의 힘이 약해졌습니다." | 힘 −3 |
| (잠력격발) | :380-391 | "당신의 기가 빠져나갑니다." | (이식됨) |
| 살기충전 | :392-401 | "당신의 무기가 살기를 잃었습니다." | THAC0 +3 |
| 참선 | :403-412 | "참선의 영향력이 떨어졌습니다." | 지식 −3 |
| 신원법 | :414-422 | "당신의 믿음이 약해졌습니다." | 신앙심 −5 |

**그 밖의 원본 소비처**

| 곳 | 줄 | 내용 | 이 토픽 |
|---|---|---|---|
| 특수 물약 약병 | magic1.c:554-575 | `pstat`(현재 능력치 합)이 `total_st + 3`을 넘지 않으면 다섯 능력치 +1. `total_st`에 PHASTE +15·PPOWER +3·PMEDIT +3·PPRAYD +3 | 이식 (D10) |
| 공격 대기 | c5:139-142 | PHASTE면 `interval = 1`, 아니면 `interval = 1` — 두 갈래가 같아 효과 없음 | 옮기지 않음 |
| 로그인 보정 | player.c:121-126 | 모든 대기 슬롯 `ltime += tdiff`, `MIN(t, ltime)` | 기존 오프라인 보정으로 (D11) |
| 연마 해제 | c7:557-558 | PUPDMG만 푼다 | 다섯 기술은 풀지 않음 |
| 강등 해제 | player.c:826-831 | PUPDMG만 푼다 | 다섯 기술은 풀지 않음 |
| DM 상태 표시 | dm2.c:362-369 | "Haste, "·"Power, " 등 | 범위 밖 |
| 설정 목록의 효과 줄 | c5:873-877 | 주석 처리됨(출력 안 됨) | 범위 밖 |

#### 1.1.2 포트 현황

- **잠력격발 뼈대**(#249, `docs/specs/up-damage.md`). 영속 엔트리 `upDmg: { until: int|null, readyAt: int }`(`shared/src/schema/character.ts:150-156`), 활성 판정 `isUpDmgActive`(`shared/src/progression/upDmg.ts`), 순수 판정·대기 문구 `combat/upDmg.ts`(`upDmgWaitMessage`가 `%d분 %02d초` 형식), 핸들러 `ws/handlers/upDmg.ts`, 만료 정리 루틴 `ws/upDmgExpiry.ts`(147줄, 1Hz 슬롯과 명령이 같은 참조를 공유), 조립 `ws/upDmgWiring.ts`, 결과 문서 확정 `ws/commitRefreshedCharacter.ts`, 비트 투영 `magic/buffEffects.ts` `projectBuffFlags`, 오프라인 보정 `character/timerShift.ts`, 저장 스냅샷 `world/markCharacterDirty.ts:188`. 슬롯 순서 gameTime → upDmgExpiry → creatureTick → healthPulse(`world/registerWorldSlots.ts`).
- **능력치 수정 항이 없다.** `combat/buildStatContext.ts:41-42`가 `effectiveStrength = stats[0]`·`effectiveDexterity = stats[1]`을, `combat/playerState.ts:160-161`이 `effectiveIntelligence = stats[3]`·`piety = stats[4]`를 base 그대로 싣는다. 근거는 "수정 항 0개"(`assemblePlayerCombatState.ts` D1)이고, 수정 효과가 생기면 그 자리에 합성을 넣는다고 적혀 있다. `shared/src/stats/effectiveStat.ts`의 `effectiveStat(base, modifiers[])`는 있지만 호출처가 없다.
- **base 능력치를 직접 읽는 게임 규칙 지점**(테스트 제외): 위 두 곳 외에 `ws/handlers/hide.ts:140`(민첩), `ws/handlers/doorPick.ts:53`(민첩), `ws/handlers/flee.ts:192`(민첩), `ws/handlers/move.ts:198`(민첩), `ws/handlers/upDmg.ts:194`(민첩), `progression/regen.ts:62-63`(맷집·지식), `combat/dot.ts:139·177`(맷집·지식), `combat/healthPulse.ts:53-54`(신앙심·맷집), `ws/handlers/shopCommand.ts:288`(신앙심), `ws/autoFleeWiring.ts:65`(맷집), `ws/handlers/itemUseSpecialPotion.ts:142-146`(합계). 표시 지점은 `ws/characterStatsEvent.ts:50`·`ws/handlers/train.ts:148`.
- **전투상태는 조립 시점 스냅샷**이다. AC·THAC0·`effectiveStrength`·`effectiveIntelligence`·`piety`·`dexterity`·`flags`가 조립 때 정해지고, 바뀌면 `ws/refreshCombatState.ts`로 다시 조립한다. 조립 함수는 시각을 읽지 않고 `composeCharacterFlags(character, now)`가 만든 flags만 받는다.
- **특수 물약 OQ2**: `itemUseSpecialPotion.ts:30-32`가 "PHASTE·PPOWER·PMEDIT·PPRAYD 정의가 없어 가산을 0으로 둔다, 해당 기술이 이식되면 더한다"고 적어 두었다.

### 1.2 Purpose

- 다섯 기술이 원본 판정 순서·성공률·지속·대기·문구대로 동작하고, 효과는 만료 때 원본 문구와 함께 꺼진다.
- 효과가 원본처럼 게임 규칙 전체에 반영된다 — 민첩은 AC·은신·자물쇠·도망·이동·성공률에, 힘은 THAC0·피해·소지 한도에, 지식은 주문 실패·버프 지속·도력 재생에, 신앙심은 재생·상점·지원 주문·선공 가중치에, 살기충전은 THAC0에 들어간다.
- 이 토픽이 만든 유효 능력치 투영을 다음 두 토픽(전투 기술·대기 공유 기술)이 그대로 쓴다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

남은 13개 동사는 설계 면이 세 갈래로 나뉜다. 한 PR로는 크다.

| 순서 | 토픽 | 동사 | 공통 기반 | 의존 |
|---|---|---|---|---|
| 1 | `class-self-buff-skills` (이 스펙) | 활보법·신원법·기공집결·살기충전·참선 | 잠력격발 뼈대 재사용, 시간제 자기 효과, 대상 없음, 전투 무관. **유효 능력치 투영 도입** | 없음 |
| 2 | `melee-attack-skills` (후속, `#206 (partial)`) | 기습·교란·맹공·차기 | 대상 지목(몬스터·플레이어), LT_ATTCK/LT_KICK 대기, 명중(THAC0)·피해 주사위·적대 등록·PvP 게이트·사망 seam·무기 내구, 대상 MBEFUD(교란·맹공), 기습의 은신 요구 | 1 — 기습의 대기(`dexterity > 18`), 맹공·차기의 자기 주사위(잠력격발 +5), 살기충전 THAC0를 유효값으로 읽는다 |
| 3 | `turn-cooldown-skills` (후속, `#206 (partial)`) | 혈도봉쇄·독살포·방혼술·흡성대법 | 네 기술이 **LT_TURNS 한 슬롯을 공유**, 몬스터만 대상, 레벨 차 성공률, LT_ATTCK 갱신(`world/quitGate.ts`가 기다리는 writer 둘 포함), 대상 상태(MPOISN·LT_SPELL)·즉사·흡수 | 1(신앙심·지식 유효값), 2와는 독립(순서는 2 뒤를 권고 — 대상 지목·사망 seam 조립을 2가 먼저 정리) |

토픽 2·3의 와이어도 이 토픽이 만드는 `skill:` 네임스페이스 파일(`protocol/skillCommands.ts`·`skillEvents.ts`)과 클라이언트 `interpretSkillCommand.ts`·`describeSkillEvent.ts`에 얹는다.

이 스펙 안의 목표(§2)는 G1(명령)·G2(투영)·G3(만료)·G4(물약)로 나뉘지만 한 토픽으로 둔다.

- **G1·G2·G3는 의존 사슬이다.** 투영 없이 명령만 넣으면 효과가 없는 기술이 되고, 만료 없이 넣으면 효과가 영구가 된다. 투영만 먼저 넣으면 수정 항 0개라 검증할 것이 없다.
- **다섯 기술이 같은 틀이다.** 규칙 표 하나와 핸들러 하나를 공유하므로 기술별로 나누면 같은 공유 파일(`router.ts`·`commandRegistryDeps.ts`·`interpretCommandLine.ts`·`errorLifetime.ts`·`combatLogFilter.ts`)을 다섯 번 고친다.
- **G4(특수 물약)는 몇 줄이다.** 비트가 생기는 이 토픽에서 OQ2를 닫는 것이 자연스럽다.

리뷰에서 크다고 판정되면 자를 자리: Story를 G2(투영, 와이어 없음) → G1+G3(명령·만료·와이어) → G4 순서로 두면 G2만 먼저 병합할 수 있다.

| Criterion | 판정 |
|---|---|
| Independently deployable | 예 — 새 명령·필드를 더한다. 투영은 활성 기술이 없으면 base와 같은 값을 낸다 |
| Independently revertible | 예 — 되돌리면 동사가 passthrough로 돌아간다. 캐릭터 필드 `selfBuffs`는 optional이라 남은 값은 무시된다 |
| Independent of other PRs | 예 — 병행 토픽 chat-channels-and-tell과 파일이 일부 겹치지만(§3.8) 서로의 변경을 기다리지 않는다. 와이어 번호는 D14로 정리한다 |
| Coupling Rationale | 위 세 항목 |

## 2. Goals

1. **G1 명령.** `skill:selfBuff { skill }` 명령이 §1.1.1의 판정 순서(클래스 → 사용 중 → (살기충전) 무기 → 대기 → 굴림)·성공률·지속·대기(성공 쿨다운, 실패 대기 10/110초)·문구를 따른다. 성공하면 본인에게 `skill:selfBuffResult{succeeded:true}`와 `character:stats`, 실패하면 `skill:selfBuffResult{succeeded:false}`를 돌려주고, 두 경우 모두 같은 방 다른 플레이어에게 `skill:selfBuffObserved`를 보낸다. 거부는 `error{rule_rejected, 원문}`이다.
2. **G2 유효 능력치 투영.** 활성 기술의 가산(민첩 +15·신앙심 +5·힘 +3·지식 +3, THAC0 −3)이 §3.4 표의 모든 게임 규칙 지점과 `character:stats`·`progress:trained`의 `stats`에 반영된다. 영속 `stats`는 바꾸지 않는다(D3).
3. **G3 만료.** 1Hz 만료 슬롯과 명령의 "만료 우선" 정리가 다섯 기술의 정리 전 만료값을 잠력격발과 **한 번에** 정리한다(최종 문서 1개, 재조립 1회). 만료된 기술마다 본인에게 `skill:selfBuffExpired{skill}`을 원본 순서로 보내고, 마지막에 `character:stats` 1개를 보낸다.
4. **G4 특수 물약.** 약병(pdice 4)의 `pstat`을 유효 능력치 합으로, `total_st`에 활성 활보법 +15·기공집결 +3·참선 +3·신원법 +3을 더한다(OQ2 닫기).
5. **G5 영속·보정.** `selfBuffs`가 저장 스냅샷·오프라인 보정·재접속 복원을 `upDmg`와 같은 규칙으로 탄다.
6. **G6 클라이언트·와이어·문서.** 입력란의 다섯 동사가 `skill:selfBuff`로 해석되고 결과·관찰·만료 이벤트가 원문으로 보인다. `PROTOCOL_VERSION`을 병합 시점 develop + 1로 올린다. 판정 단위 테스트, 투영 테스트, 실소켓 통합 테스트를 더하고 기준 문서(§7)를 고친다.

## 3. Architecture

### 3.1 구성 요소

```
client  interpretSkillCommand ── skill:selfBuff{skill} ──▶ router ──▶ createSelfBuffHandler
                                                                      │ upDmgExpiry(id, now)  ← 만료 우선(공유 루틴)
                                                                      │ judgeSelfBuff(rule, character, flags, wielded, now)
                                                                      │ rng() 1회
                                                                      ├ 성공: applyVitals → selfBuffs[skill]={until,readyAt}
                                                                      │       → commitRefreshedCharacter(재조립·register·마킹)
                                                                      └ 실패: selfBuffs[skill]={null, now+failWait} → register·마킹
1Hz upDmgExpiry 슬롯 ─▶ createUpDmgExpiry(확장) ─▶ 잠력격발 + 다섯 기술의 정리 전 만료값을 한 최종 문서로 정리
읽는 쪽:  composeCharacterFlags ─ projectBuffFlags ─ PHASTE·PPRAYD·PPOWER·PSLAYE·PMEDIT
          buildStatContext / toPlayerCombatState ─ selfBuffStatModifiers(flags)   (시각 없는 조립 경로)
          그 밖의 규칙 지점·표시 ─ effectiveStatsAt(character, now)
```

| 파일 | 패키지 | 역할 |
|---|---|---|
| `progression/selfBuffs.ts` (신규) | shared | 규칙 표 `SELF_BUFF_RULES`(기술별 클래스·능력치·가산·쿨다운·실패 대기·지속 식·문구 키), `SELF_BUFF_EXPIRY_ORDER`, `isSelfBuffActive(character, skill, now)`, `selfBuffDuration(skill, level)`, `selfBuffStatDeltas(activeSkills)`, `effectiveStatsAt(character, now)`, `selfBuffEffectOff`. `upDmg.ts`와 같은 위치·관례 |
| `schema/character.ts` | shared | `selfBuffs?: { haste?, pray?, power?, accurate?, meditate? }`, 각 엔트리 `{ until: int≥0 \| null, readyAt: int≥0 }`(D2). `upDmg` 블록 바로 뒤 |
| `protocol/skillCommands.ts` (신규) | shared | `selfBuffSkillSchema = z.enum([...])`, `skill:selfBuff` variant |
| `protocol/skillEvents.ts` (신규) | shared | `skill:selfBuffResult`·`skill:selfBuffObserved`·`skill:selfBuffExpired` |
| `protocol/commands.ts`·`events.ts`·`index.ts`·`version.ts` | shared | union 등록(각 1~3줄), 재노출, 버전 |
| `index.ts` | shared | `progression/selfBuffs` 배럴 노출 |
| `world/hexFlags.ts` | server | `PHASTE = 19`·`PPRAYD = 22`·`PPOWER = 52`·`PSLAYE = 53`·`PMEDIT = 54` |
| `magic/buffEffects.ts` | server | `projectBuffFlags`가 활성 기술의 비트를 세운다(PUPDMG 선례) |
| `combat/selfBuffModifiers.ts` (신규) | server | `selfBuffStatModifiers(flags): StatModifier[]`(비트 → 가산), `selfBuffThacoDelta(flags)`(PSLAYE → −3). 가산 값은 shared 규칙 표에서 읽는다 |
| `combat/buildStatContext.ts` | server | `effectiveStrength`·`effectiveDexterity`를 `effectiveStat(base, 수정 항)`으로 |
| `combat/playerState.ts` | server | `effectiveIntelligence`·`piety`를 같은 방식으로, `thaco = computeThaco(ctx) + selfBuffThacoDelta(flags)` |
| `combat/selfBuff.ts` (신규) | server | 순수 판정 `judgeSelfBuff`, 성공률(`upDmgChance`와 같은 식, D7), 굴림 seam 타입 |
| `ws/handlers/selfBuff.ts` (신규) | server | `createSelfBuffHandler` |
| `ws/selfBuffDeps.ts` (신규) | server | `SelfBuffHandlerDeps`, `assembleSelfBuffDeps(upDmgDeps)` — 잠력격발 deps에서 참조를 그대로 고른다(D12) |
| `ws/upDmgExpiry.ts` | server | 정리 대상에 `selfBuffs`를 더한다(D9). 150줄 안팎 → 필요하면 순수 계산을 `ws/timedSkillExpiry.ts`(신규)로 뺀다 |
| `ws/router.ts` | server | `GameCommandDeps.selfBuff?`와 등록 한 블록(`upDmg` 줄 바로 뒤) |
| `ws/commandRegistryDeps.ts` | server | `selfBuff: assembleSelfBuffDeps(wiring.upDmgDeps)` 한 줄(`upDmg:` 줄 바로 뒤) |
| `ws/characterStatsEvent.ts`·`ws/handlers/train.ts` | server | `stats`에 유효 능력치(D4) |
| `ws/handlers/hide.ts`·`doorPick.ts`·`flee.ts`·`move.ts`·`upDmg.ts`·`shopCommand.ts`, `progression/regen.ts`, `combat/dot.ts`·`healthPulse.ts` | server | base 읽기를 `effectiveStatsAt(character, now)`로(§3.4) |
| `ws/handlers/itemUseSpecialPotion.ts` | server | 약병 `pstat`·`total_st`(D10) |
| `character/timerShift.ts` | server | `selfBuffs` 엔트리별 `until`(null 아님)·`readyAt` 보정 |
| `world/markCharacterDirty.ts` | server | `selfBuffs` 2단 복사(엔트리마다 새 참조) |
| `commandLine/interpretSkillCommand.ts` (신규)·`interpretCommandLine.ts` | client | `haste`·`pray`·`power`·`accurate`·`meditate` 다섯 항목(`special` 줄 바로 뒤) |
| `components/describeSkillEvent.ts` (신규)·`describeEvent.ts` | client | 세 이벤트 문구, `describeEvent`는 위임 한 갈래(`describeAccountEvent` 선례) |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | client | 세 이벤트 항목(`combat:upDmg*` 항목 바로 뒤) |
| `transport/wsClient.ts` | client | 변경 없음 — 해석 결과는 기존 범용 송신 경로로 간다 |

`ws/liveWorldWiring.ts`·`ws/fsm/sessionFsm.ts`·`ws/plugin.ts`·`ws/assembleDeathSeams.ts`·`index.ts`(server 부팅)·`world/registerWorldSlots.ts`·`world/upDmgExpiryBinding.ts`·`ws/upDmgWiring.ts`·`save/*`는 바꾸지 않는다(§3.7).

### 3.2 와이어 계약 (프로토콜 develop + 1)

```ts
// 명령
{ type: 'skill:selfBuff', skill: 'haste' | 'pray' | 'power' | 'accurate' | 'meditate', id?: string }

// 이벤트 (상태 이벤트 — correlationId 없음. 거부는 error{rule_rejected, 원문}이 id를 반향)
{ type: 'skill:selfBuffResult', skill: SelfBuffSkill, succeeded: boolean }                                  // 본인
{ type: 'skill:selfBuffObserved', skill: SelfBuffSkill, actor: { characterId, name }, succeeded: boolean }   // 같은 방 다른 플레이어
{ type: 'skill:selfBuffExpired', skill: SelfBuffSkill }                                                     // 본인, 만료 1건마다
```

- 키 이름은 원본 함수 이름(`haste`·`pray`·`power`·`accurate`·`meditate`)이다. 클라이언트 동사 표의 handler 값과 같아 해석이 표 조회 한 번이다.
- `skill:` 네임스페이스는 직업 기술용이다. 잠력격발(`combat:upDmg*`)은 옮기지 않는다(비목표).
- 응답 순서: 성공 `[skill:selfBuffResult{true}, character:stats]`, 실패 `[skill:selfBuffResult{false}]`, 만료 `skill:selfBuffExpired`(원본 순서로 0~5개) → (잠력격발 만료가 함께면 그 순서 자리에 `combat:upDmgExpired`) → `character:stats` 1개.
- 관찰 이벤트는 `actorObservedFor`로 보낸다 — 행위자가 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 관찰자는 받지 않는다(잠력격발 #259 선례). 은신(PHIDDN)은 풀지 않고, 숨은 행위자의 이름은 관찰 이벤트에 실린다(원본 `broadcast_rom`과 같다).

### 3.3 명령 흐름 (`ws/handlers/selfBuff.ts`)

1. 명령당 `now` 1회. 라이브 캐릭터·현재 방이 없으면 `error{internal}`.
2. **만료 우선**: 공유 만료 정리 루틴(`upDmgExpiry`)을 같은 `now`로 부른다. `'failed'`면 판정 없이 `error{internal}`(다음 슬롯이 재시도). 확정된 정리는 이후 판정과 무관하게 남고, 판정은 루틴이 등록한 문서를 다시 읽어 한다.
3. **클래스**: `rule.classes`에 없고 `class < INVINCIBLE`이면 클래스 거부 문구.
4. **사용 중**: `isSelfBuffActive(character, skill, now)`면 사용 중 문구.
5. **무기**(살기충전만): WIELD 슬롯 착용 무기가 없으면 "장비하고 있는 무기가 없습니다!". 판정은 `findWieldedPair(pairObjects(live.inventory))`(전투 조립과 같은 함수).
6. **대기**: 엔트리가 있고 `now < readyAt`이면 `upDmgWaitMessage(readyAt - now)`.
7. 3~6 거부는 문서를 바꾸지 않고 굴리지 않는다. 응답은 `error` 1개다.
8. **굴림**: `chance = min(85, trunc((level+3)/4)*20 + bonusOf(effectiveStatsAt(character, now)[rule.chanceStat]))`, `rng() <= chance`면 성공.
9. **성공**: 기준 문서는 등록 전투상태가 있으면 `applyVitals(live.character, 등록 상태)`, 없으면 `live.character`(연마 선례 — 재조립이 문서 hp·mp를 전투상태에 덮어쓰므로 낡은 문서 값이 들어가지 않게 한다). 여기에 `selfBuffs[skill] = { until: now + selfBuffDuration(skill, level), readyAt: now + rule.cooldown }`을 얹어 `commitRefreshedCharacter`(재조립 → 새 전투상태 hp·mp 동기 → register → 마킹)로 확정한다. 재조립이 던지면 register·마킹 없이 전파되어 라우터가 `error{internal}`로 격리한다(라이브 문서·전투상태·저장 대기열 불변, 굴림 난수는 소비됐을 수 있다). 반환 `[skill:selfBuffResult{true}, characterStatsEvent(문서, now)]`.
10. **실패**: `selfBuffs[skill] = { until: null, readyAt: now + rule.failWait }` → register → 마킹. 효과·비트가 바뀌지 않아 재조립하지 않는다(잠력격발 실패 선례). 반환 `[skill:selfBuffResult{false}]`.
11. 9·10 모두 관찰 이벤트를 `isolateCall`로 격리해 보낸다(실패해도 본인 응답은 나간다, 이름 미해석이면 생략).

마나·실명·전투·침묵 검사와 은신 해제는 없다(원본과 같다). 전투 중에도 쓸 수 있다.

### 3.4 유효 능력치 투영

**모델.** 원본은 능력치 필드에 직접 `+=`하고 만료 때 `-=`한다. 포트는 잠력격발처럼 저장하지 않고 읽을 때 파생한다: `effective = base + Σ(활성 기술의 가산)`. 가산 표는 shared `SELF_BUFF_RULES` 하나다. 진입점은 둘이다.

- **시각 없는 조립 경로** — `buildStatContext(live, flags)`·`toPlayerCombatState(..., flags)`는 시각을 읽지 않는 규약이라(`playerState.ts` JSDoc) flags 비트에서 가산을 고른다(`selfBuffStatModifiers(flags)`, `effectiveStat(base, modifiers)`). 비트는 `projectBuffFlags(character, now)`가 `isSelfBuffActive`로 세우므로 두 경로의 활성 판정은 같은 함수다.
- **그 밖의 지점** — `effectiveStatsAt(character, now)`가 `isSelfBuffActive`로 직접 계산한다.

| 지점 | 읽는 능력치 | 바뀌는 것 | 경로 |
|---|---|---|---|
| `combat/buildStatContext.ts` → `computeAc`·`computeThaco`·`maxWeight`(`items/carryState`) | 민첩·힘 | AC(활보법), THAC0·소지 한도(기공집결) | flags |
| `combat/playerState.ts` `effectiveStrength` → `attackStats.ts` 피해 `bonus[str]` | 힘 | 근접 피해 | flags |
| `combat/playerState.ts` `effectiveIntelligence` → `magic/caster.ts` `intBonus` → 주문 실패·버프 지속·디버프 | 지식 | 참선 | flags |
| `combat/playerState.ts` `piety` → 선공 가중치(`aggro.ts`)·지원 주문(`executeSupportSpell.ts:178`)·PRMAGI 저항(`offensiveSpell.ts:194`) | 신앙심 | 신원법 | flags |
| `combat/playerState.ts` `dexterity` → 선공 회피(`aggro.ts:114`) | 민첩 | 활보법 | flags |
| `combat/playerState.ts` `thaco` | — | 살기충전 −3 (`computeThaco`의 클램프 **뒤**에 더한다 — 원본 c9:357이 이미 클램프된 필드에서 뺀다) | flags |
| `ws/handlers/hide.ts:140`·`doorPick.ts:53`·`flee.ts:192`·`move.ts:198`·`upDmg.ts:194` | 민첩 | 은신·자물쇠·도망·이동(등반 낙상)·잠력격발 성공률 | now |
| `progression/regen.ts:63`·`combat/dot.ts:177` | 지식 | 도력 재생 | now |
| `combat/healthPulse.ts:53` | 신앙심 | 재생 주기 | now |
| `ws/handlers/shopCommand.ts:288` | 신앙심 | 상점 계산 | now |
| `ws/handlers/itemUseSpecialPotion.ts:142` | 합계 | 약병 판정(D10) | now |
| `ws/characterStatsEvent.ts:50`·`ws/handlers/train.ts:148` | 다섯 | 와이어 `stats`(D4) | now |

맷집만 읽는 지점(`dot.ts:139`·`regen.ts:62`·`healthPulse.ts:54`·`autoFleeWiring.ts:65`)은 다섯 기술이 맷집을 바꾸지 않으므로 그대로 둔다. 능력치 성장(레벨업·승급·약병 +1)은 base `stats`에 쓰고, 유효값을 쓰지 않는다.

**재조립 시점.** 다섯 기술 모두 전투상태의 스냅샷 값(AC·THAC0·힘·지식·신앙심·민첩·flags)을 바꾸므로 성공(§3.3-9)과 만료(§3.5)에서 `refreshCombatState`로 다시 조립한다. 만료 시각과 다음 슬롯 사이(1초 미만)에는 `effectiveStatsAt`이 이미 비활성으로 읽고 전투상태는 아직 활성 스냅샷일 수 있다 — 잠력격발과 같은 정리 전 만료값 구간이고, 만료 슬롯이 creatureTick 앞이라 몬스터 자동 반격은 재조립된 상태로 판정된다.

### 3.5 만료 (`ws/upDmgExpiry.ts` 확장)

만료 정리 루틴 하나가 잠력격발과 다섯 기술을 함께 맡는다(D9). 원본 `update_ply`도 한 함수에서 차례로 처리한다.

| 단계 | 내용 |
|---|---|
| 대상 | `upDmg` 또는 `selfBuffs`의 어느 엔트리든 `until != null && now > until`이면 대상. 아니면 `'none'` |
| (a) 최종 문서 | 기준 문서(`applyVitals(live.character, 등록 상태)` 또는 `live.character`)에 정리 전 만료값인 엔트리만 `{ until: null, readyAt: 유지 }`로 바꾼다. 활성 엔트리와 이미 꺼진 엔트리는 그대로다. hp·mp는 클램프하지 않는다 |
| (b) 재조립 | 등록 전투상태가 있으면 1회 |
| (c) register | 만료 확정 |
| (d) 마킹 | 같은 최종 문서 |
| (e) 만료 이벤트 | 정리한 효과마다 원본 순서(활보법 → 기공집결 → 잠력격발 → 살기충전 → 참선 → 신원법)로 `skill:selfBuffExpired{skill}` 또는 `combat:upDmgExpired`. 각각 격리 |
| (f) 스탯 | `characterStatsEvent(최종 문서, now)` 1개 |

실패 경계·로그 억제(연속 실패 60회마다 1번)·라이브 미등록 정리·플레이어 단위 격리는 지금 루틴 그대로다. 결과 타입 `'none' | 'expired' | 'failed'`와 함수 이름·슬롯 이름(`upDmgExpiry`)은 바꾸지 않는다 — 부팅(`index.ts`)·`liveWorldWiring.ts`·`registerWorldSlots.ts`를 고치지 않기 위해서다(D9). 잠력격발 명령의 만료 우선 정리도 다섯 기술을 함께 정리하게 되며, 이는 원본에서 `update_ply`가 모든 효과를 한 번에 보는 것과 같다.

### 3.6 영속과 오프라인 보정

- `selfBuffs`는 `upDmg`와 같은 엔트리 규칙을 따른다: 키·엔트리 부재 = 사용 이력 없음, 끄기는 `until: null` 대입(flush가 `$set`만 쓴다), `readyAt`은 정리·만료 뒤에도 남는다. `.default`·backfill·`schemaVersion` bump가 없다.
- `markCharacterDirty` 스냅샷은 `selfBuffs`를 엔트리마다 새 객체로 복사한다(`upDmg`의 1단 복사보다 한 단 깊다).
- `shiftCharacterTimers`는 엔트리마다 `until`(null 아님)·`readyAt`을 오프라인 `delta`만큼 민다(원본 `player.c:121-126`). 원본의 `MIN(t, ltime)` 클램프는 잠력격발과 같이 옮기지 않는다.
- 진입 뒤 활성 판정·정리 전 만료값 처리·퇴장 시 미통지·정리 저장 전 종료의 재통지는 `up-damage.md` "오프라인 보정과 재시작 복원"의 표를 그대로 따른다.
- 사망·연마·강등은 다섯 기술을 풀지 않는다(원본이 PUPDMG만 푼다, c7:557·player.c:826).

### 3.7 바꾸지 않는 것

- `ws/liveWorldWiring.ts`(566)·`ws/fsm/sessionFsm.ts`(427) — 새 deps는 `commandRegistryDeps.ts`가 기존 `wiring.upDmgDeps`에서 조립한다(D12). 만료는 기존 슬롯·루틴을 넓힌다(D9).
- `ws/plugin.ts`(745)·`ws/assembleDeathSeams.ts`(737) — 세션 종결·사망 경로와 무관하다.
- 잠력격발 와이어(`combat:upDmg*`)·문구·판정 순서. 바뀌는 것은 성공률의 민첩이 유효값이 되는 것(D7)과 만료 루틴이 다른 효과를 함께 정리하는 것뿐이다.
- `docs/specs/stats-core.md`의 resolver 산술 — 입력 context의 `effective*` 값만 달라진다.

### 3.8 파일 상한·병행 토픽

현재 줄 수(develop df645226, `wc -l`): `protocol/commands.ts` 691, `protocol/events.ts` 736, `components/describeEvent.ts` 699, `ws/router.ts` 412, `ws/plugin.ts` 745, `ws/assembleDeathSeams.ts` 737, `ws/liveWorldWiring.ts` 566, `ws/fsm/sessionFsm.ts` 427, `ws/commandRegistryDeps.ts` 102, `commandLine/interpretCommandLine.ts` 82, `transport/errorLifetime.ts` 208, `components/combatLogFilter.ts` 129, `ws/upDmgExpiry.ts` 147, `magic/buffEffects.ts` 236, `combat/playerState.ts` 178, `schema/character.ts` 186, `docs/specs/transport-protocol.md` 847.

- 상한 근접 파일(`commands.ts`·`events.ts`·`describeEvent.ts`)에는 import와 union 등록·위임 한 갈래만 더한다(각 +1~4줄). 스키마·문구 본문은 새 파일(`skillCommands.ts`·`skillEvents.ts`·`describeSkillEvent.ts`·`interpretSkillCommand.ts`)에 둔다. `plugin.ts`·`assembleDeathSeams.ts`·`liveWorldWiring.ts`·`sessionFsm.ts`는 손대지 않는다.
- `transport-protocol.md`는 이미 800줄을 넘었다. 이 토픽의 와이어 상세는 새 진입 문서 `docs/specs/class-skills.md`(잠력격발의 `up-damage.md` 선례)에 두고, `transport-protocol.md`에는 버전 줄·이력 한 줄·링크만 더한다(D15).

**chat-channels-and-tell(구현 중, worktree `muhan.worktrees/chat-channels-and-tell`, 계획 `docs/topics/chat-channels-and-tell/implementation-plan.md`, Story 1 완료 2d70e506)과 겹치는 파일**

| 파일 | 그 토픽 | 이 토픽 | 충돌 완화 |
|---|---|---|---|
| `protocol/version.ts`(·`version.test.ts`·`index.test.ts`·`transport-protocol.md` 버전 줄) | develop + 1(예상 47) | develop + 1 | D14 — 나중에 병합하는 쪽이 develop 병합 뒤 다시 매긴다 |
| `protocol/commands.ts`·`events.ts`·`index.ts` | 채팅 와이어를 `chatCommands.ts`·`chatEvents.ts`로 분리, union 항목 | `skill*` import·union 항목 | 각자 새 파일에 본문, union 줄은 서로 다른 자리(이 토픽은 계정 명령 블록 뒤) |
| `ws/router.ts` | 채팅 핸들러 등록(5곳) | `selfBuff` 필드·등록 1블록 | `upDmg` 줄 바로 뒤에 둔다 |
| `ws/commandRegistryDeps.ts` | `chat` 갈래에 `resolveActorFlags`, 사회 채팅 deps | `selfBuff:` 한 줄 | `upDmg:` 줄 바로 뒤 |
| `commandLine/interpretCommandLine.ts` | 채팅 동사 항목 | 다섯 항목 | `special` 줄 바로 뒤(표 끝을 피한다) |
| `components/describeEvent.ts` | 채팅 표시 분리 | 위임 한 갈래 | `describeAccountEvent` 위임 옆 |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | 채팅 이벤트 5개 | 이벤트 3개 | `combat:upDmg*` 항목 뒤 |
| `schema/character.ts` | `familyRecall` 아래 boolean 3개 | `upDmg` 블록 아래 `selfBuffs` | 다른 자리 |
| `docs/specs/character-flags.md` | 수신 거부 필드 표 | 비트 소유권 표(`projectBuffFlags` 행)·소비 지점 | 다른 절 |
| `oracleVerbTable.ts` | 수정 | 수정 없음 | — |
| `world/markCharacterDirty.ts` | 무변경 확인 | `selfBuffs` 복사 한 줄 | 그 토픽은 diff 0만 확인하므로 순서 무관 |

그 토픽은 `liveWorldWiring.ts`·`sessionFsm.ts`·`assembleDeathSeams.ts`·`character/flags.ts`를 동결하고, 이 토픽도 앞의 셋을 바꾸지 않으며 `character/flags.ts`도 바꾸지 않는다(비트는 `buffEffects.ts`가 세운다).

### 3.9 테스트 전략

- **shared 단위**: `selfBuffs.ts` — 기술별 지속(레벨 16 → circle 4 → +0, 레벨 17 → circle 5 → +60, 레벨 37 → +120, 신원법 고정 300), 쿨다운·실패 대기(10/110), `isSelfBuffActive`(`now == until` 활성, 정리 전 만료값 비활성, null·부재 비활성), `effectiveStatsAt`(가산 합, 입력 불변, 활성 없음 = base와 같은 값의 새 배열).
- **골든 fixture**: 성공률은 잠력격발과 같은 식이라 기존 `up_dmg_chance.json`이 덮는다(D7). 지속 식은 `self_buff_duration.json`(생성기 `oracle/generators/selfBuffDurationFixture.ts`, server를 import하지 않는 독립 옮겨 적기, `+1` 음성 대조)으로 고정한다.
- **server 순수 판정**: `judgeSelfBuff` — 판정 순서(클래스 거부가 사용 중보다, 사용 중이 무기보다, 무기가 대기보다 먼저), 클래스 표(≥무적 통과, 허용 밖 거부), 거부 시 굴림 0회.
- **투영**: `buildStatContext`·`assemblePlayerCombatState` — 비트별 AC·THAC0·`effectiveIntelligence`·`piety`·`dexterity` 변화, PSLAYE −3이 `computeThaco` 클램프 뒤에 붙는다(클램프 하한에 걸린 THAC0에서도 3 더 낮아진다), 비트 없으면 지금과 같은 값. `projectBuffFlags` 비트 투영과 소유권 서로소(`character/flags.test.ts`의 파티션 검사).
- **핸들러**: 성공·실패·거부 응답, 관찰자 이벤트와 투명 필터, 성공 시 기준 문서가 전투상태 hp·mp를 얹는다, 재조립 실패 시 불변, 만료 우선 `'failed'` 시 `error{internal}`.
- **만료 루틴**: 여러 효과가 같은 틱에 만료될 때 이벤트 순서·`character:stats` 1개·재조립 1회, 일부만 만료일 때 나머지 유지, 기존 잠력격발 단독 테스트 무변경 통과.
- **지점 전환**: §3.4의 `now` 경로 지점마다 활성 기술이 결과를 바꾸는 테스트 1개(예: 활보법 중 은신 성공률, 참선 중 도력 재생, 신원법 중 상점 값).
- **특수 물약**: 원본과의 동치 — 활보법 활성에서 base 합 S일 때 원본(`pstat = S+15`, `total_st + 15`)과 같은 판정, 신원법 활성의 +5 대 +3 차이가 경계에서 드러나는 사례.
- **영속**: `timerShift`(엔트리별, null 유지, 키 부재 미생성), `markCharacterDirty`(엔트리 새 참조), `schema/character.test.ts`(엔트리 형태·음수 거부·strict).
- **실소켓 통합**: `selfBuffLiveWorld.integration.test.ts` — 성공 → 같은 방 관찰자 수신 → 시계를 만료 뒤로 → 1Hz 슬롯이 `skill:selfBuffExpired`·`character:stats` 송신, 재접속 복원 1건.
- **클라이언트**: `interpretSkillCommand`(다섯 동사, 인자 무시), `describeSkillEvent`(문구 표 전체), `errorLifetime`·`combatLogFilter` 열거.
- **동결 확인**: `git diff --exit-code` — `liveWorldWiring.ts`·`sessionFsm.ts`·`plugin.ts`·`assembleDeathSeams.ts`·`character/flags.ts`·`index.ts`(server)·`registerWorldSlots.ts`·`legacy/muhan`·`data/world`·`packages/port`.

## 4. Decisions

| Item | Decision | Rationale |
|---|---|---|
| D1 분할 | 남은 13개를 세 토픽(자기 강화 5 → 전투 기술 4 → 대기 공유 기술 4)으로 나누고 이 스펙은 첫 토픽 | 설계 면이 다르다(대상 없음/대상 지목+PvP/LT_TURNS 공유). 첫 토픽이 유효 능력치 투영을 만들어 뒤 토픽이 쓴다(§1.3) |
| D2 영속 형태 | `selfBuffs?: Partial<Record<SelfBuffSkill, { until: int\|null, readyAt: int }>>` 한 필드 | 잠력격발 `upDmg` 엔트리와 같은 모양이라 만료·보정·스냅샷 규칙을 그대로 쓴다. 다섯 개 최상위 필드보다 스키마·보정·복사 코드가 한 곳에 모인다. `buffs`는 주문번호 키 전용이라 쓰지 않는다 |
| D3 투영 | 능력치·THAC0를 저장하지 않고 읽을 때 파생한다. 영속 `stats`는 base만 | 원본의 "+= / −=" 필드 직접 변형은 구현 방식이다(stats-core). 잠력격발 투영 선례. 만료·해제가 값 되돌리기 없이 `until = null` 하나로 끝난다 |
| D4 와이어 `stats` | `character:stats.stats`·`progress:trained.stats`에 유효 능력치를 싣는다 | 원본은 능력치 필드 자체가 바뀌어 모든 표시가 가산된 값을 보인다. 와이어 형태는 그대로다 |
| D5 원본 THAC0 버그 | 살기충전 중 무기를 바꾸면 원본은 `compute_thaco`가 −3을 덮고 만료 때 +3을 더해 THAC0가 3 나빠진다. 재현하지 않고 활성 동안 −3, 만료 뒤 0 | 필드 직접 변형 모델의 부작용이다(구현 방식). 원본 `compute_thaco`의 PBLESS 줄(player.c:1021-1022)도 지역 변수만 바꿔 효과가 없다 |
| D6 규칙 표 | 다섯 기술의 차이(클래스·능력치·가산·쿨다운·실패 대기·지속 식·문구)를 shared `SELF_BUFF_RULES` 한 표에 두고 핸들러 하나가 쓴다 | 다섯 함수가 같은 틀이다. 기술별 핸들러는 같은 코드의 다섯 사본이 된다 |
| D7 성공률 | `min(85, circle*20 + bonus[유효 능력치])`. 잠력격발도 민첩을 유효값으로 읽게 바꾼다 | 원본은 그 시점 필드를 읽으므로 활보법 중 기공집결·살기충전·잠력격발 성공률이 오른다(as-shipped). 식이 `upDmgChance`와 같아 함수를 공유하고 기존 골든 fixture가 덮는다 |
| D8 대기 문구·값 | `upDmgWaitMessage`(`%d분 %02d초`)를 재사용. 성공 대기 = 원본 쿨다운(600/600/600/700/700), 실패 대기 = 쿨다운 − 590(10/10/10/110/110) | 원본 `t - ltime < 쿨다운` 검사와 실패 `ltime = t - 590`의 결과다. 살기충전·참선은 쿨다운이 700이라 실패 대기가 110초다 |
| D9 만료 | 기존 잠력격발 만료 정리 루틴·슬롯을 넓혀 여섯 효과를 한 최종 문서·재조립 1회로 정리한다. 이름·결과 타입·슬롯은 유지 | 원본 `update_ply` 한 함수와 같다. 별도 슬롯을 두면 부팅(`index.ts`)·`liveWorldWiring.ts`·`registerWorldSlots.ts`를 고쳐야 하고, 같은 틱에 재조립이 두 번 일어난다. 잠력격발의 "만료 1건당 통지 시도 1회" 보장을 그대로 잇는다 |
| D10 특수 물약 | 약병 `pstat` = 유효 능력치 합, `total_st` += 활성 활보법 15·기공집결 3·참선 3·신원법 3 | 원본 `pstat`은 가산이 들어간 필드 합이다. 이렇게 해야 원본 판정과 동치다(활보법은 상쇄, 신원법은 +5 대 +3으로 2 차이가 남는다). 살기충전은 능력치가 아니라 원본에도 가산이 없다 |
| D11 오프라인 보정 | 엔트리별 `until`·`readyAt`을 `delta`만큼 민다. `MIN(t, ltime)` 클램프 미이식 | 잠력격발 선례(`up-damage.md`)와 같은 근거 |
| D12 deps 조립 | `assembleSelfBuffDeps(wiring.upDmgDeps)` — 레지스트리·마킹·시계·방·이름·송신·투명 필터·로거·굴림(`upDmgRng` = `mrand(1,100)`)·만료 루틴을 참조 그대로 고른다 | 필요한 원재료가 잠력격발 deps에 모두 있다. `liveWorldWiring.ts`를 고치지 않는다(계정 명령의 `assembleQuitDeps` 선례). 만료 루틴은 같은 참조여야 두 경로가 같은 만료를 따로 처리하지 않는다 |
| D13 비트 투영 | PHASTE(19)·PPRAYD(22)·PPOWER(52)·PSLAYE(53)·PMEDIT(54)를 `projectBuffFlags`가 세운다 | 시각을 읽지 않는 전투 조립 경로가 flags로 가산을 고를 수 있다. 원본 소비처(특수 물약·DM 표시)가 비트를 읽는다. 다른 writer가 없어 소유권이 서로소다 |
| D14 와이어 번호 | 브랜치 기준 develop + 1. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 develop + 1로 다시 매긴다(`version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`class-skills.md`). chat-channels-and-tell이 먼저 병합되면 48 | 계정 명령 D12·채팅 계획 D13과 같은 규칙이다. 병행 토픽끼리 번호 충돌을 병합 순서로 푼다 |
| D15 문서 | 진입 문서 `docs/specs/class-skills.md`를 새로 두고(효과·투영·만료·와이어), `transport-protocol.md`에는 버전·이력·링크만 | `transport-protocol.md`가 847줄로 이미 크다. 뒤 두 토픽도 같은 문서에 절을 더한다 |
| D16 입력 | 다섯 동사는 인자를 받지 않고 입력된 인자는 버린다. 행동 막대 버튼은 더하지 않는다 | 원본 함수가 `cmnd`를 읽지 않는다. 입력란 해석으로 충분하고, 클래스별 기술이라 모든 사용자에게 버튼 다섯 개를 보이는 것은 맞지 않다 |
| D17 만료 해상도 | 1Hz, `now <= until` 활성 | 잠력격발과 같다. 원본은 20초 주기라 지속이 0~20초 길다(알려진 차이) |

## 5. Non-goals

- 토픽 2·3의 동사(기습·교란·맹공·차기·혈도봉쇄·독살포·방혼술·흡성대법)와 숨어의 물건 숨기기 분기.
- 잠력격발 와이어를 `skill:` 네임스페이스로 옮기는 일, 잠력격발 판정·문구 변경(D7의 민첩 유효값 제외).
- 활성 기술의 상태 표시(DM `dm2.c:362-369`, 스탯 패널의 효과 표시, 주석 처리된 설정 목록 줄 c5:873-877). `character:stats`의 능력치 값 변화만 범위 안이다.
- 공격 대기의 PHASTE 분기(c5:139-142, 두 갈래가 같아 효과 없음).
- 다른 주문·장비의 능력치 수정 항(저주 장비 등). 투영 구조는 그것들을 받을 수 있게 두지만 이 토픽은 다섯 기술만 넣는다.
- 만료 감지 주기를 원본 20초에 맞추는 일, 퇴장 직전 만료 통지(원본 `uninit_ply` → `update_ply`).
- 클래스 이름 표시나 도움말(`help/`) 연결.

## 6. Open Questions

- **OQ1 스탯 패널 표시.** D4로 `character:stats.stats`가 유효값이 되면 스탯 패널(`components/StatsPanel`)은 가산된 숫자만 보이고 base와 가산을 나눠 보이지 않는다. 원본 점수 화면과 같아 기본값으로 두지만, 효과 표시가 없는 상태에서 만료 때 숫자가 줄어드는 것이 혼란스러운지는 사용자 확인이 필요하다(별도 와이어 필드는 비목표).
- **OQ2 `progress:trained.stats`.** 연마 결과 이벤트의 `stats`를 유효값으로 바꾸는 것(D4)이 연마 화면의 "성장한 능력치" 표시와 맞는지 계획 단계에서 클라이언트 사용처를 확인한다. 맞지 않으면 그 이벤트만 base로 둔다.
- **OQ3 와이어 번호.** D14의 규칙은 정했고, 실제 값(47 또는 48)은 병합 순서에 달려 있다.
- **OQ4 유효값 전환 지점의 시각 인자.** §3.4의 `now` 경로 지점은 모두 핸들러·틱 컨텍스트에서 `now`를 이미 갖는 것으로 확인했다(`dot.ts`의 `now`, `shopCommand.ts`의 `deps.now`). 계획 단계에서 각 함수 시그니처에 `now`가 닿는지 다시 확인하고, 닿지 않는 곳은 호출부가 유효 능력치를 계산해 넘긴다.
- **OQ5 전투 중 실패 확정의 vitals.** §3.3 10단계에서 전투 중 실패를 확정할 때 `applyVitals` 없이 `live.character`를 바로 register·마킹하면 저장 스냅샷의 `hpCurrent`·`mpCurrent`가 전투 직전 값일 수 있다(`upDmg.ts` 실패 경로와 같은 모양). 계획 단계에서 `upDmg` 선례를 유지할지 `applyVitals`를 적용할지 확인해 정한다.

## 7. Related Documents

- `docs/specs/up-damage.md` — 잠력격발 뼈대(영속 엔트리·만료 루틴·슬롯 순서·오프라인 보정). 만료 루틴 확장(§3.5)과 성공률 민첩(D7)을 반영해 고친다
- `docs/specs/character-flags.md` — `projectBuffFlags` 비트 소유권 표에 다섯 비트, 소비 지점
- `docs/specs/stats-core.md` — effectiveStat 계층의 첫 소비자, "HP/MP 유효 최대치 래퍼" 옆에 유효 능력치 절
- `docs/specs/combat.md` — `buildStatContext`·`toPlayerCombatState` D1 갱신, THAC0 −3
- `docs/specs/items-equipment.md` — 특수 물약 OQ2 닫기, 소지 한도의 유효 힘
- `docs/specs/persistence.md`·`docs/specs/save-policy.md` — `selfBuffs` 스냅샷·보정
- `docs/specs/transport-protocol.md` — 버전·이력·`class-skills.md` 링크
- `docs/specs/class-skills.md` (신규) — 직업 기술 진입 문서
- `docs/glossary.md` — 직업 자기 강화 기술 다섯 이름과 코드 이름(`selfBuffs`, `haste`…), "유효 능력치"
- 선례 스펙: `git show 52c729a1:docs/topics/account-environment-commands/spec.md`, `git show 9b3e9342:docs/topics/movement-command-extensions/spec.md`
- 병행 토픽: `muhan.worktrees/chat-channels-and-tell/docs/topics/chat-channels-and-tell/implementation-plan.md`
- 오라클: `legacy/muhan/src/command9.c:89-429`, `player.c:348-422`, `magic1.c:554-575`, `global.c:293-389`, `mtype.h:94-105·160-203·360-405`
