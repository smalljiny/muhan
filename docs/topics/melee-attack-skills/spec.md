# 직업 전투 기술(기습·교란·맹공·차기) 연결 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #206 (partial)

> **Scope**: 에픽 #206 "명령 어휘 이식"의 직업 스킬 줄 중 두 번째 토픽 `melee-attack-skills`(`docs/specs/class-skills.md` 개요 표 순서 2). 대상을 지목하는 전투 기술 네 개(`기습`·`교란`·`맹공`·`차기`, 오라클 `backstab`·`circle`·`bash`·`kick`)를 원본 판정 순서·성공률·명중·피해·대기·상태 효과·문구대로 옮긴다. 네 기술은 몬스터와 사람을 모두 지목하고, 몬스터에게는 적대 등록·처치 보상 경로를, 사람에게는 PvP 게이트·PvP 사망 경로를 탄다. 와이어는 기존 `skill:` 네임스페이스에 명령 1개·이벤트 3개를 더하고 `world:unveiled.cause`에 값 하나를 더하며 `PROTOCOL_VERSION`을 병합 시점 develop + 1로 올린다(D15).

## 1. Overview

### 1.1 Background

**네 동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts`에 `기습`→`backstab`(:143), `교란`→`circle`(:148), `맹공`→`bash`(:149), `차기`→`kick`(:209)이 있고, 해석 핸들러 표(`commandLine/interpretCommandLine.ts` `HANDLERS`)에는 없다. 그래서 입력란에 치면 passthrough(`debug:echo`)로 간다. 서버에는 대응 명령이 없다 — `docs/specs/combat.md` "근접 공격의 사람 대상" 절은 "백스탭·서클·후려치기·발차기 계열의 사람 대상(명령 자체가 없다)"을 범위 밖으로 적었다.

**명령 테이블** (`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`): `{ "기습", 45, backstab }`(:316), `{ "교란", 50, circle }`(:321), `{ "맹공", 51, bash }`(:322), `{ "차기", 97, kick }`(:387). 함수는 `command7.c:342-522`(backstab), `command8.c:340-477`(circle), `command8.c:487-703`(bash), `command8.c:1157-1336`(kick)이다. 클래스 번호는 `mtype.h:94-105`(자객 1·권법가 2·불제자 3·검사 4·도술사 5·무사 6·포졸 7·도둑 8·무적 9·초인 10). "≥무적"은 `class >= INVINCIBLE`이다.

#### 1.1.1 오라클 판정 표 — 기술별 처리 순서

번호는 원본 실행 순서다. "LT" 열은 그 단계까지 대기 슬롯을 소모했는지다.

**기습 `backstab` (command7.c:342-522)** — 도둑(8)·자객(1)·≥무적

| # | 단계 | 줄 | 실패 시 | LT |
|---|---|---|---|---|
| 1 | 클래스 | :352-356 | "도둑과 자객만 사용할 수 있는 기술입니다." | — |
| 2 | 인자 없음 **또는 실명(PBLIND)** | :357-360 | "누구를 기습하시려구요?" | — |
| 3 | 무기(`ready[WIELD-1]`)가 SHARP(0)·THRUST(1)가 아님 | :361-365 | "기습을 하시려면 도나 검종류의 무기가 필요합니다." | — |
| 4 | LT_ATTCK 대기 `t < LT` | :366-371 | `please_wait(LT − t)` | — |
| 5 | 대상: 방 몬스터 먼저, 없으면 방 사람. 자기·질의 2바이트 미만은 미해석 | :372-382 | "그런건 여기 없어요." | — |
| 6 | 몬스터가 이미 나를 적으로 가짐(`is_enm_crt`) | :383-387 | "당신은 그와/그녀와 싸울 수 없습니다."(MMALES) | — |
| 7 | 사람: RNOKIL → 선악(패거리·`check_war`) → 플레이어 매혹(공격자 PCHARM ∧ 피해자 목록에 공격자) → 피해자에게 선행 문구 | :388-418 | §1.1.3 문구 | — |
| 8 | 몬스터 MUNKIL | :419-423 | "당신은 그를/그녀를 해칠수 없습니다." | — |
| 9 | 매혹2: 대상 이름이 공격자 매혹 목록에 있음 ∧ 공격자 PCHARM(몬스터·사람 공통) | :424-427 | "당신은  %s를  너무 좋아해서   그렇게 할 용기가   나지 않는군요." | — |
| 10 | **투명(PINVIS) 해제만** — 은신(PHIDDN)은 아직 유지 | :428-433 | — | — |
| 11 | LT_ATTCK `ltime = t`, `interval = dexterity > 18 ? 1 : 2` | :434-438 | — | 소모 |
| 12 | 몬스터: `add_enm_crt` + 찌르기 문구(본인·방) → MMGONL 거부 → MENONL(무기 adjustment < 1, 클래스 조건 없음) 거부. 사람: 찌르기 문구(본인·피해자·방) | :439-462 | MMGONL "당신의 무기는 %M에게는 아무 소용이 없습니다." / MENONL "당신의 무기는 %M에게 아무 소용이 없습니다." (적대는 등록됨, 은신 유지) | 소모 |
| 13 | 무기 `shotscur < 1`이면 부서짐 → 소지품으로, 방 문구, `interval *= 2` | :463-474 | (포트 미이식, D11) | 소모 |
| 14 | 임계 `n = thaco − armor/8 + 2`. **은신이 아니면 `n = 21`**(1d20으로 불가능). 은신 해제 | :476-479 | — | 소모 |
| 15 | `mrand(1,20) >= n` 명중: 피해 `mdice(무기)`, 도둑은 `× (mrand(20,35)/10)`(정수 나눗셈 → 2 또는 3), 그 외(자객·≥무적) `× 5`. 원장 `m = min(hpcur, n)`·숙련(포트 미이식). 대상 `class > CARETAKER`면 `n = 1`. `hpcur −= n`. 처치면 문구 + 무기 `shotscur--`(미이식) + `die()`, 아니면 `check_for_flee`(첫 줄 `return`이라 무동작, creature.c:631) | :480-514 | — | 소모 |
| 16 | 빗맞음: "허공을 쳤습니다.", 방 "그가/그녀가 기습을 시도했지만 상대방이 피했습니다."(PMALES), `interval *= 3` | :515-520 | — | 3배 |

**교란 `circle` (command8.c:340-477)** — 권법가(2)·검사(4)·≥무적

| # | 단계 | 줄 | 실패 시 | LT |
|---|---|---|---|---|
| 1 | 인자 없음(**실명 검사 없음**) | :352-355 | "누구를 교란시키려구요?" | — |
| 2 | 클래스(**인자 검사 뒤**) | :361-365 | "권법가와 검사만 쓸수 있는 기술입니다." | — |
| 3 | 대상(자기·2바이트 미만 미해석) | :367-379 | "그런것은 여기 없습니다." | — |
| 4 | 사람: RNOKIL → 선악 → 매혹(**피해자 PCHARM** ∧ 피해자 목록에 공격자) | :381-412 | §1.1.3 | — |
| 5 | LT_ATTCK 대기(**대상·PvP 검사 뒤**) | :414-420 | `please_wait` | — |
| 6 | 은신 해제, 투명 해제 | :422-428 | — | — |
| 7 | 성공률 `chance = 50 + (circle(나) − circle(대상))*10 + (bonus[나 민첩] − bonus[대상 민첩])*2`; 대상이 몬스터이고 MUNDED(14)면 `−= 5 + circle(대상)*2`; `min(80, ·)`; 대상 MNOCIR(44) 또는 나 PBLIND면 `chance = 1` | :430-436 | — | — |
| 8 | 몬스터 MUNKIL 거부(**대기 미소모**) → `add_enm_crt` | :438-445 | "당신은 그를/그녀를 해칠수 없습니다." | — |
| 9 | `mrand(1,100) <= chance` 성공: 지속 `권법가 mrand(6,9)`, 그 외 `mrand(6,12)` → 대상 `LT_BEFUD = t + 지속`, 몬스터면 MBEFUD. `interval = 2`. 실패: `interval = 3` | :447-471 | — | — |
| 10 | `ltime = t` | :473 | — | 소모 |

교란에는 "이미 싸우는 중" 검사가 없다 — 전투 중에도 쓴다. 사람 대상의 `LT_BEFUD`는 플레이어에게 읽는 곳이 없어(update.c:259는 활성 몬스터 순회) 효과가 없다.

**맹공 `bash` (command8.c:487-703)** — 권법가(2)·검사(4)·≥무적

| # | 단계 | 줄 | 실패 시 | LT |
|---|---|---|---|---|
| 1 | 인자 없음 또는 실명 | :499-502 | "누굴 때립니까?" | — |
| 2 | 클래스 | :508-512 | "권법가와 검사만 쓸수 있는 기술입니다." | — |
| 3 | 대상 | :514-527 | "그런 것은 여기 없습니다." | — |
| 4 | 몬스터가 이미 나를 적으로 가짐 / 사람: RNOKIL → 선악 → 매혹(피해자 PCHARM) | :529-565 | "당신은 그와/그녀와 싸우는 중입니다." / §1.1.3 | — |
| 5 | LT_ATTCK 대기 | :567-573 | `please_wait` | — |
| 6 | `ltime = t`, `interval = 1` | :575-576 | — | 소모 |
| 7 | 은신·투명 해제 | :578-584 | — | 소모 |
| 8 | 몬스터: MUNKIL → MMGONL → MENONL(클래스 조건 없음) 거부 — **세 거부 모두 `add_enm_crt` 앞**이라 적대 미등록 → `add_enm_crt` | :586-606 | "…해칠 수 없습니다." / "당신의 무기가 %M에게 아무소용이 없는듯 합니다." / "…아무 소용이 없는듯 합니다." | 소모 |
| 9 | 성공률 `50 + Δcircle*10 + bonus[나 힘]*3 + Δbonus[민첩]*2 + (권법가 5)`, `min(85, ·)` (실명 상한 20은 2단계가 막아 죽은 코드) | :608-614 | — | 소모 |
| 10 | `mrand(1,100) <= chance` → (무기 부서짐 :618-626, 미이식) → 임계 `thaco − armor/8`, `mrand(1,20) >= n` 명중: 대상 `LT_BEFUD = t + mrand(5,8)`·몬스터 MBEFUD → 피해 `무기 ? trunc(mdice(무기)*1.5) : mdice(자기)*3` → 권법가 `mrand(1,100) > 50`이면 `trunc(n*1.5)`, 검사 `mrand(1,100) > 50`이면 `n*3` → 원장 `m = min(hpcur, n)`(숙련 미이식) → **검사면 `n = max(trunc(hpcur/4), n)`**(원장 뒤) → 대상 `class > CARETAKER`면 1 → `hpcur −= n` → `interval = 1` → 처치 `die()` / 아니면 무동작 flee | :616-683 | — | 소모 |
| 11 | 임계 빗맞음 또는 성공률 실패: 실패 문구 | :685-699 | — | 소모 |

맹공은 몬스터에게 **개시 전용**이다(4단계 — 이미 적대 중이면 거부). 사람에게는 적대가 없으므로 반복해 쓸 수 있다.

**차기 `kick` (command8.c:1157-1336)** — 권법가(2)·≥무적

| # | 단계 | 줄 | 실패 시 | LT |
|---|---|---|---|---|
| 1 | 인자 없음 또는 실명 | :1169-1172 | "누굴 공격합니까?" | — |
| 2 | 클래스 | :1174-1177 | "권법가만 쓸수 있는 기술입니다." | — |
| 3 | 대상(**질의 2바이트 미만 검사 없음**, 자기만 미해석) | :1184-1197 | "그런 것은 여기 없습니다." | — |
| 4 | 사람: RNOKIL → 선악 → 매혹(피해자 PCHARM). **"이미 싸우는 중" 검사 없음** | :1199-1230 | §1.1.3 | — |
| 5 | **LT_KICK** 대기 | :1232-1238 | `please_wait` | — |
| 6 | `LT_KICK ltime = t`, `interval = 2` | :1240-1241 | — | 소모 |
| 7 | 은신·투명 해제 | :1243-1249 | — | 소모 |
| 8 | 몬스터: MUNKIL → MMGONL → MENONL(**`class < CARETAKER`일 때만**) 거부 → `add_enm_crt` | :1251-1271 | "…해칠 수 없습니다." / "당신의 공격이 %M에게 아무소용이 없는듯 합니다." / "…아무 소용이 없는듯 합니다." | 소모 |
| 9 | 성공률 `50 + Δcircle*10 + bonus[힘]*3 + Δbonus[민첩]*2 + (권법가 5) + (class > INVINCIBLE 5)`, `min(85, ·)` | :1273-1280 | — | 소모 |
| 10 | 굴림 성공 → 임계 `thaco − armor/8`, 명중: 피해 `mdice(자기)*8`(무기·힘 무관) → 원장(숙련 없음) → `class > CARETAKER`면 1 → `hpcur −= n` → 체력 막대 `display_status`(:1301) → `LT_KICK interval = 3` → 처치/무동작 flee | :1282-1317 | — | 3초 |
| 11 | 실패 문구 | :1318-1332 | — | 소모 |

차기는 LT_ATTCK를 건드리지 않는다 — 일반 공격·자동 반격 박자와 독립인 별도 슬롯이다.

**공통 표기**: `circle(x) = trunc((x.level + 3)/4)`, `bonus[]`는 `shared` `bonusOf`, 모든 `/`는 C 정수 나눗셈(`Math.trunc`). "자기 주사위"는 클래스 성장 주사위(`class_stats[class]`)이고 잠력격발(PUPDMG) 중에는 pdice +5다(`attackStats.ts` `playerBaseDamage`의 맨손 분기와 같다, `command9.c:236`).

#### 1.1.2 문구 (끝의 `\n` 제외, `%M이`·`%j`는 포트 관례대로 `이(가)`·`을(를)` 병기)

| 기술 | 본인 | 대상(사람) | 방 관찰자 |
|---|---|---|---|
| 기습 공통 선행 | "당신은 `<대상>`의 뒤로 몰래 기어가 옆구리를 쿡~ 찌릅니다." | "`<공격자>`이(가) 당신의 뒤로 몰래 기어가 옆구리를 쿡~ 찌릅니다." → "`<공격자>`이(가) 당신의 옆구리를 쿡~ 찌릅니다." | "`<공격자>`이(가) `<대상>`의 옆구리를 쿡~ 찌릅니다." |
| 기습 명중 | "당신은 N 만큼의 피해를 주었습니다." | "당신은 `<공격자>`에게서 N 만큼의 피해를 입었습니다." | (없음) |
| 기습 빗맞음 | "허공을 쳤습니다." | "그가/그녀가 기습을 시도했지만 상대방이 피했습니다." | 같음 |
| 교란 성공 | "당신은 이리저리 왔다갔다 하면서 `<대상>`을(를) 교란시킵니다." | "`<공격자>`이(가) 당신주위를 어지럽게 돌아다닙니다." | "`<공격자>`이(가) `<대상>` 주위를 뱅글뱅글 돕니다." |
| 교란 실패 | "당신은 적을 교란시키는데 실패하였습니다." | "`<공격자>`이(가) 당신을 교란시키려고 합니다." | "`<공격자>`이(가) `<대상>`을(를) 교란시키려고 합니다." |
| 맹공 명중 | "당신은 N점의 맹공을 가했습니다." | "`<공격자>`이(가) N점의 맹공을 가했습니다." | "`<공격자>`이(가) `<대상>`에게 맹공을 가합니다." |
| 맹공 실패 | "당신의 맹공이 실패했습니다." | "`<공격자>`이(가) 당신에게 맹공을 가하려 합니다." | "`<공격자>`이(가) `<대상>`에게 맹공을 가하려 합니다." |
| 차기 명중 | "당신은 발차기로 N점의 공격을 가했습니다." | "`<공격자>`이(가) 발차기로 N점의 공격을 가했습니다." | "`<공격자>`이(가) `<대상>`에게 발차기로 공격을 가합니다." |
| 차기 실패 | "당신의 발차기가 실패했습니다." | "`<공격자>`이(가) 당신에게 발차기를 하려고 합니다." | "`<공격자>`이(가) `<대상>`에게 발차기를 하려고 합니다." |
| 처치(기습·맹공·차기) | "당신은 `<대상>`을(를) 죽였습니다." | — | "`<공격자>`이(가) `<대상>`을(를) 죽였습니다." |
| 투명 해제 | "당신의 모습이 서서히 드러납니다." | — | "`<공격자>`의 모습이 서서히 드러납니다." |

- 투명 해제 문구는 근접 공격(`command5.c:133-134` "드러났습니다")과 시제가 다르다 → 새 `UnveilCause` 값(D9).
- 기습 빗맞음의 대명사는 공격자 성별(PMALES = `gender === 1`)이다. 사람 피해자도 `broadcast_rom`에 포함되어 같은 문구를 받는다.
- 맹공 방 문구의 `%m`은 대상 이름 소문자화 변형이라 한글에서는 `%M`과 같다.
- 차기 명중 뒤 본인에게 대상 체력 막대(`display_status`)가 붙는다 — 근접 공격도 같은 막대를 내지만(`command5.c:327`) 포트 `combat:attacked`가 싣지 않으므로 옮기지 않는다(알려진 차이).

#### 1.1.3 사람 대상 거부 문구

| 게이트 | 기습 | 교란 | 맹공·차기 |
|---|---|---|---|
| RNOKIL | "이 방에서는 싸울 수 없습니다." | 같음 | 같음 |
| 공격자 선함 | "당신은 선해서 다른 사람을 공격할 수 없습니다." | "당신은 선해서 다른 사용자를 공격할 수 없습니다." | 교란과 같음 |
| 피해자 선함 | "그 사용자는 선해서 보호받고 있습니다." | 같음 | 같음 |
| 플레이어 매혹 | "당신은 `<피해자>`을(를) 아끼기 때문에 그를 해칠 수 없습니다." | "당신은 `<피해자>`를 너무 좋아해서 그렇게 할 수 없습니다." | "당신은 `<피해자>`을(를) 너무 좋아해 그렇게 할 수 없습니다." |

선악 검사는 근접 공격(`command5.c:181`)과 달리 **레벨 128 조건이 없다**. 통과해도 대기 증분(+3)이 없다. 패거리·`check_war` 구조는 같다.

#### 1.1.4 포트 현황 (develop d890afc6)

- **근접 공격**(`ws/handlers/attack.ts` 457줄·`attackPlayer.ts` 275·`attackCommon.ts` 102): 대상 2단 해석(`resolveRoomCreature` → `resolveRoomPlayer`, 자기·EUC-KR 2바이트 미만 미해석), 은신 해제(`releaseStealth`)·투명 해제(`releaseInvisibility(id, 'attack')`)·전투상태 재조립(`assemblePlayerCombatState`)·`nextAttackAt` 소모, `initiateAttack`(무적 pre/`registerEnemy`/post, `checkPvpGate`, `resolveAttack`, `fireDeath`), `withOpenerAwards`·`notifyContributors`·`broadcastToObservers`·`writeBackVitals`, PvP는 피해자 `refreshCombatState` → 통지 → `firePvpDeath` → `notifyPlayerDeath`.
- **명중 굴림이 다르다**: 근접 공격의 플레이어 명중은 `mrand(1,30)`(`HIT_ROLL_MAX_PLAYER`)·PFEARS/PBLIND 보정이다. 네 기술은 `mrand(1,20)`이고 보정이 없다 → `rollHit`를 쓰지 않는다.
- **PvP 규칙표**: `combat/pvp.ts` `checkPvpGate(input, rules)`가 `PvpRules`(문구 3종·`alignmentLevelCap?`·`lowLevelGuard`·`cooldownIncrement`)를 받는다. 기술용 표만 더하면 된다(문구가 기습만 한 단어 다르다).
- **혼동 상태**: 몬스터 MBEFUD(`hexFlags.ts` 51)·`CreatureInstance.befuddledUntil`·만료(`world/autonomic.ts:84-88`)·피해 1/3(`attackStats.ts monsterDamage`)이 혼동 주문(`magic/castDebuff.ts applyDebuffToCreature`)으로 이미 있다. 교란·맹공은 같은 필드를 쓴다.
- **없는 것**: MUNDED(14)·MNOCIR(44) 비트 상수, LT_KICK 대응 필드, 무기 종류(`type`) 조회(`WeaponDamage`에 없음 — `findWieldedPair(...).template.type`로 읽는다), 무기 숙련·`shotscur` 실제 감소(근접 공격도 미이식, `combat.md` "의도적 미이식").
- **직업 자기 강화 기술**(PR #333): `skill:` 네임스페이스(`protocol/skillCommands.ts` 29줄·`skillEvents.ts` 41), 클라이언트 `interpretSkillCommand.ts`·`describeSkillEvent.ts`, 유효 능력치(살기충전 THAC0 −3은 전투상태 `thaco`에 이미 들어 있다 — 기습과 맞물린다).
- **quitGate 주석**: `world/quitGate.ts`의 "LT_ATTCK writer 대조" 주석은 미이식 writer를 `turn`·`absorb`뿐이라 적었으나 기습·교란·맹공도 LT_ATTCK writer다. 이 토픽이 `nextAttackAt`을 쓰므로 주석을 고친다.

### 1.2 Purpose

네 기술을 원본 판정 순서·수치·문구대로 연결해 도둑·자객·권법가·검사의 클래스 고유 전투 수단을 되살린다. 근접 공격의 대상 해석·해제·재조립·사망 seam·통지 헬퍼를 그대로 재사용하고, 기술별 차이(순서·성공률·피해·대기 슬롯·상태 효과·문구)는 순수 규칙 모듈 하나에 모은다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

목표는 G1(판정·효과)·G2(와이어·클라이언트)·G3(문서·테스트)이고, G1이 네 기술 × 두 대상 종류(몬스터·사람)로 넓다.

- **네 기술은 한 뼈대를 공유한다.** 대상 해석·PvP 게이트·은신/투명 해제·전투상태 등록·사망 seam·통지가 같고, 다른 것은 단계 순서와 수치뿐이다. 기술별로 나누면 같은 공유 파일(`router.ts`·`commandRegistryDeps.ts`·`skillCommands.ts`·`interpretCommandLine.ts`·`errorLifetime.ts`·`combatLogFilter.ts`)과 와이어 enum을 네 번 고치고 `PROTOCOL_VERSION`을 네 번 올린다.
- **G1과 G2는 의존 사슬이다.** 와이어 없는 판정은 호출 경로가 없고, 판정 없는 와이어는 빈 명령이다.

**권고: 한 토픽.** 리뷰에서 크다고 판정되면 자를 자리는 대상 종류다.

| 분할안 | 내용 | 와이어 | 장단 |
|---|---|---|---|
| 2a `melee-attack-skills` | 네 기술의 **몬스터 대상**. 대상 해석은 몬스터만 하고, 사람 이름은 기술별 "그런 …없습니다" 문구로 미해석 처리한다(2b가 사람 해석 단계를 더한다) | `skill:melee`·`skill:meleeResult`·`skill:meleeObserved`, `unveilCause 'skill'` | 소셜 토픽 사망 공지와 겹침 없음 |
| 2b `melee-skill-pvp` | 사람 대상(PvP 규칙표·매혹 거부·피해자 이벤트·PvP 사망·사망 공지 처치자) | `skill:meleeReceived`, 대상 판별 union에 `player` 추가 | 와이어 번호를 한 번 더 올린다 |

| Criterion | 판정(한 토픽) |
|---|---|
| Independently deployable | 예 — 새 명령·이벤트만 더한다. 기존 공격·주문 경로는 바뀌지 않는다(`attackStats.ts`의 자기 주사위 헬퍼 추출은 행위 불변) |
| Independently revertible | 예 — 되돌리면 네 동사가 passthrough로 돌아간다. 영속 스키마 변경이 없다 |
| Independent of other PRs | 조건부 — 소셜 토픽(#37)이 `notifyPlayerDeath`에 `killerId`를 더한다. 이 토픽은 소셜 병합 **뒤** develop에서 시작하거나, 먼저 시작했으면 병합 전에 develop을 받아 `killerId`를 넘긴다(D16) |
| Coupling Rationale | 위 두 항목 |

## 2. Goals

1. **G1 판정과 효과.** `skill:melee { skill, target, ordinal? }`가 §1.1.1의 기술별 단계 순서·거부 문구·성공률·명중 임계(1d20)·피해 식·대기(LT_ATTCK = `nextAttackAt`, LT_KICK = 새 `nextKickAt`)·상태 효과(교란·맹공의 몬스터 MBEFUD + `befuddledUntil`)를 따른다. 몬스터 대상은 적대 등록·피해 원장·처치 보상(`fireCreatureDeath`)·기여자 통지·관찰자 `world:room`을, 사람 대상은 기술용 PvP 규칙표·매혹 거부·피해자 되쓰기·PvP 사망(`firePvpDeath` → `notifyPlayerDeath`)을 탄다.
2. **G2 와이어·클라이언트.** 본인 `skill:meleeResult`, 사람 피해자 `skill:meleeReceived`, 같은 방 관찰자 `skill:meleeObserved`와 `world:unveiled{cause:'skill'}`를 더하고 `PROTOCOL_VERSION`을 병합 시점 develop + 1로 올린다. 입력란 `<대상>[ 서수] 기습`처럼 SOV로 친 네 동사가 `skill:melee`로 해석되고 결과가 §1.1.2 원문으로 보인다.
3. **G3 문서·테스트.** 순수 규칙 단위 테스트(성공률·임계·피해·대기·단계 순서), 골든 fixture, 핸들러 테스트, 실소켓 통합 테스트(몬스터 처치·PvP 처치·소셜 사망 공지 처치자)를 더하고 `docs/specs/class-skills.md`에 절을 더한다.

## 3. Architecture

### 3.1 구성 요소

```
client  interpretMeleeSkillCommand ── skill:melee{skill,target,ordinal?} ──▶ router ──▶ createMeleeSkillHandler(attackDeps)
                                                                                         │ prepare: 시각·라이브·flags·방 1회
                                                                                         │ MELEE_SKILL_STEPS[skill] 순서로 단계 실행
                                                                                         │   (클래스·인자/실명·무기·대기·대상·적대중·PvP·매혹·MUNKIL …)
                                                                                         ├─ 몬스터 ─▶ meleeSkillCreature.ts
                                                                                         │     해제·등록·대기 → 무적/적대 → 굴림(combat/meleeSkill.ts)
                                                                                         │     → 피해·원장·MBEFUD → fireDeath(withOpenerAwards)
                                                                                         │     → notifyContributors → broadcastToObservers(skill:meleeObserved, killed)
                                                                                         │     → writeBackVitals → [world:unveiled?, skill:meleeResult, character:stats, world:room?]
                                                                                         └─ 사람 ─▶ meleeSkillPlayer.ts
                                                                                               refreshCombatState(피해자) → checkPvpGate(SKILL_PVP_RULES[skill])
                                                                                               → 굴림·피해 → skill:meleeReceived → skill:meleeObserved
                                                                                               → 생존: writeBackVitals(피해자) / 사망: firePvpDeath → notifyPlayerDeath(killerId)
