# 직업 대기 공유 기술(혈도봉쇄·독살포·방혼술·흡성대법) 연결 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #348

> **Scope**: 에픽 #206 "명령 어휘 이식" 직업 스킬 줄의 세 번째(마지막) 토픽 `turn-cooldown-skills`(`docs/specs/class-skills.md` 개요 표 순서 3). 몬스터 한 마리를 지목하는 기술 네 개(`혈도봉쇄`·`독살포`·`방혼술`·`흡성대법`, 오라클 `magic_stop`·`poison_mon`·`turn`·`absorb`)를 원본 판정 순서·성공률·피해·대기·상태·문구대로 옮긴다. 네 기술은 원본 대기 슬롯 LT_TURNS 하나를 공유하고 몬스터만 대상으로 한다. 와이어는 `skill:` 네임스페이스에 명령 1개·이벤트 2개를 더하고 `world:unveiled.cause`에 값 하나를 더하며 `PROTOCOL_VERSION`을 merge-base develop + 1로 올린다(D15). 근접 공격 기술(PR #339)의 실행 공통 단계·사망 경로·클라이언트 구조를 재사용한다.

## 1. Overview

### 1.1 Background

**네 동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts`에 `방혼술`→`turn`(:165), `흡성대법`→`absorb`(:200), `혈도봉쇄`→`magic_stop`(:202), `독살포`→`poison_mon`(:210)이 있고 해석 핸들러 표(`interpretCommandLine.ts` `HANDLERS`)에는 없어 passthrough(`debug:echo`)로 간다. 서버 명령은 없다.

**명령 테이블** (`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`): `{ "방혼술", 62, turn }`(:338), `{ "흡성대법", 89, absorb }`(:378), `{ "혈도봉쇄", 91, magic_stop }`(:380), `{ "독살포", 98, poison_mon }`(:388). 함수는 `command7.c:1203-1304`(magic_stop), `command7.c:1308-1411`(poison_mon), `magic3.c:155-274`(turn), `magic3.c:283-398`(absorb). 클래스 번호는 `mtype.h:94-105`(자객 1·권법가 2·불제자 3·검사 4·도술사 5·무사 6·포졸 7·도둑 8·무적 9·초인 10). "≥무적"은 `class >= INVINCIBLE`이다. `c(x) = trunc((x.level+3)/4)`, 모든 `/`는 C 정수 나눗셈이다. LT_TURNS는 `mtype.h:176`(15번 슬롯)이고 네 함수 말고는 읽거나 쓰는 곳이 없다.

#### 1.1.1 오라클 판정 표 — 기술별 처리 순서

번호는 원본 실행 순서다. "LT" 열은 그 단계까지 대기 슬롯을 소모했는지다. 네 함수의 1~3·투명 해제·대기·MUNKIL·소모 단계는 구조가 같다.

**혈도봉쇄 `magic_stop` (command7.c:1203-1304)** — 포졸(7)·≥무적

| # | 단계 | 줄 | 실패 시 | LT |
|---|---|---|---|---|
| 1 | 인자 없음(`cmnd->num < 2`) | :1213-1217 | "누구의 혈도를 봉쇄하실려구요?" | — |
| 2 | 클래스 | :1218-1222 | "포졸만이 혈도봉쇄를 사용할수 있습니다." | — |
| 3 | 대상: **방 몬스터만**(`find_crt(first_mon)`, 사람 해석 없음) | :1223-1229 | "그런 괴물은 존재하지 않습니다." | — |
| 4 | PINVIS면 해제(거부 아님) | :1230-1237 | — | — |
| 5 | LT_TURNS 대기 `LT > t` | :1238-1243 | `please_wait(LT − t)` | — |
| 6 | MUNKIL | :1244-1249 | "당신은 그/그녀의 혈도를 봉쇄할수 없습니다."(MMALES) | — |
| 7 | `add_enm_crt` → LT_TURNS `ltime = t`·`interval = 20` → LT_ATTCK `ltime = t`(**interval은 그대로**) | :1250-1253 | — | 소모 |
| 8 | `chance = (c(나) − c(대상))*20 + bonus[민첩]*6` → `min(80, ·)`. 하한 없음 | :1254-1256 | — | 소모 |
| 9 | `mrand(1,100) > chance` → 실패 문구, 끝 | :1258-1266 | — | 소모 |
| 10 | 성공 문구 | :1267-1272 | — | 소모 |
| 11 | `mrand(25,100) <= chance` → 급소: `dmg = trunc(hpcur/2)` → `hpcur −= dmg` → `m = min(hpcur(차감 뒤), dmg)` → 원장 → `hpcur < 1`이면 처치 문구·`die`, 아니면 `check_for_flee` | :1273-1289 | — | 소모 |
| 12 | `dur = bonus[민첩]*2 + dice(2,6,0)` → MRMAGI·MRBEFD면 5, 아니면 `max(15, ·)` → `min(20, ·)` → **대상 LT_SPELL** = `t + dur` | :1291-1301 | — | 소모 |

**독살포 `poison_mon` (command7.c:1308-1411)** — 자객(1)·≥무적

| # | 단계 | 줄 | 실패 시 | LT |
|---|---|---|---|---|
| 1 | 인자 없음 | :1318-1322 | "누구를 중독시키시려고요?" | — |
| 2 | 클래스 | :1323-1327 | "자객만이 가능합니다." | — |
| 3 | 대상(몬스터만) | :1328-1335 | "그런 괴물은 존재하지 않습니다." | — |
| 4 | PINVIS 해제 | :1337-1344 | — | — |
| 5 | LT_TURNS 대기 | :1345-1350 | `please_wait` | — |
| 6 | MUNKIL | :1351-1356 | "당신은 그/그녀를 중독시킬수 없습니다." | — |
| 7 | 적대 → LT_TURNS `interval = 15` → LT_ATTCK `ltime = t` | :1357-1360 | — | 소모 |
| 8 | 성공률 혈도봉쇄와 같은 식 | :1361-1363 | — | 소모 |
| 9 | `mrand(1,100) > chance` → 실패, 끝 | :1364-1372 | — | 소모 |
| 10 | 성공 문구 → `F_SET(MPOISN)` | :1373-1379 | — | 소모 |
| 11 | `mrand(10,100) <= chance` → `dmg = trunc(hpmax/3)` → `hpcur −= dmg` → `m = min(hpcur(차감 뒤), dmg)` → 원장 → 처치 / flee | :1380-1396 | — | 소모 |
| 12 | `dur` 같은 굴림 → MRMAGI·MRBEFD면 3, 아니면 `max(5, ·)` → `min(10, ·)` → 대상 LT_SPELL | :1398-1408 | — | 소모 |

**방혼술 `turn` (magic3.c:155-274)** — 불제자(3)·무사(6)·≥무적

| # | 단계 | 줄 | 실패 시 | LT |
|---|---|---|---|---|
| 1 | 인자 없음 | :167-171 | "누구에게 주문을 거실려고요?" | — |
| 2 | 클래스 | :173-178 | "불제자와 무사만이 방혼술을 사용할수 있습니다." | — |
| 3 | 대상(몬스터만) | :180-187 | "그런 괴물은 존재하지 않습니다." | — |
| 4 | **대상이 MUNDED(14, 언데드)가 아님** | :189-193 | "죽은 괴물에게만 사용가능합니다." | — |
| 5 | PINVIS 해제 | :195-202 | — | — |
| 6 | LT_TURNS 대기 | :204-210 | `please_wait` | — |
| 7 | MUNKIL | :212-217 | "당신은 그/그녀의 혼을 소멸시킬 수 없습니다." | — |
| 8 | 적대 → LT_TURNS `interval = 30` → LT_ATTCK `ltime = t` | :219-223 | — | 소모 |
| 9 | `chance = Δc*20 + bonus[신앙심]*5 + (무사 15, 그 외 25)` → `min(80, ·)` | :225-227 | — | 소모 |
| 10 | `mrand(1,100) > chance` → 실패, 끝 | :229-237 | — | 소모 |
| 11 | `mrand(1,100) > 90 − bonus[신앙심]` → **소멸**: 원장 `+= hpcur` → `die`(hp는 깎지 않는다) | :239-248 | — | 소모 |
| 12 | 그 외: `dmg = max(1, trunc(hpcur/2))` → `m = min(hpcur, dmg)` → `hpcur −= dmg` → 원장 → `hpcur < 1`이면 처치 문구·`die` | :250-270 | — | 소모 |

**흡성대법 `absorb` (magic3.c:283-398)** — 도술사(5)·≥무적

| # | 단계 | 줄 | 실패 시 | LT |
|---|---|---|---|---|
| 1 | 인자 없음 | :295-299 | "누구에게 주문을 거실려고요?" | — |
| 2 | 클래스 | :301-305 | "도술사만이 흡성대법을 사용할수 있습니다." | — |
| 3 | 대상(몬스터만) | :307-314 | "그런 괴물은 존재하지 않습니다." | — |
| 4 | PINVIS 해제 | :316-323 | — | — |
| 5 | LT_TURNS 대기 | :325-331 | `please_wait` | — |
| 6 | MUNKIL | :333-338 | "당신은 그/그녀의 기를 흡수할수 없습니다." | — |
| 7 | 적대 → LT_TURNS `interval = 30` → LT_ATTCK `ltime = t` | :340-344 | — | 소모 |
| 8 | `chance = Δc*20 + bonus[지식]*5` → `min(80, ·)` | :346-348 | — | 소모 |
| 9 | `mrand(1,100) > chance` → 실패, 끝 | :350-358 | — | 소모 |
| 10 | 성공 문구 | :360-365 | — | 소모 |
| 11 | 대상 MUNDED → 본인 `mpcur = 0`, 끝(피해 없음) | :367-373 | — | 소모 |
| 12 | `dmg = trunc((레벨+73)/4)*10` → `m = min(hpcur, dmg)` → `hpcur −= dmg` → **본인 `hpcur += max(1, dmg)`**(최대치 상한 줄은 주석 처리, :380-382) → 원장 → 처치 문구·`die` | :376-394 | — | 소모 |

공통으로 **없는 것**: 은신(PHIDDN) 해제, 마나 소모, 실명·침묵·RNOMAG 검사, PvP·사람 대상, "이미 싸우는 중" 검사, 운영진 피해 상한(`class > CARETAKER`), 무기 조건. 굴림 순서는 혈도봉쇄 `1d100 → (성공) mrand(25,100) → 2×mrand(1,6)`, 독살포 `1d100 → (성공) mrand(10,100) → 2×mrand(1,6)`, 방혼술 `1d100 → (성공) 1d100`, 흡성대법 `1d100`이다.

#### 1.1.2 대상에 남는 상태

| 원본 쓰기 | 읽는 곳 | 결론 |
|---|---|---|
| 혈도봉쇄·독살포의 **대상 LT_SPELL**(`crt_ptr->lasttime[LT_SPELL]`) | LT_SPELL을 읽는 곳은 플레이어 시전 경로뿐이다 — `magic1.c:78`(cast)·`:748`(zap)·`command2.c:318`, 모두 `ply_ptr`. 몬스터 시전 `crt_spell`(`update.c:352-353`·`:654-700`)은 주문 함수를 직접 불러 LT_SPELL을 보지 않는다 | **효과 없음**(죽은 쓰기). 혈도봉쇄의 "주문 봉쇄"는 원본에서 몬스터 행동을 바꾸지 않는다. 포트 혼동술도 같은 이유로 몬스터 LT_SPELL 2차 봉쇄를 쓰지 않았다(`magic/debuffEffects.ts` 머리 주석) |
| 독살포의 몬스터 MPOISN(`mtype.h:427`, 비트 16) | `dm2.c:404`(DM 몬스터 상태 문자열 "Poisoned, ")뿐. 몬스터 주기 독 피해는 없다(`update.c:402`·`:457`은 플레이어 PPOISN) | 관측 효과 없음. 만료도 없다(몬스터가 죽을 때까지) |
| `check_for_flee`(혈도봉쇄·독살포 생존 갈래) | `creature.c:624-631` 첫 문장이 `return;` | 무동작 |
| 흡성대법 언데드 반동 `ply->mpcur = 0` | 본인 | 본인 MP 0 |
| 흡성대법 본인 `hpcur += dmg` | 본인 | 최대치를 넘을 수 있다. 다음 재생 틱의 최종 클램프(`player.c:597-598`)가 최대치로 돌린다 |

이슈 #348이 예상한 "침묵·중독 디버프"는 원본에서 관측 효과가 없다. 이 토픽이 옮기는 실제 효과는 피해·처치·원장·본인 HP/MP와 MPOISN 비트(D5)뿐이다.

#### 1.1.3 문구 (끝의 `\n` 제외, 표시 규칙은 D16)

`<나>`는 행위자, `<대상>`은 몬스터 이름. 줄 구분 `/`는 원문 `\n`이다.

| 기술·갈래 | 본인 | 방 관찰자(`broadcast_rom`, 본인 제외) |
|---|---|---|
| 투명 해제(네 기술 공통) | "당신의 모습이 나타나기 시작합니다." | "`<나>`의 모습이 보이기 시작합니다." |
| 혈도봉쇄 실패(:1259-1264) | "당신은 적의 혈도를 재빨리 봉쇄했습니다. / 그러나 적이 살짝 피해 빗나갔습니다." | "`<나>`이 적의 혈도를 재빨리 봉쇄했습니다. / 그러나 `<대상>`가 살짝 피했습니다." |
| 혈도봉쇄 성공(:1267-1272) | "당신은 적의 혈도를 재빨리 봉쇄했습니다. / 적의 혈도를 짚어 주문을 봉쇄했습니다." | "`<나>`이 적의 혈도를 재빨리 봉쇄했습니다. / `<대상>`의 혈도가 짚혀 주문이 봉쇄되었습니다." |
| 혈도봉쇄 급소(:1275-1277, 성공 뒤) | "`<대상>`의 급소를 짚어서 N의 피해를 입혔습니다." | "`<나>`이 `<대상>`의 급소를 짚어서 N의 피해를 입혔습니다." |
| 독살포 실패(:1365-1370) | "당신은 적에게 독을 뿌렸습니다. / 그러나 적이 살짝 피해 실패했습니다." | "`<나>`이 적에게 독을 뿌렸습니다. / 그러나  `<대상>`가 살짝 피했습니다."(겹공백) |
| 독살포 성공(:1373-1378) | "당신은 적에게 독을 뿌렸습니다. / `<대상>`의 몸이 중독되었습니다." | "`<나>`이 적에게 독을 뿌렸습니다. / `<대상>`의 몸이 중독되었습니다." |
| 독살포 피해(:1382-1384, 성공 뒤) | "`<대상>`을 중독을  시켜서 N의  피해를 입혔습니다." | "`<나>`이 `<대상>`을 중독을  시켜서 N의  피해를 입혔습니다." |
| 혈도봉쇄·독살포 처치(:1282-1284·1389-1391) | "당신은 `<대상>`%j 죽였습니다." | "`<나>`%j    `<대상>`%j    죽였습니다." |
| 방혼술 실패(:231-234) | "부적을 하늘로 날리며 혼을 소환하는 방혼술의 주문을 / 외쳤습니다.하지만 주문이 튕겨져 나오면서 `<대상>`가 당신의 주술을 / 견뎌냈습니다." | "`<나>`이 부적을 하늘로 날리며 혼을 소환시키는 방혼술의 / 주문을 외칩니다. / 하지만 주문이 튕겨져 나오면서 `<대상>`가 그의 주술을 / 견뎌냈습니다." |
| 방혼술 소멸(:241-244) | "부적을 하늘로 날리며 혼을 소환시키는 방혼술의 주문을 외칩니다. / 부적이 빙글비글 돌면서 소용돌이를 일으키자 그 자리에서 저승사자가 / 올라와 `<대상>`의 혼을 소멸시켜 버렸습니다." | "`<나>`이 부적을 하늘로 날리며 혼을 소환시키는 방혼술의 / 주문을 외칩니다. / 부적이 빙글빙글 돌면서 소용돌이를 일으키자 그 자리에서 / 저승사자가 올라와 `<대상>`의 혼을소멸시켜 버렸습니다." |
| 방혼술 피해(:255-260) | "부적을 하늘로 날리며 혼을 소환시키는 방혼술의 주문을 외칩니다. / 부적이 `<대상>`의 몸을 공격하며 N만큼의 타격을 입혔습니다" | "`<나>`이 부적을 하늘로 날리며 혼을 소환시키는 방혼술의 / 주문을 외칩니다. / 부적이 `<대상>`의 몸을 공격하며 타격을 입혔습니다"(수치 없음) |
| 방혼술 처치(:262-267, 피해 뒤) | "당신은 `<대상>`의 혼을 소멸시켰습니다. / `<대상>`의 몸에서 혼이 사라지자 녹아버립니다." | "`<나>`이 `<대상>`의  혼을 소멸시켰습니다. / / `<대상>`의 혼이 사라지자 몸이 녹아버립니다." |
| 흡성대법 실패(:351-356) | "손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 / 외쳤습니다.하지만 주문이 튕겨져 나오면서 `<대상>`가 당신의 주술을 / 견뎌냈습니다." | "`<나>`이 손을 적에게 뻗으며 기를 흡수하는 흡성대법의 / 주문을 외칩니다. / 하지만 주문이 튕겨져 나오면서 `<대상>`가 그의 주술을 / 견뎌냈습니다." |
| 흡성대법 성공(:360-365, 반동·흡수 공통) | "손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 외칩니다. / 적의 몸에서 기가 흘러나와 손으로 / 빨려 들어갑니다." | "`<나>`이 손을 적에게 뻗으며 기를 흡수하는 흡성대법의 주문을 외칩니다. / `<대상>`의 몸에서 기가 흘러나와 손으로 빨려듭니다." |
| 흡성대법 반동(:368-369, 성공 뒤) | "윽! 악령의 사악한 기운이 당신에게 흘러듭니다." | (없음) |
| 흡성대법 처치(:387-392) | "당신은 `<대상>`의 모든기를 흡수했습니다. / `<대상>`의 몸에서 기가 빠지자 쓰러져 버립니다." | "`<나>`이 `<대상>`의  모든기를 흡수했습니다. / / ` <대상>`의 기운이 `<나>` 의 몸 주위로 둘러싸이면서 하얀 기운을 내뿜습니다. / / `<대상>`의 몸에서 기가 빠지자 쓰러져 버립니다." |

- 방 문구에 피해 수치가 있는 것은 혈도봉쇄·독살포 급소/피해 줄뿐이다. 방혼술·흡성대법 방 문구에는 수치가 없다.
- 투명 해제 문구는 기존 일곱 원인 어느 것과도 같지 않다(혼동은 "당신의 모습이 보이기 시작합니다." / "`<나>`이(가) 보이기 시작합니다.") → 새 `UnveilCause` 값(D11).
- 혈도봉쇄 급소는 `trunc(hp/2) < hp`(hp ≥ 1)라 처치 줄에 도달하지 않는다. 독살포는 `trunc(hpmax/3) ≥ hpcur`이면 처치한다.

#### 1.1.4 포트 현황 (develop c2f310c6)

- **근접 공격 기술**(PR #339, `docs/specs/class-skills.md` "직업 전투 기술" 절): `ws/handlers/meleeSkill.ts`(254줄, 사전 단계)·`meleeSkillCreature.ts`(313, 몬스터 실행·`strikeCreature` 비공개)·`meleeSkillExecCommon.ts`(166, `startMeleeSkill`·`registerSkillState`·`releaseSkillInvisibility`(cause `'skill'` 고정)·`rejectMeleeSkill`·`respondMeleeSkill`(결과 타입 `MeleeResultEvent`))·`meleeSkillEvents.ts`(98). 죽음 경로는 `accumulateDamage` → `applyCombatantDamage` → `withOpenerAwards(forgetCharmOnKill + fireCreatureDeath)` → `notifyContributors` → `broadcastToObservers{killed}` → `world:room`. deps는 `AttackHandlerDeps`(`commandRegistryDeps.ts:106` `meleeSkill: wiring.attackDeps`).
- **전투상태**(`combat/playerState.ts` 187줄): LT_ATTCK = `nextAttackAt`, LT_SPELL = `nextCastAt`, LT_KICK = `nextKickAt?`(선택·비영속·`toCarry` 조건부 spread, `assemblePlayerCombatState.ts:78`). 유효 능력치 `dexterity`·`piety`(신원법 가산)·`effectiveIntelligence`(참선 가산)가 있다. **LT_TURNS 대응 필드는 없다.** LT_ATTCK의 `interval`은 저장하지 않고 writer마다 `now + 간격`으로 덮는다(`attack.ts:365`·`combatTick.ts:475`·`meleeSkillCreature.ts`).
- **비트**: `world/hexFlags.ts`에 MUNDED(14)·MUNKIL(24)·MMALES(12)·MRMAGI·MRBEFD가 있고 **몬스터 MPOISN(16)은 없다**(같은 번호의 PPOISN은 사람 비트). `magic/castDebuff.ts:135-149` `applyDebuffToCreature`는 `flag`가 있으면 무엇이든 `F_SET`하고 타이머는 MBEFUD·MCHARM만 쓴다.
- **최대치 초과 HP**: `characterStatsEvent.ts`는 `hpCurrent > hpMax`를 클램프하지 않고 싣는다(잠력격발 만료 선례). 재생 `progression/regen.ts:84-85`가 원본 `player.c:597-598`처럼 최대치로 자른다.
- **quitGate 주석**(`world/quitGate.ts:16-23`): LT_ATTCK 미이식 writer를 `turn`·`absorb`만 적었다. `magic_stop`(command7.c:1252)·`poison_mon`(:1359)도 writer다.
- **클라이언트**: `interpretMeleeSkillCommand.ts`(46, SOV·`toArgNameForm`·로컬 거부 2종)·`describeMeleeSkillEvent.ts`(198, `Record<MeleeSkill, …>` 문구 표)·`describeSkillEvent.ts`(86, 위임)·`describeEvent.ts` `UNVEIL_TEXT`(`Record<UnveilCause, …>`).

### 1.2 Purpose

네 기술을 원본 판정 순서·수치·문구대로 연결해 포졸·자객·불제자·무사·도술사의 클래스 고유 기술을 되살리고 #206 직업 스킬 항목을 닫는다. 근접 공격 기술의 실행 공통 단계(해제·재조립·거부·되쓰기)·몬스터 사망 경로·관찰자 통지를 그대로 쓰고, 기술별 차이(클래스·간격·성공률·결과 갈래·문구)는 순수 규칙 모듈 하나에 모은다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

목표는 G1(판정·효과)·G2(와이어·클라이언트)·G3(문서·테스트)다.

- **네 기술은 한 뼈대다.** 대상 해석(몬스터만)·투명 해제·LT_TURNS 대기·MUNKIL·적대·대기 소모가 같은 순서이고, 다른 것은 클래스·간격·성공률 항·결과 갈래뿐이다. LT_TURNS를 공유하므로 기술별로 나누면 대기 공유 판정이 마지막 기술이 들어올 때까지 완성되지 않고, 공유 파일(`router.ts`·`commandRegistryDeps.ts`·`skillCommands.ts`·`skillEvents.ts`·`interpretCommandLine.ts`·`errorLifetime.ts`·`combatLogFilter.ts`)과 `PROTOCOL_VERSION`을 네 번 고친다.
- **G1과 G2는 의존 사슬이다.** 와이어 없는 판정은 호출 경로가 없고, 판정 없는 와이어는 빈 명령이다.
- 규모는 근접 공격 기술보다 작다(사람 대상·PvP·피해자 이벤트가 없다).

| Criterion | 판정(한 토픽) |
|---|---|
| Independently deployable | 예 — 새 명령·이벤트와 선택 필드만 더한다. 근접 공격 기술은 공통 모듈의 타입 일반화(행위 불변)만 받는다 |
| Independently revertible | 예 — 되돌리면 네 동사가 passthrough로 돌아간다. 영속 스키마 변경이 없다 |
| Independent of other PRs | 예 — post-office-mail·command-line-core-verbs와는 공유 파일의 항목 추가 자리만 겹친다(§3.7). 와이어 번호는 D15로 병합 시점에 푼다 |
| Coupling Rationale | 위 두 항목 |

## 2. Goals

1. **G1 판정과 효과.** `skill:turnCooldown { skill, target, ordinal? }`가 §1.1.1의 기술별 단계 순서·거부 문구·성공률·결과 갈래·피해 식·대기(LT_TURNS = 새 `nextTurnAt`, 네 기술 공유, 20/15/30/30초)·LT_ATTCK 갱신(D9)·본인 HP/MP 변화·MPOISN 비트를 따른다. 대상은 몬스터만이며 적대 등록·피해 원장·처치 보상(`fireCreatureDeath`)·기여자 통지·관찰자 `world:room`을 탄다.
2. **G2 와이어·클라이언트.** 본인 `skill:turnCooldownResult`, 관찰자 `skill:turnCooldownObserved`, `world:unveiled{cause:'turnCooldown'}`를 더하고 `PROTOCOL_VERSION`을 merge-base develop + 1로 올린다. 입력란 `<대상>[ 서수] 방혼술`처럼 SOV로 친 네 동사가 명령으로 해석되고 결과가 §1.1.3 원문으로 보인다.
3. **G3 문서·테스트.** 원본 줄 번호 표 테스트·경계·property·핸들러·실소켓 통합 테스트를 더하고 `docs/specs/class-skills.md`에 절을 더한다. #206 직업 스킬 항목을 닫는다.

## 3. Architecture

### 3.1 구성 요소

```
client  interpretTurnCooldownSkillCommand ── skill:turnCooldown{skill,target,ordinal?} ──▶ router ──▶ createTurnCooldownSkillHandler(attackDeps)
                                                                                              │ 사전(읽기만): 시각·라이브·flags·방 1회 → 클래스 → 대상(몬스터만) → (방혼술) 언데드
                                                                                              │ 실행: 투명 해제(cause turnCooldown) → 대기(nextTurnAt) → MUNKIL
                                                                                              │       → 재조립·등록 → registerEnemy → nextTurnAt·nextAttackAt 소모
                                                                                              │       → resolveTurnCooldownSkill(rng)  (combat/turnCooldownSkill.ts, 순수)
                                                                                              │       → MPOISN · 본인 hp/mp · strikeCreature(원장·피해·사망 seam·기여자 통지)
                                                                                              │       → broadcastToObservers(skill:turnCooldownObserved, killed)
                                                                                              └─▶ writeBackVitals → [world:unveiled?, skill:turnCooldownResult, character:stats, world:room?]
