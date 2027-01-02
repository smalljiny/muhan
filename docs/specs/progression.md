# 진행 루프 (Progression)

> 무한 플레이어 진행 파이프 — 경험치 곡선·명시 수련 레벨업·능력치 성장·HP/MP 최대치 compute-on-read·HP/MP 재생·PvE 사망 페널티·무적/초인 승급. 원본 동작을 충실히 재현하되 결정적 순수 변이 + WorldClock 슬롯으로 재구현한다.

## 개요

무한의 플레이어 진행은 자동이 아니다. 경험치는 몬스터 처치·임무로 누적되지만 **레벨업은 `수련`(train) 명령으로만** 발생한다 — 수련장(`RTRAIN` 방)에서 직업 매칭·경험치 임계·gold를 모두 충족해야 승급한다. 능력치는 4레벨 주기로만 성장하고, HP/MP는 5초 틱으로 재생하며, 사망은 exp를 깎되 레벨은 유지한다. 최상위는 승급(무적 L100 리셋·초인 L127 고정)으로 이어진다.

이 도메인은 stats-core(#80) 파생 스탯 닫힌 식 resolver의 첫 진행-측 소비자이자, runtime-foundation(#67) WorldClock `register` 확장 지점(seam)의 첫 실소비자(재생 5초 슬롯)다. 새 스케줄러·새 스탯 공식을 만들지 않고 확정된 seam에 얹는다.

진행은 **결정적**이다 — exp·레벨업·성장·재생·사망 페널티에 확률 굴림이 없고 RNG 주입 seam도 없다(전투 데미지는 #82 담당).

원본 동작 명세(오라클): `command7.c`(수련)·`player.c`(재생·성장)·`creature.c`(사망)·`global.c`(needed_exp·level_cycle 테이블)·`mtype.h`(class enum·방 플래그).

## 구조

순수 로직은 `packages/shared/src/progression/`, 런타임 seam 소비는 `packages/server/src/progression/`에 둔다(순수성 경계).

| 파일 | 소유 | 역할 |
|------|------|------|
| `shared/progression/tables.ts` | shared | `needed_exp[128]`·`level_cycle[13][10]` 오라클에서 옮겨 적은 테이블 |
| `shared/progression/expCurve.ts` | shared | `neededExp(level)`(테이블+L127 초과 선형)·`expToLevel(exp)`(역함수) |
| `shared/progression/index.ts` | shared | 브라우저용 하위 경로(`shared/progression`). `neededExp`, `canTrainHere`, `canUseUpDmg`만 내보내고 Node 전용 모듈을 끌어오지 않는다 |
| `shared/progression/eligibility.ts` | shared | 직업과 방만 보는 자격 규칙. `canTrainHere(cls, trainingClass)`(수련할 수 있는 자리), `canUseUpDmg(cls)`(잠력격발, 무적 이상). `수련`의 서버 판정은 `train()`이 하고, `canTrainHere`와 결과가 같은지는 `server/progression/trainEligibility.test.ts`가 직업 1~12와 방 9종의 조합으로 고정한다 |
| `shared/progression/maxResolvers.ts` | shared | `resolveHpMax`/`resolveMpMax`(compute-on-read)·`clampVital` |
| `shared/progression/levelUp.ts` | shared | `upLevel(char)`/`downLevel(char)` 순수 변이(능력치 성장·최대치 재동기화) |
| `shared/progression/prestige.ts` | shared | `classifyPrestige`·`invinciblePrestige`·`caretakerPrestige` |
| `server/progression/train.ts` | server | `수련` 3게이트 핸들러(location→exp→gold)·prestige 디스패치·배치 upLevel |
| `server/progression/regen.ts` | server | `regenVitals` 순수(1회분 재생량 계산). 호출 주기·분기는 `combat/healthPulse.ts`와 `ws/healthPulseWiring.ts`가 맡는다 |
| `server/progression/death.ts` | server | `applyPlayerDeath` PvE 사망 페널티 순수 소비자, `DEFAULT_REVIVE_ROOM`(1008), `assertReviveRoom`(부팅 시 부활 방 존재 확인) |
| `server/progression/proficiencyLoss.ts` | server | `lowerProficiency`(도망·백치술), `lowerProficiencyOnDeath`(사망) 숙련 하향 순수 함수 |
| `shared/oracle/fixtures/needed_exp.json`·`level_cycle.json` | shared | 골든 fixture(옮겨 적기+독립 참조+하드 리터럴 앵커) |

**영속 슬라이스**: 진행 변이가 쓰는 필드는 `level`·`experience`·`gold`·`stats`(5튜플 STR/DEX/CON/INT/PTY)·`hpCurrent`/`mpCurrent`·`class`. `experience`가 **유일한 신규 영속 필드**(required, `schemaVersion` 2→3 backfill), 나머지는 기존 필드 변이. `level`/`hpCurrent`/`mpCurrent` 필드 정의는 combat-resolve(#82) 담당이며 여기선 변이만 한다. **HP/MP 최대치는 저장하지 않는다** — compute-on-read.

## 스키마: experience 필드

`characterSchema`에 `experience: z.int().min(0)`을 **required**로 추가한다(`.optional`/`.default` 미채택 — undefined가 progression 전 로직에 새면 모든 소비자가 처리해야 하므로). `schemaVersion`을 combat-resolve v2 위 2→3으로 bump하고, characterRepository load 경로(`findById`/`findByAccount`)의 **parse 직전** raw 문서에 `backfillCharacterV3`을 삽입한다(`z.strictObject`가 필드 누락 문서를 parse 거부하므로 backfill이 parse 이전 실행 필수).

backfill 시딩은 level과 일치: `level<=1 ? 0 : neededExp(level-1)`(그 레벨 도달에 최소 필요한 누적 exp, death exp-floor와도 일치). 신규 캐릭터는 생성 경로에서 `experience: 0` 시딩.

## 동작

### exp 곡선

`neededExp(level)` — `level≤128`: `needed_exp[level-1]`; `level>128`: `needed_exp[126] + (level-127)×5,000,000`(선형 확장). `neededExp(L)`은 L→L+1 승급 임계다. `expToLevel(exp)`는 `needed_exp` 선형 스캔으로 exp가 충족하는 최대 레벨을 반환(사망 클램프 소비). `needed_exp` 값은 골든 fixture로 검증한다(`neededExp(1)===128`·`neededExp(128)===190,000,000`·`neededExp(129)===110,000,000` 등 하드 리터럴 앵커).

### 명시 수련 (train)

`수련`(`연마`) 명령은 초인 거부 → 실명(PBLIND) 거부 → 잠력격발 해제 → 3게이트 순서로 판정한다. 초인(CARETAKER)은 수련 금지, 실명이면 활성 잠력격발도 풀지 않고 `blind`로 거부한다("당신은 눈이 멀어 수련할 수 없습니다!"). 활성 잠력격발(`isUpDmgActive`)은 게이트보다 먼저 해제한다 — `upDmg`를 `{ until: null, readyAt: 유지 }`로 만들고 hp·mp를 기본 최대치로 **대입**한다(클램프 아님, 해제 문구 없음). 뒤 게이트가 거부해도 해제는 유지되고 `released`에 해제 문서가 실린다. 정리 전 만료값(`until < now`)이면 해제를 건너뛰고 `upDmg`를 그대로 두며, 정리·통지는 만료 정리 루틴이 한다. 3게이트는 다음과 같다:

1. **위치 게이트** — 방 `RTRAIN`(비트 3) 필수. 클래스 매칭: `bit[i]=(class-1)&(1<<i)`(i=0..2)를 방의 `RTRAIN+3-i`(비트 6/5/4, **역순**)와 대조, 불일치면 실패. `class≥무적(9)`은 클래스 서브매칭 면제(base `RTRAIN`은 필수). `초인(10)`은 수련 금지. (help/rflags의 `RTRAIN=4`는 off-by-one이라 무시 — mtype.h·컴파일 코드의 3이 기준.)
2. **exp 게이트** — `experience ≥ neededExp(level)`.
3. **gold 게이트** — `gold ≥ goldToTrain(level)`. `goldToTrain(level) = trunc(neededExp(min(level, 127)) / 20)` — `level<128`은 `trunc(neededExp(level)/20)`, **`level≥128`은 `trunc(neededExp(127)/20)=5,000,000`으로 clamp**(오라클 command7.c:595-596). exp 게이트의 expNeeded는 clamp 없이 선형 확장하므로 별개다.

세 게이트 통과 시: **prestige 우선 분기**(train 진입 시 1회 평가) — 승급 대상이면 gold 차감 후 전이하고 종료(배치 루프 스킵). 아니면 **배치 do-while 루프**: gold 차감 → `upLevel` → 다음 임계 재계산, `neededExp≤experience && goldToTrain≤gold`인 동안 반복. 일반직(`class<9`)은 정확히 `level===100`에서 정지(다음 수련에서 무적 승급); 무적(`class 9`)은 exp/gold 소진까지 상승. train은 exp를 깎지 않는다 — 레벨만 오르고 임계가 올라가 결국 종료한다. 성공 시 새 Character를 반환한다(입력 무변이). `train()`은 마킹하지 않고 결과 문서(성공의 `character`, 해제 동반 거부의 `released`)만 돌려주며, 저장 대기열 마킹은 핸들러가 한다.

#### 라이브 연결 (`progress:train`)

`progress:train{id?}` 명령이 이 규칙을 라이브 세션에 연결한다(디스패처 패턴 확립 사례 — 후속 규칙 명령이 그대로 복제한다). 핸들러(`ws/handlers/train.ts`)는 게임 규칙 판정을 일절 하지 않고 라이브 상태 조회·방 해석·결과 사상만 한다:

1. `liveRegistry.get(actor.characterId)` 미등록 → `error{internal}`(연결 격리)
2. `resolveRoom(actor.characterId)` 미해석 → `error{internal}`. 방 위치의 단일 출처가 `character.currentRoom`이므로 by-character 리졸버를 쓴다
3. 명령당 `now`를 1회 읽는다. 입력 문서는 등록 전투상태가 있으면 `applyVitals(live.character, 등록 상태)`(세션 중 hp·mp의 진실은 전투상태), 없으면 `live.character`다. 같은 `now`로 입력 문서에서 `composeCharacterFlags`를 합성해 `train(입력, room, flags, now)`에 넘긴다 — 초인·실명 거부, 잠력격발 해제, 3게이트·승급·배치 루프는 규칙 모듈이 단독 담당한다(플래그 합성은 연결 계층 계약이라 `train()`이 하지 않는다)
4. 거부 → `error{rule_rejected, message}`. 6개 사유를 한국어 message로 사상하며 `Record<reason, string>`이 누락을 컴파일에서 막는다. `id`가 있으면 `correlationId` 반향. 해제 없는 거부는 문서·전투상태를 건드리지 않고 `error` 1개만 보낸다. 해제 동반 거부(`released`)는 아래 5의 확정을 거쳐 `[character:stats, error{rule_rejected}]`를 보낸다
5. 문서가 바뀌는 모든 경우(성공, 해제 동반 거부)의 확정 순서: 등록 전투상태가 있으면 결과 문서로 `refreshCombatState`(PUPDMG·PBLIND 비트도 결과 문서 기준으로 재합성) → 돌려받은 **새** 전투상태의 hp·mp를 결과 문서 값으로 맞춤 → `liveRegistry.register({ ...live, character })`로 라이브 엔트리를 **교체** → `markCharacterDirty` 1회 → 성공이면 `progress:trained`·`character:stats` 반환. 재조립이 던지면 register·마킹을 하지 않아 라이브 문서·전투상태·저장 대기열이 모두 불변이고, 라우터가 `error{internal}`로 격리한다

`train()`이 새 `Character`를 반환하고 `LiveCharacter.character`가 `readonly`라 in-place 갱신(`world:move` 방식)이 불가능해 엔트리를 통째로 교체한다. 이는 **턴 밖으로 `LiveCharacter` 참조를 보유하는 코드가 0건**이라는 불변식 위에 선다(현재 모든 소비자가 매 호출마다 `liveRegistry.get`으로 재조회한다). `register`가 순수 Map 교체라는 사실만으로는 근거가 부족하다. 회귀 테스트는 **디스패치 경로 위의 캐시만** 잡으므로(같은 명령 2회 디스패치), 후속 토픽이 `ConnectionContext`나 세션 바인딩에 `LiveCharacter`를 캐시하려면 이 불변식을 먼저 다시 판단한다 — 깨지면 결과 필드 in-place 복사로 전환해야 한다.

**권한 정책은 기본 allow다.** `permissionPort`에 명령별 정책을 두지 않는다 — 수련 게이트는 `train()`의 3게이트가 단독 담당하므로 권한 레이어에 중복 게이트를 두면 두 레이어가 분기하고 거부 코드도 `rule_rejected`/`forbidden`으로 갈린다. 클래스·레벨·방 플래그 기반 실 RBAC는 E5 실 어댑터 담당이다.

핸들러는 동기 `CommandHandler` 계약을 유지한다 — train은 DB 조회가 불필요하다(라이브 레지스트리·방 그래프만 사용). 와이어 계약은 [`protocol-commands.md`](protocol-commands.md)·[`protocol-events.md`](protocol-events.md)가 기준이다.

### 능력치 성장 vs 최대치 재계산 (분리)

원본 `player.c` 공유 조기 return이 두 규칙을 하나처럼 보이게 하나, 분리한다:

- **능력치 성장**: `upLevel`이 **`level%4==0`일 때만** `level_cycle[class][(level-2)%10]` 대상 능력치를 +1. `downLevel`은 정확한 역연산(강등 레벨이 `%4==0`였으면 -1). `level_cycle` 성장 분포는 골든 fixture로 검증.
- **HP/MP 최대치 재계산**: `%4` 게이트 없이 **매 읽기마다** compute-on-read. `resolveHpMax(char)`/`resolveMpMax(char)`가 `class`·`level`로 stats-core `computeHpMax`/`computeMpMax` 닫힌 식에 위임(능력치는 최대치 산출에 불필요). `class===초인(10)`이면 레벨과 무관하게 800/600에 향상 가산분(`hpMaxBonus`/`mpMaxBonus`, [`growth-personal-commands.md`](growth-personal-commands.md) §향상)을 더한 값, INVINCIBLE(9)은 닫힌 식(400+성장)을 따른다. 원본 `%4` 증분 누적은 stats-core가 구현 버그로 폐기한 정책을 승계한다.

`hpCurrent ≤ resolveHpMax` 불변식은 `clampVital(current, max)=Math.min`로 유지한다(레벨업·강등·재생·승급 공유 소비). 정상 레벨업은 `hpCurrent`를 올리지 않고 최대치 하락 시 클램프만 한다(재생이 격차를 메운다).

### HP/MP 재생

`regenVitals`는 1회분 재생량만 계산하는 순수 함수다. 호출은 health-pulse 분기 A(`!RPHARM && !isIll`)가 한다
([combat.md](combat.md) §health-pulse). 월드 clock 1Hz 슬롯(`world/healthPulseBinding.ts`)이 플레이어별
`LT_HEALS` 스케줄(`ws/healthPulseWiring.ts`)을 돌리며, 분기 A의 다음 interval은 5초(`RHEALR` 방이면 `trunc(5/3)=1`)다.
정상 방 재생량(오라클 player.c:589-604):

- `hpCurrent += MAX(4, 5 + bonusOf(con) + (class===권법가(2) ? 2 : 0))`
- `mpCurrent += MAX(4, 5 + (int>17 ? 1 : 0) + (class===도술사(5) ? 2 : 0))`
- 각각 `resolveHpMax`/`resolveMpMax`로 클램프. con=stats[2], int=stats[3].

`RHEALR`(회복실, 비트 13) 방은 정상 재생 후 hp/mp 각 **+100 가산** 적용 후 최종 클램프(순서: 정상 재생 → RHEALR +100 → 클램프 1회). `RHEALR` 상수는 `world/roomFlags.ts`에 있다. 처리기는 전투상태 hp·mp를 결과로 갱신하고 라이브 문서에 `applyVitals`로 되써 등록·`markCharacterDirty`로 영속한다(생존 경로당 최대 1회 — pulse 전 문서 대비 hp·mp·statusEffects가 바뀌었을 때만). 첫 pulse는 `INITIAL_HEAL_INTERVAL_SEC=5`로 최초 관측 후 6초에 실행된다(1Hz 평가, `now > lastAt + interval` 엄격 비교). 오라클은 신규 캐릭터가 `LT_HEALS={ltime:t, interval:0}`(command1.c `zero()` → player.c `init_ply`)으로, 기존 캐릭터는 저장된 잔여 대기로 시작하고, 진입 시 `update_ply`·`update_users` 20초 정기 호출(update.c:49-50)·종료 경로에서 평가해 포트와 다르다. 첫 간격은 서버를 시작한 뒤 처음 보는 캐릭터에게만 쓰이고, 다시 로그인하면 남은 일정을 잇는다(#429). 상수는 그대로 두며 초깃값·평가 주기 일치는 담당 이슈 미등록이다(OQ1, [combat.md](combat.md) 알려진 차이·후속). 사망 취소 상태(hp 0)도 분기 A 재생으로 회복된다.

### PvE 사망 페널티

`applyPlayerDeath(char, { reviveRoom })` 순수 소비자 — HP<1 사망 판정(전투)이 호출하는 seam이다. 사망 seam `firePlayerDeath`(`ws/assembleDeathSeams.ts`)가 호출하며, 오프너(`combat:attack`)와 몬스터 전투 tick이 같은 seam 인스턴스를 쓴다. 부활 방은 `DEFAULT_REVIVE_ROOM`(1008, `progression/death.ts`에서 export)이 기본값이다. 부팅(`index.ts`)은 월드 그래프 로드 직후 `assertReviveRoom`을 호출하며, 그 방이 없으면 fail-fast한다(런타임 사망 처리 실패를 조립 오류로 좁힌다). 처리:

- **상태이상 해제**: 독(poison)과 질병(disease)을 `statusEffects`에서 해제한다(오라클 `F_CLR PPOISN·PDISEA`, D4). 실명(blind)은 오라클이 해제하지 않으므로 유지한다. 사망 seam은 부활 전투상태의 flags도 재합성한다(D15).
- **exp 손실**: `level<20`이면 `trunc(experience/20)`(5%); `level≥20`이면 `min(trunc(experience/15), 100,000)`(10만 캡). 이후 `max(0, ·)`.
- **레벨 유지**: 깎인 exp가 레벨 임계 아래로 내려가면 하한 `expFloor(level) = level<=2 ? 0 : neededExp(level-2)`로 되끌어올린다(`level≤2`는 인덱스 OOB 가드로 0). `level` 필드는 변경하지 않는다.
- **숙련 손실**: 무기 숙련 다섯과 마법 영역 넷의 합이 위에서 정한 경험치 + 1024를 넘으면 그만큼 줄인다(`lowerProficiencyOnDeath`, creature.c:415-454). 사람에게 죽어도 적용하고, `survivalRoom: true`(대련장)면 건너뛴다. 식과 수치는 [combat.md](combat.md) §무기 숙련의 하향이 기준이다.
- **부활·회복**: `currentRoom = reviveRoom`(주입 상수, 기본 1008), `hpCurrent = resolveHpMax`(부활 풀회복), `mpCurrent = resolveMpMax`(몬스터 피살 풀회복).
- **장비 단계**: `applyPlayerDeath`는 장비를 건드리지 않는다. 오라클 `die()`의 착용 장비 낙하·소지품 내림은 사망 seam이 `items/deathDrop.ts`로 처리한다(#226, [items-equipment.md](items-equipment.md) §플레이어 사망 장비 처리). 레벨 강등은 여전히 옮기지 않았다.

### 승급 (prestige)

`class` 값 전이로만 표현한다(별도 prestige 필드 없음). `classifyPrestige(char)`가 `'invincible' | 'caretaker' | 'none'`을 반환하고 train이 배치 루프 전에 소비한다.

- **무적(INVINCIBLE)**: `level===100 && class<9` → `class=9`·`level=1`·`experience=0` 리셋, `hpCurrent=resolveHpMax`·`mpCurrent=resolveMpMax`.
- **초인(CARETAKER)**: `level≥127 && class===9` → `class=10`·`level=127` 고정, 최대치 resolver가 800/600 오버라이드로 산출한 값으로 채움.

## 제약사항

- **HP/MP 최대치 미저장** — 저장하지 않고 compute-on-read. 최대치 재계산 goal은 on-read 계산으로 재해석한다(D2).
- **RHEALR `interval/=3` 케이던스 가속은 health-pulse가 재현한다** — `regenVitals`는 +100 가산만 하고, 방별 케이던스(`trunc(5/3)=1`초)는 플레이어별 `LT_HEALS` 스케줄이 담당한다.
- **오라클 상태 guard** — 재생의 `RPHARM`/질병/독 guard(`!ill && !PPOISN`)는 health-pulse 분기 디스패치가 맡고(`regenVitals`는 guard 통과 후 재생량만 계산), 사망의 독/질병 해제(`PPOISN`/`PDISEA`)는 `applyPlayerDeath`가 한다. 수련의 `PBLIND` guard(`blind` 거부)와 `PUPDMG` 해제는 `train()`이 이식한다(위 "명시 수련"). `downLevel(char, now)`은 입력이 활성 잠력격발이면 `upDmg`를 `{ until: null, readyAt: 유지 }`로 풀고 이어서 `resync` 클램프가 기본 최대치로 맞춘다. 정리 전 만료값이면 해제를 건너뛴다. 사망은 잠력격발을 해제하지 않는다. `downLevel`의 프로덕션 호출처는 직업전환(`applyClassChange`, [`growth-personal-commands.md`](growth-personal-commands.md) §직업전환)이다.
- **오라클 대비 의도된 차이**: 정상 레벨업 `hpCurrent` 미상승(원본 `%4` 풀회복 비재현, 재생이 채움); 사망 시 `down_level` 미호출·레벨 유지(오라클은 down_level 호출, A7 §11 재해석); 무적 리셋이 `level=1`에서 종료(원본 fall-through +1 비재현).
- **수련 공지(`chat:notice`)** — 수련 성공 시 `prestige === 'caretaker'`면 초인 승급 공지(`prestige`), 아니면 `levelsGained >= 1`이면 레벨 상승 공지(`levelUp`)를 라이브 접속자 전원에게 보낸다(원본 `broadcast_all`). 수련자 본인은 응답 배열 끝에서 받는다(`progress:trained → character:stats → chat:notice`). 무적 전환은 `levelsGained: 0`·level 1로 끝나 공지하지 않는다 — 원본의 "2레벨로 올랐습니다!"는 위 fall-through 비재현의 결과다([social-chat.md](social-chat.md), OQ1).
- **regen·death·train 모두 연결됨** — train은 `progress:train`으로 라이브 연결됐고, death seam은 사망 seam `firePlayerDeath`가 실행한다. regen은 #189가 health-pulse 분기 A로 연결했다(플레이어별 `LT_HEALS` 스케줄, `ws/healthPulseWiring.ts`). 그래서 사망 취소 상태(hp 0 저장)도 다음 pulse 재생으로 해소된다. cross-topic 접합면 X1(death seam 실행·연결)·X2(level 변경 후 라이브 뷰 refresh·초인 4d4+4 주사위)·X3(hpCurrent/mpCurrent 이중 홈 sync)은 #82 combat-resolve 인터페이스 확정(rebase) 시점의 조정점으로 남긴다.
- **write-path 조정 — gold가 write-behind에 진입했다** — train·regen은 full Character 스냅샷을 markDirty한다. dirtyTracker가 키당 full 스냅샷 last-write-wins 교체라, bank 직접 write·#82 이중 홈 같은 out-of-band DB write를 이후 flush가 알림 없이 revert할 수 있다(특히 regen은 반복 writer). train 연결로 **수련 비용 차감이 write-behind로 흐르기 시작**했으므로 이제 한쪽 경로는 활성화된 상태다 — 충돌 상대인 은행 직접 write는 #43에서 `BankGoldCoordinator`(키 fence·라이브 기준 금화·해제 직전 재마킹)로 조정됐다. 은행 명령은 조정기를 거쳐서만 트랜잭션을 부른다([`save-policy.md`](save-policy.md) §제약사항, [`bank-items.md`](bank-items.md)).
- **재접속 re-hydrate revert** — link-dead 후 재접속이 DB를 다시 읽어 아직 flush되지 않은 진행도(레벨·gold)를 알림 없이 revert할 수 있다(pre-existing, [#124](https://github.com/smalljiny/muhan/issues/124)).
- **범위 밖**: DoT(독/질병, #189로 연결 완료)·PvP 사망 특수(→#248)·사망 exp 분배(라이브, #121), gold 소싱(→#87), 마법 데미지(→#84/#85), 전투 데미지(→#82).

## 관련 문서

- `docs/specs/stats-core.md` — 파생 resolver(`computeHpMax`/`computeMpMax`)·오라클 옮겨 적기 정책·`%4` 폐기 근거(소비 대상).
- `docs/specs/runtime-foundation.md` — WorldClock `register` seam(health-pulse 1Hz 슬롯 배치 지점).
- `docs/specs/save-policy.md` — SaveEngine write-behind·dirtyTracker 계약(진행 변이 영속).
- `docs/specs/golden-fixture-harness.md` — 골든 fixture 옮겨 적기+독립 참조 관례(needed_exp·level_cycle).
- 이슈 #81(진행 루프)·#82(combat-resolve, 필드 경계·X1/X2/X3)·#43(write-path 조정)·#189(DoT 연결 완료)·#248(PvP 사망 특수)·#121(사망 exp 분배 라이브).