```

| 파일 | 상태 | 역할 |
|---|---|---|
| `packages/server/src/combat/meleeSkill.ts` | 신규(<300) | 순수 규칙: `MELEE_SKILLS`·클래스 표·대기 슬롯(`attack`/`kick`)·성공률(`circleChance`·`bashChance`·`kickChance`)·임계(`skillHitThreshold`: `thaco − trunc(armor/8) + (기습 2)`, 기습 비은신 21)·피해(`backstabDamage`·`bashDamage`·`kickDamage`, 굴림 순서 고정)·교란 지속·대기 간격. 굴림은 `CombatRng` 주입 |
| `packages/server/src/combat/meleeSkillRules.ts` | 신규(<200) | 거부·문구 상수(`Record<MeleeSkill, …>`), `SKILL_PVP_RULES: Record<MeleeSkill, PvpRules>`(`alignmentLevelCap` 없음, `cooldownIncrement` 0), 기술별 단계 순서 표 `MELEE_SKILL_STEPS` |
| `packages/server/src/ws/handlers/meleeSkill.ts` | 신규(<400) | `createMeleeSkillHandler(deps: AttackHandlerDeps)` — 사전 단계(부작용 없는 거부)와 대상 해석, 종류 분기 |
| `packages/server/src/ws/handlers/meleeSkillCreature.ts` | 신규(<400) | 몬스터 대상 실행 |
| `packages/server/src/ws/handlers/meleeSkillPlayer.ts` | 신규(<400) | 사람 대상 실행 |
| `packages/server/src/ws/handlers/meleeSkillEvents.ts` | 신규(<200) | 세 이벤트 빌더(필드 드리프트를 한 함수로 막는다 — `attack.ts judgementFields` 선례) |
| `packages/server/src/combat/attackStats.ts` | 수정(95 → ~105) | `playerSelfDice(state)`(클래스 주사위 + PUPDMG pdice +5)를 export로 추출해 `playerBaseDamage`와 맹공·차기가 공유. 행위 불변 |
| `packages/server/src/combat/playerState.ts` | 수정(181 → ~190) | `nextKickAt?: number`(선택, 부재 = 0) — LT_KICK. 저장하지 않는다 |
| `packages/server/src/combat/assemblePlayerCombatState.ts` | 수정(120 → ~123) | `CombatStateCarry`·`toCarry`에 `nextKickAt` |
| `packages/server/src/world/hexFlags.ts` | 수정(+4) | `MUNDED = 14`(mtype.h:425)·`MNOCIR = 44`(mtype.h:455) |
| `packages/server/src/world/quitGate.ts` | 주석만 | LT_ATTCK writer 목록에 기습·교란·맹공 추가 |
| `packages/server/src/ws/router.ts` | 수정(+4) | `GameCommandDeps.meleeSkill?`, `skill:melee` 등록(`selfBuff` 블록 바로 뒤) |
| `packages/server/src/ws/commandRegistryDeps.ts` | 수정(+1) | `meleeSkill: wiring.attackDeps`(`selfBuff:` 줄 바로 뒤, D13) |
| `packages/shared/src/protocol/skillCommands.ts` | 수정(29 → ~60) | `meleeSkillSchema`(`'backstab'|'circle'|'bash'|'kick'`), `meleeSkillCommandSchema` |
| `packages/shared/src/protocol/skillEvents.ts` | 수정(41 → ~120) | 세 이벤트 스키마 |
| `packages/shared/src/protocol/commands.ts` | 수정(+2) | import·union 한 줄(`selfBuffCommandSchema` 바로 뒤) |
| `packages/shared/src/protocol/events.ts` | 수정(+5) | union 세 줄(`selfBuffExpiredEventSchema` 바로 뒤)·주석, `unveilCauseSchema`에 `'skill'` |
| `packages/shared/src/protocol/index.ts` | 수정(+5) | export |
| `packages/shared/src/protocol/version.ts`(·`version.test.ts`·`index.test.ts`) | 수정 | develop + 1 |
| `packages/shared/src/oracle/generators/meleeSkillFixture.ts`·`fixtures/melee_skill.json` | 신규 | 골든 fixture(§3.8) |
| `packages/client/src/commandLine/interpretMeleeSkillCommand.ts` | 신규(<120) | `<대상>[ 서수] 동사` 해석, 로컬 거부 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 수정(+5) | `HANDLERS`에 네 항목(`meditate` 줄 바로 뒤)·import |
| `packages/client/src/components/describeMeleeSkillEvent.ts` | 신규(<250) | §1.1.2 문구 표(`Record<MeleeSkill, …>`) |
| `packages/client/src/components/describeSkillEvent.ts` | 수정(+6) | 세 이벤트 위임 |
| `packages/client/src/components/describeEvent.ts` | 수정(+4) | `UNVEIL_TEXT`에 `skill` |
| `packages/client/src/transport/errorLifetime.ts`·`components/combatLogFilter.ts` | 수정(각 +3) | 세 이벤트 행 |

### 3.2 와이어 계약 (프로토콜 develop + 1)

| 항목 | 내용 |
|---|---|
| 명령 | `skill:melee { skill: 'backstab'\|'circle'\|'bash'\|'kick', target: string, ordinal?: int, id? }` — `target`·`ordinal`은 `targetOrdinalPayloadSchema`를 spread(대상 필수, `progress:teach` 선례). `instanceId` 지목은 두지 않는다(D14) |
| 본인 | `skill:meleeResult { skill, target, succeeded, damage, died }` |
| 사람 피해자 | `skill:meleeReceived { skill, attacker: { characterId, name } \| null, attackerMale, succeeded, damage, died }` |
| 관찰자 | `skill:meleeObserved { skill, actor: { characterId, name }, actorMale, target, succeeded, died }` |
| `target` | `{ kind: 'creature', instanceId, name } \| { kind: 'player', characterId, name }` 판별 union |
| 투명 해제 | `world:unveiled.cause`에 `'skill'` |
| 거부 | 새 이벤트 없이 `error{rule_rejected, 원문}`(`id` 반향). 조립 오류는 `error{internal}` |

- `succeeded`: 기습·맹공·차기는 명중(성공률·임계 모두 통과), 교란은 성공률 통과. `damage`는 정수 ≥ 0이고 실패·교란은 0, `died`는 교란이면 항상 false(스키마 refine으로 고정).
- 관찰자 이벤트는 피해 수치를 싣지 않는다 — 원본 방 문구에 수치가 없다. `actorMale`·`attackerMale`은 기습 빗맞음의 "그가/그녀가"에만 쓴다.
- `actor.name`·`attacker.name`은 `skillEvents.ts`의 금지 문자 refine을 거친 스키마를 쓴다(`skill:selfBuffObserved` 선례). 세 이벤트 모두 상태 이벤트라 `correlationId`가 없다.
- **수신자별 순서**

  | 수신자 | 몬스터 대상 | 사람 대상 생존 | 사람 대상 사망 |
  |---|---|---|---|
  | 본인 | (`world:unveiled`) → `skill:meleeResult` → `character:stats` → (처치면 `world:room`) — 핸들러 반환 | (`world:unveiled`) → `skill:meleeResult` → `character:stats` — 반환 | 같은 세 이벤트 → 피해자 퇴장 presence → `world:room` — **전부 push, 반환 없음**(`attackPlayer.ts` D10 선례) |
  | 피해자 | — | `skill:meleeReceived` → `character:stats` | `skill:meleeReceived{died}` → (소셜 병합 뒤 `chat:notice{died}`) → 부활 알림 → `inventory:snapshot{death}` → `character:stats` |
  | 관찰자 | `skill:meleeObserved` → (처치면 `world:room`) | `skill:meleeObserved` | `skill:meleeObserved{died}` → 피해자 퇴장 presence → `world:room` |

- 관찰자 범위·가림은 `broadcastToObservers` 그대로다 — 공격자(사람 대상이면 피해자도)를 뺀 방 점유자, 공격자나 피해자를 보지 못하는(투명·PDINVI 없음) 관찰자는 건너뛴다. 투명은 결과 통지 전에 이미 풀리므로 실제로는 은신 중이던 공격자의 이름이 해제 뒤에 나간다. 피해자 이벤트의 `attacker`는 피해자에게 투명한 공격자면 null이다(`combat:pvpReceived` 선례).
- 처치 문구("…을(를) 죽였습니다")는 별도 이벤트 없이 `died: true`로 표현한다.

### 3.3 명령 흐름

**공통 전처리** (`meleeSkill.ts`, 부작용 없음): `now` 1회 → 라이브 캐릭터(없으면 internal) → `composeCharacterFlags(live.character, now)` 1회 → 방(없으면 internal) → 등록 전투상태 조회. 그다음 `MELEE_SKILL_STEPS[skill]`의 순서로 단계를 실행한다. 단계는 다음 집합이고 기술마다 순서와 포함 여부만 다르다(§1.1.1).

| 단계 | 내용 | 포트 대응 |
|---|---|---|
| class | 허용 클래스 ∨ `class >= INVINCIBLE` | `live.character.class` |
| blind | 기습·맹공·차기: PBLIND면 인자 없음 문구 | `F_ISSET(flags, PBLIND)`. 인자 없음은 클라이언트가 먼저 거부(D12) |
| weapon | 기습: 착용 무기 `template.type ∈ {0,1}` | `findWieldedPair(pairObjects(live.inventory))` |
| wait | 대기 슬롯 `now < nextAttackAt`(또는 `nextKickAt ?? 0`) → `pleaseWaitMessage(slot − now)` | 미등록이면 대기 없음(`attack.ts` (6) 선례) |
| target | 몬스터 → 사람 2단. 자기·(차기 제외) EUC-KR 2바이트 미만은 미해석 → 기술별 문구 | `resolveRoomCreature`·`resolveRoomPlayer`(공격자 flags로 가시성) |
| fighting | 기습·맹공: 몬스터 `enemies`에 공격자 | `creature.enemies.includes(id)` |
| pvp | 사람: 피해자 라이브·전투상태 조회(없으면 internal) → 피해자 재조립 → `checkPvpGate(…, SKILL_PVP_RULES[skill])` → 플레이어 매혹 | D7·D8 |
| munkil | 몬스터 MUNKIL(사전 단계는 기습만, 아래 참고) | 기술별 문구(MMALES 대명사) |
| charm2 | 기습만: 대상이 공격자 매혹 목록에 있음 ∧ 공격자 매혹 중 | 몬스터 `isCharmed(state.charmList, creature.name)`, 사람 `state.charmedPlayers.includes(victimId)`, 둘 다 `charmedUntil >= now` |

사전 단계가 모두 통과하면 **실행 단계**로 넘어간다. 실행 단계는 원본 순서대로 해제·전투상태 등록·대기 소모·무적 post·적대 등록·굴림을 섞는다.

| 기술 | 실행 순서 |
|---|---|
| 기습 | 투명 해제 → 전투상태 재조립·등록 → `nextAttackAt = now + (유효 민첩 > 18 ? 1 : 2)` → 몬스터: `registerEnemy` → MMGONL/MENONL(클래스 조건 없음) 거부(은신 **유지**) → 은신 여부 읽기(`flags`의 PHIDDN, 해제 전 스냅샷) → 은신 해제(엔트리가 바뀌면 flags 재합성·재등록) → 굴림 → 빗맞음이면 `nextAttackAt = now + interval*3` |
| 교란 | 은신 해제 → 투명 해제 → 재조립·등록 → 성공률 계산 → 몬스터 MUNKIL 거부(**대기 미소모**, 해제는 이미 일어남) → `registerEnemy` → 굴림 → `nextAttackAt = now + (성공 2 / 실패 3)` |
| 맹공 | 재조립·등록 → `nextAttackAt = now + 1` → 은신·투명 해제 → 몬스터 MUNKIL·MMGONL·MENONL(클래스 조건 없음) 거부(**적대 미등록**) → `registerEnemy` → 굴림 |
| 차기 | 재조립·등록 → `nextKickAt = now + 2` → 은신·투명 해제 → 몬스터 MUNKIL·MMGONL·MENONL(`class < CARETAKER`) 거부 → `registerEnemy` → 굴림 → 명중이면 `nextKickAt = now + 3` |

- 사전 단계 표의 `munkil`은 기습만 사전 단계에서 본다(:419, 해제 앞). 교란은 해제 뒤·대기 미소모(:422-443), 맹공·차기는 대기 소모·해제 뒤(:575 → :587)라 실행 단계에서 본다.
- 맹공·차기 MUNKIL은 대기 소모·해제 뒤 거부다(원본 :575 → :587).
- 재조립은 `assemblePlayerCombatState(current, flags, carry)` + `combatRegistry.register` — `attack.ts` (8)과 같다. 대기는 등록된 상태 객체에 in-place로 쓴다.
- **굴림 순서(시드 고정 테스트의 기준)**: 기습 `1d20 → mdice(무기) → (도둑) mrand(20,35)`; 교란 `1d100 → (성공) 지속`; 맹공 `1d100 → (성공) 1d20 → (명중) mrand(5,8) → mdice → (권법가·검사) 1d100`; 차기 `1d100 → (성공) 1d20 → (명중) mdice(자기)`.
- **피해 적용**: 몬스터는 `applyCombatantDamage`(in-place `hpcur −= n`)·`accumulateDamage(ledgers.for(instanceId), id, m)`, 사람은 피해자 전투상태 `hpCurrent −= n`. `m`은 맹공 검사 `max` 보정 **전** 값이다(원본 순서). 대상 HP가 이미 1 미만(사망 취소 상태)이면 피해·원장·사망을 건너뛰고 빗맞음으로 처리한다(`resolveAttack` 진입 가드와 같은 이유, D10).
- **처치**: 몬스터 `hpcur < 1`이면 `forgetCharmOnKill` → `fireDeath`(`withOpenerAwards`로 감싸 기여자 수집) → `notifyContributors` → 관찰자 `killed: true`. 사람이면 피해자·관찰자 통지 뒤 `firePvpDeath(dead, room, now, attackerId)` → `notifyPlayerDeath(..., { killerId: attackerId })`. 공격자 쪽 단계 실패와 무관하게 피해자 사망 처리를 항상 실행한다(`attackPlayer.ts` D18).
- **상태 효과**: 교란 성공·맹공 명중의 몬스터 대상은 `flags = F_SET(flags, MBEFUD)`·`befuddledUntil = now + 지속`(덮어쓰기, `applyDebuffToCreature` 선례 — 그 함수를 재사용해 `{ applied: true, flag: MBEFUD, dur }`(`DebuffOutcome`의 필수 `applied` 포함)를 넘긴다). 사람 대상에는 남기지 않는다(원본 LT_BEFUD를 사람에게 읽는 곳이 없다, `debuffPlayerEffects.ts` 혼동 행과 같은 판단).
- **되쓰기**: 공격자는 `writeBackVitals`(재조회 문서에 hp·mp만 얹음)로 마킹하고 그 문서로 `character:stats`. 사람 피해자 생존은 같은 함수로 되쓰고 `character:stats`를 보낸다.

### 3.4 대기 슬롯

| 원본 | 포트 | writer |
|---|---|---|
| LT_ATTCK | `PlayerCombatState.nextAttackAt`(기존) | 기습(1/2, 빗맞음 ×3)·교란(2/3)·맹공(1). 근접 공격·자동 반격(`combatTick`)과 같은 필드라 기술 뒤 자동 반격 박자와 `끝` 게이트(`quitGate`)가 그대로 따라온다 |
| LT_KICK | `PlayerCombatState.nextKickAt?`(신규, 선택) | 차기(2, 명중 3)만. 저장하지 않고 `toCarry`로 재조립을 넘긴다. 세션 종결로 전투상태가 지워지면 사라진다(`nextCastAt` 선례) |

원본 `interval` 대입과 `ltime = t`는 포트에서 `slot = now + interval`이다. 원본은 LT를 저장하지만 1~6초 대기라 라이브 전용으로 둔다(`pickCooldowns.ts` D5와 같은 판단).

### 3.5 전투·사망 경로와의 관계

- **몬스터 처치**는 `fireCreatureDeath` seam(`assembleDeathSeams.ts`, 무변경)이 경험치·전리품·방 제거를 한다. 라운드 통지기(`combatRoundNotifier.ts`)를 거치지 않는다 — 근접 공격 오프너 처치와 같다.
- **몬스터 적대 등록 뒤**의 반격은 기존 `combatTick`이 맡는다. 교란·맹공의 MBEFUD는 몬스터 근접 피해를 1/3로 만들고(기존 `monsterDamage`) `autonomic`이 만료시킨다.
- **사람 처치**는 `firePvpDeath`(무변경)와 `notifyPlayerDeath`를 쓴다. 소셜 토픽(#37 Story 9)이 `notifyPlayerDeath`에 `PlayerDeathTarget.killerId?`와 부활 알림 앞 `chat:notice{died}`(RSUVIV 제외, 처치자 이름은 수신자별 가림)를 더한다. 이 토픽의 PvP 사망 호출은 `killerId: attackerId`를 넘긴다. **`killerId`가 선택 필드라 빠뜨려도 컴파일되지 않으므로** 통합 테스트가 사망 공지의 처치자 이름을 단언한다(D16).
- **공격자가 이후 몬스터 반격으로 죽는 경우**는 라운드 통지기 경로(소셜이 사망 공지를 넣는 지점)이고 이 토픽은 손대지 않는다.

### 3.6 바꾸지 않는 것

- `ws/plugin.ts`(747)·`ws/assembleDeathSeams.ts`(737)·`ws/liveWorldWiring.ts`(566)·`ws/fsm/sessionFsm.ts` — deps는 `wiring.attackDeps`를 그대로 쓴다(D13).
- `ws/handlers/attack.ts`·`attackPlayer.ts`·`attackCommon.ts`(공용 export만 import)·`combat/initiateAttack.ts`·`combat/resolveAttack.ts`·`combat/pvp.ts`·`combat/combatTick.ts`·`ws/combatRoundNotifier.ts`·`ws/playerDeathNotice.ts`.
- 근접 공격 와이어(`combat:attacked`·`combat:pvp*`)와 그 문구.

### 3.7 파일 상한·병행 토픽

**줄 수** (`wc -l`, develop d890afc6 / 소셜 worktree 756556d1): `protocol/commands.ts` 675/675, `protocol/events.ts` 697/699, `protocol/index.ts` 178/190, `ws/router.ts` 438/439, `ws/commandRegistryDeps.ts` 112/113, `ws/plugin.ts` 747, `ws/assembleDeathSeams.ts` 737, `components/describeEvent.ts` 692/692, `transport/errorLifetime.ts` 219/221, `components/combatLogFilter.ts` 140/142, `commandLine/interpretCommandLine.ts` 106/109, `combat/playerState.ts` 181, `combat/assemblePlayerCombatState.ts` 120, `combat/attackStats.ts` 95, `docs/specs/combat.md` 923, `docs/specs/transport-protocol.md` 890, `docs/specs/class-skills.md` 273.

| 파일 | 이 토픽 증분 | 소셜·줄임말 증분(계획) | 예상 최종 | 상한 |
|---|---|---|---|---|
| `commands.ts` | +2 | 소셜 0, 줄임말 +5 | ~682 | 800 |
| `events.ts` | +5 | 소셜 +2, 줄임말 +3 | ~707 | 800 |
| `describeEvent.ts` | +4 | 줄임말 +3 | ~699 | 800 |
| `router.ts` | +4 | 소셜 +1, 줄임말 +5 | ~448 | 800 |
| `plugin.ts`·`assembleDeathSeams.ts`·`liveWorldWiring.ts`·`sessionFsm.ts` | 0 | 소셜 `plugin.ts` +3(≤750) | — | 무변경 |

- 상한 근접 파일에는 import·union 등록·위임·표 행만 더한다. 본문은 새 파일에 둔다. 새 파일은 각각 400줄 미만이다.
- `combat.md`(923)·`transport-protocol.md`(890)는 이미 800줄을 넘는다. 이 토픽의 상세는 진입 문서 `class-skills.md`에 새 절로 두고, `combat.md`에는 "범위 밖" 문장 교체와 링크, `transport-protocol.md`에는 버전 줄·이력 한 줄·링크만 더한다.

**병행 토픽과 겹치는 파일**

- social-actions-and-world-notices(#37, 구현 중 S1~S8, worktree `muhan.worktrees/social-actions-and-world-notices`, `PROTOCOL_VERSION` 49 예정)
- command-aliases(#206 partial, 계획 확정, 소셜 병합 뒤 착수, develop + 1)

| 파일 | 소셜 | 줄임말 | 이 토픽 | 충돌 완화 |
|---|---|---|---|---|
| `protocol/version.ts`(·`version.test.ts`·`index.test.ts`·`transport-protocol.md` 버전 줄) | 49 | merge-base + 1 | merge-base + 1 | D15 — 나중에 병합하는 쪽이 develop 병합 뒤 다시 매긴다 |
| `protocol/commands.ts` | `chatEmote` → `chatAction` 교체 | 계정 블록 뒤 3줄 | `selfBuffCommandSchema` 뒤 1줄 | 서로 다른 자리 |
| `protocol/events.ts` | 채팅 블록 2줄 | 계정 이벤트 블록 1줄 | `skillEvents` 블록 3줄 + `unveilCauseSchema` 1값 | 서로 다른 자리 |
| `protocol/index.ts` | `chat*`·`socialActions` export | `alias*`·`legacyByteWidth` export | `skillCommands`·`skillEvents` export 블록 안 | 서로 다른 블록 |
| `ws/router.ts` | `chat:emote` 삭제, `cast` 블록 안 `chat:action` | `options` 블록 안 3줄 | `selfBuff` 블록 뒤 새 블록 | 서로 다른 블록 |
| `ws/commandRegistryDeps.ts` | `train:` 줄 교체 | 무변경(동결) | `selfBuff:` 뒤 1줄 | 줄임말은 diff 0을 기준 커밋으로 확인하므로 순서 무관 |
| `commandLine/interpretCommandLine.ts` | 본문 `action` 갈래·import | 본문 `ply_aliases` 갈래·import | `HANDLERS` 표 4항목·import | 표와 본문이 다른 자리 |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | `chat:acted`·`chat:notice` 행 | `alias:table` 행 | `skill:selfBuff*` 행 뒤 3행 | 서로 다른 자리 |
| `components/describeEvent.ts` | 무변경 | 위임 +3 | `UNVEIL_TEXT` +4 | 서로 다른 자리 |
| `ws/playerDeathNotice.ts` | `killerId?`·사망 공지 단계 | — | 호출만(`killerId` 전달) | D16 |
| `ws/handlers/attackPlayer.ts`·`offensiveAtPlayer.ts` | `killerId` 한 필드 | — | 무변경 | — |
| `ws/combatRoundNotifier.ts` | 사망 공지 단계 | — | 무변경 | — |
| `ws/plugin.ts` | 입장·퇴장 공지 | 무변경 | 무변경 | — |
| `docs/specs/transport-protocol.md` | 버전·이력·링크 | 버전·이력·링크 | 버전·이력·링크 | 병합 순서대로 이력 줄을 잇는다 |
| `docs/glossary.md` | 감정표현·공지 용어 | 줄임말 용어 | 네 기술 이름 | 서로 다른 행 |

- **사망 경로 관계**: 이 토픽의 PvP 처치는 소셜이 사망 공지를 넣는 두 지점 중 `notifyPlayerDeath`를 탄다(라운드 통지기는 타지 않는다). 몬스터 처치는 사망 공지 대상이 아니다(플레이어 사망만 공지).
- 소셜의 "무변경" 목록(`assembleDeathSeams.ts`·`move.ts`·`pvpWiring.ts`·`healthPulseWiring.ts`·`liveWorldWiring.ts`)과 줄임말의 "무변경" 목록(`plugin.ts`·`liveWorldWiring.ts`·`commandRegistryDeps.ts`·`sessionFsm.ts`·`liveWorldEntry.ts`·`options.ts` 등) 중 이 토픽이 바꾸는 것은 `commandRegistryDeps.ts` 한 줄뿐이다. 줄임말 계획은 자기 merge-base 대비 diff 0을 보므로, 이 토픽이 먼저 병합되면 줄임말 브랜치의 merge-base에 이미 포함되어 영향이 없다.

### 3.8 테스트 전략

- **순수 규칙**(`combat/meleeSkill.test.ts`): 교란 성공률(레벨·민첩 차, MUNDED 감산, 80 상한, MNOCIR·실명 1), 맹공·차기 성공률(힘 보너스 ×3, 권법가 +5, 차기 `class > INVINCIBLE` +5, 85 상한, 음수 하한 없음), 임계(`trunc(armor/8)` 음수 armor 절사, 기습 +2, 비은신 21), 기습 배수(도둑 20~29 → 2·30~35 → 3, 자객·≥무적 5), 맹공 피해(무기 `trunc(×1.5)`, 맨손 ×3, 권법가·검사 굴림 51/50 경계, 검사 `max(trunc(hp/4), n)`이 원장 `m` 뒤), 차기 `mdice(자기)*8`과 PUPDMG pdice +5, `class > CARETAKER` → 1, 교란 지속(권법가 6~9, 그 외 6~12), 굴림 순서(스크립트 rng로 소비 개수 단언).
- **단계 순서**(`meleeSkillRules.test.ts`·핸들러): 기습 클래스가 인자/실명보다, 교란 인자가 클래스보다, 교란 대기가 대상·PvP 뒤, 기습 대기가 대상 앞, 차기 2바이트 미만 사람 질의 허용, 기습·맹공 "이미 싸우는 중"·교란·차기 미검사. 다층 guard 원칙대로 각 거부 케이스는 앞 단계를 모두 통과하는 입력으로 쓴다.
- **골든 fixture**: `oracle/generators/meleeSkillFixture.ts`(server를 import하지 않는 독립 옮겨 적기, `+1` 음성 대조) → `fixtures/melee_skill.json` — 세 성공률 식과 기습 배수·맹공 피해 보정.
- **핸들러(몬스터)**: 성공·실패·거부별 응답 순서, 대기 소모 여부(교란 MUNKIL 미소모, 맹공·차기 MUNKIL 소모, 기습 MMGONL 소모·은신 유지·적대 등록, 맹공 MMGONL 적대 미등록), 기습 비은신 → 항상 빗맞음·대기 ×3, MBEFUD·`befuddledUntil` 부여, 처치 → `fireCreatureDeath` 1회·기여자 통지·관찰자 `world:room`, 사망 취소 상태 대상 → 피해 없음, 공격자 경험치가 사망 seam 등록 문서에서 읽힌다(`attack.ts` 재조회 선례).
- **핸들러(사람)**: 기술용 PvP 문구·레벨 128 조건 없음·대기 증분 0, 교란·맹공·차기 매혹 조건이 피해자 매혹 상태를 보고 기습은 공격자 매혹 상태를 본다(D8), 피해자 `skill:meleeReceived`·관찰자 가림, 생존 되쓰기, 사망 갈래 push 순서와 격리(공격자 재조회 실패여도 `notifyPlayerDeath` 실행), 피해자에게 MBEFUD·대기 변화 없음.
- **차기 슬롯**: `nextKickAt`이 `nextAttackAt`과 독립(차기 직후 일반 공격 가능, 일반 공격 직후 차기 가능), `toCarry`로 재조립을 넘는다.
- **실소켓 통합**(`meleeSkillLiveWorld.integration.test.ts`): 맹공으로 몬스터 개시 → 다음 틱 몬스터 반격이 1/3 피해, 기습 처치 → 경험치·방 갱신, PvP 차기 처치 → 피해자 부활·관찰자 수신, **소셜 병합 뒤** 사망 공지 `chat:notice{died, killer:{kind:'player', name}}` 수신(D16).
- **클라이언트**: `interpretMeleeSkillCommand`(SOV `고블린 기습`·`고블린 2 맹공`, 인자 없음 기술별 로컬 문구, 서수 범위 밖), `describeMeleeSkillEvent`(문구 표 전체, 대명사, 처치 줄), `errorLifetime`(`skill:meleeResult`만 transient 해제)·`combatLogFilter`(셋 다 전투 로그) 열거.
- **동결 확인**: `git diff --exit-code` — `plugin.ts`·`assembleDeathSeams.ts`·`liveWorldWiring.ts`·`sessionFsm.ts`·`attack.ts`·`attackPlayer.ts`·`initiateAttack.ts`·`resolveAttack.ts`·`pvp.ts`·`combatTick.ts`·`combatRoundNotifier.ts`·`playerDeathNotice.ts`·`legacy/muhan`·`data/world`·`packages/port`. 기존 테스트 중 `PlayerCombatState` 리터럴을 쓰는 파일은 `nextKickAt`이 선택 필드라 바뀌지 않는다.

## 4. Decisions

| Item | Decision | Rationale |
|---|---|---|
| D1 범위 | 네 기술을 한 토픽으로, 대상은 몬스터·사람 모두 | 한 뼈대를 공유하고 와이어 enum이 하나다. 분할 시 자리는 대상 종류(§1.3) |
| D2 명령 하나 | `skill:melee { skill, target, ordinal? }` 하나에 네 기술. 키는 원본 함수 이름이고 클라이언트 동사 표 handler 값과 같다 | `skill:selfBuff` 선례(D6 규칙 표 + 핸들러 하나). 해석이 표 조회 한 번이다 |
| D3 단계 표 | 기술별 처리 순서를 `MELEE_SKILL_STEPS` 데이터로 두고 핸들러가 순서대로 실행한다 | 네 함수의 단계 집합은 같고 순서·포함만 다르다(§1.1.1). 순서 차이가 거부 문구·대기 소모·은신 해제를 바꾸므로 데이터로 고정하고 테스트한다 |
| D4 명중 | `mrand(1,20) >= thaco − trunc(armor/8) (+2 기습)`. PFEARS·PBLIND 보정 없음. `thaco`는 등록 전투상태 값(살기충전 −3 포함) | 원본 네 함수의 식이다. 근접 공격의 `rollHit`(1d30·보정)와 다르다 |
| D5 피해 | 기술 피해에 힘 보너스·숙련·치명타·불발·PALADIN 보정·다중공격이 없다. 맹공·차기의 자기 주사위는 PUPDMG pdice +5를 포함한다 | 원본 식 그대로. 자기 주사위는 `playerSelfDice`로 근접 공격과 한 함수를 쓴다 |
| D6 유효 능력치 | 성공률의 레벨·민첩·힘, 기습 대기의 `dexterity > 18`은 유효값(전투상태 `dexterity`·`effectiveStrength`)을 쓴다 | 원본은 그 시점 필드를 읽는다(class-skills D7과 같은 as-shipped) |
| D7 PvP 규칙 | `SKILL_PVP_RULES[skill]` — RNOKIL "이 방에서는 싸울 수 없습니다.", 선악 레벨 조건 없음, 저레벨 보호 없음, 증분 0, 기습만 "다른 사람을" | `checkPvpGate`의 규칙표 seam을 그대로 쓴다(주문 D1 선례). `pvp.ts`는 바꾸지 않는다 |
| D8 매혹 조건 | 원본 조건을 그대로 옮긴다 — 기습은 공격자 매혹 중 ∧ 피해자 목록에 공격자(근접 공격과 같다) + 매혹2, 교란·맹공·차기는 **피해자** 매혹 중(`victim.charmedUntil >= now`) ∧ 피해자 목록에 공격자. 교란·맹공·차기·기습 모두 `del_charm_crt`를 하지 않는다 | 원본 판정 그대로(as-shipped). 피해자 PCHARM을 보는 것은 원본 오기로 보이나 도달 가능한 게이트 조건이라 콘텐츠로 분류한다(OQ2) |
| D9 투명 해제 문구 | `world:unveiled.cause`에 `'skill'`("당신의 모습이 서서히 드러납니다." / "%M의 모습이 서서히 드러납니다.") | 네 기술의 문구가 근접 공격과 시제가 다르다. 원인별 문구를 클라이언트가 고르는 기존 구조(`UNVEIL_TEXT`) |
| D10 사망 취소 상태 대상 | 대상 HP < 1이면 피해·원장·사망을 건너뛰고 빗맞음으로 응답 | `resolveAttack` 진입 가드와 같은 이유(사망 seam 재실행·음수 원장 방지) |
| D11 무기 마모·숙련 | 기습·맹공의 무기 부서짐(`shotscur < 1`), 기습 처치의 `shotscur--`, 기습·맹공 숙련 적립은 옮기지 않는다 | 근접 공격도 무기 아이템 이동·숙련 적립을 옮기지 않았다(`combat.md` "의도적 미이식", `assemblePlayerCombatState` D2). 한 기술만 옮기면 마모 모델이 갈린다 |
| D12 입력 | 입력란 `<대상>[ 서수] <동사>`(SOV). 인자 없음은 클라이언트가 기술별 원문으로 거부, 서수 범위 밖은 기술별 "그런 …없습니다" 문구로 거부. 행동 막대 버튼은 더하지 않는다 | `progress:teach` D9·자기 강화 D16 선례. 기습은 원본이 클래스를 인자보다 먼저 보므로 클래스가 아닌 사용자가 인자 없이 치면 문구가 다르다(알려진 차이) |
| D13 deps | `meleeSkill: wiring.attackDeps`(타입 `AttackHandlerDeps` 그대로) | 필요한 레지스트리·리졸버·사망 seam·원장·오프너 수집기·해제 헬퍼·`pvp` 묶음이 모두 근접 공격 deps에 있다. `liveWorldWiring.ts`를 고치지 않는다 |
| D14 지목 형태 | 이름(`target`·`ordinal`)만. `instanceId`는 두지 않는다 | 버튼이 없으므로 id 지목 송신자가 없다(D12). 필요해지면 필드를 더하는 것은 비파괴 확장이 아니므로 그때 번호를 올린다 |
| D15 와이어 번호 | 브랜치 merge-base develop + 1. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 develop + 1로 다시 매긴다(`version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`class-skills.md`) | class-skills D14·소셜 D17·줄임말 D5와 같은 규칙. 소셜 49 → 줄임말이 먼저면 이 토픽은 51, 아니면 50 |
| D16 사망 공지 처치자 | PvP 사망의 `notifyPlayerDeath` 대상에 `killerId: attackerId`를 넣는다. 착수는 소셜 병합 뒤 develop에서 한다. 먼저 착수했으면 PR 전 develop을 병합하고 이 필드를 더한다 | `killerId`는 선택 필드라 누락이 컴파일 오류로 드러나지 않는다. 통합 테스트가 처치자 이름을 단언한다 |
| D17 LT_KICK | `PlayerCombatState.nextKickAt?`(선택, 부재 = 0)와 `toCarry` | LT_ATTCK·LT_SPELL 대응(`nextAttackAt`·`nextCastAt`)이 같은 객체에 있다. 선택 필드라 기존 테스트 리터럴이 바뀌지 않는다. 별도 대기 저장소(`pickCooldowns` 모양)는 세션 종결 정리를 `liveWorldWiring.ts`가 해야 해 쓰지 않는다 |
| D18 상태 효과 재사용 | MBEFUD 부여는 `applyDebuffToCreature(creature, { applied: true, flag: MBEFUD, dur }, now)` | 혼동술과 같은 필드·만료·피해 감소를 쓴다 |
| D19 문서 | 진입 문서 `class-skills.md`에 "직업 전투 기술" 절을 더하고, `combat.md`는 "범위 밖" 문장 교체·링크, `transport-protocol.md`는 버전·이력·링크만 | 두 문서가 이미 800줄을 넘는다. class-skills D15가 이 토픽의 자리를 예고했다 |