```

| 파일 | 상태 | 역할 |
|---|---|---|
| `packages/server/src/combat/turnCooldownSkill.ts` | 신규(<250) | 순수 규칙: `TURN_COOLDOWN_SKILLS`·`TURN_COOLDOWN_SKILL_RULES`(허용 클래스·간격·언데드 필요 여부)·`canUseTurnCooldownSkill`·성공률(`turnCooldownChance`)·`resolveTurnCooldownSkill(rng, input)`(굴림 순서 고정, 결과 갈래·피해·원장·본인 HP/MP 변화를 보고만 한다 — `debuffEffects` pure-report 선례). 굴림은 `CombatRng` 주입 |
| `packages/server/src/combat/turnCooldownSkillText.ts` | 신규(<100) | 서버 거부 문구 `Record<TurnCooldownSkill, …>`(클래스·대상 없음·언데드 아님·MUNKIL 그/그녀) |
| `packages/server/src/ws/handlers/turnCooldownSkill.ts` | 신규(<350) | `createTurnCooldownSkillHandler(deps: AttackHandlerDeps)` — 사전 단계·실행 단계·응답 |
| `packages/server/src/ws/handlers/turnCooldownSkillEvents.ts` | 신규(<100) | 두 이벤트 빌더 |
| `packages/server/src/ws/handlers/meleeSkillExecCommon.ts` | 수정(166 → ≤181) | 행위 불변 일반화(D14): 준비값·공격자 타입을 명령 타입 매개변수로(기본값 `MeleeSkillCommand`), `releaseSkillInvisibility`에 `cause` 인자(기본 `'skill'`), `respondMeleeSkill` 결과 타입을 `ServerEvent`로 |
| `packages/server/src/ws/handlers/meleeSkillCreature.ts` | 수정(313 → ≤316) | `strikeCreature`·`CreatureStrike`를 export(본문 무변경) |
| `packages/server/src/combat/playerState.ts` | 수정(187 → ≤194) | `nextTurnAt?: number`(선택, 부재 = 0) — LT_TURNS. 저장하지 않는다(D8) |
| `packages/server/src/combat/assemblePlayerCombatState.ts` | 수정(123 → ≤126) | `CombatStateCarry`·`toCarry`에 `nextTurnAt` 조건부 spread |
| `packages/server/src/world/hexFlags.ts` | 수정(300 → ≤302) | `MPOISN = 16`(mtype.h:427) |
| `packages/server/src/world/quitGate.ts` | 수정(주석만, ±3) | LT_ATTCK writer 대조에 네 기술을 이 토픽 handler로 적는다 |
| `packages/server/src/ws/router.ts` | 수정(450 → ≤455) | deps 필드 `turnCooldownSkill?: AttackHandlerDeps`, `meleeSkill` 블록 바로 뒤에 `skill:turnCooldown` 등록 블록 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 수정(114 → ≤115) | `meleeSkill:` 줄 바로 뒤 `turnCooldownSkill: wiring.attackDeps`(D13) |
| `packages/shared/src/protocol/skillCommands.ts` | 수정(46 → ≤65) | `turnCooldownSkillSchema`·`turnCooldownSkillCommandSchema` |
| `packages/shared/src/protocol/skillEvents.ts` | 수정(99 → ≤150) | `skill:turnCooldownResult`·`skill:turnCooldownObserved` 스키마·`turnCooldownOutcomeSchema`·기술별 갈래 refine |
| `packages/shared/src/protocol/commands.ts`·`events.ts` | 수정(+2 / +4) | union 등록(`meleeSkillCommandSchema,`·`skillEvents.meleeSkillObservedEventSchema,` 바로 뒤), `unveilCauseSchema`에 `'turnCooldown'` |
| `packages/shared/src/protocol/index.ts` | 수정(+≤6) | 기존 `skillCommands`·`skillEvents` export 블록 안에 이름 추가 |
| `packages/shared/src/protocol/version.ts` | 수정(+≤5) | merge-base + 1, 머리 주석 한 문단(D15) |
| `packages/client/src/commandLine/interpretTurnCooldownSkillCommand.ts` | 신규(<70) | SOV 해석, 로컬 거부 2종(D12) |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 수정(116 → ≤121) | import 1줄, `HANDLERS`의 `['meditate', …]` 행 바로 뒤(`['backstab', …]` 앞) 4행 |
| `packages/client/src/components/describeTurnCooldownSkillEvent.ts` | 신규(<250) | 두 이벤트 문구 표 `Record<TurnCooldownSkill, …>`(D16) |
| `packages/client/src/components/describeSkillEvent.ts` | 수정(86 → ≤91) | 위임 case 2개 |
| `packages/client/src/components/describeEvent.ts` | 수정(699 → ≤703) | `UNVEIL_TEXT`에 `turnCooldown` |
| `packages/client/src/transport/errorLifetime.ts`·`components/combatLogFilter.ts` | 수정(+≤3씩) | 결과만 transient 해제, 둘 다 전투 로그 |
| `docs/specs/class-skills.md` | 수정(439 → <600) | "직업 대기 공유 기술" 절, 개요 표 3행 갱신(D18) |
| `docs/specs/combat.md`·`transport-protocol.md`·`docs/glossary.md` | 수정(+≤3씩) | 링크·버전·이력·용어 1행 |

### 3.2 와이어 계약 (프로토콜 merge-base + 1)

| 항목 | 내용 |
|---|---|
| 명령 | `skill:turnCooldown { skill: 'magic_stop'\|'poison_mon'\|'turn'\|'absorb', target: string, ordinal?: int, id? }` — `target`·`ordinal`은 `targetOrdinalPayloadSchema` spread. `instanceId` 지목 없음(근접 기술 D14 선례). 키는 원본 함수 이름 = 동사 표 handler 값. `turnCooldownSkillSchema`가 단일 출처이고 server `TURN_COOLDOWN_SKILLS`와 같은 배열임을 테스트로 고정한다 |
| 본인 | `skill:turnCooldownResult { skill, target: { instanceId, name }, outcome, damage, died }` |
| 관찰자 | `skill:turnCooldownObserved { skill, actor: { characterId, name }, target: { instanceId, name }, outcome, damage, died }` — 본인을 뺀 같은 방 사람에게 1건씩 |
| `outcome` | `'resisted' \| 'applied' \| 'damaged' \| 'destroyed' \| 'backlash'`. 기술별 허용 집합은 아래 표, refine으로 고정 |
| `damage` | 정수 ≥ 0. `outcome === 'damaged'`일 때만 0보다 클 수 있다(혈도봉쇄 급소는 hp 1이면 0, 원문도 "0의 피해"). 방혼술 소멸은 0(원문에 수치 없음) |
| `died` | `damaged`·`destroyed`에서만 true. `destroyed`면 항상 true |
| 투명 해제 | `world:unveiled.cause`에 `'turnCooldown'`(D11) |
| 거부 | 새 이벤트 없이 `error{rule_rejected, 원문}`(`id` 반향). 조립 오류는 `error{internal}` |
| 버전 | `PROTOCOL_VERSION` = merge-base develop 값 + 1(D15) |

| 기술 | resisted | applied | damaged | destroyed | backlash |
|---|---|---|---|---|---|
| 혈도봉쇄 | 실패 | 성공(급소 없음) | 성공 + 급소 | — | — |
| 독살포 | 실패 | 성공(중독만) | 성공 + 피해 | — | — |
| 방혼술 | 실패 | — | 피해(처치 포함) | 소멸 | — |
| 흡성대법 | 실패 | — | 흡수(처치 포함) | — | 언데드 반동 |

- `actor.name`은 금지 문자 refine을 거친 `actorSchema`를 쓴다(근접 기술 선례). 두 이벤트 모두 상태 이벤트라 `correlationId`가 없다. 관찰자 이벤트는 대명사 필드가 없다(원문 "그의"가 고정이다).
- 관찰자 이벤트가 `damage`를 싣는 것은 혈도봉쇄·독살포 방 문구에 수치가 있어서다. 방혼술·흡성대법은 클라이언트가 수치를 그리지 않는다(D16).
- **수신자별 순서**

  | 수신자 | 생존 | 처치 |
  |---|---|---|
  | 본인(핸들러 반환) | (`world:unveiled`) → `skill:turnCooldownResult` → `character:stats` | 같은 세 이벤트 → `world:room` |
  | 관찰자 | `skill:turnCooldownObserved` | `skill:turnCooldownObserved{died}` → `world:room` |

- 관찰자 범위·투명 가림은 `broadcastToObservers` 그대로다(은신은 가리지 않는다). 사전 단계 거부는 `error` 하나, 실행 단계 거부(대기·MUNKIL)는 `[...lead, error]`이고 둘 다 관찰자 통지·`character:stats`가 없다(D17).

### 3.3 명령 흐름

`ws/handlers/turnCooldownSkill.ts`가 명령당 `now`를 1회 읽고 `composeCharacterFlags`를 1회 합성한다.

**사전 단계(읽기만, D3)** — 거부되면 투명·대기·적대·등록 전투상태가 그대로다.

| 단계 | 내용 | 거부 |
|---|---|---|
| class | `canUseTurnCooldownSkill(skill, class)` — 허용 클래스 또는 `class >= INVINCIBLE` | 기술별 클래스 문구 |
| target | `resolveRoomCreature(room, target, flags, ordinal)`만. 사람 해석 없음(D1) | "그런 괴물은 존재하지 않습니다." |
| undead | 방혼술만: 대상 MUNDED가 아니면 거부 | "죽은 괴물에게만 사용가능합니다." |

**실행 단계** — 원본 순서(§1.1.1 4~12)다.

| 순서 | 내용 | 근거 |
|---|---|---|
| 1 | 투명 해제 `releaseSkillInvisibility(deps, attacker, 'turnCooldown')` — 활성 투명이면 `lead = [world:unveiled]`. 은신은 풀지 않는다 | D11 |
| 2 | 대기: 지금 등록된 전투상태의 `nextTurnAt ?? 0`으로 `castWaitMessage(now, ·)`. 미등록(첫 사용)은 대기 없음. 거부면 `[...lead, error]` | D8 |
| 3 | MUNKIL이면 `[...lead, error{그/그녀 문구}]`. 대기 미소모·적대 미등록·전투상태 미등록 | §1.1.1 |
| 4 | `registerSkillState` → `registerEnemy` → `nextTurnAt = now + 간격` → `nextAttackAt = max(nextAttackAt, now + ATTACK_COOLDOWN_INTERVAL)` | D8·D9 |
| 5 | `resolveTurnCooldownSkill(rng, { skill, attacker: 유효 능력치·레벨·클래스, target: 레벨·hpcur·hpmax·MUNDED })` — 대상 `hpcur < 1`이면 굴림 없이 `resisted` | D4·D6·D10 |
| 6 | 적용: 독살포 성공이면 `applyDebuffToCreature(creature, { applied: true, flag: MPOISN }, now)` → 흡성대법 반동이면 `state.mpCurrent = 0`, 흡수면 `state.hpCurrent += max(1, dmg)` → 피해가 있으면 `strikeCreature`(원장 → 피해 → 처치면 매혹 정리·`fireCreatureDeath`·기여자 통지) | D5·D6·D7·D14 |
| 7 | `broadcastToObservers(observed, killed)` → `respondMeleeSkill`(재조회 되쓰기 → `[...lead, result, character:stats, (처치) world:room]`) | D17 |

- 해제가 엔트리를 바꾸면 공통 단계(`adopt`)가 flags를 다시 합성하고 이미 등록된 상태면 재조립한다(소모한 대기는 carry로 이어받는다). 투명 해제가 대기 판정보다 앞이라 대기 거부 응답에도 `world:unveiled`가 붙는다(원본 순서).
- `resolveTurnCooldownSkill`의 보고 형태: `{ outcome, damage?: { amount, ledger }, selfHpGain?, drainSelfMp?, poison? }`. 소멸은 `amount = ledger = hpcur`(D6).

### 3.4 대기 슬롯

| 원본 | 포트 | writer |
|---|---|---|
| LT_TURNS | `PlayerCombatState.nextTurnAt?`(신규, 선택, 부재 = 0) | 네 기술 공유 — 혈도봉쇄 20·독살포 15·방혼술 30·흡성대법 30초. 한 기술을 쓰면 네 기술 모두 기다린다. 저장하지 않고 `toCarry`로 재조립을 넘는다. 세션 종결로 전투상태가 지워지면 사라진다(`nextKickAt` 선례) |
| LT_ATTCK | `nextAttackAt`(기존) | 네 기술 — `max(현재, now + 1)`(D9). 근접 공격·자동 반격(`combatTick`)과 `끝` 게이트(`quitGate.ts`)가 그대로 따라온다 |

### 3.5 전투·사망 경로와의 관계

- 몬스터 처치는 근접 기술과 같은 `strikeCreature`(export, D14)를 탄다 — 원장 `accumulateDamage` → `applyCombatantDamage` → `withOpenerAwards(forgetCharmOnKill + fireCreatureDeath)` → `notifyContributors`. 처치 경험치는 사망 seam 재조회 문서에서 읽는다(`attack.ts` 선례).
- 적대 등록으로 몬스터가 다음 틱부터 반격한다. 본인의 자동 반격 박자는 `nextAttackAt`(D9)을 따른다.
- 사람 대상이 없으므로 PvP 관문·PvP 사망·사망 공지는 타지 않는다.

### 3.6 바꾸지 않는 것

- `ws/plugin.ts`(748)·`ws/assembleDeathSeams.ts`(737)·`ws/liveWorldWiring.ts`(566)·`ws/fsm/sessionFsm.ts` — deps는 `wiring.attackDeps` 그대로(D13).
- `ws/handlers/attack.ts`·`attackPlayer.ts`·`combat/initiateAttack.ts`·`resolveAttack.ts`·`pvp.ts`·`combatTick.ts`·`magic/castDebuff.ts`·`magic/debuffEffects.ts`.
- 근접 기술 `combat/meleeSkill.ts`·`meleeSkillRules.ts`·`ws/handlers/meleeSkill.ts`·`meleeSkillPlayer.ts`·`meleeSkillEvents.ts`와 `skill:melee*` 와이어·문구. `meleeSkillExecCommon.ts`·`meleeSkillCreature.ts`는 D14의 행위 불변 변경만 받는다.

### 3.7 파일 상한·병행 토픽

**줄 수**(develop c2f310c6): `protocol/commands.ts` 682, `events.ts` 708, `index.ts` 211, `version.ts` 31, `ws/router.ts` 450, `commandRegistryDeps.ts` 114, `ws/plugin.ts` 748, `assembleDeathSeams.ts` 737, `describeEvent.ts` 699, `errorLifetime.ts` 228, `combatLogFilter.ts` 147, `interpretCommandLine.ts` 116, `docs/specs/combat.md` 926, `transport-protocol.md` 900, `class-skills.md` 439.

| 파일 | 이 토픽 증분 상한 | post-office-mail 증분(계획) | 예상 최종 | 상한 |
|---|---|---|---|---|
| `commands.ts` | +2 | +6 | ~690 | 800 |
| `events.ts` | +4 | +7 | ~719 | 800 |
| `describeEvent.ts` | +4 | +3 | ~706 | 800 |
| `router.ts` | +5 | +11 | ~466 | 800 |
| `index.ts` | +6 | +26 | ~243 | 800 |
| `plugin.ts`·`assembleDeathSeams.ts`·`liveWorldWiring.ts`·`sessionFsm.ts` | 0 | 0(우편 D8) | — | 무변경 |

- 상한 근접 파일에는 import·union 등록·표 행·위임만 더한다. 본문은 새 파일에 둔다. 새 구현 파일은 각각 400줄 미만이다. 새 테스트 파일도 400줄 미만으로 나눈다(PR #339 리뷰 LOW 1 반영).
- `combat.md`·`transport-protocol.md`는 이미 800줄을 넘어 링크·버전·이력 줄만 더한다(D18).

**병행 토픽과 겹치는 파일 — 이 토픽은 항목 추가만 한다(기존 줄을 바꾸거나 지우지 않는다).**

- post-office-mail(#37 3a, 구현 중, `feature/post-office-mail`, `docs/topics/post-office-mail/implementation-plan.md`): 와이어 명령 4·이벤트 5, merge-base + 1.
- command-line-core-verbs(#342, 스펙 작성 중): 입력란 핵심 동사 해석 — `interpretCommandLine.ts` `HANDLERS`에 행을 더하고 `argForms` 등 클라이언트 해석을 바꿀 수 있다. 건강·정보가 서버 왕복을 택하면 shared 프로토콜에도 닿는다.

| 파일 | post-office-mail | command-line-core-verbs | 이 토픽 | 충돌 완화 |
|---|---|---|---|---|
| `protocol/version.ts`(·`version.test.ts`·`index.test.ts`·`transport-protocol.md` 버전 줄) | merge-base + 1 | 와이어를 바꾸면 merge-base + 1 | merge-base + 1 | D15 — 나중에 병합하는 쪽이 develop 병합 뒤 develop + 1로 다시 매긴다 |
| `protocol/commands.ts`·`events.ts` | union **마지막 항목 뒤** 우편 블록 | (서버 왕복 시) 미정 | `meleeSkillCommandSchema,`·`skillEvents.meleeSkillObservedEventSchema,` 바로 뒤, `unveilCauseSchema` 끝에 1값 | 서로 다른 자리 |
| `protocol/index.ts` | 파일 끝 export 블록 | — | `skillCommands`·`skillEvents` export 블록 안 | 서로 다른 블록 |
| `ws/router.ts` | `save` 블록 뒤 `mail` 블록 | — | `meleeSkill` 블록 바로 뒤, deps 필드는 `meleeSkill?` 줄 바로 뒤 | 서로 다른 블록 |
| `ws/commandRegistryDeps.ts` | `save:` 뒤 `mail:`, Pick에 `mailStore` | — | `meleeSkill:` 줄 바로 뒤 1줄 | 서로 다른 줄 |
| `commandLine/interpretCommandLine.ts` | `['ignore', …]` 뒤 3행·import | `['kick', …]` 바로 뒤 9행·import 1줄(그 스펙 D13) | `['meditate', …]` 바로 뒤 4행·import 1줄 | 세 토픽의 끼우는 자리(`ignore` 뒤 / `kick` 뒤 / `meditate` 뒤)가 서로 인접하지 않는다 |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | 표 마지막 행 뒤 | — | `skill:meleeResult`·`skill:meleeObserved` 행 뒤 | 서로 다른 자리 |
| `components/describeEvent.ts` | 위임 +3 | (건강·정보 로컬 그리기 시) 미정 | `UNVEIL_TEXT` 끝 1항목 | 서로 다른 자리 |
| `docs/specs/transport-protocol.md`·`docs/glossary.md` | 버전·이력·용어 | 용어 가능 | 버전·이력·용어 1행 | 병합 순서대로 줄을 잇는다 |

### 3.8 테스트 전략

- **원본 줄 번호 표**(`combat/turnCooldownSkill.test.ts` + `.rolls.test.ts`, 각 <400): 행마다 원본 `파일:줄`을 단다.
  - 성공률: 기술별 항(민첩×6·신앙심×5+무사 15/그 외 25·지식×5), `class >= INVINCIBLE`의 방혼술은 25, 상한 80, 음수(레벨 차가 큰 대상 → 항상 실패), 유효 능력치(신원법·참선·활보법 가산이 반영된다).
  - 간격 20/15/30/30, `nextAttackAt` max 규칙(대기 중이면 줄이지 않는다).
  - 혈도봉쇄 급소 경계 `mrand(25,100) <= chance`(chance 24 이하면 급소 불가), 피해 `trunc(hp/2)`(hp 1 → 0), 처치 불가. 독살포 경계 `mrand(10,100)`, 피해 `trunc(hpmax/3)`(hpmax < 3 → 0), 처치 가능, 원장 `min(hp(차감 전), dmg)`(D6). 방혼술 소멸 경계 `1d100 > 90 − bonus[신앙심]`, 피해 `max(1, trunc(hp/2))`(hp 1 → 1로 처치), 소멸 원장 = hpcur. 흡성대법 `trunc((레벨+73)/4)*10`(레벨 1 → 180), 본인 회복 상한 없음, 언데드 반동은 피해 0·MP 0.
  - 굴림 순서·개수: 스크립트 rng로 기술·갈래별 소비 개수를 단언(혈도봉쇄·독살포 성공은 지속 굴림 2개까지 소비, 실패는 1개, 대상 hp < 1은 0개).
- **property**(fast-check, `turnCooldownSkill.property.test.ts`): 모든 입력에서 성공률 ≤ 80, 원장 ∈ [0, 차감 전 hp], 혈도봉쇄는 hp ≥ 1이면 처치하지 않음, 방혼술 피해 ≥ 1, `outcome`이 기술별 허용 집합 안, `damage > 0 ⇒ outcome === 'damaged'`.
- **핸들러**(`turnCooldownSkill.test.ts`·`.flow.test.ts`·`.outcome.test.ts`, 각 <400): 다층 guard 원칙대로 각 거부 케이스는 앞 단계를 모두 통과하는 입력으로 쓴다.
  - 순서: 클래스가 대상보다 먼저, 사람 이름만 있으면 "그런 괴물…", 방혼술 언데드 검사가 투명 해제보다 먼저(거부 시 투명 유지), 투명 해제가 대기보다 먼저(대기 거부 응답 선두가 `world:unveiled`), MUNKIL은 대기 뒤이고 미소모·미등록·미적대.
  - 대기 공유: 한 기술 직후 다른 세 기술이 남은 초 문구로 거부, 첫 사용은 대기 없음, `toCarry`가 `nextTurnAt`을 넘긴다, 차기·일반 공격 슬롯과 독립.
  - 효과: 은신 유지, 독살포 성공 → MPOISN 비트(실패면 없음), 혈도봉쇄 성공 → 대상 flags·타이머 무변화, 흡성대법 → 본인 hp 최대치 초과 되쓰기와 `character:stats` 반영·반동 MP 0, 대상 hp < 1 → 굴림·피해 없음.
  - 처치: `fireCreatureDeath` 1회·기여자 통지·관찰자 `skill:turnCooldownObserved{died}` → `world:room`·본인 `world:room` 꼬리, 경험치가 재조회 문서에서 읽힌다.
- **와이어**(`turnCooldownSkillWire.test.ts`): 명령 strict·서수 범위, `outcome` 기술별 refine, `damage`·`died` 일관성 refine, enum = server `TURN_COOLDOWN_SKILLS`, `unveilCauseSchema` 8값.
- **실소켓 통합**(`turnCooldownSkillLiveWorld.integration.test.ts`): Zod → FSM → 라우터 → 송신 관통 — 흡성대법 처치(경험치·방 갱신·관찰자 수신), 방혼술 언데드 거부, 대기 공유 거부.
- **클라이언트**: `interpretTurnCooldownSkillCommand`(SOV `해골 방혼술`·`해골 2 흡성대법`, 인자 없음 기술별 원문, 서수 범위 밖 "그런 괴물은 존재하지 않습니다."), `describeTurnCooldownSkillEvent`(기술 × 갈래 × 본인/관찰자 전체 표, 원문 줄 번호), `UNVEIL_TEXT turnCooldown`, `errorLifetime`·`combatLogFilter` 열거.
- **허용 목록**(기존 테스트 수정): `events.buff.test.ts`(unveil 원인 망라 7 → 8), `version.test.ts`·`index.test.ts`, `errorLifetime.test.ts`·`combatLogFilter.test.ts`(망라 표). 그 밖의 기존 테스트 diff 0. `PlayerCombatState` 리터럴을 쓰는 기존 테스트는 `nextTurnAt`이 선택 필드라 바뀌지 않는다. 근접 기술 테스트는 D14가 행위 불변이므로 그대로 통과해야 한다.
- **동결 확인**: `git diff --exit-code` — §3.6 파일·`legacy/muhan`·`data/world`·`packages/port`.

### 3.9 원본과의 알려진 차이

| 결정 | 차이 | 포트 동작 |
|---|---|---|
| D9 | LT_ATTCK는 원본이 `ltime = t`만 바꾸고 직전 `interval`을 유지한다 → 다음 공격 = `t + 직전 간격`(일반 공격 1·PvP 4·실명 6·교란 2/3 등) | 직전 간격을 저장하지 않으므로 `max(현재 nextAttackAt, now + 1)`. 직전 간격이 1(몬스터 일반 공격)이면 같다. 더 큰 간격이 이미 끝났으면 포트가 더 짧다 |
| D6 | 독살포 원장이 차감 **뒤** `min(hpcur, dmg)` — 처치하면 음수 원장(원본은 처치자 경험치가 음수가 된다, `creature.c:292`) | 차감 전 `min(hpcur, dmg)`(다른 세 기술·근접 기술과 같다). 혈도봉쇄는 두 식이 같은 값이다 |
| D5 | 혈도봉쇄·독살포의 대상 LT_SPELL 쓰기 | 쓰지 않는다(원본에서도 읽는 곳이 없어 관측 차이 없음). 지속 굴림은 소비한다 |
| D5 | 독살포 MPOISN은 원본 DM 상태 화면(`dm2.c:404`)만 읽는다 | 비트는 세우나 포트에 그 화면이 없어 관측되지 않는다 |
| D10 | 대상 HP < 1(사망 취소 상태)이면 원본은 굴린 뒤 판정한다(방혼술 `m` 음수·`die` 재호출 가능) | 굴림 없이 `resisted`. 대기는 소모한다 |
| D16 | `%M이`·`%M가`·`%m을`·`%M%j` 조사 | `이(가)`·`을(를)` 병기. 원문 겹공백·오타(빙글비글·혼을소멸·모든기)는 보존, 줄바꿈은 공백 하나 |
| D11 | 투명 해제의 방 문구가 기존 원인과 다르다 | 새 원인 `turnCooldown` — 차이 없음(표시만 정리) |

## 4. Decisions

| 항목 | 결정 | 근거 |
|---|---|---|
| D1 범위 | 네 기술을 한 토픽으로, 대상은 **몬스터만**. 사람 이름만 맞으면 "그런 괴물은 존재하지 않습니다." | 원본 네 함수가 `find_crt(first_mon)`만 쓴다. LT_TURNS 공유로 네 기술이 한 대기 판정을 쓴다(§1.3) |
| D2 와이어 분리 | 새 명령 `skill:turnCooldown`과 이벤트 2개(`…Result`·`…Observed`). `skill:melee`를 넓히지 않는다. 결과는 `succeeded` 대신 기술별 허용 집합이 있는 `outcome` | `skill:melee`의 판별 union 대상·`skill:meleeReceived`·`SKILL_PVP_RULES`·`MELEE_SKILL_STEPS`·`MELEE_SKILL_SLOT`이 모두 `Record<MeleeSkill, …>`라 넓히면 사람 대상이 없는 네 기술에 도달 불가 칸이 생기고 동결 대상인 근접 기술 파일을 고쳐야 한다. 결과 갈래가 성공/실패 두 값이 아니고(소멸·반동·급소) 관찰자에게 수치가 필요하다(혈도봉쇄·독살포). 어느 쪽이든 와이어 번호는 한 번 오른다 |
| D3 단계 구조 | 한 고정 순서(사전: 클래스 → 대상 → 방혼술 언데드 / 실행: 투명 해제 → 대기 → MUNKIL → 등록·적대 → 대기 소모 → 굴림). 순서 표 데이터 대신 규칙표의 `requiresUndead` 플래그 | 네 함수의 순서가 같고 방혼술만 한 단계가 더 있다. 투명 해제가 대기 앞이라 대기 거부도 해제를 일으키므로 해제부터 실행 단계로 둔다(근접 기술 OQ8의 "사전 = 읽기만" 경계 유지) |
| D4 성공률 | `min(80, Δc*20 + 기술 항)`, 하한 없음. 기술 항은 혈도봉쇄·독살포 `bonus[민첩]*6`, 방혼술 `bonus[신앙심]*5 + (무사 15, 그 외 25)`, 흡성대법 `bonus[지식]*5`. 능력치는 유효값(전투상태 `dexterity`·`piety`·`effectiveIntelligence`) | 원본 식 그대로. 유효값 사용은 근접 기술 D6·자기 강화 D7과 같은 as-shipped(원본은 강화가 필드를 직접 바꾼다) |
| D5 대상 상태 | 혈도봉쇄·독살포의 대상 LT_SPELL은 쓰지 않고 지속 굴림(`dice(2,6,0)`)만 소비한다. 독살포 성공은 MPOISN(16)을 `applyDebuffToCreature(…, { applied: true, flag: MPOISN })`로 세운다(만료 없음·읽는 곳 없음). 실제 침묵 효과(MSILNC 등)는 넣지 않는다 | 원본 몬스터 시전 `crt_spell`이 LT_SPELL을 읽지 않는다(§1.1.2). 포트 혼동술도 같은 2차 봉쇄를 쓰지 않았다(`debuffEffects.ts`). 굴림 소비는 근접 기술 OQ6(지속 굴림 후 버림) 선례로 시드 고정 테스트의 굴림 순서를 원본과 맞춘다. MPOISN은 원본 상태를 그대로 남겨 두는 값싼 쓰기다 |
| D6 피해·원장 | 혈도봉쇄 `trunc(hpcur/2)`, 독살포 `trunc(hpmax/3)`, 방혼술 `max(1, trunc(hpcur/2))`·소멸, 흡성대법 `trunc((레벨+73)/4)*10`. 원장은 모두 차감 전 `min(hpcur, dmg)`, 방혼술 소멸은 원장·피해 모두 `hpcur`(피해로 hp 0을 만들어 같은 사망 경로를 탄다). 운영진 상한 없음 방혼술 소멸의 내부 보고 `damage:{amount:hpcur, ledger:hpcur}`는 `strikeCreature` 재사용용이고, 와이어 이벤트의 `damage`는 `outcome === 'damaged' ? damage.amount : 0`으로 매핑한다(§3.2 refine `damage > 0 ⇒ damaged`) — `strike.damage?.amount ?? 0`을 그대로 싣지 않는다. | 원본 식 그대로. 독살포의 차감 뒤 원장은 처치 때 음수가 되어 원본에서 처치자 경험치를 깎고 포트(`deathDistribution`의 `damage > 0` 기여자 조건)에서는 보상을 없앤다 — 다른 세 기술과 같은 차감 전 식으로 고친다. 소멸을 피해로 표현하면 `strikeCreature` 한 경로로 처치한다 |
| D7 흡성대법 본인 | 흡수면 본인 `hpCurrent += max(1, dmg)`(상한 없음), 언데드 반동이면 `mpCurrent = 0`. 둘 다 전투상태에 쓰고 `writeBackVitals`로 되쓴다 | 원본이 상한 줄을 주석 처리했다(:380-382). 포트는 최대치 초과 HP를 이미 허용하고(잠력격발 만료 선례) 재생 클램프가 원본처럼 다음 틱에 자른다 |
| D8 LT_TURNS | `PlayerCombatState.nextTurnAt?`(선택, 부재 = 0)와 `toCarry` 조건부 spread. 네 기술 공유, 간격 20/15/30/30. 저장하지 않는다 | `nextKickAt` 선례(D17). 선택 필드라 기존 테스트 리터럴이 바뀌지 않는다. 별도 대기 저장소는 세션 종결 정리를 `liveWorldWiring.ts`가 해야 해 쓰지 않는다 |
| D9 LT_ATTCK | 대기 소모 때 `nextAttackAt = max(nextAttackAt, now + ATTACK_COOLDOWN_INTERVAL)` | 원본은 `ltime`만 `t`로 바꾸고 `interval`을 유지한다. 포트는 간격을 저장하지 않는다. `ltime ≤ t`이므로 원본도 대기를 줄이지 않고, 가장 흔한 직전 간격(몬스터 일반 공격 1)에서 원본과 같다. 간격 필드를 새로 두면 동결 대상(`attack.ts`·`combatTick.ts`)을 포함한 모든 writer를 고쳐야 한다 |
| D10 사망 취소 상태 대상 | 굴림 시점에 대상 `hpcur < 1`이면 굴림·효과·원장·사망 없이 `resisted`(대기는 이미 소모) | 근접 기술 D10·`resolveAttack` 진입 가드와 같은 이유(사망 seam 재실행·음수 원장 방지) |
| D11 해제 | 투명만 푼다 — `world:unveiled.cause`에 `'turnCooldown'`("당신의 모습이 나타나기 시작합니다." / "`<나>`의 모습이 보이기 시작합니다."). 은신(PHIDDN)은 풀지 않는다 | 원본 네 함수에 `F_CLR(PHIDDN)`이 없다. 해제 문구가 기존 일곱 원인과 달라 원인별 문구 표(`UNVEIL_TEXT`)에 값을 더한다 |
| D12 입력 | 입력란 `<대상>[ 서수] <동사>`(SOV). 로컬 거부는 인자 없음(기술별 원문)과 와이어 범위 밖 서수("그런 괴물은 존재하지 않습니다.")뿐. 둘째 이후 인자는 버린다. 행동 막대 버튼·`instanceId` 지목은 없다 | 근접 기술 D12·D14 선례. 원본도 인자 검사가 클래스보다 먼저라 순서 차이가 없다 |
| D13 deps | `turnCooldownSkill: wiring.attackDeps`(타입 `AttackHandlerDeps`) | 레지스트리·리졸버·사망 seam·원장·오프너 수집기·해제 헬퍼·rng가 모두 근접 공격 deps에 있다. `plugin.ts`·`assembleDeathSeams.ts`·`liveWorldWiring.ts`·`sessionFsm.ts`를 고치지 않는다 |
| D14 재사용 | `meleeSkillExecCommon.ts`를 행위 불변으로 일반화(명령 타입 매개변수·기본값 `MeleeSkillCommand`, 해제 `cause` 인자·기본 `'skill'`, 응답 결과 타입 `ServerEvent`)하고, `meleeSkillCreature.ts`의 `strikeCreature`·`CreatureStrike`를 export한다 `strikeCreature`의 `attacker` 파라미터(현재 `RegisteredSkillAttacker`, 기본 타입 인자 `MeleeSkillCommand`)도 명령 타입 매개변수 `<C>`로 일반화해 `RegisteredSkillAttacker<TurnCooldownSkillCommand>`를 받게 한다(본문 동작 불변). | 해제 뒤 재합성·재등록·carry 규칙(`adopt`)과 사망 경로는 미묘해서 복제하면 두 벌이 갈라진다. 기본값으로 근접 기술 호출부·테스트는 바뀌지 않는다 |
| D15 와이어 번호 | `PROTOCOL_VERSION` = 브랜치 merge-base의 develop 값 + 1. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 develop + 1로 다시 매긴다(`version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`class-skills.md`) | 근접 기술 D15·우편 D11과 같은 규칙. post-office-mail과 병합 순서로 값이 갈린다 |
| D16 표시 규칙 | 원문 낱말·마침표·줄 안 겹공백·오타 보존. 줄바꿈은 줄 끝 공백을 지운 뒤 공백 하나로 잇는다(빈 줄은 버린다). `%M이`·`%M가`·`%M%j("1")`는 `<이름>이(가)`, `%M을`·`%m을`·`%M%j("3")`은 `<이름>을(를)`. 관찰자 `damage`는 혈도봉쇄·독살포 문구에만 그린다 | 근접 기술 문구 표 규칙(조사 병기·원문 공백 보존)에 원문 `\n` + 줄 끝 공백 조합(방혼술·흡성대법 실패 "주문을 \n외쳤습니다")을 겹공백으로 만들지 않는 규칙을 더한다 |
| D17 응답·통지 | 굴림까지 간 결과(`resisted` 포함)에만 본인 결과 + `character:stats` + 관찰자 통지. 사전·실행 단계 거부는 `error`(실행 단계는 `[...lead, error]`)뿐 | 근접 기술 OQ7 선례. 흡성대법의 HP/MP 변화와 처치 경험치를 한 경로로 알린다 |
| D18 문서 | 상세는 `class-skills.md` 새 절, `combat.md`·`transport-protocol.md`는 링크·버전·이력만, `glossary.md` 1행("대기 공유 기술"), `quitGate.ts` 주석 갱신 | 두 문서가 이미 800줄을 넘는다. `class-skills.md`가 이 토픽의 자리를 예고했다(개요 표 순서 3) |
| D19 골든 fixture 없음 | 원본 줄 번호 표 테스트와 property로 고정하고 생성기·fixture를 두지 않는다 | 식이 닫힌 한 줄 식이고 분기 상수가 적다(근접 기술은 세 성공률 식·배수·피해 보정이 얽혀 fixture를 썼다). 생성 데이터 파일의 줄 수 예외를 만들지 않는다 |

## 5. Non-goals

- 사람 대상(PvP)·사람에게 거는 상태(원본에 없다).
- 혈도봉쇄의 실제 침묵 효과, 몬스터 독 주기 피해(원본에 없다, D5).
- DM 몬스터 상태 화면(MPOISN을 읽는 유일한 원본 소비처).
- 행동 막대 버튼, `instanceId` 지목(D12).
- 근접 공격·근접 기술의 판정·문구 변경(D14는 타입 일반화만), LT_ATTCK 간격 필드 신설(D9).
- 입력란 핵심 동사 해석(#342)과 우편(#37 3a)의 범위.

## 6. Open Questions

없음. 원본 사실은 §1.1을 코드로 확인했고, 원본과 다르게 가는 지점(D5 대상 상태 생략, D6 독살포 원장 정정, D9 LT_ATTCK 근사, D10 가드)은 결정 표에 근거와 함께 적었다. 리뷰에서 뒤집힐 수 있는 것은 이 네 결정이다.

## 7. Related Documents

- `docs/specs/class-skills.md` — 직업 기술 진입 문서. "직업 전투 기술" 절(재사용 구조)과 이 토픽이 더할 절(D18)
- `docs/specs/combat.md` — 라이브 전투상태(`nextAttackAt`·`nextKickAt`)·몬스터 사망 seam·원장
- `docs/specs/magic.md` — 혼동술 몬스터 LT_SPELL 2차 봉쇄 생략(D5 선례)
- `docs/specs/transport-protocol.md` — 버전·이력·링크
- `docs/glossary.md` — 직업 자기 강화 기술·직업 전투 기술 행, 이 토픽이 "대기 공유 기술" 행을 더한다
- 선례 스펙: `git show b79df008:docs/topics/melee-attack-skills/spec.md`
- 병행 토픽: `docs/topics/post-office-mail/implementation-plan.md`, 이슈 #342(command-line-core-verbs)
- 오라클: `legacy/muhan/src/command7.c:1203-1411`, `magic3.c:155-398`, `global.c:338·378·380·388`, `mtype.h:94-105·170·176·427·435`, `creature.c:270-310·624-631`, `update.c:352-353·402·457·654-700`, `magic1.c:78·748`, `command2.c:318`, `dm2.c:404`, `misc.c:734-742`, `player.c:597-598`