## 5. Non-goals

- 토픽 3의 동사(혈도봉쇄·독살포·방혼술·흡성대법)와 숨어의 물건 숨기기.
- 무기 마모·부서짐·숙련 적립(D11), 차기의 대상 체력 막대(`display_status`).
- 사람 대상의 혼동 효과(원본에도 없다), 피해자 자동 반격·지속 PvP 라운드(근접 공격과 같다).
- 행동 막대 버튼, `instanceId` 지목(D12·D14).
- DM 투명(PDMINV)·패거리 전쟁 선포(`checkWarResult`는 근접 공격처럼 항상 true).
- 근접 공격 판정·문구 변경, `attackStats.ts`의 행위 변경(헬퍼 추출만).

## 6. Open Questions

- **OQ1 기습 선행 문구의 위치.** 원본은 몬스터 MMGONL/MENONL 거부 전에 찌르기 문구(본인·방)를 먼저 출력하고 거부한다(:441-447). 포트는 거부를 `error{rule_rejected}` 하나로 돌려주므로 찌르기 문구와 방 관찰 통지가 빠진다. 거부 응답 앞에 `skill:meleeResult` 없이 관찰자 이벤트만 보낼지, 알려진 차이로 둘지 계획 단계에서 정한다(기본: 알려진 차이).
- **OQ2 피해자 PCHARM 조건(D8).** 교란·맹공·차기의 사람 매혹 거부가 피해자 매혹 상태를 보는 것은 원본 오기로 보인다. as-shipped로 옮기는 것을 기본으로 두었지만, 근접 공격·기습처럼 공격자 매혹 상태로 고칠지 사용자 확인이 필요하다.
- **OQ3 기습 빗맞음 대명사.** `gender` 미설정 캐릭터는 PMALES가 아니므로 "그녀가"가 된다(원본 미세팅과 같다, `moveGates.ts` 관례). 이대로 둘지 확인한다.
- **OQ4 교란 MUNKIL 거부 위치.** 원본은 은신·투명 해제 **뒤**에 MUNKIL로 거부하고 대기를 소모하지 않는다(:422-443). 포트도 해제 뒤 거부로 두는 것이 기본이다(§3.3). 해제 이벤트(`world:unveiled`·`revealed`)가 거부 응답 앞에 붙는 것을 확인 테스트로 고정한다.
- **OQ5 와이어 번호 실제 값.** D15 규칙은 정했다. 줄임말과 병합 순서에 따라 50 또는 51이다.
- **OQ6 사람 대상 교란의 대기 소모.** 원본은 사람 대상 교란도 대기 2/3초를 쓴다(효과는 없음). 그대로 옮기는 것이 기본이다.
- **OQ7 `character:stats` 송신.** 교란처럼 공격자 값이 바뀌지 않는 결과에도 근접 공격 선례대로 `character:stats`를 붙인다. 자기 강화 실패 경로처럼 생략할지 계획 단계에서 정한다(기본: 붙인다 — 몬스터 처치 경험치 반영과 한 경로).
- **OQ8 사전 단계와 사람 대상 실행의 경계.** §3.1 그림은 `meleeSkillPlayer.ts` 아래에 `checkPvpGate`를 두지만, §1.1.1·§3.3대로 교란·맹공·차기는 `pvp` 단계가 `wait` 단계보다 앞서므로 PvP 관문은 `MELEE_SKILL_STEPS` 사전 단계 안에서 실행돼야 한다. 계획에서 `meleeSkill.ts` 사전 단계와 `meleeSkillPlayer.ts` 실행 단계의 경계를 §3.3 기준으로 맞춘다.
- **OQ9 소셜 병합 기준선.** `PlayerDeathTarget.killerId`는 #37 소셜 토픽 병합 뒤 생기는 선택 필드다. 계획은 착수 때 그 병합이 develop에 있는지 확인하는 단계와 사망 공지 처치자 이름을 단언하는 통합 테스트를 Story 완료 기준에 둔다.

## 7. Related Documents

- `docs/specs/class-skills.md` — 직업 기술 진입 문서. 이 토픽의 절을 더한다(D19)
- `docs/specs/combat.md` — 근접 공격·개시 게이트·PvP 사망·라이브 전투상태(`nextKickAt`), "범위 밖" 문장 교체
- `docs/specs/magic.md` — 혼동(MBEFUD) 필드·만료(교란·맹공이 같은 필드를 쓴다)
- `docs/specs/transport-protocol.md` — 버전·이력·링크
- `docs/glossary.md` — 기습·교란·맹공·차기(묶어 "직업 전투 기술"), 코드 이름 `backstab`·`circle`·`bash`·`kick`, `skill:melee`
- 선례 스펙: `git show 44167676:docs/topics/class-self-buff-skills/spec.md`
- 병행 토픽: `muhan.worktrees/social-actions-and-world-notices/docs/topics/social-actions-and-world-notices/implementation-plan.md`(Story 9 사망 공지), `docs/topics/command-aliases/implementation-plan.md`
- 오라클: `legacy/muhan/src/command7.c:342-522`, `command8.c:340-703·1157-1336`, `command5.c:103-215`(근접 공격 대조), `creature.c:70-100·235-250·624-658·897-940`, `update.c:259-262·442-447`, `misc.c:734-742`, `global.c:316·321·322·387`, `mtype.h:94-105·200-203·425·455·462`
