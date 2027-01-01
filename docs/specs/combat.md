# combat — 근접 전투 해결·특수공격·사망 분배·전투 AI

> 서버 전투 계층이다. 무한에서 4곳에 인라인으로 복제돼 있던 근접 전투를 단일 `resolveAttack` 파이프로
> 통합했다(#82, E6a-1). 여기에 다음을 더했다(#83, E6a-2): 몬스터 특수공격 6종, 상태이상 DoT, 몬스터 사망
> 후처리(exp, 성향, 전리품), 전투 AI의 타깃 선정과 도주, #91 라운드 순서의 충실한 재현.
> **플레이어 오프너(`combat:attack`)는 #121이 라이브 세션에 연결했다.** 몬스터 틱 기반 라운드와 사망 seam은
> #99가 프로덕션 월드 런타임에 연결했다(`ws/liveWorldWiring.ts`). 특수공격 마커의 status 부여(독·질병·실명),
> 플레이어별 health-pulse(재생·DoT 단일 resolver)와 오프너 처치 기여자 통지는 #189가 연결했다.

## 개요

무한의 근접 전투는 **몬스터 틱 기반 라운드**로 진행된다. 플레이어의 `attack` 명령은 전투를 *개시*하기만
한다(오프너 1타와 적대 등록). 이후 라운드는 다음과 같이 진행된다. 중앙 1Hz 틱이 활성 몬스터를 순회하며,
각 몬스터는 자기 케이던스(민첩 기반 2~3초)마다 공격한다. 그 몬스터의 적 리스트에 오른 플레이어들은 자기
`LT_ATTCK` 쿨다운에 맞춰 자동으로 반격한다. 플레이어에게는 독립된 "초당 공격 스케줄러"가 없다. 플레이어가
주는 피해는 전부 몬스터 틱 안에서 처리되는 반격이다.

원본의 명중·피해 코드는 플레이어 근접(`command5.c attack_crt`)과 몬스터 근접(`update.c update_active`
인라인)에 **4곳에 인라인 복제**돼 있다. 이 계층은 그 복제를 단일 `resolveAttack(attacker, defender, ctx)`
파이프로 통합하고, 스케일 차이는 `attacker.kind`로 분기한다. 스케일 차이란 명중 굴림(`mrand(1,30)` vs
`mrand(1,20)`), 피해식, 크리티컬 유무다. 여기에 몬스터 특수공격(브레스 등 6종), 상태이상 DoT, 사망 시 exp와
성향과 전리품 분배, 전투 AI(선공 타깃 선정, 도주)를 더했다. 그 결과 `resolveAttack`이 감지와 이벤트 발생만
하던 죽음과 타격이 **결과**까지 처리된다.

핵심 분리는 다음과 같다.

- **콘텐츠(충실히 이식)**: 공식, 수치, 라운드 박자, 게이트 의미.
- **구현 방식(재설계)**: 연결 리스트 순회, 인라인 복제, 초 단위 폴링, 데이터 표현(hex flags→명명 필드,
  floor 골드→아이템 드롭; 드롭은 사망 seam이 `room.items`에 넣고 금화는 `item:get`으로 줍는다).

전투가 참조하는 파생 스탯(플레이어 thaco/AC)은 [stats-core](stats-core.md)가 순수 함수로 확정한 값을
**소비만** 한다(재구현 금지). 몬스터 operand, 활성 집합, 틱은 [creature-spawn](creature-spawn.md)이 확정한
런타임을 그대로 쓴다.

**순수 로직·확장 지점(seam) 수준의 경계**: 이 계층은 규칙(확률 게이트, 공식, 순서, 데이터 계약)까지만
구현한다. 몬스터 전투 tick과 사망 seam(`fireCreatureDeath`·`firePlayerDeath`)은 production boot에서 조립돼
있다(아래 "프로덕션 연결"). health-pulse와 특수공격 status 부여도 #189가 연결했다. 아직 조립되지 않은 것은
전리품의 방 floor push다(성향 누적은 사망 seam이 적용한다). 선공(aggro) dispatch는 #195가, 플레이어 도망 명령과 자동 도주(PWIMPY·PFEARS)는 #198이 연결했다. 각 함수는 무엇을 반환하는지로 자기 계약을 표현한다. 호출부가
없는 것은 결함이 아니라 설계다(`creatureDeath.ts`·`progression/death.ts` 선례).

위치는 `packages/server/src/combat/`이다. 라이브 인스턴스(`CreatureInstance`), RNG, stats-core를 소비하므로
server에 두고, 순수 공식 하위 모듈로 나눠 테스트하기 쉽게 한다. flag 상수는
`packages/server/src/world/hexFlags.ts`(hex string, `F_ISSET`)와 `world/roomFlags.ts`(`number[]`,
`hasFlag`)에 기준으로 모은다.

## 모듈 구조

| 모듈 | 책임 |
|------|------|
| `dice.ts` | `dice(n,s,p,rng)=p+Σⁿrng(1,s)`·`mdice(entity,rng)` 프리미티브. `CombatRng` seam(`(min,max)=>number`, mrand 관례)과 `DiceSpec` 타입. `rng`는 필수 파라미터다. 프로덕션 구현 `defaultCombatRng`도 여기 있다(#121. 그전까지 저장소에 실제 굴림 구현이 0건이었다). |
| `constants.ts` | 튜닝 상수. 크리티컬 배수(3~6), 명중 굴림 상한(플레이어 30, 몬스터 20), PvP 쿨다운 증분(+3), MMAGIC 시전 확률(20%), 반격 쿨다운(기본 1초, 실명 6초), 클래스 인덱스. |
| `playerState.ts` | `PlayerCombatState`(라이브 플레이어 전투상태)·`WeaponDamage` 타입과 `toPlayerCombatState` 조립 헬퍼. `flags`는 합성하지 않고 **인자로 받는다**([character-flags.md](character-flags.md)). |
| `combatRegistry.ts` | `CombatRegistry`. characterId를 키로 라이브 전투상태를 담는 인메모리 저장소(register/get/remove/has). |
| `combatTimerMemory.ts` | 끝난 세션의 남은 대기·매혹 만료 시각을 캐릭터별로 기억하는 인메모리 저장소(remember/take/size, #426). |
| `combatant.ts` | `Combatant` discriminated-union 어댑터. 플레이어(`PlayerCombatState`)와 몬스터(`CreatureInstance`)를 같은 전투 operand로 다룬다. `toCombatant` 오버로드. |
| `attackStats.ts` | 명중 임계값, 피해 분기, PALADIN 성향 보정(순수). 플레이어는 stats-core 파생값을 소비하고, 몬스터는 템플릿을 읽는다. |
| `pvp.ts` | 개시 자격 게이트(순수). `checkTargetImmunityPre`(MUNKIL), `checkTargetImmunityPost`(MMGONL/MENONL), `checkPvpGate`(PvP 3중), `checkWar(a, b, atWar = 0)`(원본 `check_war`, command12.c:430-449). 지금 전쟁은 `family/familyWar.ts`가 준다. |
| `enmity.ts` | 적대 등록(`registerEnemy`)과 병렬 데미지 원장(`createDamageLedger`/`accumulateDamage`). |
| `resolveAttack.ts` | 단일 파이프 `resolveAttack(attacker, defender, ctx)`. 명중→피해→특수공격 훅→크리/불발→적용 순서, 다중공격 루프, 내구도를 처리한다. **fire-free**다(died만 반환하고 death seam 실행은 호출자가 담당). |
| `specialAttack.ts` | 몬스터 특수공격 6종(브레스, 에너지드레인, 독, 질병, 실명, 장비용해)의 확률 게이트와 효과를 순수 함수로 이식한 `resolveSpecialAttack`. |
| `statusEffects.ts` | 명명 상태이상(poison/disease/blind/silence/fear)을 부여·해제·읽는 순수 헬퍼. 명명 필드를 combat flag hex 뷰로 바꾸는 `projectStatusFlags`도 있다. silence와 fear는 읽기만 연결됐고 시전 경로는 연결되지 않았다. `isIll`(독 또는 질병 활성)을 export해 `healthPulse.ts`와 `dot.ts`가 같은 술어를 쓴다. |
| `dot.ts` | `resolvePlayerDot(char, room, ctx)`. 독/질병/위험방 DoT를 계산하는 resolver다. ctx는 `rng`·`now`·`flags`를 받고 `{ character, died, attackCooldownSec }`를 반환한다. 분기 B·C의 피해·재생·쿨다운·사망 래치를 담당한다. |
| `healthPulse.ts` | `resolveHealthPulse(char, room, ctx)`. 플레이어 `LT_HEALS` pulse의 **분기 디스패치 단일 출처**다. 분기 A는 `regenVitals`, B·C는 `resolvePlayerDot`에 위임하고 다음 `LT_HEALS.interval`(`intervalSec`)을 함께 반환한다. `isIll` 헬퍼(`statusEffects.ts`)로 질병·독 여부를 판정한다. |
| `deathDistribution.ts` | `distributeCreatureDeath(dead, room, ledger, deps)`. 데미지 비례 exp 분배, 성향 보정, 전리품/골드 드롭을 순수하게 계산해 반환한다. |
| `aggro.ts` | `selectAggroTarget`/`dexEvades`/`resolveAggro`. 선공 대상을 가중 랜덤으로 고르고 민첩 회피를 판정한다. |
| `flee.ts` | `decideFlee`(PWIMPY/PFEARS 도주 결정, 순수 boolean)와 `paladinFleePenalty`(도망 시 팔라딘 경험치 손실량, 순수). `decideFlee`는 `combatTick`의 자동 도주 seam이 부른다. 도망 실행 코어(`runFlee`)·출구 선택은 `ws/handlers/flee.ts`·`world/flee.ts`가 맡는다. |
| `combatTick.ts` | `createCombatTick(deps)`. `onCombatTick` 핸들러 팩토리다(몬스터 근접, MMAGIC seam, 적 플레이어 반격, #91 라운드 순서, 라운드 보고 seam `onRoundResolved`, 자동 도주 seam `autoFlee`, 숙련 성장 seam `growWeaponProficiency`). `CombatRoundReport`·`IncomingAction`·`AutoFleeSeam` 타입도 여기서 정의한다. |
| `initiateAttack.ts` | 플레이어 오프너 `initiateAttack`. 개시 게이트(pre/post 무적 분해), `resolveAttack` 1회, death ripple, 적대 등록을 묶는다. **#121이 `ws/handlers/attack.ts`에서 라이브로 호출한다.** |
| `assemblePlayerCombatState.ts` | `LiveCharacter` → `PlayerCombatState` 조립기(순수, #121). 장비 페어링, `projectEquipStats` 변환, WIELD 무기 해석을 묶어 전투 입력을 만든다. `flags`는 합성하지 않고 주입받는다. 다음 조립으로 넘길 7필드(hp·mp·`nextAttackAt`·`nextCastAt`·`charmList`·`charmedPlayers`·`charmedUntil`)를 만드는 `toCarry`도 함께 export한다. |
| `weaponProficiency.ts` | 무기 숙련의 환산(`profic`)·시작값(`weaponProficiencyOf`)·성장(`growWeaponProficiency`)·임무 몫(`addProficiencyShare`) 순수 함수. 아래 "무기 숙련"에서 설명한다. |
| `proficiencySync.ts` | `syncProficiency(state, character)`. 도망의 숙련 손실과 처치 임무의 숙련 보상을 등록 전투상태의 같은 객체에 대입한다(환산값·영역, THAC0 제외). |
| `applyVitals.ts` | 전투상태의 hp·mp를 캐릭터 문서에 병합한다(순수, #121). 하한 0 클램프를 담당한다. `combatant.ts`의 피해 차감에는 클램프가 없어 음수가 될 수 있다. 그런데 `characterSchema`와 와이어 `character:stats`가 둘 다 `min(0)`이라 음수 값은 조용한 flush 실패로 이어진다. 되쓰기 지점이 둘(공격 핸들러, 세션 종료)이라 별도 모듈로 뺐다. |
| `creatureLedgers.ts` | `createCreatureLedgers()`. `Map<instanceId, DamageLedger>` 라우터다(#121). 아래 "ledger per-creature 스코핑" 문제를 해결한다. `for`(없으면 생성)·`discard`(원장 폐기)·`forget`(공격자 항목 하나 제거, 원장을 만들지 않고 비면 라우터에서 삭제)·`has`(조회 전용)·`count`(조회 전용, 원장의 수. [서버 상태 기록](runtime-foundation.md)이 읽는다)와, 적 항목·원장 항목을 짝으로 지우는 `forgetEnemy`를 제공한다. |
| `clearCharacterEnmity.ts` | `clearCharacterEnmity(rooms, ledgers, characterId)`. 주어진 방들의 모든 몬스터에서 한 캐릭터의 적 항목·원장 항목을 짝으로 지운다(세션 종결 정리, 오라클 `clear_enm_crt`). |
| `playerDeathSeam.ts` | `FirePlayerDeath` 타입. 죽인 주체(`killer`)를 받는 플레이어 사망 seam 4인자 시그니처의 단일 출처다. |
| `ws/statusGrant.ts` | `createStatusGrant(deps)`. 라운드 통지기 0단계(되쓰기 앞)에서 근접 `specialAttack` 마커(poison·disease·blind)를 표적 라이브 문서 `statusEffects`에 무기한(`INDEFINITE_UNTIL`) 부여한다. 그 라운드에 사망한 표적은 제외한다(D13). |
| `ws/experienceDrain.ts` | `createExperienceDrain(deps)`. 몬스터가 흡수한 경험치를 라이브 문서에서 빼고 숙련을 줄인 뒤 저장 표시를 한다. 아래 "경험치 흡수의 적용"에서 설명한다. |
| `ws/weaponDrop.ts` · `weaponDropNotice.ts` | `createWeaponDrop(deps)`는 떨어뜨린 무기의 착용을 풀고 전투상태를 맨손으로 바꾸는 함수를 만들고, `weaponDropEvents`는 본인 알림 이벤트를 만든다. 아래 "무기 떨굼"에서 설명한다. |
| `ws/weaponGrowth.ts` | `createWeaponGrowth(deps)`. 타격으로 오른 무기 숙련을 라이브 문서와 등록 전투상태에 확정하고 저장 표시를 한다. 아래 "무기 숙련"에서 설명한다. |
| `ws/refreshCombatState.ts` | statusEffects 변경 뒤 flags 재합성과 carry 보존 재조립을 하는 공용 헬퍼다(`statusGrant`·`healthPulseWiring`과 착용·벗기·무장·쥐기 핸들러의 공용 조각 `ws/handlers/equipCommon.ts`가 공유). |
| `ws/healthPulseWiring.ts` | 플레이어별 `LT_HEALS` 스케줄 처리기. 아래 "health-pulse 라이브 연결"에서 설명한다. 1Hz 지연 바인딩 슬롯은 `world/healthPulseBinding.ts`다. |
| `world/combatState.ts` · `ws/combatStateNotifier.ts` | 본인의 싸움 상태를 정하는 순수 함수 `combatStateOf`와, 바뀐 때 `combat:state`를 보내는 통지기다. 1Hz 지연 바인딩 슬롯은 `world/combatStateBinding.ts`다. 아래 "본인의 싸움 상태 알림"에서 설명한다. |
| `ws/revivalNotice.ts` | `sendRevivalNotice`. 라운드 통지기와 health-pulse가 공유하는 부활 이동 알림 전송이다(stats 전송은 호출자 책임). |
| `ws/deathDropNotice.ts` | `sendDeathInventory`·`sendDeathRoomView`. 사망 장비 처리(#226) 결과를 알리는 두 전송이다. 본인에게 최신 라이브 소지품 전체로 `inventory:snapshot{reason:'death'}`를, 사망한 방(출발 방) 점유자 중 사망자를 뺀 전원에게 관찰자별 `world:room`을 보낸다. 라운드 통지기와 health-pulse가 공유하며 호출자가 단계별로 격리한다. |
| `ws/playerDeathNotice.ts` | `notifyPlayerDeath`. 사망 seam(처치자는 호출자의 클로저가 정한다) → 부활 이동 알림 → death 스냅샷 → 사망한 방 `world:room` → 부활 문서 `character:stats`를 단계별로 격리해 보내는 플레이어 사망 통지 헬퍼다. health-pulse·이동 등반 낙상 사망·PvP 사망·대화 주문 사망이 공유한다(사망 seam 자리에 PvP는 `firePvpDeath`를, 대화 주문은 몬스터 처치자를 넘기는 `firePlayerDeath`를 클로저로 꽂는다). |
| `ws/handlers/attack.ts` · `attackPlayer.ts` · `attackCommon.ts` | 근접 공격 핸들러. `attack.ts`는 대상 종류(몬스터·사람) 분기와 몬스터 경로를, `attackPlayer.ts`의 `executePlayerAttack`은 사람 대상의 피해자 재조립부터 통지·되쓰기·사망 통지까지를, `attackCommon.ts`는 두 경로가 공유하는 단계(준비·등록·되쓰기·`toWireAttack`)를 맡는다. |
| `ws/pvpWiring.ts` | `createPvpAttackDeps(attackBase, moveBase)`. `notifyPlayerDeath`에 필요한 의존(라이브 레지스트리·방 해석·`sendToCharacter`·`sendToRoom`·부활 알림 조립)을 기존 인스턴스로 묶어 `AttackHandlerDeps.pvp`로 싣는다. `ws/combatCommandDeps.ts`의 `assembleCombatCommands`가 부른다. |
| `ws/enmityLifecycleWiring.ts` | 원장·적 목록 수명의 조립 조각. `createCreatureRemovedHandler`(wander-out된 몬스터의 원장 폐기)와 `createReleaseEnmityCleanup`(세션 종결 시 전 방 적대 정리)이다. 둘 다 예외를 스스로 삼키고 로그 1건을 남긴다. |
| `ws/isolate.ts` | `safeLogError`와 `isolateCall` — 외부 호출 하나를 격리해 실패를 로그 1건으로 삼키는 공용 헬퍼. 사망 seam의 단계 격리와 위 조립 조각이 쓴다. |
| `ws/roomBroadcast.ts` | `createRoomBroadcast(deps)`가 만드는 `sendToRoom(room, event, exclude?)`. 호출 시점의 점유자 스냅샷을 순회해 `exclude`를 건너뛰고 수신자마다 격리해 보내며 절대 던지지 않는다. presence 방송기·라운드 통지기·공격 핸들러가 같은 인스턴스를 쓴다. |
| `index.ts` | 공개 배럴. dice(+`defaultCombatRng`)/constants/playerState/combatRegistry/combatant/attackStats/pvp/enmity/combatTick/initiateAttack에 #121이 더한 assemblePlayerCombatState·creatureLedgers를 내보내고, `resolveAttack.ts`에서는 타입 `AttackOutcome`만 내보낸다. `combatTick` 계열은 `createCombatTick`과 타입 `CombatTickDeps`·`CombatRoundReport`·`IncomingAction`을 내보낸다. `resolveAttack`·`rollHit`·`noDamageOutcome`은 `resolveAttack.ts`에서 export하지만 배럴에는 없다(`combatTick.ts`가 파일에서 직접 import). #195가 선공 seam 타입 `AggroReport`를 더했다. specialAttack·statusEffects·dot·aggro·flee 모듈 자체는 여전히 배럴 밖에서 쓴다(aggro는 `combatTick.ts`가 파일에서 직접 import). |

이 토픽에서 두 모듈에 새 상수를 추가했다.

- `world/hexFlags.ts`(몬스터/플레이어/아이템 hex flags):
  - 특수공격 관련 M-flag 8개(브레스 3비트 포함): MBRETH/MBRWP1/MBRWP2/MENEDR/MPOISS/MDISEA/MDISIT/MBLNDR
  - PPOISN/PDISEA/PBLIND
  - PWIMPY/PHIDDN/PINVIS/PDMINV
  - MAGGRE/MGAGGR/MEAGGR/MDINVI
- `world/roomFlags.ts`(위험방과 realm의 `number[]` flags): RPHARM/RPPOIS/RPMPDR/RPBEFU, REARTH/RWINDR/RFIRER/RWATER

두 모듈은 서로 다른 엔티티(몬스터/플레이어 vs 방)의 flags라 비트 값이 겹쳐도 문제가 없다.

`hexFlags.ts`에는 이후 P-flag 합성을 위해 `PSILNC`(44)·`PFEARS`(43) 상수와 바이트 OR 헬퍼 `orFlags(a, b)`를
추가했다. `orFlags`는 **8바이트를 고정으로 순회**해 입력 길이와 관계없이 항상 16자를 반환한다.
`Math.min(a.length, b.length)`로 순회하면 짧은 피연산자가 결과 폭을 정해 긴 쪽의 상위 바이트가 잘린다.
PBLIND(42), PFEARS(43), PSILNC(44)는 전부 byte 5에 있어 통째로 사라진다. 원작 `mtype.h` 매크로가 아니라
포트에만 있는 헬퍼라 `F_` 접두를 쓰지 않는다(원작은 flags가 고정 8바이트 배열이라 폭 문제가 아예 없다).
자세한 내용은 [character-flags.md](character-flags.md)에 있다.

## 동작

### Combatant 어댑터

`resolveAttack`의 operand는 (플레이어, 몬스터) 또는 (플레이어, 플레이어) 조합이다. `combatant.ts`가 두
소스를 discriminated union으로 통일한다.

- 공통 인터페이스 `CombatantBase`(`hpCurrent`·`armor`·`thaco`·`dexterity`·`flags`)만으로 명중 임계를
  계산할 수 있어 `kind` 비대칭이 드러나지 않는다. 예외로 플레이어의 `thaco`는 전투상태(`state.thaco`)에서 읽는다.
  공통 필드는 어댑트 시점 사본이라 공격 도중 무기를 떨어뜨려 바뀐 값이 없기 때문이다. `flags`는 양쪽 다 hex string으로 통일해
  `F_ISSET(combatant.flags, bit)` 한 가지 관용으로 읽는다(원작에서도 플레이어는 creature 구조체다).
- 피해 계산에는 kind별 추가 필드(플레이어는 weapon/class/str, 몬스터는 ndice/sdice/pdice)가 필요하다.
  그래서 공통 인터페이스를 키우지 않고 union이 원본 참조(`state`/`instance`)를 담는다.
- `hpCurrent`는 어댑트 시점의 **스냅샷**(읽기 operand)이다. 피해 적용(in-place 차감)은 원본
  참조(`state`/`instance`)를 거쳐 `combatantHp`/`applyCombatantDamage`로 한다.

몬스터 operand에는 전투 스탯(`armor`/`thaco`/`ndice`/`sdice`/`pdice`) 외에 `experience`/`alignment`
선택 필드가 `CreatureInstance` 인스턴스 생성 필드로 추가됐다(사망 분배가 읽는다). embedded 몬스터도
`creatures.json`의 실제 값을 항상 채운다. 그런데도 선택 필드로 둔 것은 여러 테스트의 인라인 리터럴이
컴파일되지 않는 일을 피하기 위해서다. `distributeCreatureDeath`는 이 필드를 `?? 0` 폴백으로 읽는다.

### `resolveAttack` 파이프 — fire-free 단일 타격 → 라운드

`resolveAttack`을 한 번 호출하면 다중공격 count만큼 타격 루프를 돈다. 순수 함수라 전역 상태, `Date.now`,
`Math.random`을 쓰지 않고 모든 랜덤을 `ctx.rng`로만 굴린다. in-place 변형은 defender HP 차감(worldGraph가
승인한 carve-out)과 ledger 누적뿐이며, `AttackOutcome`은 매번 새 객체다. 공격자의 무기와 THAC0는 주입받은
`ctx.dropWeapon`이 바꿀 수 있다(아래 "무기 떨굼").

**진입 가드**: defender HP<1이면 굴림 전에 아무것도 하지 않고 반환한다(`DEAD_DEFENDER_NOOP`). 이 가드는
stale 공격이나 재진입 공격이 사망 뒤에 death seam을 다시 실행하거나 음수 ledger를 쌓는 일을 막는다.

단일 타격 처리(`attacker.kind`로 스케일 분기):

| 단계 | 플레이어 attacker | 몬스터 attacker |
|------|-------------------|-----------------|
| 명중 임계 | `n = thaco − trunc(armor/8)`, PFEARS +2, PBLIND +5 | `n = max(1, thaco − trunc(armor/8))` |
| 명중 굴림 | `rng(1,30) >= n`(`HIT_ROLL_MAX_PLAYER`) | `rng(1,20) >= n`(`HIT_ROLL_MAX_MONSTER`) |
| 특수공격 훅 | 없음 | 명중 직후 `resolveSpecialAttack` 게이트(아래 절) |
| 피해 | 무기: `mdice(무기)+bonus[힘]+trunc(profic/10)` · 바바리안/초인: `mdice(self)+bonus+trunc((level+3)/4)` · MAGE/CLERIC override: 숙련·성장 항을 빼고 다시 굴림 | `special.breathDamage ?? (mdice(self) − trunc((70−armor)/5), <1이면 1, MBEFUD면 trunc(n/3))` |
| 성향 보정 | PALADIN: `alignment<0`→`trunc(n/2)`, `>250`→`n+rng(1,3)` | 없음 |
| 크리티컬/불발 | `rng(1,100) <= mod_profic` 또는 OALCRT면 `n *= rng(3,6)`. 크리티컬이 아니고 무기를 착용했을 때 `rng(1,100) <= (5−mod_profic)`이고 OCURSE가 아니면 `n=0`, 무기 낙하(`ctx.dropWeapon` 호출, 아래 "무기 떨굼") | 없음 |
| 적용 | 정상타만 `max(1,n)`. 내구도는 `rng(0,3)===0`이면 durabilityHit | breath 발동 시 MBEFUD면 `/3`을 추가 적용(melee path와 별도 분기). 다시 클램프하지 않음 |
| 다중공격 | PUPDMG(잠력격발 활성)일 때만 `count` 증가 루프. 무적(class 9)은 level>100에서 `trunc((level-97)/10)+rng(0,3)>2`로 +1, 초인(class 10) 이상은 이 조건에 더해 `rng(1,4)==1`로 +1. PUPDMG가 없으면 굴림 없이 1타 | 단타 |
| 맨손 주사위 | PUPDMG이면 `playerBaseDamage`의 맨손 `selfDice.pdice`에 +5(무적은 맨손 분기, 초인 이상은 바바리안 분기). 무기 분기는 그대로 | 해당 없음 |

- **파생값 기준은 stats-core**: 플레이어 `thaco`/`armor`/`bonus[]`/`mod_profic`은 다시 구현하지 않고
  소비한다.
- **명중 임계 PFEARS +2 / PBLIND +5의 입력이 연결됐다**: `toPlayerCombatState`가 `flags: ''`를
  하드코딩하던 동안에는 두 보정이 구조적으로 동작할 수 없었다. 이제 조립 호출부가
  `composeCharacterFlags(character, now)` 결과를 주입하면 `statusEffects.blind`·`.fear`에서 파생된
  실제 비트를 읽는다([character-flags.md](character-flags.md)). 주입은 #121이 연결했다 — 진입 등록
  (`ws/liveWorldWiring.ts`)·전투상태 재조립(`ws/refreshCombatState.ts`)·부활(`ws/assembleDeathSeams.ts`)이
  `assemblePlayerCombatState`에 합성 flags를 넘긴다.
- **PALADIN 성향 보정은 실제 성향 값으로 동작한다**: `alignment`는 `-1000..+1000` 스칼라(생성 시 0, 몬스터
  처치만 바꾼다)라 `<0`이면 `trunc(n/2)`, `>250`이면 `n+rng(1,3)`이 걸리고, 0~250은 `n` 그대로다. 오라클
  임계값을 그대로 두므로 `aggro.ts`(MGAGGR/MEAGGR), `magic/learning.ts`(study OGOODO/OEVILO),
  `items/flags.ts`(`alignmentAllowed`) 같은 다른 성향 소비처도 같은 값으로 판정한다
  ([character-flags.md](character-flags.md)).
- **byte-fidelity**: 모든 `/`는 C 정수 나눗셈이므로 `Math.trunc`로 처리한다.
- **RNG 소비 순서 고정**: 크리 굴림은 OALCRT 자동 크리일 때도 항상 소비한다(`||` 좌변). 불발 굴림은
  크리가 아니고 무기를 착용했을 때만 소비한다. 다중공격 count 굴림은 타격 루프보다 먼저 한다.
- **fire-free(#91, 핵심 변경)**: HP<1을 감지하면 `died=true`를 세우고 break하지만, death seam(`fireDeath`)은
  **더 이상 여기서 실행하지 않는다**. 근접 라운드는 target death를 라운드 끝까지 미뤄 "막타를 치면
  target이 산다"는 동작을 재현해야 하는데, 즉시 실행하면 이것이 불가능하기 때문이다. `fireDeath`/`ResolveContext`(`room`·`now`·
  `fireCreatureDeath`·`firePlayerDeath`·`ledger`) seam 자체는 바꾸지 않는다. magic `offensiveSpell`의
  즉시 실행 경로가 같은 seam을 공유하므로 없애면 magic이 깨진다. 실행 책임은 `combatTick`(근접, 반격)과
  `initiateAttack`(오프너 킬)으로 넘어갔다.
- **DM 피해자 base 0→1(사람 대상만)**: 플레이어 attacker가 플레이어 defender를 칠 때 `playerBaseDamage` 직후·`max(1, n)` 앞에서 defender class ≥ DM(12)이면 `n = 0`으로 만든다(command5.c:264-266). base 피해는 1이 되고 PALADIN 보정·치명타 배수는 그 뒤 그대로 적용된다. 몬스터 defender에는 적용하지 않는다(실데이터 class ≥ 12 몬스터 1종의 PvE 결과가 바뀌는 범위 밖 변경).
- **ledger 누적**: defender가 몬스터일 때만 `accumulateDamage`를 호출한다. 크레딧은
  `Math.max(0, Math.min(hpBefore, n))`로 오버킬을 자르고 음수를 막는다.

### 몬스터 특수공격 6종

명중 직후, `monsterDamage` **전에** `resolveSpecialAttack(attacker, defender, ctx)`을 굴린다. 오라클(update.c
:387~480)의 게이트 순서를 그대로 지킨다: MBRETH→breath|drain(XOR)→MPOISS→MDISEA→MBLNDR→MDISIT. 각
게이트는 단축평가라서 플래그가 세팅됐을 때만 rng를 소비한다.

| 특수공격 | M-flag | 확률 게이트 | 효과 | 적용 여부 |
|---|---|---|---|---|
| 브레스(4타입) | MBRETH(+MBRWP1/2) | `rng(1,30)<5` | 침(`dice(q,3,0)`), 악취+독(`dice(q,2,1)`), 냉기(`dice(q,4/2,0)`, PRCOLD면 반감), 화염(`dice(q,4/2,0)`, PRFIRE면 반감). `q=trunc((level+3)/4)` | **적용**. breath-replace(`??` lazy)로 normal melee를 대체하고, MBEFUD면 breath에도 `/3` |
| 에너지드레인 | MENEDR | `rng(1,100)<10`(브레스가 발동하지 않았을 때만, XOR) | `dice(q,5,q*5)`로 흡수량을 냄. 가진 경험치보다 많이 빼지 않음 | **적용**. 반격과 사망보다 먼저 `ws/experienceDrain.ts`가 라이브 문서에서 빼고 같은 양으로 숙련도 줄인다(아래 "경험치 흡수의 적용") |
| 중독 | MPOISS | `rng(1,100)<=15` | poison 마커 | 마커 후 `ws/statusGrant.ts`가 무기한 부여 |
| 질병 | MDISEA | `rng(1,100)<=10` | disease 마커 | 마커 후 `ws/statusGrant.ts`가 무기한 부여 |
| 실명 | MBLNDR | `rng(1,100)<=10` | blind 마커 | 마커 후 `ws/statusGrant.ts`가 무기한 부여 |
| 장비용해 | MDISIT | `rng(1,100)<=15` | dissolveItemRolled 마커 | 굴림만, 효과 미적용(Non-goal, #86 substrate 없음. 담당은 별도 후속 이슈(미발행)) |

브레스만 바로 피해에 반영된다. 나머지 5종은 `SpecialAttackResult` 마커로 `AttackOutcome.specialAttack`에
드러날 뿐 `resolveAttack`이 defender를 바꾸지 않는다. `resolveSpecialAttack`은 순수 함수라 throwaway
`{flags, experience: MAX_SAFE_INTEGER}` defender shape로 굴린다. 이렇게 하면 실제 exp 기준 상한이 사실상
걸리지 않으며, 가진 경험치로 자르는 일은 라이브 문서를 읽는 `drainExperience` seam이 한다. 마커 중 poison·disease·blind는 #189가 만든 상태 부여기(`ws/statusGrant.ts`)가 라운드 통지기
0단계에서 읽어 표적의 `statusEffects`에 부여한다(아래 "상태이상 데이터 모델·변환"). 장비용해 적용은
여전히 연결되지 않았다. 플레이어 attacker 경로는 특수공격을 호출하지 않는다(몬스터 한정).

**경험치 흡수의 적용(#396, update.c:426-436)**: 근접이 굴린 흡수량이 0보다 크면 `combatTick`이 반격을 돌기 전에
`drainExperience(characterId, rolled)` seam을 1회 부른다. 발동한 흡수는 늘 6 이상이라 0은 발동하지 않았다는 뜻이다.
빗맞음, 브레스, 시전, 이번 표적이 매혹한 몬스터의 근접, 사망 취소 상태 표적에서는 부르지 않는다. seam은 난수를 쓰지 않는다.
프로덕션 seam은 `ws/experienceDrain.ts`의 `createExperienceDrain`이다.

1. 라이브 문서를 읽어 `min(굴린 양, 경험치)`를 뺀다. 문서가 없거나 경험치가 0이면 아무것도 바꾸지 않고 0을 돌려준다.
2. 같은 양으로 `lowerProficiency`를 적용한 문서를 등록한다. 레벨은 내리지 않는다(원본과 같다).
3. 숙련이 바뀌었으면 등록된 같은 전투상태에 `syncProficiency`로 새 값을 넣는다.
4. 숙련이 바뀌지 않았어도 저장 표시를 한다.

예외는 기록하고 삼킨다. 등록까지 끝나지 못했으면 0을, 그 뒤 단계가 던지면 이미 뺀 양을 돌려준다. 같은 라운드의 숙련
성장·처치 보상·사망 처리는 라이브 문서를 다시 읽으므로 줄어든 값에서 이어진다. 그래서 흡수당한 라운드에 죽으면
줄어든 경험치에서 사망 손실을 센다. 사망 처리의 레벨별 경험치 하한은 그 뒤에 적용되므로, 흡수로 하한 아래까지
내려간 경험치는 죽으면 하한으로 돌아온다. 한 번에 빼는 양은 127레벨 몬스터가 192~320이다.

### 상태이상 데이터 모델·변환

`characterSchema`에 선택 필드 `statusEffects`를 추가했다. 만료 시각은 절대 틱으로 적는다(`befuddledUntil`/`charmedUntil`과
같은 관례). `schemaVersion`은 3→4가 됐고, `backfillCharacterV4`는 버전 스탬프만 찍는다(선택 필드라 다시 채울
필요가 없다).

- `poison`/`disease`: `{ until, interval }`. 주기적으로 피해를 주는 상태이상.
- `blind`: `{ until }`. 명중 페널티만 준다(주기 피해 없음).

`statusEffects.ts`는 다음 헬퍼를 제공한다.

- `grantPoison`/`grantDisease`/`grantBlind`: 입력을 바꾸지 않고 새 Character를 반환한다.
- `isPoisonActive`/`isDiseaseActive`/`isBlindActive`: `until >= now`이면 활성이다.
- 대칭 해제 헬퍼 `clearPoison`/`clearDisease`/`clearBlind`: 입력을 바꾸지 않고 해당 필드를 지운 새
  Character를 반환한다(statusEffects가 없으면 입력을 그대로 반환). 마법 cure 주문(curepoison/rm_disease/rm_blind)이
  이를 쓰며, 원본 F_CLR에 대응한다([magic-progression.md](magic-progression.md) G7 cure).

`projectStatusFlags(character, now)`는 활성 명명 필드를 combat flag hex 뷰(PPOISN/PDISEA/PBLIND)로
바꾼다. 덕분에 combat이 이미 쓰던 `F_ISSET(flags, PBLIND)` 관용을 깨지 않고 유지한다. Character에는 combat
flags 필드가 없으므로 병합하지 않고, ZERO_FLAGS에서 활성 비트만 세팅한 새 hex를 반환한다. 이 변환 함수는
`character/flags.ts`의 `composeCharacterFlags`가 호출한다. 몬스터 특수공격 마커가 `statusEffects`에
상태를 부여하는 경로는 `ws/statusGrant.ts`다(#189).

**상태 부여(`ws/statusGrant.ts`)**: 라운드 통지기 0단계(되쓰기 앞)에서 라운드 보고서 하나를 받는다. 근접
`specialAttack` 마커의 poison·disease·blind를 표적 라이브 문서에 **무기한**(`INDEFINITE_UNTIL`, 오라클 `F_SET`은
지속시간이 없고 해독·사망으로만 풀린다)으로 부여한다. `interval`은 0이다(DoT 주기는 health-pulse가 계산한다).
그 라운드에 사망한 표적은 제외한다(D13 — 사망 seam이 부활·해제를 끝냈으므로 부여하면 부활한 플레이어가 다시
중독된다). 이미 무기한으로 걸린 마커는 재부여하지 않고, 새로 건 마커가 없으면 아래 재조립·등록·마킹을 생략한다. 부여한 문서로 `refreshCombatState`가 전투상태를 재조립하고(flags 재합성 + carry 보존), 재조립 상태의
hp·mp를 얹은 문서 하나를 라이브 레지스트리 등록과 영속 마킹에 함께 쓴다(등록·마킹 문서 일치). 실명이 부여된
라운드의 표적 반격 쿨다운은 부여 전 flags로 계산된다(스펙상 "다음 라운드부터" 적용). `applyPlayerDeath`는
poison·disease를 해제하고 blind는 유지한다(D4, [progression.md](progression.md)). 사망 seam은 부활 전투상태의
flags도 재합성한다(D15).

**실명 해제 경로(#228 D15)**: 부여된 실명(`blind`)은 무기한이라 타이머로 풀리지 않는다. 풀 수 있는 것은 개안술(SRMBLD)뿐이다. 실명 본인은 시전 게이트 ①(PBLIND)에서 모든 시전이 막혀 스스로 풀 수 없고, **같은 방의 다른 플레이어가 건 개안술로만 해제된다**(오라클 `cast()` magic1.c:37-42와 같다). 대상 반영은 `clearBlind`로 `statusEffects.blind`를 지운 뒤 `refreshCombatState`로 flags를 재합성해 PBLIND 비트를 끈다. 해독(SCUREP)·치료(SRMDIS)도 같은 방식으로 `clearPoison`·`clearDisease`를 쓴다. 시전 경로는 [magic.md](magic.md) §지원 주문 경로다.

### 플레이어 DoT

`resolvePlayerDot(character, room, ctx)`는 독, 질병, 위험방 DoT를 계산해
`{ character, died, attackCooldownSec }`를 반환한다(입력 불변, `applyPlayerDeath` 선례). ctx는 `rng`·`now`·
`flags`를 받는다. 재생과의 분기 선택은 `resolveHealthPulse`가 단독으로 하고(아래 "health-pulse"), 이 함수는 분기
B·C를 맡는다.

- **독**(활성 상태이상 또는 harm-room RPPOIS): `hpCurrent -= max(1, rng(1, trunc(hpmax/5)) - bonus[체력])`.
  오라클의 harm-room 변형(`mrand(1,4)`)은 이 공식 하나로 **합쳤다**(의도적 divergence, D6).
  RPPOIS 방에서는 무기한 독을 부여하고(`RPPOIS` 부여는 기존 poison `interval`을 0으로 덮어쓴다 — 소비처 없음),
  이미 무기한 독이면 재부여를 생략해 `statusEffects` 참조를 보존한다.
- **질병**(활성 상태이상): `hpCurrent -= max(1, rng(1,6) - bonus[체력])`. 공격 쿨다운 증가는 결과의
  `attackCooldownSec`으로 반환하고, 호출부(`healthPulseWiring`)가 `nextAttackAt = now + attackCooldownSec`으로
  덮어쓴다(D14).
- **위험방**(`room.flags`, `hasFlag`): RPHARM이 진입 게이트다. 그 안에서 RPMPDR은 mp를 `-= min(mp,3)`만큼 깎는다.
  realm(REARTH/RWINDR/RFIRER/RWATER)이거나 저항 없는 순수 RPHARM이면 `hp -= 8 - min(con,2)` 무형 피해를 준다.
  **저항 게이트 4종**(PRFIRE/PBRWAT/PSSHLD/PRCOLD)을 `ctx.flags`(`composeCharacterFlags`)로 건다. RPBEFU는
  공격 쿨다운(`attackCooldownSec`)으로 반영하며, 이 대입은 사망 전에 일어나므로 사망해도 유지된다. 분기 C는 말단에서
  재생을 수행한다.
- **사망 판정**: 피해 **직후 체크포인트**(오라클 `die` 지점)에서 hp<1이면 `died=true`로 래치한다. 클램프 전
  최종 hp로 판정하지 않는다. 사망이 래치되면 같은 pulse의 질병 피해, 질병 쿨다운, 위험방 말단(RPMPDR·realm·재생)은
  평가하지 않는다(오라클 `die()`가 PDISEA를 지우고 1008로 이동한다). 반환하는 `character.hpCurrent`는 스키마
  `min(0)`에 맞추려고 0으로 클램프한다. 사망 seam 실행은 호출부(`healthPulseWiring`)가 담당한다.
- **재생 xor**: DoT와 재생은 **같은 `LT_HEALS` 슬롯을 공유하며 서로 배타적**이다. 별도 적용 신호 없이
  `resolveHealthPulse`가 분기(A/B/C)를 한 번에 정해 한 pulse에는 한 분기만 실행한다.

### health-pulse — 재생·DoT 단일 resolver

`resolveHealthPulse(character, room, ctx)`(`combat/healthPulse.ts`)는 오라클 `LT_HEALS` dangling-else 체인(player.c:578~736)의
분기 디스패치 단일 출처다. 결과는 `resolvePlayerDot` 결과에 다음 `LT_HEALS.interval`(`intervalSec`)을 더한 것이다.

| 분기 | 조건 | 처리 | 다음 interval |
|------|------|------|---------------|
| A | `!RPHARM && !isIll` | `regenVitals`(`progression/regen.ts`) | 5초, `RHEALR` 방이면 `trunc(5/3)=1` |
| B | `!RPHARM && isIll` | `resolvePlayerDot`(독·질병) | `30 - 3*bonus[체력]` |
| C | `RPHARM` | `resolvePlayerDot`(위험방, 말단 재생) | `5 - 3*bonus[신앙]` |

interval은 음수로 클램프하지 않는다. 도래 판정이 `now > lastAt + interval`이라 0 이하도 다음 틱에 실행된다.
`isIll`(`statusEffects.ts`)을 resolver와 DoT가 공유하고, `RHEALR` 상수는 `world/roomFlags.ts`에 있다.

#### health-pulse 라이브 연결

- **1Hz 슬롯**: `world/healthPulseBinding.ts`가 지연 바인딩 슬롯(계약은 `world/lateBinding.ts`)을 만들고, `ws/tickHandlerWiring.ts`의
  `assembleAndBindHealthPulse`가 처리기를 조립해 `bind`한다. 월드 clock 등록은 `world/registerWorldSlots.ts`가 한다.
- **플레이어별 스케줄**: `ws/healthPulseWiring.ts`가 `Map<characterId, {lastAt, interval}>`을 소유한다(영속하지
  않음). 처음 보는 플레이어는 `INITIAL_HEAL_INTERVAL_SEC=5`로 시작하고, `now > lastAt + interval`일 때만 처리한다.
  도래하면 처리 전에 `lastAt = now`로 당겨 두어, 건너뜀·예외 시 다음 시도가 한 주기 뒤가 되게 한다(백오프).
- **세션을 넘기는 일정(#429)**: 레지스트리에서 빠진 플레이어의 일정은 시각이 지났어도 지우지 않는다. 지우면 나갔다
  들어오는 것으로 첫 간격을 새로 벌어 주기 피해를 미루거나 회복을 앞당길 수 있다. 순회는 라이브 플레이어만 돌아 나가 있는
  동안에는 회복도 피해도 없다. 그사이 시각이 지났으면 들어온 뒤 첫 tick에 한 번만 처리하고, 밀린 횟수만큼 몰아서 처리하지
  않는다. 남는 기록은 캐릭터마다 숫자 두 개이고, 서버를 켠 뒤 접속한 캐릭터 수를 넘지 않는다.
- **반영**: statusEffects(RPPOIS 부여)만 라이브 문서에 반영하고 `refreshCombatState`로 재조립한다. 전투상태 hp·mp를
  결과값으로 갱신하고 쿨다운이 있으면 `nextAttackAt`을 덮어쓴다(D14).
- **사망**: `ws/playerDeathNotice.ts`의 `notifyPlayerDeath`가 맡는다. 사망 seam `firePlayerDeath`(killer 없음) → 부활 이동 알림(`sendRevivalNotice`) → 본인 `inventory:snapshot{reason:'death'}` →
  사망한 방(pulse 시점 방) 점유자 중 사망자를 뺀 전원의 `world:room`(#226) → 부활 문서 `character:stats` 순서이고(스펙 §3.3),
  각 단계를 격리한다. 이 헬퍼는 health-pulse와 이동 등반 낙상 사망([movement-rooms.md](movement-rooms.md) §등반 낙상 단계)이 같은 순서로 공유하며 로그 접두어(`label`)만 다르다(`health-pulse`·`move-fall`). seam 호출 뒤 라이브 레지스트리에 사망자 엔트리가 없으면 오류를 남기고 부활 이동 알림·스냅샷·사망한 방 `world:room`·`character:stats`를 모두 건너뛴다. 엔트리가 남아 있으면 seam이 부활 방 조회 실패 같은 이유로 조기 반환했더라도 네 전송을 그대로 진행하고, 스냅샷·stats는 그 시점의 라이브 문서로 보낸다(조기 반환이면 seam이 부활·장비 처리를 적용하지 않은 문서다). 라운드 통지기는 반대로 stats → revival 순서다. 영속 마킹은 경로당 최대 1회(생존 경로는 pulse가,
  사망 경로는 사망 seam이)다. 생존 경로는 pulse 전 라이브 문서 대비 hp·mp·statusEffects 중 하나라도 바뀌었을
  때만 등록·마킹한다(풀피 분기 A 같은 무변경 pulse는 쓰기 없음). `character:stats`는 hp·mp가 바뀐 경우에만 보낸다.
- **예외**: 플레이어 단위로 격리해 `{err, characterId}`를 남기고 다음 플레이어로 넘어간다.

health-pulse는 5초 주기 반복 writer라 write-behind의 field-ownership 위험 창이 상시화된다. 이는 Non-goal이며 기존
서술([progression.md](progression.md), [save-policy.md](save-policy.md))을 유지한다.

### 몬스터 사망 exp 분배·전리품 드롭

`distributeCreatureDeath(dead, room, ledger, deps)`는 순수 함수로 `{ awards, drops }`를 계산해
**반환만** 한다(dead, room, ledger를 바꾸지 않음). `ledger`는 명시적 파라미터로 받으며 `fireCreatureDeath`
시그니처는 바꾸지 않았다. 라이브 조립에서는 `ws/assembleDeathSeams.ts`의 `fireCreatureDeath`가 몬스터별
원장으로 이 함수를 호출한다.

- **기여자 집합**: `dead.enemies`에 속하고 `ledger.get(id) > 0`인 플레이어다(순서는 `enemies` 배열
  순서). 이 필터로 오라클의 적 리스트 멤버십 게이트를 분배 시점에 재현한다(§오라클과 다른 구현 참조).
- **exp**: `expdiv = trunc(exp * dmg / max(hpmax,1))`. 그룹킬(기여자 2명 이상)이면
  `expdiv + trunc(exp/10)`이고, `min(., exp)`로 상한을 둔다.
- **성향**: 기여자마다 `alignmentDelta = -trunc(alignment/5)`를 준다(`distributeCreatureDeath`는 delta만 반환한다. 누적과 ±1000 클램프는 라이브 사망 seam이 `applyAlignmentDelta`로 한다 — 제약사항 절 참조).
- **처치 임무**: 몬스터에 임무 번호(`questnum > 0`)가 있으면 경험치를 받는 사람 가운데 `enemies` 순서로 마지막 한 명이 임무 보상도 받는다. 분배 함수가 아니라 사망 seam이 정한다. 규칙은 [`quests.md`](quests.md) §처치 임무의 확정이 기준이다.
- **전리품**: MTRADE 몬스터는 인벤토리를 떨어뜨리지 않는다(creature.c:311). 그 외에는 `dead.inventory`를 그대로
  drops에 넣는다. 인벤토리는 방 파일에 저장된 소지품(내장 몬스터)이나 `carry` 굴림 결과(템플릿 스폰)로 시작하고
  scavenge 회수분이 더해진다([creature-spawn.md](creature-spawn.md) §소지품 굴림). 소지품 id `<instanceId>:i<n>`가 그대로 바닥 id가 된다. **골드는 MTRADE와 관계없이 항상 떨어진다**(creature.c:325, 루프 밖이고 게이트 없음).
  골드는 `ItemInstance(instanceId=\`${dead.instanceId}:gold\`, name=\`${gold}냥\`, value=gold, type=10, keys·flags는 템플릿 0 미러)`로 만든다.
  `RoomNode.items`의 실제 원소 타입이 `ObjectInstance`가 아니라 `ItemInstance`이므로, 이 표현을 쓰면 room
  필드를 새로 만들지 않아도 되고 roomState 스키마도 넓히지 않는다.
- **exp/alignment 소스**: `CreatureInstance.experience`/`alignment` 선택 필드(`?? 0` 폴백). 인스턴스 생성
  시 `creatures.json`(port `readCrt` offset 344/324)의 실제 값을 항상 채운다.

### 전투 AI — 선공 타깃 선정·도주

`selectAggroTarget(attacker, players, rng)`은 적이 없는 몬스터가 먼저 공격할 대상을 **가중 랜덤**으로 뽑는다.
(`lowest_piety`라는 이름은 잘못 붙은 것이다. argmin이 아니라 `weight = max(1, C - piety)` 가중 랜덤이다.)

- **MAGGRE**: `C=25`, alignment/레벨 필터 없음.
- **MGAGGR**(선인 공격)/**MEAGGR**(악인 공격): `C=30`. MGAGGR은 `alignment>=100`만, MEAGGR은
  `alignment<=-100`만 대상으로 삼고, 레벨 게이트(`trunc((level+3)/4) >= 공격자 tier`)를 더한다.
- 자격 필터: PHIDDN은 제외한다. PINVIS는 공격자에게 MDINVI가 없으면 제외한다. PDMINV는 무조건 제외한다.
- 자격자가 없으면 `rng`를 굴리지 않고 `null`을 반환한다.

`dexEvades(attacker, target, rng)`는 `target.dexterity > attacker.dexterity && rng(1,10) < 4`(30%
회피)이면 그 라운드를 건너뛴다(민첩이 낮으면 단축평가로 rng를 소비하지 않는다). `resolveAggro`는 타깃 선정과
회피를 오라클 순서대로 묶는다.

`decideFlee(player, rng)`는 PWIMPY(`hpCurrent <= wimpyValue`, 굴림 없음)를 먼저 보고, 아니면
PFEARS(`ff` 공식 굴림)를 보는 else-if 체인으로 도주 여부를 boolean으로 정한다(PFEARS 공식 정정은 §오라클과 다른 구현 참조).

두 모듈 모두 결정 로직까지만 제공한다. 선공은 #195가 `combatTick`의 선공 분기로 연결했다(아래 1단계).
자동 도주는 #198이 `combatTick`의 자동 도주 seam으로 연결했다(아래 §자동 도주). PWIMPY 임계값(`wimpyValue`)은
`wimpy{threshold}` 필드로 영속되고([character-flags.md](character-flags.md)), 설정·해제 명령(`character:setOption`·
`character:clearOption`)이 켜고 끈다. MDINVI 은신 플레이어 탐지는 소비처가 없고, 몬스터 자체 도주(MFLEER)는
오라클에서 dead code라서 둘 다 이식하지 않았다.

### 도망 명령 (#198)

플레이어가 보내는 `combat:flee{id?}`는 오라클 command7.c `flee()`를 옮긴 것이다. 실행 단계(출구 선택부터 재배치·반영까지)는 실행 코어 `runFlee`(`ws/handlers/flee.ts`)가 맡고, 명령 핸들러와 자동 도주가 같은 `runFlee`를 부른다(아래 §자동 도주). 출구 선택·도착 판정·핸들러 순서·응답 순서는 [movement-rooms.md](movement-rooms.md) §도망 경로가 기준이고, 와이어 계약은 [protocol-commands.md](protocol-commands.md)·[protocol-events.md](protocol-events.md)다. 이 절은 전투 쪽 규칙만 적는다.

- **전투 중 판정**: 오라클 `ply_is_attacking`대로 출발 방 몬스터의 `enemies`에 도망자 `characterId`가 하나라도 있으면 전투 중이다(`world/moveGates.ts` `isFightingInRoom`). 플레이어가 공격하지 않았어도 선공 몬스터의 적이 되면 전투 중이다. 이동의 전투 게이트와 같은 술어다. 비전투 도망은 `error{rule_rejected, "누구에게서 도망가시려구요?"}`다.
- **굴림**: 후보 출구마다 `rng(1,100) < 65 + bonusOf(dex)*5`이며 `rng`는 공격과 같은 `CombatRng` 인스턴스다. 첫 성공 출구가 도망 출구다.
- **팔라딘 경험치 손실**: `paladinFleePenalty(class, level, exp)`는 `class === PALADIN && level > 20`일 때 `min(exp, trunc((level+3)/4) * 10)`을 반환하고 아니면 0이다. 손실량만 계산하며(C 정수 나눗셈은 `Math.trunc`) 반영은 핸들러가 한다. 손실은 도착 판정보다 먼저 매기므로 `bounced`여도 유지되고, 반영은 재조회한 문서에서 `min(expLost, exp)`를 빼서 한다. 실제로 뺀 만큼 무기 숙련과 마법 영역도 줄어든다(오라클 `lower_prof`, 아래 "무기 숙련"의 하향).
- **적대 상태는 남는다**: 도망해도 몬스터의 `enemies`와 피해 원장은 지우지 않는다(오라클 그대로). 몬스터는 도망자를 쫓지 않고(추적은 #200), 같은 방으로 돌아오면 다시 전투 중이다. 전투 tick은 몬스터와 같은 방에 있는 점유자만 공격하므로, 도망으로 방을 옮긴 플레이어는 남은 몬스터의 공격 대상에서 빠진다. 이 흐름은 라이브 통합 테스트가 고정한다.
- **전투 중 걸어 나가기 차단**: 이동의 전투 게이트(`world:move`)가 같은 `enemies` 판정으로 거부한다(`싸우는 중에는 이동할 수 없습니다`). 전투에서 나가는 길은 도망과 사망뿐이다.
- **자동 도주**: 몬스터 근접에 맞은 PWIMPY·PFEARS 플레이어는 명령 없이 같은 실행 코어로 도망한다(아래 §자동 도주).
- **도망 연타**: 도망 전용 대기를 두지 않는다. 오라클 대기 검사가 죽은 분기라 as-shipped가 연타 가능이기 때문이다.

### 자동 도주 (#198)

오라클 `update.c:525-553`의 몬스터 근접 명중 뒤 체인(death → PWIMPY → PFEARS else-if)을 전투 tick에 연결했다.
판정 지점과 체인은 `combatTick`이, 판정 입력 조립과 실행은 연결 계층(`ws/autoFleeWiring.ts` `createAutoFlee`)이 맡는다.

- **판정 지점**: 라운드 보고(아래 라운드 순서 8단계) **뒤**에 그 라운드의 표적(첫 present 적) 1명에게만 판정한다.
  보고 뒤라 피해 통지가 도망 통지보다 먼저 나가고, 라운드 통지기의 방 송신이 재배치 전에 끝난다.
- **판정 조건**(모두 참일 때): 이번 라운드에 시전이 없고 근접이 명중했다(미명중 분기 `update.c:555-`에는 체인이 없고,
  `'cast'`(원본 rtn==1 → n=21 → 미명중 분기)에도 체인이 없다). 반격으로 몬스터가 죽지 않았다(`update.c:518-523` `continue`). 표적의 라운드 끝
  사망이 대기하지 않는다(체인의 첫 분기가 death다. 사망 취소 상태 표적(D8)의 명중도 사망 대기라 빠진다).
- **체인**: `decideFlee`가 PWIMPY(`hpCurrent <= wimpyValue`, 굴림 없음)를 먼저 보고, PWIMPY가 꺼져 있을 때만
  PFEARS(`rng(1,100)` 1회)를 본다. PWIMPY가 켜져 있으면 hp가 임계를 넘어도 PFEARS로 내려가지 않는다. 도주로
  정해지면 seam의 `execute`를 1회 부른다.
- **seam**: `CombatTickDeps.autoFlee?: AutoFleeSeam { profile(target, now); execute(characterId, room, now) }`.
  미주입이면 판정도 굴림도 없어 기존 전투 난수열이 그대로다. `profile`이 `undefined`(라이브 미등록)면 판정하지
  않는다. `combat/`은 `character/flags`를 import하지 않으므로 판정 입력은 연결 계층이 만든다.
- **판정 입력(`profile`)**: `flags`는 `resolveActorFlags`(선공 `currentFlags`와 같은 참조)로 판정 시각에 라이브
  문서를 합성한 값이다. 전투상태의 `flags` 스냅샷은 쓰지 않으므로 전투 중 설정·해제가 전투상태 재조립 없이 다음
  판정부터 효력을 낸다. `hpCurrent`는 표적 전투상태의 라운드 끝 값, `wimpyValue`는 `wimpy?.threshold ?? 0`,
  `hpMax`는 `resolveEffectiveHpMax(character, now)`(잠력격발 +100 반영 유효 최대치), `constitution`·`class`는
  라이브 문서 값이다.
- **실행(`execute`)**: 도망 명령과 같은 `fleeDeps` 인스턴스로 실행 코어 `runFlee`를 부른다. 출구 선택·팔라딘
  경험치 손실·도착 판정·재배치·은신 해제·영속화가 명령과 같다. 출발 방은 `runFlee`가 라이브 문서 `currentRoom`으로
  해석한다(`room` 인자는 로그 필드로만 쓴다). 결과가 `events`면 이벤트를 명령 응답과 같은 순서로 본인에게
  `sendToCharacter`로 보낸다. 자동임을 표시하는 필드는 없다. `not-fighting`이면 아무것도 보내지 않고, `internal`이면
  로그만 남긴다(본인이 보낸 명령이 아니라 오류 이벤트를 보내지 않는다).
- **실패 격리**: `profile`·`execute`는 던지지 않는 계약이다(`onRoundResolved`와 같은 선). `createAutoFlee`가
  `profile` 예외를 로그 1건과 `undefined`로, `runFlee` 예외를 로그 1건으로 삼킨다. 송신은 건별로 격리해 앞 이벤트
  송신이 실패해도 다음 이벤트를 보낸다. 상태 변경은 실행 코어 안에서 이미 끝났으므로 송신 실패는 통지 누락으로만
  나타난다.
- **같은 틱의 뒤 몬스터**: 실행은 creatureTick 슬롯 안에서 일어난다. 재배치는 방 점유자 집합만 바꾸므로 같은
  틱의 뒤 몬스터는 `room.occupants`에서 도망자를 찾지 못해 공격하지 않는다. 출발 방 비활성화와 도착 방 몬스터의
  같은 틱 행동은 [movement-rooms.md](movement-rooms.md) §도망 경로가 기준이다.

### 몬스터 기반 틱(`onCombatTick`) — #91 라운드 순서

`createCombatTick(deps)`는 deps를 클로저로 묶어 creature-spawn의 `onCombatTick` 핸들러를 만든다.
`resolveAttack`이 fire-free가 되면서(위 절) 오라클의 근접 라운드 순서를 충실히 재현할 수 있게 됐다.

deps는 다음과 같다. `rng`·`registry`·`now`·`fireCreatureDeath`·`firePlayerDeath`는 필수이고 `castSpell`·
`onRoundResolved`·`onAggro`·`autoFlee`·`growWeaponProficiency`·`drainExperience`는 선택이다. 데미지 원장은 단일 `ledger`가 아니라 몬스터별 라우터 `ledgers`(`Pick<CreatureLedgers,
'for'>`)로 받는다. 라운드마다 `ledgers.for(creature.instanceId)`로 이번 몬스터의 원장을 얻고, 조기 반환
경로(몬스터 사망·present 적 없음 — 선공 분기 포함)에서는 `for()`를 부르지 않는다. 공격 핸들러와 같은 라우터 인스턴스를
주입해야 반격 피해가 오프너 처치 보상에 합산된다.

1. **stale-dead 가드**: 몬스터가 이미 HP<1이면 바로 끝낸다. 사망 제거가 커넥션 계층으로 미뤄져 있어 다시
   디스패치될 수 있기 때문이다. 이 가드가 death seam 재실행을 막는다.
2. **present 적 해석**: `enemies` 순서를 지키면서, 방 `occupants`에 있고 레지스트리에 등록된 플레이어만
   모은다. "첫 적"은 `enemies[0]`이 아니라 첫 present 플레이어다. 틱을 시작할 때의 생존 여부를
   `aliveAtStart`로 스냅샷한다. 이것은 counter 자격의 범위를 정한다. 이번 라운드 근접에 죽는 target은
   시작 시점에 살아 있었으므로 자격을 유지하고, stale-dead만 빠진다.
3. **선공 분기(#195)**: present 적이 없으면(적 목록이 비었거나 모두 방에 없음) 선공을 시도하고 끝낸다.
   후보는 방 `occupants` 순서대로 레지스트리에 있는 플레이어를 `AggroPlayer`(`id`=characterId, level·piety·
   alignment·dexterity·flags)로 옮긴 것이고 HP로 거르지 않는다. `resolveAggro`가 표적을 고르면
   `registerEnemy`로 적대를 걸고 `deps.onAggro({ creature, room, targetId })`를 1회 부른다. 회피·후보 없음·
   비공격형이면 아무것도 하지 않는다(비공격형은 굴림도 없다). 어느 경우든 같은 tick에는 근접·시전·반격이 없고
   `ledgers.for`도 부르지 않는다. 실제 공격은 다음 행동 도래 tick의 라운드에서 일어난다(오라클 `update.c:587-617`).
4. **MMAGIC 분기**: `MMAGIC`이면 `rng(1,100)`을 먼저 굴리고, `<= 20`(`MONSTER_SPELL_CAST_CHANCE`)이며 `!p`(아래 매혹 억제)이면
   `castSpell` seam을 호출한다. 결과가 `'cast'`면 그 라운드의 근접만 건너뛴다(반격은 유지). 시전 피해는
   `castSpell` 전후 표적 전투상태 객체의 `hpCurrent` 차이다(`IncomingAction`의 `cast.damage`).
   **매혹 억제(update.c:343-383)**: 표적을 정한 뒤 라운드마다 `p = MCHARM && isCharmed(target.charmList, 몬스터 이름)`을
   1회 계산한다. `charmList`는 플레이어 전투상태의 세션 단위 매혹 목록이다(이혼대법 적용 시 시전자 목록에 추가).
   `p`면 시전 확률 굴림을 소비하고도 시전하지 않으며, 근접은 `rollHit` 굴림 1개만 소비하고 빗나감(피해 0, 특수공격·
   자동 도주 판정 없음)으로 처리한다. 사망 취소 표적도 같다. 라운드 통지는 일반 빗나감과 같고 반격은 유지한다.
   목록에 없는 표적에게는 MCHARM 몬스터도 평소대로 시전·근접한다. 몬스터가 플레이어에게 처치되면 처치자의
   `charmList`에서 그 이름 하나를 지운다(`creature.c` die()의 `del_charm_crt`). 처치자를 아는 반격·오프너·공격 주문
   처치 지점에서 `forgetCharmOnKill`을 부르고, 사망 seam 시그니처는 바꾸지 않는다. MCHARM·`charmedUntil` 만료는
   autonomic이 지우며 목록은 건드리지 않는다. 사람 대상 이혼대법의 플레이어 매혹은 이 목록이 아니라 별도 필드 `charmedPlayers`·`charmedUntil`로 둔다(아래 §근접 공격의 사람 대상 매혹 거부). DM 매혹 목록 조회(`*charm`)는 범위 밖이다.
   MBEFUD 몬스터의 근접 피해 `/3`은 플레이어 혼동 시전으로도 켜진다(`befuddledUntil` 만료).
   **시전 치사(D7)**: `castSpell` 안에서 표적의 사망 seam이 실행되면(offensiveSpell 치사 경로) 근접·반격 없이
   라운드를 끝낸다. 다른 적의 반격도 없다(오라클: `crt_spell` 뒤 표적 재조회 실패 → `end_enm_crt` 후 `continue`).
5. **몬스터 근접(target melee)**: 시전하지 않았으면 표적을 근접한다. fire-free이므로 target이 HP<1로
   떨어져도 바로 실행하지 않고 사망 대기(`pendingTargetDeath`)로 보류해 둔다. 일반 표적은
   `resolveAttack(creature, target, ctx)`의 `died`가 사망 대기다.
   **사망 취소 상태 표적(D8)**: 반격으로 몬스터가 죽어 사망이 취소된 표적은 HP<1인 채 생존한다. 라운드 시작
   `hpCurrent<1`인 표적에게는 `resolveAttack` 대신 `rollHit` 굴림 1개만 소비하고, 피해 차감·원장 누적 없이
   `noDamageOutcome(hit)`(피해 0)을 근접 결과로 쓴다. `resolveAttack`의 `DEAD_DEFENDER_NOOP` 가드는 그대로다.
   명중이 곧 사망 대기다(오라클 사망 판정이 명중 분기 안에 있다). 이 표적은 `aliveAtStart`가 false라 반격하지
   않는다. MMAGIC `'cast'`면 근접이 없어 그 라운드엔 사망하지 않는다.
   근접이 경험치 흡수를 굴렸으면 여기서, 반격보다 먼저 `drainExperience`를 부른다(위 "경험치 흡수의 적용").
6. **counter 역순**: `[...presentEnemies.slice(1), target]` 순서다. 나머지 적(OTHER enemies)이 먼저, TARGET이 마지막이다.
   `attack_crt`에는 attacker-HP 가드가 없으므로 근접에 죽어가는 target도 마지막에 반격한다.
   `aliveAtStart`가 false인(stale-dead) 플레이어는 반격 자격이 없다. 몬스터가 어떤 counter에 죽으면
   그 자리에서 `fireDeath`를 1회 실행하고 `monsterDied=true`로 break한다. 오라클의 `goto crt_died; if(rtn)
   continue`가 target 사망 체크를 건너뛰는 것과 같아서, **막타를 치면 target이 산다**(보류된 death를
   취소). 반격으로 몬스터를 처치하면 사망 취소 상태 표적(D8)의 대기 중인 사망도 다시 취소된다.
7. **라운드 끝 target 사망 판정**: `!monsterDied && pendingTargetDeath`일 때만 `fireDeath`를
   1회 실행한다(D8 명중 포함).
8. **라운드 보고**: `deps.onRoundResolved`가 있으면 모든 상태 변경(라운드 끝 사망 실행 포함) 뒤에
   `CombatRoundReport`를 1회 넘긴다. 몬스터가 표적에게 시전이나 근접으로 행동한 라운드마다 정확히 1회이며,
   시전 치사(D7)도 보고한다. 행동 전에 끝나는 경로(적 없음·몬스터 사망·present 적 없음)는 보고하지 않는다.
   콜백 주입 여부는 라운드 진행에 영향을 주지 않는다.
9. **자동 도주 판정(#198)**: `deps.autoFlee`가 있고, 시전 없이 근접이 명중했고, `!monsterDied`이고
   `!pendingTargetDeath`이면 표적에게 `decideFlee`를 적용하고 도주면 `execute`를 1회 부른다(위 §자동 도주).

`CombatRoundReport`는 `creature`·`room`·`targetId`·`incoming`·`counters`·`monsterDied`·`playerDeaths`·
`expDrained`·`statsBefore`를 담는다. `expDrained`는 표적이 흡수로 실제로 잃은 경험치이고, 발동하지 않았거나 seam이
없으면 `null`, 발동했지만 가진 경험치가 없었으면 0이다. `incoming`은 `IncomingAction`으로 `{ kind: 'melee', outcome: AttackOutcome }` 또는
`{ kind: 'cast', damage }`다. `counters`는 실제로 굴린 반격만 굴린 순서대로 담고(쿨다운 미도래·stale-dead는
빠진다) 원소마다 그 반격 직후, 사망 처리 전의 몬스터 체력 `creatureHpAfter`를 함께 둔다. `playerDeaths`는 사망 seam이 실행된 플레이어의 characterId를 실행 순서대로 담으며, `statsBefore`는
라운드 시작 시 present 적 전원의 hp·mp 스냅샷이다. 콜백은 **throw하지 않는 것이 계약**이다(전송 실패는 콜백
안에서 격리한다). `createCombatTick`은 try/catch를 하지 않고, 프로덕션 조립의 래퍼가 몬스터 단위로 잡는다.
콜백은 모든 상태 변경 뒤에 불리므로 그 시점의 예외는 통지 누락으로만 나타난다.

death seam은 근접과 반격 전체를 통틀어 정확히 1회 실행된다. 몬스터는 counter kill 시점에, target은 취소되지
않았을 때만 end-of-round 시점에 실행된다. `onCombatTick`은 몬스터 케이던스(`nextActionAt`)를 절대 읽거나
쓰지 않는다. 재스케줄은 `creatureTick` 슬롯이 담당하고, 플레이어 반격 쿨다운은 `nextAttackAt` 필드로만
관리한다. `deps.now`는 `creatureTick`과 같은 monotonic tick 소스를 읽어야 한다.

### 프로덕션 연결 — `ws/liveWorldWiring.ts`

`createLiveWorldWiring`이 `combatTick`을 1회 조립한다. 공격 핸들러와 **같은 인스턴스**를 공유하는 대상은
전투 레지스트리(`combatRegistry`), 몬스터별 원장 라우터(`ledgers`), 사망 seam(`deathSeams`), 굴림 seam
(`defaultCombatRng`), 시계(`bundle.now`)다. 원장이 갈리면 반격 피해가 오프너 처치 보상에서 빠지고, 레지스트리가
갈리면 반격으로 깎인 hp가 공격 핸들러와 세션 종료에 보이지 않는다. 시전 seam은 `crtSpell`이고, 라운드 보고는
라운드 통지기(`ws/combatRoundNotifier.ts`)가 받아 수신자별로 `combat:round`·`character:stats` 등을 보낸다
(수신자 변환은 `ws/combatRoundProjection.ts`, 와이어 계약은 [protocol-events.md](protocol-events.md)).
통지기·공격 핸들러·presence 방송기는 `createLiveWorldWiring`이 한 번 만든 **같은 `sendToRoom` 인스턴스**를 쓴다.
선공 seam `onAggro`에는 선공 통지기(`ws/aggroNotifier.ts`의 `createAggroNotifier`)를 꽂는다. 통지기는 라운드
통지기와 같은 `sendToRoom`·`resolveCharacterName`을 받아 방 점유자 전원(표적 포함)에게 `combat:aggro`를 보낸다.
몬스터나 표적 이름을 해석하지 못하면 통지만 생략하고 적대 등록은 유지된다. 예외는 삼키고 로그만 남긴다.
자동 도주 seam `autoFlee`에는 `createAutoFlee`(`ws/autoFleeWiring.ts`)를 꽂는다(조립은 `ws/tickHandlerWiring.ts`
`assembleAndBindCombatTick`). 도망 명령 핸들러와 같은 `fleeDeps`, 선공과 같은 `resolveActorFlags`, 라운드 통지기와
같은 `sendToCharacter`를 싣는다.

- **경험치 흡수 통지(#396)**: `expDrained`가 `null`이 아니면 라운드 통지기가 되쓰기 뒤, `combat:round` 앞에서 싸운 방의
  표적을 뺀 점유자에게 `combat:drainObserved`를 보낸다. 원본이 피해보다 흡수를 먼저 알리기 때문이다. 표적이 같은 라운드에
  죽어 다른 방에서 부활해도 싸운 방에 보낸다. `broadcastToObservers`에 표적을 행위자로 넘기므로 투명한 표적의 흡수는 그를
  감지하는 관찰자에게만 가고, 몬스터나 표적 이름이 비면 생략한다. 본인은 `combat:round`의 `expDrained`로 양을 받는다.
  실제로 잃은 표적은 피해가 0이어도 `character:stats` 수신자에 들어가 새 경험치를 받으며, 한 사람에게 한 번만 보낸다.
- **방 전파(#186)**: 라운드 통지기의 방 뷰 단계(4단계)는 몬스터가 죽은 라운드에 `sendToRoom(report.room, view)`로
  그 방 점유자 전원에게 `world:room`을 보낸다. 라운드 수신자(`combat:round`·`character:stats`)는 그대로 표적·반격자
  기준이다. 공격 핸들러는 기여자 `character:stats` 통지 뒤, 공격자 되쓰기 재조회 앞에서 공격자를 `exclude`한
  `sendToRoom`으로 두 단계를 보낸다. 2a는 `combat:observed`다. 게이트(쿨다운·미해석·MUNKIL)를
  통과한 몬스터 대상 공격마다 보내며 빗맞음도 포함한다(D4). 사람 대상 공격의 관찰자 통지는 `combat:pvpObserved`다(아래 §근접 공격의 사람 대상). 공격자 이름을 해석하지 못하면(`undefined`·빈 문자열) 생략한다.
  2b는 몬스터가 죽었을 때만이며 `world:room`(죽은 몬스터가 빠진 방 뷰)이다. 2a·2b는 각각 `isolateCall`로 격리해
  하나가 던져도 다른 하나와 공격자 응답은 영향받지 않는다(핸들러 deps의 `logger`로 로그 1건). 공격자 본인은
  핸들러 반환(`combat:attacked`·`character:stats`·처치 임무를 받았으면 `quest:*`·사망 시 `world:room`)이 맡는다. 이 전파에 tick 관찰자 문장과
  무기 파손 문장은 없다. 수신자별 가시성은 2a의 투명 필터와 2b의 관찰자별 방 뷰만 있다(아래).
- **투명 공격자의 관찰자 필터(#229)**: 2a `combat:observed`는 공격자가 그 관찰자에게 투명(PINVIS이고 관찰자에게
  PDINVI 없음)이면 그 관찰자에게 보내지 않는다. 공격 시작 시 투명을 푸므로(아래) 근접 공격의 공격자는 해제 뒤라
  통지 시점에는 투명이 아니고, 이 필터는 같은 경로를 쓰는 다른 관찰자 통지(주문 시전)와 공유하는 단일 지점이다.
  원본처럼 "누군가"로 가리지 않고 노출만 막는다. 2b `world:room`은 이 필터를 쓰지 않고 관찰자별 방 뷰 변환이
  투명 점유자를 뺀다. 아이템 줍기 관찰 통지와 잠력격발 관찰 통지는 같은 판정으로 비감지 관찰자에게 보내지 않고,
  경험치 흡수 관찰 통지는 표적이 투명하면 같은 판정을 쓴다. 방 채팅 `chat:said`의 say·yell·pose 화자는 수신자에게 투명이면 null 쌍으로 가린다(#259, 상세는
  [magic.md](magic.md) §버프 주문 경로). 잡담·몬스터 라운드·선공 통지는 오라클대로 바꾸지 않는다.

- **공격 명령 대상 해석**: 핸들러는 `toRoomTargetSelector`(`ws/targetSelector.ts`)로 와이어 지목 필드를
  `RoomTargetSelector`(이름 `name` 또는 id `instance`)로 접는다. 쿨다운 게이트가 먼저이고, 대상 해석은 그
  다음이며 이 단계만 지목 방식에 따라 갈린다. 앞의 게이트와 뒤의 판정(무적·PvP·오프너)은 두 경로가 같다.
  - `name`: 몬스터를 **먼저** 찾고(접두·서수), 못 찾으면 플레이어를 찾는다. 사람이 해석되면 사람 대상 경로로
    간다(자기 지목·EUC-KR 바이트 길이 2 미만 질의는 미해석 거부, 아래). 둘 다 없으면 미해석 거부다.
  - `instance`(`instanceId`): `resolveRoomCreatureById`(완전 일치)만 부른다. 몬스터 지목이므로 플레이어
    해석으로 넘어가지 않는다 — 미해석이면(방에 없음·가시성 게이트에 걸림·점유자 id) "그런 것이 여기에
    없습니다"로 거부한다. 이름 경로의 가시성 게이트를 쓰고, 숨은 몬스터(`MHIDDN`)도 거른다
    ([`name-matching.md`](name-matching.md) §id 지목).
  - 스키마가 막는 조합이 핸들러에 오면(`toRoomTargetSelector`가 `undefined`) 라우터와 같은 문구
    (`BAD_PAYLOAD_MESSAGE`)의 `bad_payload`로 끊는다. `target` 없이 `ordinal`만 실린 입력은 스키마가 거부한다.
- **공격 시 은신 해제(#247)**: 공격자의 PHIDDN은 쿨다운 게이트와 대상 해석을 통과한 뒤, 공격 타이머 세팅 앞에서
  `releaseStealth`로 푼다(`command5.c:130`). 사람 지목 공격도 자기·짧은 질의 거부와 피해자 조회 뒤, PvP 게이트 앞에서 같은
  헬퍼로 푼다 — 안전지대·선악 거부에도 은신이 풀리고 기본 쿨다운이 소모된다(원본 :130-145가 :175보다 앞). 원본과 다른 점은
  하나다. 원본 attack의 실명·이미 공격 중 거부가 포트에 없어 해당 경우에도 은신이 풀린다(이전부터의 차이).
  도망 명령은 출구가 정해진 뒤 은신을 푼다.
- **공격 시 투명 해제(#229)**: 은신 해제 바로 뒤(오라클 command5.c:131, `attack.ts` (7c))에서 `releaseInvisibility(id, 'attack')`로
  공격자의 투명(PINVIS, 은둔법)을 푼다. 쿨다운·대상 미해석(자기·짧은 질의 지목 포함)은 푸는 단계에 닿지 않아 투명이 유지되고,
  그 뒤의 무적 몬스터 게이트 거부와 PvP 게이트 거부는 푼다. 활성 투명이었으면 응답(성공·무적 거부) 첫 자리에
  `world:unveiled{cause:'attack'}`가 붙고, 방 점유자 몫과 투명을 못 보던 관찰자의 `world:presence revealed`는 헬퍼가 보낸다.
  해제가 전투상태 조립보다 앞이라 조립된 flags에 PINVIS가 남지 않고, `combat:observed`는 해제 뒤에 나가므로 투명을 못
  보던 관찰자도 받는다. 본인·방 문구는 근접 공격 원문이다("당신의 모습이 서서히 드러났습니다." / "%M의 모습이 서서히 드러났습니다.").

- **지연 바인딩 슬롯**: 조립한 핸들러는 `world/combatTickBinding.ts`의 슬롯에 `bindCombatTick`으로 1회
  꽂혀 world runtime의 `onCombatTick`에 연결된다. boot가 슬롯을 1회 만들어 `onCombatTick`은 worldRuntime에,
  `bind`는 wiring 묶음에 싣는다. 슬롯은 두 번째 `bind`에 throw한다. `bindCombatTick`이 없으면(단위 테스트·부분
  조립) 핸들러를 만들지만 어디에도 꽂지 않아 몬스터가 반격하지 않는다.
- **몬스터 단위 예외 격리**: 핸들러 래퍼가 tick 호출을 try/catch로 감싸 `{ err, creatureInstanceId, roomId }`를
  로그로 남기고 삼킨다. `creatureTick`이 `onCombatTick`을 try/catch 없이 부르므로, 격리가 없으면 한 몬스터의
  예외가 그 tick의 나머지 방·몬스터를 건너뛰게 한다. 사망 seam은 스스로 단계 격리를 하므로(아래 "사망 seam
  원자성") 사망 처리 도중의 외부 호출 실패는 이 래퍼까지 올라오지 않는다. 올라오는 것은 준비 단계 예외뿐이다.
- **tick 범위 경험치 수집기**: 래퍼가 호출 시작에 수집기 `begin()`, `finally`에서 `end()`를 부른다. 수집기가 켜진
  동안 사망 seam의 경험치 수령자 관찰자(`onCreatureDeathAwards`)가 기록하고, 통지기가 라운드 수신자 밖의
  기여자에게도 `character:stats`를 보낸다. 수집기는 처치 임무의 결과도 모으며, 통지기가 받은 사람에게 그 사람의
  `character:stats` 바로 뒤에 임무 이벤트를 보낸다(격리 단계 `quest`). 이 tick 인스턴스는 오프너 처치 시점에는 꺼져 있다.
- **오프너 전용 수집기(OQ3 결정, G5)**: 오프너 처치의 기여자 통지를 위해 `createTickAwardCollector()`
  인스턴스를 **하나 더**(`openerAwardCollector`) 만든다. 사망 seam 관찰자는 두 인스턴스에 fan-out하고, 각자
  자기 범위(`begin`~`end`)에서만 기록한다. 공격 핸들러(`ws/handlers/attack.ts`)가 `initiateAttack` 직전에
  `begin()`, `finally`에서 `end()`를 부르며, 처치 직후(공격자 되쓰기 재조회와 무관) 공격자를 뺀 기여자에게
  `character:stats`를, 처치 임무를 받은 사람이면 바로 뒤에 임무 이벤트를 보낸다(공격자 본인은 핸들러 반환이 맡는다). 단일 인스턴스를 공유하면 오프너 처치가 tick
  수집기를 오염시키므로 분리하며, 이 분리는 `combatWiring.test`의 identity 가드로 고정한다.
- **health-pulse**: 위 "health-pulse 라이브 연결"의 처리기를 `assembleAndBindHealthPulse`가 같은 레지스트리·
  사망 seam·rng·시계로 조립해 1Hz 슬롯에 꽂는다. 상태 부여기 `createStatusGrant`는 라운드 통지기 0단계에서
  호출된다. 부활 알림 전송은 통지기와 health-pulse가 `sendRevivalNotice`를 공유한다.
- **라운드 통지기의 사망 전송(5단계)**: 사망자마다 (a) 출발 방 ≠ 부활 방이면 출발 방 `exited` → 부활 방 `entered`
  presence → 본인 부활 방 `world:room`(같은 방이면 본인 `world:room`만), (b) 본인 `inventory:snapshot{reason:'death'}`,
  (c) 사망한 방(출발 방) 점유자 중 사망자를 뺀 전원에게 그 방의 관찰자별 `world:room`을 차례로 보내고 세 전송을
  각각 격리한다(#226). (c)는 `sendToRoom(출발 방, 뷰, new Set([사망자]))` 한 번이다. 출발 방 ≠ 부활 방이면 사망자는 이미
  점유자가 아니라 exclude가 아무 일도 하지 않고, 같은 방(예: 1008)이면 사망자 본인은 (a)가 이미 방 뷰를 받았으므로
  다른 점유자만 갱신된 바닥을 받는다. 낙하한 것이 없어도(RSUVIV 등) 보낸다. 사망자 라이브 엔트리가 없으면
  (a)·(b)만 건너뛰고 (c)는 방 노드만으로 변환해 보낸다. 몬스터도 같은 라운드에 죽으면 4단계와 같은 방 뷰가 두 번
  갈 수 있으나 스냅샷 이벤트라 무해하다.
- **사망 seam(`firePlayerDeath`) 실처리**: `ws/assembleDeathSeams.ts`가 상태와 장비를 바꾸고 아무것도 전송하지 않는다.
  **준비**와 **확정**으로 나뉜다. 준비는 상태를 바꾸지 않는다: (0) 부활 방(`DEFAULT_REVIVE_ROOM` 1008 또는 주입값)과
  라이브 엔트리를 확인하고(실패하면 로그만 남기고 아무것도 바꾸지 않음), (0') `applyPlayerDeath`(경험치 손실·숙련 손실·부활 방·
  hp/mp 풀회복)로 부활 문서를, 그 문서로 flags를 다시 합성한 **새** 전투상태 객체를 만든다(인자 `dead`는 바꾸지
  않아 이번 라운드 보고서의 시전 피해 산출과 반격 자격 판정이 옛 값을 본다). (0'') 장비 낙하 준비(#226)는 라이브
  소지품·사망 원인(`killer` 있음 → `'creature'`, 없음 → `'player'`)·사망한 방의 RSUVIV로 낙하 계획을 계산해 부활
  소지품과 바닥 아이템을 만들고([items-equipment.md](items-equipment.md) §플레이어 사망 장비 처리), 부활 전투상태를
  `assemblePlayerCombatState`로 다시 조립해 armor·thaco·무기를 낙하 뒤 장비로 파생한다. 이때 carry는
  `{ ...toCarry(dead), hpCurrent, mpCurrent }`로 hp·mp는 부활 문서의 풀회복 값이고 `nextAttackAt`·`nextCastAt`·`charmList`·`charmedPlayers`·`charmedUntil`는 dead에서
  이어받는다(원본 `die()`가 매혹·실명을 지우지 않는다, creature.c:371-526 — 포트 carry가 플레이어 매혹을 부활 너머로 잇고, 실명은 사망이 아니라 개안술로만 풀린다). 낙하 준비(`prepareDeathDrops`)가 던지면 로그 1건을 남기고 장비 처리 없이 부활을 계속하고,
  재조립(`assembleRevivedCombat`)이 던지면 로그 1건을 남기고 `{ ...dead, ...carry, flags }` 스프레드로 폴백한다(I4 우선).
  확정 순서는 (1) **죽인 몬스터 하나**의 `enemies`와 원장에서 사망자 항목을 짝으로 제거(`forgetEnemy` — 오라클
  `die()`의 `del_enm_crt`. 죽인 주체가 없는 DoT 사망은 어느 몬스터에서도 지우지 않는다), (1') 바닥 아이템을 사망한
  방 `room.items`의 이름 순서 자리에 하나씩 넣음(격리 단계 `placeDeathDrops`, 오라클 순서대로 점유 이동보다 앞), (2) 출발 방과 부활 방이
  다르면 점유 이동과 `onRoomLeft`·`onRoomEntered` 훅, (3) 전투 레지스트리 등록, (4) 라이브 레지스트리 재등록과
  `markCharacterDirty` 1회, (5) 내린 문서마다 `markObjectDirty` → (1'이 성공했을 때만) 바닥 문서마다
  `markObjectDeleted`(문서 단위 격리, [save-policy.md](save-policy.md))다. 레지스트리 등록은 훅 뒤라 훅은 사망 전
  문서를 본다. 같은 사망자로 seam이 다시 불려도 착용품이 이미 처리돼 계획이 비므로 바닥 아이템이 다시 생기지
  않는다. 사망 전체 방송은 통지 지점(`combatRoundNotifier` 5단계, `notifyPlayerDeath`)이 부활 알림 앞에서
  `chat:notice{kind:'died'}`로 보낸다([social-chat.md](social-chat.md)). 이 seam은 전송하지 않으며
  `assembleDeathSeams.ts` 헤더(:199-202)의 "알려진 차이" 문장은 파일 동결로 그대로 남아 있다.
- **죽인 주체(`killer`) 전달**: 사망 seam의 4인자 시그니처 `FirePlayerDeath`(`combat/playerDeathSeam.ts`)가 단일
  출처다. `combatTick`의 라운드 로컬 클로저가 이번 라운드의 몬스터를 `killer`로 덧붙이므로 근접 치사와 시전
  치사가 모두 죽인 몬스터를 넘긴다. `ResolveContext`의 3인자 seam은 그대로이고, health-pulse(DoT)와 공격
  핸들러의 몬스터 경로는 `killer` 없이 부른다(그 경로에서는 플레이어가 죽지 않는다). 사람에게 죽는 PvP는 이 seam을 넓히지 않고
  별도 seam `firePvpDeath`가 맡는다(아래 §PvP 사망).
- **사망 seam 원자성**: 두 seam 모두 어느 단계가 예외를 만나도 상태가 반쯤 적용된 채 남지 않는다. 롤백이 아니라
  "준비·확정 분리 + 외부 호출 단계 격리"로 보장한다 — 실패할 수 있는 조회·계산은 상태 변경 전에 끝내고, 확정
  단계의 외부 호출(훅·영속 마킹·관찰자)은 하나씩 격리해 하나가 던져도 뒤의 대입과 호출이 실행된다. 삼킨 예외는
  `{ err, step, characterId 또는 creatureInstanceId, roomId }` 로그 1건을 남긴다.
  - `fireCreatureDeath`: 분배 계산과 기여자별 적립 문서 생성(준비, 처치 임무 완료 포함) → 기여자마다 `register`·`markCharacterDirty`를
    각각 격리해 적립 → `onCreatureDeathAwards`(수령자와 처치 임무 결과) 격리 호출 → `finally`에서 `onCreatureDeath`(격리)와 원장 폐기.
    기여자 한 명의 적립 실패가 다른 기여자를 막지 않고, 경험치는 기여자마다 최대 1회이며, seam이 끝나면 죽은
    몬스터는 방에 없고 원장은 폐기돼 있다. `register`가 실패한 기여자는 수령자 목록에서 빠지고, `markCharacterDirty`만
    실패한 기여자는 라이브 경험치가 올랐으므로 목록에 남는다. `onCreatureDeath`(`world/creatureDeath.ts`)도 타이머·
    소환이 던져도 방 제거를 `finally`로 끝낸다. 준비 단계 예외(분배 계산)는 삼키지 않는다 — 방 제거와 원장 폐기를
    끝낸 뒤 올라가고, 그 사망의 보상은 지급되지 않는다. 같은 몬스터로 seam이 다시 불리면(재진입) 원장이 이미
    폐기돼 보상이 나가지 않고, 몬스터가 방에 없으므로 `onCreatureDeath`도 건너뛰어 perm 리셋·MSUMMO 소환이
    반복되지 않는다.
  - `firePlayerDeath`: `onRoomLeft`·`onRoomEntered`·`markCharacterDirty`를 격리한다. 어느 것이 던져도 사망자의
    방 점유, 라이브 문서의 `currentRoom`, 전투 레지스트리의 hp·mp·flags가 모두 "부활 방, 풀회복"을 가리킨다.
    훅이 던지면 그 훅이 맡은 방 활성화 상태는 실제 점유와 어긋난 채 남을 수 있고, 다음 입·퇴장 훅이 다시 맞춘다.
- **원장·적 목록 수명**: 몬스터별 원장과 `enemies`의 항목은 네 지점에서 회수된다. (a) 몬스터 사망 — 원장 폐기.
  (b) 몬스터의 비사망 소멸(wander-out) — `creatureTick`의 `onCreatureRemoved` 훅이 지연 바인딩 슬롯
  (`world/creatureRemovedBinding.ts`)을 거쳐 같은 원장 라우터에서 폐기한다. (c) 플레이어 사망 — 죽인 몬스터
  하나에서만 적 항목과 원장 항목을 짝으로 제거. (d) 세션 종결 — 진입 래퍼의 `release`가 월드의 모든 방을 한 번
  돌아(`combat/clearCharacterEnmity.ts`) 모든 몬스터에서 그 캐릭터의 적 항목과 원장 항목을 짝으로 제거한다(오라클
  `clear_enm_crt`). `release`는 grace 만료·정상 종료·새 로그인 축출·유휴 타임아웃·shutdown에서 실행되고, grace 안
  재접속(`rebind`)은 닿지 않아 link-dead 캐릭터의 적대는 유지된다. 정리가 실패해도 점유 해제와 전투상태 제거는
  실행된다. 짝 제거는 `forgetEnemy`(`combat/creatureLedgers.ts`) 한 곳이 맡는다 — 원장이 없으면 만들지 않고,
  항목을 지워 원장이 비면 라우터에서도 지운다.

### 근접 공격의 사람 대상

`combat:attack`이 사람을 지목하면 원본 `attack`·`attack_crt`(command5.c)의 사람 대상 분기를 같은 순서로 따른다. 몬스터를
먼저 찾고 없을 때만 사람을 찾으며, 해석 결과는 `kind: 'creature' | 'player'` 판별 유니온이다. 사람 대상의 (9')~(12) 실행은
`ws/handlers/attackPlayer.ts`의 `executePlayerAttack`이 맡는다.

| 순서 | 동작 | 실패 응답 |
|---|---|---|
| 1 | 자기 지목이거나 질의의 EUC-KR 바이트 길이가 2 미만이면 미해석 처리([name-matching.md](name-matching.md)). 은신·쿨다운 불변 | `error{rule_rejected, '그런 것이 여기에 없습니다'}` |
| 2 | 피해자 조회 — 라이브 레지스트리·전투 레지스트리를 읽기만 한다 | 둘 중 하나라도 없으면 `error{internal}`(부작용 없음) |
| 2' | **플레이어 매혹 거부**(D13, command5.c:121-128) — 공격자가 매혹 중(`charmedUntil >= now`)이고 피해자 `charmedPlayers`에 공격자가 있으면 끊는다. 쿨다운 검사 뒤·은신 해제 앞이라 은신·쿨다운이 불변이고 피해자·관찰자에게 아무것도 보내지 않는다. 거부되지 않으면(PvP 게이트 거부여도) 피해자 `charmedPlayers`에서 공격자를 지운다(`del_charm_crt`) | `error{rule_rejected, '당신은 {피해자}을/를 너무 좋아해서 그럴수 없습니다.'}` (`%S%j`는 [이름의 받침으로 고른다](transport-shell.md#이름-뒤-조사)) |
| 3 | 은신·투명 해제, 공격자 전투상태 재조립·등록, 기본 쿨다운 소모 — 몬스터 경로와 같은 헬퍼 | — |
| 4 | 피해자 재조립 `refreshCombatState` — flags(PCHAOS·PFAMIL·PINVIS)·armor를 현재 문서로 다시 파생하고 hp·mp·쿨다운은 이어받는다 | 결과 없으면 `error{internal}`(쿨다운은 이미 소모) |
| 5 | `checkPvpGate`(RNOKIL·선악·패거리, 서로 전쟁 중인 두 패거리원이면 `checkWarResult`가 false) | `error{rule_rejected, 게이트 문구}`. 해제·기본 쿨다운은 이미 일어났고 +3은 없다. 피해자·관찰자에게는 아무것도 보내지 않는다 |
| 6 | 타격 — 기존 `resolveAttack`(다중공격·명중·피해·치명타·떨굼)을 그대로 쓴다. 떨어뜨린 무기의 처리도 몬스터 대상과 같다. 원장은 일회용 `createDamageLedger()`라 몬스터 원장 라우터에 피해자 항목이 생기지 않고, 숙련·원장 적립·적대 등록은 없다 | — |
| 7 | 통지 — 피해자 `combat:pvpReceived` → 관찰자 `combat:pvpObserved` | 각각 격리 |
| 8 | 생존이면 피해자 hp·mp를 최신 라이브 문서에 되써 등록·`markCharacterDirty`·`character:stats`. 사망이면 PvP 사망 | — |
| 9 | 쿨다운 +3, 공격자 재조회·되쓰기 | 기존 그대로 |

- **사망 seam 지연 실행**: `initiateAttack`의 사람 대상 분기는 `resolveAttack` 직후 `fireDeath`를 부르고 반환한다. 핸들러는 그 자리에 `{dead, room, now}`를 기록만 하는 클로저를 넘기고, 7의 통지 뒤에 실제 `firePvpDeath`를 부른다. 피해자·관찰자가 `died`를 퇴장·부활 알림보다 먼저 받게 하려는 것이며, `combat/`의 `fireDeath` 계약(주문과 공유)은 바꾸지 않는다.
- **관찰자 범위**: 공격자·피해자를 뺀 방 점유자다(`broadcastToObservers`의 `alsoExclude`·`subjectIds`). 공격자나 피해자를 보지 못하는(투명, PDINVI 없음) 관찰자는 건너뛴다. 빗맞음도 보낸다. `killed`는 항상 false이고 사망한 방 `world:room`은 사망 통지 헬퍼가 보낸다. 피해자 이벤트의 `attacker`는 피해자에게 투명한 공격자면 null이다(실제로는 공격 시작에 투명이 이미 풀린다).
- **수신자별 순서**(와이어 형태는 [protocol-events.md](protocol-events.md)):

  | 수신자 | 생존 | 사망 |
  |---|---|---|
  | 공격자 | (`world:unveiled`) → `combat:pvpAttacked` → (무기 떨굼 알림) → `character:stats` (핸들러 반환) | (`world:unveiled`) → `combat:pvpAttacked{died}` → (무기 떨굼 알림) → `character:stats` → 피해자 퇴장 presence → `world:room` (전부 push, 반환 없음) |
  | 피해자 | `combat:pvpReceived` → `character:stats` | `combat:pvpReceived{died}` → 부활 알림 → `inventory:snapshot{death}` → `character:stats` |
  | 관찰자 | `combat:pvpObserved` | `combat:pvpObserved{died}` → 피해자 퇴장 presence → `world:room` |

  사망 갈래가 push하고 반환하지 않는 것은 핸들러 반환이 핸들러 종료 뒤에 송신되어(router.ts) 공격자가 피해자 퇴장·방 뷰를 처치 결과보다 먼저 받기 때문이다.
- **사망 갈래 격리(D18)**: 공격자 재조회 실패(`error{internal}`을 push)나 송신·되쓰기 예외와 무관하게 피해자 `notifyPlayerDeath`를 항상 실행한다. 피해자 hp는 이미 1 미만이라 seam을 건너뛰면 사망 처리 없이 방에 남는다. 공격자 쪽 단계는 각각 격리해 던져도 로그 1건만 남긴다.
- **처치자 보상 없음**: 원본 `die()` PLAYER 분기는 처치자에게 경험치·성향을 주지 않는다. 처치자의 `LT_PLYKL`은 읽는 곳이 없어 옮기지 않는다.
- **공격 주문·디버프의 사람 대상**: 공격 주문(안전지대·저레벨 보호·선악·매혹 거부)과 디버프 6종(안전지대만 거부)의 사람 대상은 열렸고 [magic.md](magic.md) §공격 주문의 사람 대상·§디버프 주문 경로를 따른다. 공격 주문 사람 처치도 이 절의 `firePvpDeath`·`notifyPlayerDeath`를 재사용한다.
- **범위 밖**: DM 투명(PDMINV) 해제는 이식하지 않았다. 직업 전투 기술(기습·교란·맹공·차기)의 사람 대상 PvP는 별도 명령으로 이식했다([class-skills.md](class-skills.md) "직업 전투 기술"). 사망 전체 방송은 이식했다(`chat:notice`, 대련장 RSUVIV 제외, 사망자·잡담듣기 거부자도 받는다 — [social-chat.md](social-chat.md)). 피해자 자동 반격·지속 PvP 라운드도 없다(원본도 플레이어는 명령마다 1회 공격한다).

### PvP 사망

사람에게 죽은 플레이어는 별도 seam `DeathSeams.firePvpDeath(dead, room, now, killerId)`가 처리한다(`ws/assembleDeathSeams.ts`). 기존 `firePlayerDeath`의 `killer?: CreatureInstance`를 넓히지 않는다 — 그러면 `killer === undefined ? 'player' : 'creature'` 판정이 플레이어 처치자를 조용히 몬스터 원인으로 읽는다. `firePlayerDeath`의 준비·확정 단계를 PvP 모드 인자로 공유하고 세 가지만 다르다.

1. **부활 문서**: 라이브 문서에 `applyVitals`로 전투상태 hp·mp를 먼저 얹고(mp 하한이 세션 기준 값을 보게) `applyPlayerDeath(…, { reviveRoom, killedBy: 'player' })`를 적용한다. `killedBy: 'player'`면 경험치 손실·하한 클램프를 건너뛰고(경험치 무손실), 숙련은 대련장이 아니고 처치자가 전쟁 상대도 아니면 몬스터 사망과 같은 식으로 줄이며(아래 "무기 숙련"의 하향), hp는 유효 최대치로 풀회복하며, `mpCurrent = max(현재 mp, trunc(유효 최대 mp / 10))`이다(creature.c:461-462). 독·질병 해제와 부활 방은 같다.
2. **장비 낙하 원인은 `'player'`**: 무기는 바닥 temp_perm, 나머지 착용품은 모두 바닥이다. RSUVIV 방이거나 처치자가 전쟁 상대면 장비를 유지한다([items-equipment.md](items-equipment.md) §플레이어 사망 장비 처리).
3. **`forgetEnemy`를 부르지 않는다**: 처치자가 몬스터가 아니다. 원본 RSUVIV 갈래의 `del_enm_crt(피해자, 처치자 플레이어)`는 플레이어에게 적 목록이 없어 무동작이다. `killerId`는 로그 context에만 싣는다.

이 seam은 근접 처치와 공격 주문 처치(`ws/handlers/offensiveAtPlayer.ts`)가 같이 쓴다. 사망은 매혹·실명을 지우지 않는다 — 원본 `die()`가 PCHARM·PBLIND를 지우지 않으므로(creature.c:371-526) 포트도 `charmedPlayers`·`charmedUntil`을 carry로 부활 너머로 잇고 실명은 개안술로만 푼다.

seam은 아무것도 보내지 않는다. 통지는 `notifyPlayerDeath`가 사망 seam → 부활 이동 알림 → `inventory:snapshot{death}` → 사망한 방 `world:room`(사망자 제외, 공격자 포함) → 피해자 `character:stats` 순서로 격리해 보낸다. 죽은 사람이 전쟁 중인 패거리의 두목이면 죽음 공지 바로 뒤에 전쟁을 끝내고 패전을 알린다(`ws/familyWarDeath.ts`, 전투 라운드 통지기도 같다).

### 개시 게이트(`initiateAttack` / pvp)

`initiateAttack(attacker, defender, ctx)`(플레이어 전용 오프너)는 개시 게이트 → `resolveAttack` 1회 →
death ripple → 적대 등록을 차례로 묶은 것이다.

- **대상 무적을 pre/post 2단계로 분해**(#91): 순서는 다음과 같다.
  - `checkTargetImmunityPre`(MUNKIL): `registerEnemy` **전**에 거부하며, aggro조차 등록하지 않는다.
  - `registerEnemy`
  - `checkTargetImmunityPost`: MMGONL이면 무조건 거부한다. MENONL이고 `class < CARETAKER`이면 무기가
    없거나 `adjustment < 1`일 때 거부한다.

  오라클 `add_enm_crt`(:153) 호출이 MUNKIL 거부 뒤, MMGONL/MENONL 거부 앞에 있다. 이 분해는 "MMGONL/MENONL
  몬스터에 실패한 물리 공격도 aggro는 등록된다"는 끼어든 순서를 재현한다. 게이트 하나로 묶어서는 표현할
  수 없던 동작이다. 두 단계를 모두 통과하면 쿨다운 증분은 0이다.
- **PvP 규칙표(D1)**: `checkPvpGate(input, rules = MELEE_PVP_RULES)`는 근접과 공격 주문의 차이를 `PvpRules`(거부 문구 4종·`alignmentLevelCap?`·`lowLevelGuard`·`cooldownIncrement`)로 받는다. 입력 `defender`에 `level`이 있다(저레벨 보호용).

  | 항목 | `MELEE_PVP_RULES`(command5.c:175-203) | `SPELL_PVP_RULES`(magic1.c:1048-1077) |
  |---|---|---|
  | 안전지대(RNOKIL) 문구 | "이 곳에서는 싸울 수 없습니다." | "이 방에선 전투가 금지되있습니다." |
  | 선악 검사 조건 | `attacker.level < 128` ∧ ¬RSUVIV | 레벨 조건 없음, ¬RSUVIV |
  | 선악 문구 | "당신은 선하다는걸 아세요."·"그 사용자는 선해서 공격할 수 없습니다." | "미안하지만 당신은 선합니다."·"미안하지만 그사람은 선합니다." |
  | 저레벨 보호 | 없음 | `(공격자 lv+3)/4 < 4 ∧ (대상 lv+3)/4 > 5`면 "!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!" (안전지대 뒤·선악 앞) |
  | 통과 쿨다운 증분 | +3 | 0 |

  패거리·`checkWarResult` 구조는 같다. 아래 서술은 근접 규칙표 기준이다.
- **PvP 3중**(`checkPvpGate`): RNOKIL 안전지대면 무조건 거부한다("이 곳에서는 싸울 수 없습니다."). 양쪽이 모두
  PFAMIL이 아니거나, 모두 PFAMIL이고 주입된 `checkWarResult`가 true이면 선악 검사를 적용한다(`consentApplies`).
  적용되면 `attacker.level < 128`이고 RSUVIV가 아닐 때(두 검사 모두 **공격자** level), 공격자가 PCHAOS가 아니면
  "당신은 선하다는걸 아세요.", 대상이 PCHAOS가 아니면 "그 사용자는 선해서 공격할 수 없습니다."로 거부한다. 통과하면
  쿨다운 증분은 +3이다. 적대 등록은 없다(오라클도 `add_enm_crt`를 MONSTER 분기에만 둔다).
- **`checkWarResult`의 의미**: 원본 `check_war(공격자 패거리, 대상 패거리)` 값이다 — 1(전쟁 쌍이 아님·전쟁 없음)이면 선악
  검사 적용, 0(서로 전쟁 중인 두 패거리)이면 생략. `checkWar(a, b, atWar = 0)`는 command12.c:430-449를 옮긴 순수
  함수로, 어느 번호가 0이거나 `atWar === 0`이면 true, `atWar`(원본 `AT_WAR` 인코딩 `family1 * 16 + family2`)가 두 패거리
  쌍이면 false다. 근접 공격, 근접 기술, 공격 주문의 판정은 그 순간의 전쟁을 `FamilyWar.atWarFor(공격자, 대상)`로 읽어
  넘긴다. 한쪽이라도 소속을 아직 확인하지 못했으면 0이다([family-guild.md](family-guild.md) §전쟁). 패거리 번호는
  `family?.id ?? 0`이다. `InitiateContext.checkWarResult` 기본값도 true라 미지정 호출이 패거리원끼리 동의 없이 싸우는
  일을 만들지 않는다.
- **death ripple**(#91): `resolveAttack`이 fire-free이므로, `outcome.died===true`면 `initiateAttack`이
  직접 `fireDeath`를 호출한다. 그러지 않으면 오프너로 죽인 경우 loot, exp, death가 조용히 누락된다.

관용 분리: creature/player flags는 hex string이라 `F_ISSET`로, room flags는 `number[]`라 `hasFlag`로
읽는다. 두 표현을 입력 타입으로 각각 강제하므로 관용을 섞어 쓰면 컴파일러가 막는다. 게이트가 계산한 쿨다운
증분은 `cooldownIncrement`로만 드러내며, 실제 `nextAttackAt` 타이머 세팅은 WS 명령 계층이 담당한다.

### 라이브 플레이어 전투상태

플레이어는 방에서 인스턴스로 생성되는 객체(`CreatureInstance`)가 아니라 세션 액터다. 그래서 방에 붙이지
않고 characterId를 키로 하는 `CombatRegistry`로 관리한다.

- `toPlayerCombatState(character, effectiveContext, weaponDamage)`는 `characterSchema` base와
  stats-core 파생값(`armor=computeAc`, `thaco=computeThaco`)으로 `PlayerCombatState`를 조립한다.
  `piety`(#195)는 `character.stats[4]`를 그대로 싣는다(수정자가 없어 base가 곧 effective). 선공 가중치 입력이다.
- **가변 carve-out**: 이 객체는 가변이다. 전투 resolver가 `hpCurrent`/`mpCurrent`/`nextAttackAt`을
  in-place로 갱신하고, 무기를 떨어뜨리면 `weapon`·`thaco`에 새 값을 대입한다. 레지스트리는 그 참조를 들고 있다.
- `nextAttackAt`은 몬스터의 `nextActionAt`과 다른 별도 필드(플레이어 세션 액터 타이머)다.
- `nextKickAt?`(차기 LT_KICK, 선택·없음 = 0)은 `nextAttackAt`과 독립인 별도 슬롯이다. 저장하지 않고 `toCarry`로 재조립을, `combatTimerMemory`로 세션 종결을 넘긴다([class-skills.md](class-skills.md) "대기 슬롯").
- `nextTurnAt?`(대기 공유 기술 LT_TURNS, 선택·없음 = 0)은 혈도봉쇄·독살포·방혼술·흡성대법이 공유하는 슬롯이다. 저장하지 않고 `toCarry`로 재조립을, `combatTimerMemory`로 세션 종결을 넘기며 `nextAttackAt`은 `max`로만 갱신한다([class-skills.md](class-skills.md) "직업 대기 공유 기술").
- `nextCastAt`(#122)은 재시전 대기시간 타이머다. 시전 핸들러가 `hit`·`self`·`restored`(지원 주문 성공, #228) 뒤 등록 상태에 쓰고, 근접 `nextAttackAt`과 독립이며 저장하지 않는다(재부팅 시 0).
- **세션을 넘기는 만료 시각(#426)**: `combat/combatTimerMemory.ts`가 `nextAttackAt`·`nextCastAt`·`nextKickAt`·`nextTurnAt`·`charmedUntil`
  다섯 값만 캐릭터별로 기억한다. 진입 래퍼의 `release`가 전투상태를 지우기 직전에 기억하고, 등록된 전투상태가 없는 `place`가
  꺼내 조립 결과에 얹는다. 등록된 상태가 있는 재연결은 `toCarry`만 쓰고 기록을 보지 않는다. 지난 값은 잇지 않는다. 대기 넷은
  만료 시각이 지금과 같으면 지난 값이고, `charmedUntil`은 그 시각까지 매혹이라 같아도 남은 값이다. 기억하거나 꺼내다 실패하면
  로그만 남기고 종결과 입장을 끝낸다. 체력·도력은 문서의 값이고 매혹한 목록은 비운다. 메모리에만 두므로 서버를 다시 시작하면
  사라지고, 원본과 달리 나가 있는 동안에도 대기와 매혹이 줄어든다.
- **전투 중 대상 회복(#228 D14)**: 지원 주문의 대상이 전투 중이면 HP·MP의 진실은 등록된 전투상태다. `applySupportEffect`는 등록 전투상태가 있으면 그 `hpCurrent`·`mpCurrent`를 기준으로 회복을 계산하고(상한은 문서의 class·level로 `resolveHpMax`·`resolveMpMax`), 전투상태 값을 in-place로 갱신한 뒤 `applyVitals`로 문서에도 쓴다. 등록 전투상태가 없으면 문서 값이 기준이다. 문서만 바꾸면 다음 재조립(`toCarry`)에서 전투상태 값이 문서를 덮어써 회복이 사라지기 때문이다. 이어서 `refreshCombatState`가 flags를 재합성하며 갱신된 HP·MP를 이어받는다.

**세션 lifecycle 연결은 #121이 채웠다.** `ws/liveWorldWiring.ts`가 진입 코어의 `place`/`release`를 감싸서
월드에 들어올 때 `register`하고 세션이 끝날 때 `remove`한다. `world/`가 `combat/`을 import하지 않는 규약을
지키려고 `liveCharacterEntry`를 고치지 않고 감쌌다. 등록과 제거를 같은 래퍼가 대칭으로 담당하므로 세션 수명
어댑터는 제거를 하지 않는다.

조립 입력은 `assemblePlayerCombatState(live, flags, carry?)`가 만든다. 다시 조립하는 시점은
**공격·시전할 때마다, 그리고 세션 진입(`place`)**이다. 진행 중인 전투의 hp, mp, `nextAttackAt`, `nextCastAt`(#122 재시전 대기시간), `charmList`(#257 매혹 목록), `charmedPlayers`(내가 매혹한 사람의 characterId 목록)·`charmedUntil`(내가 매혹된 만료 절대 틱, 0 = 매혹 아님)은 `toCarry`로
이어받는다. 플레이어 매혹 두 필드는 저장하지 않는 라이브 값이다(스펙 D12). `charmedPlayers`는 원본 목록처럼 접속 단위이고, `charmedUntil`은 위 "세션을 넘기는 만료 시각"으로 이어진다. 이렇게 하면 무효화 규칙 없이도 레벨업과 장비 변경이 다음 공격에 자동으로 반영되고, 진행 중인
전투는 초기화되지 않는다. 착용 명령(#201)은 여기에 더해 즉시 재조립한다 — 착용·벗기·무장·쥐기 성공 시 `ws/handlers/equipCommon.ts`가
`refreshCombatState`로 등록 전투상태를 즉시 한 번 재조립하고(착용 상태가 바뀐 문서를 소지품에 반영한 뒤, `모두` 착용·`모두` 벗기도 문서 수와
무관하게 1회), 소각·튕김·거부·빈 결과·장비 조회는 재조립하지 않는다. 등록 전투상태가 없으면 조립하지 않는다(진입·해제 래퍼의 몫).
AC·THAC0은 compute-on-read라 착용 집합이 바뀌면 둘 다 바로 반영되는데, 오라클은 명령마다 `compute_ac`·`compute_thaco` 호출이 달라
쥔 아이템의 `armor` 같은 값이 다음 재계산까지 AC에 안 잡힌다(스펙 known-divergence, [items-equipment.md](items-equipment.md) §착용·벗기·무장·쥐기·장비 명령).
`character:stats`는 AC·THAC0을 싣지 않아 보내지 않는다.

**능력치 수정 항(`combat/assemblePlayerCombatState.ts` D1 갱신, 직업 자기 강화 기술)**: 예전 조립은 수정 항이 0개라 `buildStatContext`가 `effectiveStrength = stats[0]`·`effectiveDexterity = stats[1]`, `toPlayerCombatState`가 `effectiveIntelligence = stats[3]`·`piety = stats[4]`를 base 그대로 실었다. 이제 이 네 값은 `effectiveStatFromFlags(base, stat, flags)`로 base에 활성 기술의 가산을 더한다(조립이 시각을 읽지 않으므로 `projectBuffFlags`가 세운 PHASTE·PPRAYD·PPOWER·PMEDIT 비트에서 고른다). 힘(기공집결 +3)은 THAC0의 `bonus[str]`·근접 피해·`maxWeight`(소지 한도)에, 민첩(활보법 +15)은 AC와 선공 회피에, 지식(참선 +3)은 주문 실패·버프 지속에, 신앙심(신원법 +5)은 선공 가중치·지원 주문·저항 판정에 들어간다. `thaco`는 `computeThaco(ctx)`의 클램프 **뒤에** `selfBuffThacoDelta(flags)`(PSLAYE이면 −3)를 더한다 — 원본이 이미 클램프된 THAC0 필드에서 3을 빼기 때문에 하한에 걸린 THAC0도 3 더 낮아진다. 비트가 없으면 예전과 같은 값이다. 전투상태는 스냅샷이므로 기술 성공·만료 때 `refreshCombatState`로 다시 조립한다. 상세는 [class-skills.md](class-skills.md)를 따른다.

`place`에도 carry가 필요한 이유는 다음과 같다. 진입 코어가 멱등이라 재접속 시
일찍 반환하는데, 래퍼가 무조건 덮어쓰면 `nextAttackAt`이 0으로 돌아가 재접속으로 쿨다운을 지울 수 있다.

### 대상의 체력 막대

공격이 맞으면 공격한 사람의 결과 이벤트에 대상의 남은 체력을 막대 `targetHealth: { cells, tier }`로 싣는다. 원본 `display_status`(creature.c:897)처럼 칸 수와 색 단계만 보내고 체력 숫자는 보내지 않는다. 칸 수와 단계는 `computeHpBar`가 정한다([info-commands.md](info-commands.md) §체력 막대).

| 경로 | 이벤트 | 막대를 만드는 곳 | 원본 |
|---|---|---|---|
| 근접, 몬스터 대상 | `combat:attacked` | `ws/handlers/attack.ts`의 `finishAttack` | command5.c:327 |
| 근접, 사람 대상 | `combat:pvpAttacked` | `ws/handlers/attackPlayer.ts` | command5.c:327 |
| 몬스터 라운드의 반격 | `combat:round`의 `counter` | `ws/combatRoundProjection.ts` | command5.c:327 |
| 차기 | `skill:meleeResult` | `ws/handlers/meleeSkillCreature.ts`, `meleeSkillPlayer.ts` | command8.c:1301 |
| 남에게 건 공격 주문(두루마리와 지팡이 포함) | `magic:cast{hit}` | `ws/handlers/castEvents.ts`, `offensiveAtPlayer.ts` | magic1.c:1252 |

- **체력을 읽는 때**: 타격이 체력을 깎은 뒤, 사망 처리가 체력을 바꾸기 전이다. 처치하면 0칸 `red`다. 여러 번 때리는 공격은 마지막 타격 뒤의 체력을 한 번 싣는다.
- **몬스터**: 사망 처리가 `hpcur`를 바꾸지 않으므로 이벤트를 조립할 때 읽는다. 반격은 라운드 보고서의 `creatureHpAfter`를 쓴다. 라운드 끝의 `hpcur`에는 뒤에 때린 사람의 피해가 섞인다.
- **사람**: PvP 사망이 체력을 되살리므로 그보다 앞에서 `victimHealthBar`(`ws/handlers/attackCommon.ts`)로 만든다. 최대치는 `resolveEffectiveHpMax`라 잠력격발의 +100이 든다.
- **받는 사람**: 공격한 본인뿐이다. 피해자와 관찰자의 이벤트, 그리고 그 이벤트와 함께 쓰는 판정 함수와 모양에는 넣지 않는다.
- **없는 때**: 빗나가면 `null`이다. 기습, 맹공, 교란은 성공해도 `null`이다. 자신에게 건 주문과 독약에는 필드가 없다.

로그 줄에 그리는 모양은 [transport-shell.md](transport-shell.md)의 `HealthBar`가 기준이다.

### 본인의 싸움 상태 알림

서버는 본인이 싸우는 중인지와 상대 몬스터를 `combat:state`로 본인에게만 알린다(와이어 계약은 [protocol-events.md](protocol-events.md)).

**판정** — `combatStateOf`(`world/combatState.ts`)가 정한다.

- `fighting`은 도망과 이동을 가르는 `isFightingInRoom`(`world/moveGates.ts`, 원본 `ply_is_attacking`)의 답이다. 사람과의 싸움은 세지 않는다.
- 상대는 적 목록에 본인이 있고 본인에게 보이는 몬스터다. 보이는지는 방 뷰와 같은 `visibleCreaturesIn`(`world/roomView.ts`)과 같은 입력으로 정한다. 숨었거나 투명한 몬스터의 식별자는 나가지 않고, 눈이 멀었거나 방이 어두우면 상대가 빈다. 이때도 `fighting`은 참이다.
- 보이는 몬스터는 `fighting`이 참일 때만 계산한다.

**보내는 때** — 통지기(`ws/combatStateNotifier.ts`)가 캐릭터마다 마지막에 보낸 값을 기억한다.

| 때 | 대상 | 동작 |
|---|---|---|
| 진입 뷰의 끝(새로 들어옴과 이어짐) | 들어온 본인 | 견주지 않고 늘 보내고 기억한다(`enter`) |
| 명령의 결과를 보낸 뒤(`ws/gameFrame.ts`) | 명령한 본인 | 다르면 보낸다(`sync`) |
| 1초 틱의 끝(`combatState` 슬롯) | 라이브 플레이어 전원 | 다르면 보낸다(`syncAll`) |
| 세션 종결 | 떠난 본인 | 기억을 지운다(`forget`) |

- 슬롯은 등록 순서의 맨 끝이다(`world/registerWorldSlots.ts`). 몬스터 틱과 health-pulse가 같은 틱에 바꾼 결과를 본다.
- 남이 바꾼 상태(선공, 동료의 처치)와 비동기로 끝나는 명령의 변화는 다음 틱이 알린다. 그래서 최대 1초 늦다.
- 명령이 `session:farewell`로 세션을 끝냈으면 명령 뒤의 검사를 하지 않는다.
- 명령 뒤와 틱의 검사는 전송 함수가 `true`를 돌려준 때만 기억을 바꾼다. 연결이 끊겨 유예 중인 사람에게는 보내지 못하므로 기억이 그대로이고, 이어지면 진입 뷰가 새로 보낸다.
- 통지기는 던지지 않는다. 한 사람의 계산이나 전송이 던지면 `{ err, characterId }`를 로그로 남기고 다음 사람으로 간다.
- 시야만 바뀌면(실명이 풀림 등) 클라이언트가 가진 방 정보에 없는 식별자가 올 수 있다. 화면은 방 정보에서 찾지 못한 식별자를 건너뛰어야 한다.
- 쓰는 화면은 셋이다([transport-shell.md](transport-shell.md)). 뒤의 둘은 배치와 상관없이 같다.
  - 터치 배치의 추천 줄: `fighting`으로 `도망`을 흐리게 두고, 마지막에 마신 약의 `마셔`를 둘지도 정한다. 상대로는 `공격`과 기술, 주문의 싸움 버튼을 정한다.
  - 방 패널: 상대인 몬스터의 행에 `교전 중`을 적는다.
  - 입력 영역: `fighting`이면 윗선이 붉고 스크린 리더만 읽는 `교전 중`이 있다.

### seam 소비·제공

| 방향 | seam | 계약 |
|------|------|------|
| 소비 | stats-core `computeThaco`/`computeAc`/`bonusOf`/`proficDivisorOf`/`resolveHpMax` + 테이블 | 플레이어 파생 전투 스탯, hp 상한 |
| 소비 | creature-spawn `CreatureInstance`·`nextAction` 케이던스·`activeSet` | 몬스터 operand, 틱 케이던스, 활성 집합 |
| 채움 | creature-spawn `onCombatTick(creature, room)` | 몬스터 라운드 실행 |
| 실행 | creature-spawn `onCreatureDeath`, 플레이어 사망 seam(#81) | HP<1을 감지하면 호출자(`combatTick`/`initiateAttack`)가 실행. 프로덕션에서는 `ws/assembleDeathSeams.ts`가 몬스터 제거·`distributeCreatureDeath` 접합과 플레이어 사망 처리를 수행한다 |
| 공유 | `resolveAttack.fireDeath`·`combatant.combatantHp`/`applyCombatantDamage` | [magic](magic.md) offensive 데미지가 재사용(auto-hit이라 hit path를 건너뛰고, 사망은 1회 실행). fire-free로 바꾼 뒤에도 seam 시그니처는 그대로 |
| 제공 | `castSpell` seam([magic](magic.md)이 `crtSpell`로 소비) | 몬스터 시전 게이트 |
| 제공 | `resolveSpecialAttack`·`resolveHealthPulse`(`resolvePlayerDot` 포함)·`distributeCreatureDeath`·`selectAggroTarget`/`dexEvades`·`decideFlee` | `distributeCreatureDeath`는 라이브 사망 seam이, `resolveSpecialAttack` 마커(poison·disease·blind)는 `ws/statusGrant.ts`가, 흡수량(`expDrain`)은 `combatTick`이 `drainExperience` seam(`ws/experienceDrain.ts`)으로, `resolveHealthPulse`는 `ws/healthPulseWiring.ts`가 소비한다. `selectAggroTarget`/`dexEvades`는 `resolveAggro`를 거쳐 `combatTick`의 선공 분기가 소비한다(#195). `decideFlee`는 `combatTick`의 자동 도주 판정이 소비한다(#198). 같은 모듈의 `paladinFleePenalty`는 도망 실행 코어(`ws/handlers/flee.ts` `runFlee`)가 소비한다(#198) |

## 제약사항 / 범위 밖

**연결되지 않은 것(후속)**:
- 몬스터 전투 tick과 사망 seam(몬스터·플레이어)은 production boot에 연결돼 있다(위 "프로덕션 연결").
  MMAGIC 시전 seam도 채워졌다(magic). 특수공격 마커의 status 부여(독·질병·실명), 플레이어 HP·MP 재생 펄스,
  DoT와 재생의 단일 resolver 조립은 #189가 연결했다. 에너지드레인의 경험치 차감은 #396이 연결했다.
  선공 등록과 표적 선정 dispatch는 #195가, 플레이어 도망 명령과 자동 도주(PWIMPY/PFEARS)는 #198이 연결했다.
- `distributeCreatureDeath`의 **exp 실제 누적은 연결돼 있다**(`ws/assembleDeathSeams.ts`가 라이브
  레지스트리에 반영하며, 오프너 처치와 tick 처치가 같은 seam을 쓴다). `alignmentDelta`도 같은 적립 문서에 적용한다.
  기여자마다 `alignment = applyAlignmentDelta(alignment, alignmentDelta)`(`character/alignment.ts`)로 더한 뒤
  ±1000으로 자른다(creature.c:305-309). 경험치와 같은 `register`·`markCharacterDirty`로 확정되므로 `register`가
  던진 기여자는 경험치·성향 모두 미적용이다(#197 원자성). `register`가 성공하면 격리 단계 `syncCombatAlignment`가
  등록 전투상태의 `alignment`를 **같은 객체에 in-place로** 대입해(새 객체로 `register`하지 않는다. 호출자가 쥔
  옛 참조의 `nextAttackAt`·`hpCurrent` 갱신이 유실되기 때문이다) 다음 자동 라운드의 PALADIN 보정과 성향형 선공이
  새 값을 본다. 전투상태가 없는 기여자는 건드리지 않는다. PvP 처치(`firePvpDeath`)는 원본대로 성향을 바꾸지 않는다.
- **처치 임무의 보상도 같은 적립 문서에 얹는다(#396).** 완료 계산이 던지면 로그를 남기고 임무만 건너뛴다. 등록한 뒤
  `syncProficiency`로 오른 무기 숙련과 마법 영역을 같은 전투상태 객체에 대입한다. `register`가 던지면 임무 보상도 없다.
- **`drops`는 사망 seam이 `room.items`에 넣는다(#196).** 적립 확정 뒤 `onCreatureDeath` 앞의 격리 단계
  `placeDrops`가 `drops`를 순서대로 하나씩 `room.items`의 이름 순서 자리에 넣는다(MTRADE가 아니면 인벤토리, 이어서 gold > 0이면
  금화 — 오라클 `die` 순서). 던져도 로그 1건을 남기고 몬스터 제거·원장 폐기는 계속된다. 투입은 `onCreatureDeath`와
  같은 방 소속 검사(`room.creatures.includes(dead)`, 1회 평가) 아래라서, 같은 몬스터에 seam이 다시 불려도
  드롭은 한 번만 들어간다. 분배 계산이 던져 결과가 없으면 투입하지 않는다. 금화는 줍기 명령(`item:get`)으로
  주울 수 있다([items-equipment.md](items-equipment.md) §금화 줍기). 일반 아이템 드롭도 같은 명령으로 주울 수
  있다(#222). 처치 드롭은 방 바닥 비영속이라 재부팅 때 사라진다.
- ~~**ledger per-creature 스코핑(BLOCKING)**~~ — **#121이 해결했다.** `DamageLedger` 타입은 그대로 두고
  연결 코드가 `creatureLedgers.ts`(`Map<instanceId, DamageLedger>`)로 라우팅한다. `distributeCreatureDeath`는
  전달받은 ledger를 "이 죽은 몬스터에 한정된 데미지"로 믿는다. 이 전제는 그대로이며, 이제 호출자가 실제로
  지킨다. 타입 자체를 defender-scoped로 바꾸면 `enmity`, `resolveAttack`, `combatTick`까지 영향이 가므로
  바꾸지 않았다. `combatTick`은 `ledgers.for(creature.instanceId)`로 라우팅한다.

  원장 회수는 사망 경로와 비사망 소멸 훅(`onCreatureRemoved`) 양쪽에서 일어난다(위 "원장·적 목록 수명"). boot가
  creatureTick의 배회 확률 seam(`autonomicRng`)을 주입하므로 wander-out이 실제로 일어나고, 그때 훅이 떠난
  몬스터의 원장을 폐기한다([creature-spawn.md](creature-spawn.md)).
- 건강 펄스(health-pulse)는 #189가 연결했다. 미결 항목은 아래 "알려진 차이·후속(#189)"에 둔다.

**Non-goal(다른 토픽 담당)**:
- 장비 용해(MDISIT)와 명중 후 방어구 마모 → 별도 후속 이슈(미발행). 착용 슬롯·내구도 substrate가 없다.
- MDINVI 은신 플레이어 탐지 → 후속 토픽(은신 플래그는 #247이 연결했으나 탐지 소비처는 아직 없다).
- tier5 class 검사 시점 재배치(D5) — 범위 밖(#221), [magic.md](magic.md) as-built 참조.
- 플레이어 사망 페널티(exp 손실, 부활, 레벨 하락) → progression(#81) `applyPlayerDeath` 담당. 이 토픽은
  몬스터 사망 분배만 다룬다.
- 몬스터 자체 도주(MFLEER)는 오라클에서 dead code라 이식하지 않았다.
- 영속 write-back → save 정책. 이 토픽은 인메모리 라이브 상태와 순수 변이만 다룬다.
- 마법 데미지와 몬스터 시전 공식 → [magic](magic.md).
- **의도적 미이식(#82 계승)**: 크리 시 무기 파괴 굴림은 없고, 무기 마모(`shotscur` 감소)는
  플래그로만 드러낸다. PHASTE 가속과 PBLESS thaco는 출시본에서도 동작하지
  않는(as-shipped dead) 코드다. `update.c`의 return 2 라운드 재시작은 이식하지 않았다.

### 오라클과 다른 구현 (as-built)

오라클과 의도적으로 다르게 만든 부분이다(포팅 원칙에 따라 드러내 놓고 고친 것).

- **PFEARS 우선순위 버그 수정**: 오라클 `ff = 40 + ... + (class==PALADIN) ? -10 : 0`은 C 연산자
  우선순위상 `+`가 `?:`보다 먼저 묶인다. 그래서 조건이 항상 truthy가 되어 늘 `ff=-10`이고, PFEARS 플레이어는
  사실상 매 라운드 무조건 도주한다. 명백한 버그다. `flee.ts`는 삼항을 괄호로 묶어(`... + (class===PALADIN ? -10 : 0)`)
  hp 비율, 건강, 팔라딘 보정이 실제로 도주 확률에 반영되게 고쳤다(정수 나눗셈은 유지).
- **PFEARS 도망 문구 없음**: 오라클 `flee()`는 PFEARS면 성공 시 "당신은 겁에 질린듯 얼굴이 창백하게 변해 도망을
  갑니다!"를 더 출력한다(command7.c:96-99). 포트는 수동·자동 모두 이 문구를 내지 않는다. 플레이어에게 공포를 거는
  프로덕션 경로가 없어 지금은 관찰되지 않는다.
- **새로 활성화된 도착 방의 같은 틱 행동 없음**: 오라클은 자동 도주 뒤 `cp = first_active`로 활성 목록을 처음부터
  다시 돌아, 도망으로 새로 활성화된 도착 방의 몬스터도 같은 패스에 행동할 수 있다. 포트는 creatureTick 순회 구조를
  바꾸지 않아 그 몬스터는 다음 틱부터 행동한다([movement-rooms.md](movement-rooms.md) §도망 경로).
- **cp 미초기화 버그는 재현하지 않음**: 오라클 `die_crt`의 그룹킬 판정 변수 `cp`는 선언만 하고 할당하지 않은
  포인터 버그다. `distributeCreatureDeath`는 이를 재현하지 않고 `contributors.length >= 2`(기여자 2명 이상)로
  결정적으로 대체한다.
- **독 공식 단일화**: 오라클의 harm-room 변형(`mrand(1,4)`)을 줄여, `resolvePlayerDot`은 어느 분기든
  `MAX(1, rng(1, trunc(hpmax/5)) - con)` 공식 하나를 쓴다.
- **성향 페널티는 기여자마다 적용**: `distributeCreatureDeath`는 오라클 `die_crt` 루프 내부와 똑같이
  alignment 페널티를 살해자 1인이 아니라 기여자마다 적용한다. 실제 동작(behavioral truth)을 따랐다.
- **breath-replace(additive 아님)**: 브레스가 발동하면 breath 데미지가 normal melee를 **대체**한다(`??`
  lazy). `monsterDamage`는 breath가 발동하지 않았을 때만 굴린다.
- **aggro 레벨 게이트 통일**: 오라클 `low_piety_alg`에는 레벨 게이트를 weight-sum 패스에만 적용하고 pick
  패스에서는 빠뜨리는 two-pass desync 버그가 있다. `selectAggroTarget`은 eligible set을 1회만 계산하고
  weight-sum과 pick 모두 이 집합에서 파생한다.
- **선공 연결의 알려진 차이(#195)**:
  - **성향형 선공(D2)**: MGAGGR(선인만)·MEAGGR(악인만) 필터는 오라클 임계값(±100)을 그대로 둔다. `alignment`가
    `-1000..+1000` 스칼라이고 몬스터 처치로 쌓이므로(위 PALADIN 성향 보정 문단), MAGGRE 없이 이 플래그만 가진
    12종은 MGAGGR이면 성향 ≥100, MEAGGR이면 성향 ≤-100인 플레이어를 표적으로 고른다. 성향 0인 신규 캐릭터는 표적이 되지 않는다.
  - **방에 없는 적(D4)**: 오라클은 첫 적만 보고 방에 없으면 지우거나(`del_enm_crt`) 목록 끝으로 돌린 뒤
    (`end_enm_crt`) 같은 tick에 선공 블록으로 내려간다(`update.c:334-343`). 포트는 present 적이 하나도 없을 때만
    선공하고 적 항목을 지우거나 돌리지 않는다. 첫 적만 방에 없고 다른 적이 방에 있으면 오라클은 그 tick에 선공을
    시도하지만, 포트는 방에 있는 적과 라운드를 진행한다.
  - **후보 순서(D5)**: 오라클 `first_ply`는 이름 순 정렬 목록이다(`room.c` `add_ply_rom`). 포트는 `occupants`
    입장 순서다. 가중 랜덤 분포는 같지만 같은 굴림 값이 다른 플레이어를 가리킬 수 있다.
  - **선공 후 첫 공격 시점(D6)**: 오라클은 선공 때 `LT_ATTCK`를 0으로 초기화해 다음 tick에 바로 때린다. 포트는
    몬스터 행동 주기(`nextActionAt`, 민첩 기반 2~3초)를 그대로 따르므로 첫 공격이 최대 2~3초 늦다. `combatTick`이
    `nextActionAt`을 건드리지 않는 계약 때문이다.
  - **은신·투명 필터 입력(D7)**: PHIDDN·PDMINV는 `hidden`·`dmInvisible` 필드에서
    `composeCharacterFlags`가 파생하므로 필터가 실효한다. `hidden`은 숨어 명령(#247)이 켜므로 숨은 플레이어는 선공 후보에서 빠지고,
    `dmInvisible`을 켜는 명령은 아직 없어 현재 플레이어에게는 꺼져 있다
    ([character-flags.md](character-flags.md)). PINVIS는 `buffs`의 활성 SINVIS에서 파생되므로, 저장된 활성 투명 버프가 있는 플레이어는
    MDINVI 없는 몬스터의 후보에서 빠진다. 후보 flags는 진입 때 조립한 전투상태 스냅샷이 아니라 선공 tick 시각에
    `composeCharacterFlags`로 다시 합성한 값(`currentFlags` seam)이라, 버프가 만료된 뒤 첫 행동 tick부터 다시 후보가 된다. 플레이 중 투명 버프를 거는 라이브 경로는 은둔법 시전(#229, [magic.md](magic.md) §버프 주문 경로)이다. 아이템 delivery 경로는 아직 없다. 투명을 푸는 공격 주문·근접 공격이 해제하면 등록 전투상태의 flags를 다시 조립하므로 다음 선공 판정부터 후보가 된다.
- **기여자 기준 divergence(오라클보다 좁음)**: 오라클 분배 루프의 게이트는 `find_who(ep->enemy)`다. 즉 그 자리에
  있는지(present)만 보고 데미지는 보지 않는다. 그래서 present인 0-데미지 적도 exp(버림 후 0), 성향 페널티,
  groupkill 카운트를 받는다. 이 포트는 기여자를 `damage > 0`으로 좁혀 그런 적을 뺀다. 즉 awards, groupkill,
  alignment가 present 기준이 아니라 damage 기준으로 게이팅된다. 라이브 조립에서도 이 기준을 그대로 쓴다.
  present 기준으로의 재검토는 열려 있다.
- **플레이어 사망 시 적대 해제 범위는 오라클과 같다**: 죽인 몬스터 하나에서만 적 항목과 누적 피해를 함께
  지운다(`creature.c:400-413`). 같은 방의 다른 몬스터는 사망자를 계속 적으로 기억한다 — 부활한 플레이어가 그
  방에 돌아오면 다시 공격하고, 그 몬스터를 잡으면 사망 전 누적 피해가 보상에 포함된다. 죽인 몬스터를 다시 잡으면
  보상은 부활 이후 피해만으로 계산된다.
- **PvP 출력은 한 줄 요약(의도된 차이)**: 원본은 사람 대상 공격마다 문장을 낸다(대상 "%M%j 당신을 공격합니다!"·"당신은 %M에게서 %d 만큼의 피해를 입었습니다.", 방 "%M%j %M%j 공격합니다!", 공격자 "당신은 %M%j 죽였습니다." 등, 다중공격은 타격마다). 포트는 `combat:pvpAttacked`·`combat:pvpReceived`·`combat:pvpObserved`를 기존 근접 전투 이벤트(`combat:attacked`·`combat:observed`·`combat:round`)와 같은 `<행위자> → <대상>` 한 줄 요약으로 그린다. 로그의 전투 줄 표기를 하나로 맞추고 타격별 문장과 집계 한 줄의 대응 문제를 피하려는 것이다.
- **체력 막대의 자리(의도된 차이)**: 원본은 피해 문장과 처치 문장 사이에 그린다. 포트는 결과가 한 줄 요약이라 문장 끝에 붙인다. 자신에게 건 공격 주문과 독약의 막대(magic1.c:1000, :1006)는 그리지 않는다. 자기 체력은 화면에 늘 보인다.
- **피해자 3인칭 문장 생략(의도된 차이)**: 원본은 피해자가 `broadcast_rom`의 3인칭 문장(치명타·무기 떨굼·피해)과 2인칭 문장을 모두 받는다. 포트의 피해자 이벤트는 `attacks[]`에 치명타·떨굼·피해량을 모두 싣고 요약 한 줄(`피격 N`·`피격 빗나감`·`무기 떨굼`·`사망`)로 대신한다. 관찰자(`broadcast_rom2`)는 공격자·피해자를 제외한다.
- **은신·투명 해제 위치**: 사람 지목 공격은 PvP 게이트 앞에서 은신·투명이 풀리고 기본 쿨다운이 소모된다(원본 :130-145 → :175-201 순서). 자기·짧은 질의 거부는 그 앞이라 해제·쿨다운이 없다.
- **세션 종결 시 적대 정리 시점(오라클보다 이르다)**: 오라클 `clear_enm_crt`는 활성 몬스터만 돌고, 비활성 방의
  몬스터는 다음 활성화 때 지연 삭제(`update.c:337-341`)로 정리된다. 그래서 오라클에서는 지연 삭제 전에 다시
  접속하면 비활성 방 몬스터의 적 항목이 유지된다. 이 포트는 종결 시점에 모든 방에서 지우므로 그 경우에만 결과가
  다르다. 지연 삭제와 `end_enm_crt`(표적이 다른 방에 있으면 적 목록 끝으로 재배치)는 표적 선정 순서를 바꾸는
  변경이라 이식하지 않았다.
- **사망 취소 상태는 health-pulse 재생이 해소한다**: 반격으로 몬스터가 죽어 사망이 취소된 플레이어는
  HP<1인 채 생존하고, 문서에는 `applyVitals`가 0으로 맞춰 저장한다. health-pulse 분기 A가 입력 hp를 `applyVitals`로
  0에 맞춘 값에서 재생하므로(#189) 다음 pulse부터 hp가 회복된다. 이후 표적이 된 라운드에서 근접이 명중해 사망 seam이
  실행되는 경로도 그대로 남는다.
- **골드 드롭 표현**: 별도 room 필드 없이 골드를 `ItemInstance(value=금액)`로 만들어 `room.items[]`에
  떨어뜨린다(`RoomNode.items`의 실제 원소 타입은 `ObjectInstance`가 아니라 `ItemInstance`다). roomState
  스키마는 넓히지 않는다. 형태는 오라클 `load_obj(0)`의 템플릿 0(`동전`)을 미러한다 — type 10(MONEY),
  keys `GOLD_DROP_KEYS`(`동전`·`돈`·`금`), flags `GOLD_DROP_FLAGS`(`0800000000000000`)는 `deathDistribution.ts`
  상수이고 `data/world/objects.json` id 0과 교차 테스트로 맞춘다. 이름 `"%d냥"`, value=금액이다. id
  `${dead.instanceId}:gold`는 몬스터 instanceId가 방별 단조 발급(사망·제거 후에도 재사용하지 않음)이라 프로세스
  안에서 유일하다. 줍기 제거는 id가 아니라 참조 동일성으로 한다. 몬스터 소지품(`<instanceId>:i<n>`)도 같은 근거로 금화 id와
  겹치지 않는다(#225).
- **rng 순서 divergence(inert)**: 특수공격 게이트 순서(MBRETH→breath|drain→MPOISS→MDISEA→MBLNDR→
  MDISIT)는 오라클과 정확히 같다. 다만 `monsterDamage`(melee)는 오라클처럼 중간에 굴리지 않고, `??` 지연
  때문에 post-status 게이트 **뒤**에 굴린다. status 게이트가 melee 값과 무관하므로 동작에는 영향이 없다(behaviorally inert).

### 무기 떨굼

플레이어가 공격 실수로 무기를 떨어뜨리면 그 순간 착용이 풀리고, 다시 무장할 때까지 맨손으로 싸운다(command5.c:302-313).
`공격` 명령, 자동 반격, 사람 대상 공격에 똑같이 적용한다. 기습·맹공 같은 기술에는 원본처럼 떨굼이 없다. 떨굼 확률은 아래
"무기 숙련"의 표를 따른다.

**처리** — 타격 판정이 떨굼을 정하면 `resolveAttack`이 `ctx.dropWeapon(state)`를 부르고, `ws/weaponDrop.ts`가 다음 순서로 처리한다.

1. 라이브 문서에서 든 무기를 찾아 `equipped: false`, `slot: null`로 바꾼 새 문서를 만든다. 소지품 안의 위치는 그대로다.
2. 바뀐 소지품으로 `assemblePlayerCombatState`를 불러 THAC0를 구한다. 기존 조립과 같은 규칙이라 살기충전의 −3도 유지된다.
3. 라이브 문서를 등록하고, **같은 전투상태 객체**의 `weapon`을 `null`로, `thaco`를 새 값으로 바꾼다. 다중공격의 남은 타격부터 맨손의 피해·치명타·THAC0를 쓴다. `armor`는 원본처럼 다음 재조립 때 바뀐다.
4. 무기 문서에 `markObjectDirty`를 부른다. 다시 접속해도 벗은 상태가 유지된다.

바꿀 값을 모두 계산한 뒤 반영한다. 라이브 문서나 든 무기가 없거나 계산이 실패하면 오류를 기록하고, 무기를 든 채 전투를 계속하며 알림을 보내지 않는다. 저장 표시만 실패하면 이미 벗긴 상태를 유지하고 알림도 보낸다.

**알림** — `AttackOutcome.droppedWeapon`에 실린 무기 문서로 `inventory:updated`와 `combat:weaponDropped`를 만들어 떨어뜨린 본인에게만 보낸다. 관찰자와 상대는 `attacks[].weaponDropped`의 요약 문구로 안다.

| 경로 | 본인이 받는 순서 |
|---|---|
| `공격` 명령(몬스터) | `combat:attacked` → `inventory:updated` → `combat:weaponDropped` → `character:stats` |
| `공격` 명령(사람) | `combat:pvpAttacked` → `inventory:updated` → `combat:weaponDropped` → `character:stats` |
| 자동 반격 | `combat:round` → `inventory:updated{refresh: true}` → `combat:weaponDropped` → (체력·도력·경험치가 바뀌었으면) `character:stats` |

자동 반격의 알림은 같은 라운드에 죽어도 사망 알림보다 먼저 나간다. `refresh`는 본인 명령 없이 온 갱신이라는 표지이며, 화면이 떠 있는 오류 문구를 지우지 않게 한다([protocol-events.md](protocol-events.md)).

### 무기 숙련

도·검·봉·창·궁 다섯 칸의 누적값이다(원본 `proficiency[5]`, #396). 명중·피해·치명타·떨어뜨림과 `정보`의 무기사용능력이 읽고, 몬스터를 무기로 맞히거나 임무를 완료하면 오른다. 죽거나, 무사가 도망치거나, 백치술에 맞거나, 몬스터에게 경험치를 흡수당하면 줄어든다.

**저장과 시작값**: 누적값은 캐릭터 문서의 선택 필드 `weaponProficiency`에만 있다([persistence.md](persistence.md)). 읽는 곳은 모두 `combat/weaponProficiency.ts`의 `weaponProficiencyOf`를 거친다. 필드가 없으면 생성 때 고른 무기(`weapon` 1~5) 칸만 1024이고, 고른 무기도 없으면 모두 0이다(command1.c:290-298). 처음 오르거나 줄 때 시작값에서 바뀐 다섯 칸을 모두 쓴다. 덧셈은 `Number.MAX_SAFE_INTEGER`에서 멈춘다.

**환산**: `profic(class, 누적값)`이 직업별 임계표의 구간을 선형 보간해 0~100%로 바꾼다(player.c:1120-1194). 0번 칸은 0, 11번 칸은 모두 500000000이다.

| 직업 | 임계 1~10번 칸 |
|---|---|
| 검사·무적·초인·부운영자·운영자 | 768, 1024, 1440, 1910, 16000, 31214, 167000, 268488, 695000, 934808 |
| 권법가 | 1536, 2048, 2880, 3820, 32000, 62428, 334000, 536976, 1390000, 1869616 |
| 도둑·포졸 | 2304, 3072, 4320, 5730, 48000, 93642, 501000, 805464, 2085000, 2804424 |
| 불제자·무사·자객 | 3072, 4096, 5076, 7640, 64000, 124856, 668000, 1073952, 2780000, 3939232 |
| 도술사 | 5376, 7168, 10080, 13370, 112000, 218498, 1169000, 1879416, 4865000, 6543656 |

- 5076과 3939232는 다른 줄의 배수 관계에서 벗어나지만 원본 값이다. 골든 `oracle/fixtures/profic.json`이 표를 고정한다.
- 100%를 넘는 구간은 5억까지 109%로 오르고, 5억 이상은 110%다. 원본은 배열 밖을 읽는 정의되지 않은 동작이다.
- 시작값 1024는 검사 계열 20%, 권법가 6%, 도둑·포졸 4%, 자객·불제자·무사 3%, 도술사 1%다.

**읽는 자리**: 전투상태는 환산값(%)만 갖는다. `buildStatContext`가 든 무기 종류의 %를 싣고, 무기 서술자 `weapon.proficiency`가 같은 값을 받는다. `weapon.proficiencyIndex`는 그 칸 번호다. 맨손은 봉 숙련을 쓰며(player.c:1061) `bareHandProficiency`에 따로 둔다.

| 쓰임 | 식 |
|---|---|
| THAC0 | `trunc(% / 나눗수)`만큼 뺀다. 나눗수는 직업별 20·25·30·40이다(`proficDivisorOf`) |
| 무기 피해 | `trunc(% / 10)`을 더한다. 도술사·불제자와 맨손에는 없다 |
| 치명타 | `1d100 <= trunc(% / 나눗수)` |
| 떨어뜨림 | `1d100 <= 5 − trunc(% / 나눗수)`. 맨손에는 없다 |
| 기습·맹공 | THAC0로만 영향을 받는다 |

**성장**: 몬스터를 무기로 맞힌 타격마다 `min(trunc(m × 몬스터 경험치 / max(최대 체력, 1)), 몬스터 경험치)`를 든 무기의 칸에 더한다(command5.c:329-338). `m`은 남은 체력으로 자른 피해다. 식은 마법 영역 성장(`realmGrowthAmount`)과 같다.

- 공격 명령과 자동 반격은 `performStrike`가 원장을 쌓은 바로 뒤에 `growWeaponProficiency` seam으로 알린다. 다중공격은 타격마다 한 번이다.
- 기습·맹공은 `resolveAttack`을 거치지 않아 `executeCreatureMeleeSkill`이 `strikeCreature` 앞에서 알린다. `m`은 원장 값이다.
- 빗맞음, 떨어뜨린 타격, 맨손, 사람 대상, 교란, 차기, 대기 공유 기술에는 성장이 없다.
- 성장 문구는 원본에도 없어 만들지 않았다.
- 임무 완료는 다섯 칸에 각각 `floor(경험치/9)`를 더한다([quests.md](quests.md)).

**확정**: `ws/weaponGrowth.ts`의 `createWeaponGrowth`가 한 동기 구간에서 라이브 문서를 다시 읽어 더하고, 등록하고, 전투상태의 환산값을 고치고, 저장 표시를 한다. 조회와 계산도 격리해, 던지면 로그를 남기고 성장만 건너뛰며 라운드는 이어진다. 순서는 원본처럼 성장 → 사망 보상이다.

- 누적값을 전투상태에도 두면 되쓰기가 임무로 바뀐 값을 옛 값으로 덮을 수 있다. 그래서 문서만 단일 출처다. 사망 보상·라운드 되쓰기·도망·시전·임무는 모두 라이브 문서를 다시 읽고 자기 필드만 얹으므로 성장이 남는다.
- 전투상태는 **등록된 같은 객체**에 대입한다. 진행 중인 라운드가 그 객체를 쥐고 있기 때문이다. 든 무기의 칸과 오른 칸이 같을 때만 `weapon.proficiency`를, 봉 칸이 올랐을 때만 `bareHandProficiency`를 바꾼다.
- THAC0는 성장 때 다시 계산하지 않는다(원본과 같다). 다음 재조립 때 반영된다.
- 라운드 되쓰기는 HP·MP가 바뀐 사람만 다룬다. 맞지 않고 때리기만 한 사람이 빠지므로 저장 표시를 성장 쪽에서 한다. 저장 엔진이 캐릭터마다 마지막 스냅샷만 주기적으로 쓰므로 타격 수만큼 DB 쓰기가 늘지는 않는다.
- 등록이 실패하면 저장 표시도 하지 않는다. 예외는 기록하고 삼켜 라운드를 끊지 않는다.

**전투 수치 변화**: 숙련이 늘 0이던 때와 비교한 값이다. `p`는 `trunc(% / 나눗수)`다.

| p | THAC0 | 명중률(1d30) | 치명타 | 떨어뜨림 | 치명타·떨어뜨림의 기대 피해 |
|---|---|---|---|---|---|
| 0 | 0 | — | 0% | 5% | — |
| 1 | −1 | +3.3%p | 1% | 4% | +4.8% |
| 2 | −2 | +6.7%p | 2% | 3% | +9.5% |
| 3 | −3 | +10.0%p | 3% | 2% | +14.3% |
| 4 | −4 | +13.3%p | 4% | 1% | +19.0% |
| 5 | −5 | +16.7%p | 5% | 0% | +23.7% |

시작 무기를 든 새 검사는 THAC0 −1, 피해 +2, 치명타 1%, 떨어뜨림 4%다. 다른 직업의 시작값은 전투 수치를 바꾸지 않는다. 이미 THAC0 하한인 고레벨은 명중이 변하지 않는다. 사람 대상 공격도 같은 식으로 강해진다. 기대 피해는 치명타 배수를 평균 4.5배로 계산했고, 자동 치명타(OALCRT)·저주(OCURSE) 무기는 값이 다르다. 기습·맹공은 1d20이라 THAC0 1마다 5%p다.

결정과 근거는 아래 [Decisions](#decisions)의 "무기 숙련"에 있다.

**계획과 달라진 점**

| 계획 | 구현 | 까닭 |
|---|---|---|
| 맨손의 떨어뜨림도 봉 숙련으로 판정한다 | 치명타만 봉 숙련을 쓴다 | 원본도 맨손은 떨어뜨리지 않는다(command5.c:302-303) |
| 새 파일은 400줄 미만 | 골든 `profic.json`은 2027줄 | 직업 12 × 24사례를 담은 생성 데이터다 |

**하향**: 죽거나, 무사가 도망치거나, 백치술에 맞거나, 몬스터에게 경험치를 흡수당하면 무기 다섯 칸과 마법 영역 네 칸이 함께 줄어든다(#396). 식은 `progression/proficiencyLoss.ts`의 순수 함수 둘이고, 줄일 양만 다르다.

| 함수 | 줄일 양 | 부르는 자리 | 원본 |
|---|---|---|---|
| `lowerProficiency(character, lostExp)` | `min(잃은 경험치, 아홉 칸 합)` | 레벨 21 이상 무사의 도망(`ws/handlers/flee.ts` `persistChange`), 사람이 맞은 백치술(`magic/debuffPlayerEffects.ts`), 몬스터의 경험치 흡수(`ws/experienceDrain.ts`) | command10.c:324-372 |
| `lowerProficiencyOnDeath(character)` | `max(0, 아홉 칸 합 − 손실 뒤 경험치 − 1024)` | 플레이어 사망(`progression/death.ts` `applyPlayerDeath`) | creature.c:415-454 |

- **나누는 방식**: 남은 양이 9보다 크고 직전 회차에 바닥난 칸이 9개 미만인 동안, 도·검·봉·창·궁·땅·바람·불·물 순서로 `trunc(남은 양/(9−n))`을 뺀다. `n`은 칸 번호 0~8이다. 음수가 된 칸은 0으로 두고 모자란 만큼 남은 양에 돌려놓는다. 끝나면 가장 큰 무기 칸(같으면 앞 칸)을 1024 이상으로 올린다. 이 하한은 줄일 양이 0이어도 적용된다.
- **그대로인 문서**: 아홉 칸이 바뀌지 않으면 같은 참조를 돌려주므로 `weaponProficiency`가 새로 생기지 않는다. 잃은 경험치가 0인 도망·백치술·흡수는 아무것도 바꾸지 않는다.
- **사망**: 몬스터·상태이상·사람 가운데 무엇에 죽어도 줄어든다. 사람에게 죽으면 경험치는 그대로이고 숙련만 줄어든다. 레벨 하한으로 되끌어올린 경험치를 기준으로 센다. 죽은 방이 대련장(RSUVIV)이면 `survivalRoom`으로 숙련 손실만 건너뛴다. 전쟁 상대에게 죽어도 같다([family-guild.md](family-guild.md) §전쟁). 같은 라운드에 오른 숙련은 먼저 라이브 문서에 확정되므로 오른 값에서 줄어든다. 전투상태는 부활 문서로 다시 조립된다.
- **도망**: 통과와 되돌아옴, 명령과 자동 도주가 같다. 줄일 양은 재조회한 문서에서 실제로 뺀 경험치다. 전투상태를 다시 조립하지 않으므로, 숙련이 바뀌었으면 `combat/proficiencySync.ts`의 `syncProficiency`가 등록된 같은 객체에 든 무기 환산값·`bareHandProficiency`·`realm`을 대입한다. THAC0는 다음 재조립 때 바뀐다(원본도 `lower_prof` 뒤에 `compute_thaco`를 부르지 않는다).
- **백치술**: 맞은 사람만 줄어든다. 되쓰기가 전투상태를 다시 조립한다. 몬스터 대상은 숙련을 읽는 곳이 없어 줄이지 않는다.
- **경험치 흡수**: 실제로 뺀 경험치만큼 줄어든다(update.c:434). 도망처럼 전투상태를 다시 조립하지 않고 `syncProficiency`로 맞춘다. 순서는 위 "경험치 흡수의 적용"에 있다.
- **알림**: 원본처럼 줄었다는 문구가 없다. `정보`에서 보인다.

| 상황 | 전 (무기 5 / 영역 4) | 후 |
|---|---|---|
| 검사, 숙련 100만, 사망 뒤 경험치 933,334 | 1000000,0,0,0,0 / 0,0,0,0 | 934367,0,0,0,0 / 0,0,0,0 |
| 도술사, 영역 500만, 사망 뒤 경험치 100만 | 1024,0,0,0,0 / 0,0,5000000,0 | 1024,0,0,0,0 / 0,0,1001032,0 |
| 직업 전환 뒤 사망, 경험치 140만 | 500000,20000,0,0,0 / 0,0,3000000,0 | 78212,0,0,0,0 / 0,0,1322818,0 |
| 무사 도망, 경험치 60 손실 | 100000,1000,0,0,0 / 500,0,0,20000 | 99994,994,0,0,0 / 488,0,0,19964 |
| 백치술, 경험치 5000 손실 | 100000,1000,0,0,0 / 500,0,0,20000 | 99445,445,0,0,0 / 0,0,0,16610 |
| 잃은 경험치 9 | 100000,1000,0,0,0 / 500,0,0,20000 | 그대로 |
| 아홉 칸이 모두 0인 캐릭터의 사망 | 0,0,0,0,0 / 0,0,0,0 | 1024,0,0,0,0 / 0,0,0,0 |

싸워서 얻은 경험치를 쓰지 않은 캐릭터는 숙련 합이 경험치와 비슷해 사망 손실도 경험치 손실과 비슷하다. 직업 전환·향상으로 경험치를 쓴 캐릭터와, 경험치가 0부터 다시 시작하는 무적 승급 캐릭터는 첫 사망에서 숙련을 크게 잃는다. 원본 규칙이라 완화하지 않으며, 줄어든 값은 되돌릴 수 없다. 골든 `oracle/fixtures/proficiencyLoss.json`이 식을 고정한다.

본인 대상 백치술(magic7.c:474)은 이식되지 않았다.

### 알려진 차이·후속(#189)

- **OQ1 — 첫 pulse 시점(오라클 확인 결과)**: 포트는 `INITIAL_HEAL_INTERVAL_SEC=5`를 쓰고 1Hz로 평가하며, 도래 판정이
  `now > lastAt + interval`(엄격 비교)이라 첫 pulse는 최초 관측 후 6초에 실행된다. 오라클은 신규 캐릭터가 `zero()`
  (command1.c:217) 뒤 `init_ply`(player.c:92, 121-126)로 `LT_HEALS={ltime:t, interval:0}`에서 시작하고, 기존 캐릭터는
  저장된 잔여 대기를 이어받는다. 평가는 진입 시 `init_ply`의 `update_ply`(player.c:219 — 재생 조건 `t > LT(...)`는
  엄격 비교라 같은 초면 거짓이고 초 경계를 넘었으면 통과할 수 있다, player.c:587), `update_users` 20초 정기 호출
  (update.c:49-50), 종료 경로(command5.c:1093, player.c:325)에서 일어나 포트의 1Hz 평가와 다르다. 상수 일치는 재생
  주기 일치와 함께 다룰 후속이며 담당 이슈 미등록이다. 첫 간격은 서버를 시작한 뒤 처음 보는 캐릭터에게만 쓰인다. 다시
  로그인하면 원본처럼 남은 일정을 잇는다(#429). 원본과 달리 나가 있는 동안에도 시각이 흐르고, 일정을 메모리에만 두므로
  서버를 다시 시작하면 처음부터 잡힌다.
- **OQ2 — statusEffects 와이어 미노출(유보)**: `character:stats`는 자원·레벨·경험치·능력치·금화를 싣지만 `statusEffects`는
  클라이언트에 보내지 않는다. 클라이언트 표시 요구가 생기면 그때 결정한다. 지금은 hp·mp 변화로만 관측한다.
- **OQ3 — 오프너 수집기(결정)**: 오프너 처치 기여자 통지는 tick 수집기와 **분리한 오프너 전용 인스턴스**로 한다
  (위 "프로덕션 연결").
- **사망 래치 시점**: 토픽 스펙 §3.2의 "클램프 전 raw hp<1" 문구보다 구체화해, 피해 직후 체크포인트(오라클 `die`
  지점)에서 래치한다. 사망 이후의 질병 피해·쿨다운·위험방 말단은 평가하지 않는다.
- **실명 부여 라운드의 반격 쿨다운**: 부여 전 flags로 계산한다(스펙상 "다음 라운드부터" 적용).
- **write-behind 위험 창**: health-pulse는 5초 주기 반복 writer라 field-ownership 위험 창이 상시화된다(Non-goal).
  hp·mp·statusEffects가 하나도 바뀌지 않은 pulse(풀피 분기 A 등)는 등록·영속 마킹을 생략해 창을 좁힌다.
  상태 부여도 이미 무기한으로 걸린 마커는 재부여하지 않고, 새로 건 마커가 없으면 재조립·마킹을 하지 않는다.
- **해독 주문 라이브 미연결 — 실명은 현재 영구**: 무기한 상태의 해제 경로는 해독 주문(`magic/instantEffects.ts`의
  SCUREP·SRMDIS·SRMBLD)과 사망뿐이다. 그런데 플레이어 주문 시전 핸들러가 `ws/handlers/`에 없어 해독 주문이
  라이브에 연결돼 있지 않다. 따라서 지금은 독·질병이 사망으로만 풀리고, 실명(사망 시 유지, D4)은 재접속·사망
  뒤에도 영구로 남는다. 오라클 `F_SET` 동작(D3)은 유지하고, 해독 주문 라이브 연결은 후속 토픽으로 넘긴다.

## 관련 문서

- 오라클: `docs/notes/game-analysis-20260625/a5-combat.md` §5~7·§9
- 의존 스펙: [stats-core.md](stats-core.md)(파생 thaco/AC·테이블·hp 상한) · [creature-spawn.md](creature-spawn.md)(활성 집합·`onCombatTick`/`onCreatureDeath` seam·`CreatureInstance`) · [persistence.md](persistence.md)(`characterSchema` 영속 필드·`statusEffects` v4) · [runtime-foundation.md](runtime-foundation.md)(1Hz `WorldClock`) · [progression.md](progression.md)(`applyPlayerDeath`·`regenVitals` — health-pulse 분기 A가 소비)
- 이력: #189가 플레이어 재생·특수공격 상태 부여·DoT를 연결했다. 몬스터 길막·추적(#200)은 길막(MBLOCK)이 원본에서 도달 불가로 확인돼 이식하지 않기로 닫혔다.
- 후속: 플레이어 대상 공포(PFEARS) 부여 · DM 투명(PDMINV) 수신자별 가시성 필터(#533 트랙, 광원·실명 방 표시 게이트는 #129 완료)·tick 관찰자 문장·무기 파손 문장(방 전파에는 없다) · 별도 후속 이슈(미발행, 장비용해·마모 substrate) · [magic.md](magic.md)(마법 코어 — `castSpell`·`fireDeath` seam 소비)

## Decisions

PvP 게이트 개방(#248, `pvp-gate-opening`)의 결정이다.

| Decision | Rationale |
|----------|-----------|
| D1 범위: 근접 공격(combat:attack)의 사람 대상만 연다. 공격 주문·디버프·백스탭·후려치기 계열은 거부 유지(공격 주문·디버프는 이후 pvp-spell-debuff-opening이 열었다 — 위 PvP 규칙표) | 이슈 작업 3항목이 근접 경로다. 공격 주문 PvP 게이트는 원본이 다르다(magic1.c:1048-1079 — level 조건 없음, 저레벨→고레벨 차단 `(lv+3)/4<4 ∧ >5`, 문구 "이 방에선 전투가 금지되있습니다."·"미안하지만 당신은 선합니다.") — 묶으면 PR이 두 배가 된다 |
| D2 check_war 값: checkWar(a, b, atWar = 0) 순수 이식, 지금 전쟁은 호출자가 넘긴다. InitiateContext 기본값은 true | 기본값 `false`는 "서로 전쟁 중"이라 패거리원끼리 동의 없이 공격된다 |
| D3 자기·짧은 질의: 사람 해석 뒤 victimId === attackerId 또는 질의 EUC-KR 바이트 < 2면 not-found, 은신·쿨다운 불변 | 원본 `attack`(command5.c:79)이 `attack_crt` 진입 전에 끊는다. name-matching.md가 이 조건을 attack 소비처 몫으로 남겨 두었다 |
| D4 해제·쿨다운 위치: 은신·투명 해제와 기본 쿨다운 소모는 PvP 게이트 앞, +3은 통과 뒤 | 원본 :130-145 → :175-201 순서. 기존 known divergence(사람 지목 시 은신 유지)를 없앤다 |
| D5 DM 대상 피해: 사람 대상만 class >= DM → n = 0 뒤 max(1, n) | 원본 :264-266. 몬스터에 적용하면 실데이터 1종의 PvE 결과가 바뀌어 범위 밖이다 |
| D6 피해자 전투상태: 등록 상태가 없으면 internal, 있으면 공격 직전 refreshCombatState로 재조립 | 상태 등록·제거는 진입 래퍼 몫이다. 재조립하지 않으면 물약으로 바꾼 PCHAOS·벗은 장비 armor가 스냅샷에 남아 게이트·명중이 옛 값을 본다 |
| D7 피해자 즉시 되쓰기: 생존 피해자의 hp를 즉시 라이브 문서에 되쓰고 마킹·stats 통지 | 공격자 되쓰기와 같은 규칙. 다음 pulse까지 미루면 피해자 화면이 맞은 사실을 모르고, 그사이 종료되면 피해가 영속되지 않는다 |
| D8 PvP 사망 seam: 별도 firePvpDeath(dead, room, now, killerId), 기존 firePlayerDeath 시그니처 불변 | `killer`를 유니온으로 넓히면 `killer === undefined ? 'player' : 'creature'` 판정이 플레이어 처치자를 몬스터 원인으로 읽고 타입 검사도 통과한다. 분리하면 `notifyPlayerDeath`에 클로저로 꽂을 수 있어 그 파일을 고치지 않는다 |
| D9 PvP 사망 규칙: 경험치 무손실(숙련은 줄어든다, creature.c:415-454), hp 풀, mp = max(mp, trunc(유효 최대 mp/10)), 장비 전부 바닥(RSUVIV면 유지), 처치자 보상·LT_PLYKL 없음 | creature.c:378·405-413·461-462·485-487. `LT_PLYKL`은 읽는 곳이 없다 |
| D10 사망 통지 순서: 사망 갈래는 공격자 이벤트를 먼저 push하고 notifyPlayerDeath를 부른 뒤 반환 없음 | 반환 이벤트는 핸들러 종료 뒤 송신되어(router.ts) 공격자가 피해자 퇴장을 처치 문구보다 먼저 보게 된다 |
| D11 사망 seam 실행 시점: initiateAttack에는 기록 클로저를 넘기고, 피해자·관찰자 통지 뒤 실제 seam을 부른다 | 피해자·관찰자가 타격 결과(`died`)를 퇴장·부활 알림보다 먼저 받아야 한다. 사람 대상 분기는 `fireDeath` 직후 반환해 지연이 관측되지 않고, `combat/`의 `fireDeath` 계약(주문 공유)을 바꾸지 않는다 |
| D12 와이어 형태: 새 variant 3개(pvpAttacked·pvpReceived·pvpObserved), 기존 combat:attacked·combat:observed 불변 | 기존 이벤트의 대상 필드는 몬스터 `instanceId`가 계약이다. 유니온으로 넓히면 소비처 전부가 바뀐다. 본인·피해자·관찰자를 타입으로 나누는 것은 `combat:observed` 선례다 |
| D13 관찰자 수신 범위: 공격자·피해자 제외, subjectIds로 피해자를 못 보는 관찰자 제외 | 원본 `broadcast_rom2`(공격자·대상 제외)와 포트 투명 필터 관례. 원본 `broadcast_rom` 문장을 피해자도 받던 부분은 피해자 전용 이벤트의 `attacks[]`가 같은 정보를 싣는다 |
| D14 조립 위치: ws/pvpWiring.ts + assembleCombatCommands 한 줄, liveWorldWiring.ts 불변 | wiring이 800줄 상한에 닿았다. `assembleCombatCommands`가 이미 `moveDeps`·`deathSeams`를 받는다 |
| D15 PROTOCOL_VERSION: develop의 현재 값보다 하나 올린다(41) | 서버 이벤트 유니온에 세 갈래가 생긴다. 진행 중인 다른 토픽과 충돌하면 나중에 병합하는 쪽이 한 번 더 올린다 |
| D17 클라이언트 출력 형식: 세 이벤트 모두 한 줄 요약. 원본 문장은 쓰지 않는다 | 전투 로그 패널의 근접 전투 이벤트(`combat:attacked`·`combat:observed`·`combat:round`)가 모두 요약 형식이다. 원본 문장을 섞으면 같은 패널에서 표기가 갈리고, 타격별 문장과 집계 한 줄이 대응하지 않는다 |
| D18 사망 갈래 실패 순서: 공격자 재조회(internal)·송신 실패와 무관하게 피해자 notifyPlayerDeath를 항상 실행 | 피해자 HP는 이미 1 미만이다. seam을 건너뛰면 사망 처리 없이 방에 남는다. 관찰자 전송의 "공격자 쪽 실패가 방 갱신을 막지 않는다"와 같은 원칙이다 |
| P1 wireAttackSchema 위치: protocol/wireAttack.ts로 옮기고 events.ts가 import 뒤 다시 export | `pvpEvents.ts`와 `events.ts`가 서로 import하면 순환이 되어 모듈 최상위 `z.array(wireAttackSchema)`가 초기화 전 바인딩을 읽을 수 있다 |
| P2 eucKrByteLength 위치: world/eucKrByteLength.ts 별도 파일 | 병렬 토픽이 `roomTargetResolvers.ts`를 고치므로 같은 디렉토리의 별도 파일로 두어 충돌을 피한다 |
| P5 PvP 타격의 원장: createDamageLedger()로 만든 일회용 원장을 넘긴다 | `resolveAttack`은 플레이어 대상 원장을 누적하지 않는다. `deps.ledgers.for(victimId)`를 쓰면 몬스터 원장 라우터에 피해자 id로 빈 항목이 남는다 |
| P6 firePvpDeath 구현: firePlayerDeathImpl의 준비·확정 함수에 PvP 모드 인자를 더한다. 바닥 투입 줄은 건드리지 않는다 | 병렬 토픽이 같은 바닥 투입 줄을 바꾸므로 그 줄을 고치지 않아야 병합 충돌이 작다 |
| P7 checkWar의 atWar 인코딩: 원본 AT_WAR 정수(family1 * 16 + family2, 0이면 전쟁 없음) | command12.c:436-437이 `AT_WAR/16`·`AT_WAR%16`으로 두 패거리를 꺼낸다. 패거리 번호가 15까지라 넘치지 않는다 |

성향 스칼라 범위(#123, `alignment-scalar-range`)의 결정이다.

| Decision | Rationale |
|----------|-----------|
| 성향 D1 값 범위: `-1000..+1000`, 스키마에 `.min(-1000).max(1000)`(`ALIGNMENT_MIN`·`ALIGNMENT_MAX`) | 원본 클램프(creature.c:306-309)가 유일한 쓰기 규칙의 범위다. 범위 밖 값은 적립 버그이므로 저장 전에 드러나야 한다. DM `*set`(dm3.c:165)은 클램프 없이 int16을 쓰지만 포트에 없다 |
| 성향 D2 중립값: 0 | 원본 생성은 구조체를 0으로 채운다(command1.c:217). 신규 캐릭터와 dev 시드 모두 0에서 출발한다 |
| 성향 D3 기존 1\|2 마이그레이션: v8 backfill(`backfillCharacterV8`)이 v7 이하 문서의 `alignment`를 무조건 0으로 되돌린다 | v7 이하의 값은 전부 생성 선택 코드나 sentinel이었다(처치 적립이 꺼져 있었다). 조건부로 두면 1·2가 스칼라로 오인된다. 0은 옛 스키마에서도 유효해 되돌린 코드도 v8 문서를 parse한다 |
| 성향 D4 기존 "악"(2) 캐릭터의 `chaos`: backfill이 켜지 않는다(기존 값 유지) | 옛 생성 화면에는 PvP 동의 안내가 없었다. 그 선택을 `chaos`로 옮기면 본인 동의 없이 PvP 대상이 된다. 원하면 물약으로 켤 수 있다 |
| 성향 D5 생성 선택 필드 이름: 만들기 명령과 `CreateCharacterInput`의 `alignment`를 유지하고 JSDoc으로 의미(PCHAOS 동의 선택)를 적는다 | 와이어 필드라 이름을 바꾸면 `PROTOCOL_VERSION`이 오르고, 이득은 문서뿐이다 |
| 성향 D6 전투상태 반영: 등록 전투상태의 `alignment`를 사망 seam이 같은 객체에 in-place 대입한다(`syncCombatAlignment`, 가변 carve-out) | 원본은 매 판정에 `ply->alignment`를 읽는다. 새 객체로 교체하면 호출자가 쥔 옛 참조의 `nextAttackAt`·`hpCurrent` 갱신이 유실된다(`attack.ts:389`). 처치는 flags를 바꾸지 않아 `refreshCombatState`가 필요 없다 |
| 성향 D7 처치 적립 순서·원자성: 경험치와 같은 적립 문서·같은 `register`·같은 `markCharacterDirty`로 확정한다 | 원본은 같은 루프에서 경험치와 성향을 함께 바꾼다(creature.c:300-309). `register` 실패 시 둘 다 미적용인 #197 규칙을 그대로 받는다 |
| 성향 D8 조립: `PlayerDeathDeps.combatRegistry`를 `get \| register`로 넓혀 재사용하고 `liveWorldWiring.ts`는 바꾸지 않는다 | 프로덕션은 이미 같은 인스턴스를 넘긴다. 조립 파일을 키우지 않고 병행 토픽과의 충돌면을 없앤다 |
| 성향 D9 연마 성향 실패의 비법서 처리: 거부(아이템 잔류)를 유지하고 원본의 바닥 이동·화염 문구(magic1.c:314-316)는 후속으로 둔다 | 연마용 튕김 통지는 `item:bounced.action`에 `study`가 없어 와이어 변경이 필요하다. 게이트 판정 자체는 원본대로 동작한다 |
| 성향 D10 PALADIN 문구: 피해 보정만 동작하고 원본 문구(command5.c:271·275)는 후속으로 둔다 | 공격 결과 이벤트에 대응 필드가 없어 와이어 변경이 필요하다 |
| 성향 D11 클라이언트 안내 문구: 만들기 화면의 선함과 악함 아래에 원작의 동의 문구와 뜻이 같은 안내를 적는다 | "악함" 선택이 PCHAOS가 되므로 원본과 같은 동의를 받아야 한다. 그래서 기본값도 두지 않는다 |

무기 숙련(#396)의 결정이다.

| Decision | Rationale |
|----------|-----------|
| D1 저장 모양: 선택 필드 `weaponProficiency` 다섯 칸, 스키마 버전 유지 | `completedQuests` 선례. 기존 문서를 바꾸지 않고 읽는다. 칸 순서는 원본 배열과 와이어가 같다 |
| D2 시작값: 필드가 없으면 `weapon`으로 원본 생성값(한 칸 1024)을 계산한다. 레벨·경험치로 소급하지 않는다 | 원본에서 모든 캐릭터는 이 값으로 시작한다. 어떤 무기로 싸웠는지 기록이 없어 경험치를 나누면 지어낸 값이 된다 |
| D3 단일 출처: 누적값은 문서에만 두고 타격 직후 라이브 문서에 확정한다 | 사망 보상 경험치와 같은 경로라 되쓰기가 옛 값으로 덮지 않는다 |
| D4 맨손: 명중·치명타에 봉 숙련을 쓴다 | 원본 player.c:1061. 무기만 옮기면 봉에 익숙한 권법가의 맨손이 원본보다 약하다 |
| D5 종류가 4를 넘는 무기: 읽기와 쓰기 모두 `min(type, 4)` | 월드 데이터에 종류 6·7·8 무기가 있다. 원본은 쓸 때 궁으로 자르고, 피해 계산은 배열 밖을 읽고, 명중은 봉을 쓴다. 배열 밖 읽기는 옮길 수 없어 쓰기 규칙으로 통일한다 |
| D6 THAC0 갱신: 성장 때 바로 다시 계산하지 않는다 | 원본도 그렇다. 피해·치명타는 다음 타격부터 새 값이다 |
| D7 숙련 하향: 사망·무사 도망·사람이 맞은 백치술의 하향을 원본대로 넣고 완화하지 않는다. 마법 영역도 함께 줄인다 | 사용자 결정(2026-12-23). 경험치를 쓴 캐릭터의 큰 손실도 원본 동작이다. 아래 "숙련 하향" 표에 세부 결정이 있다 |
| D8 임무 몫의 소급: 이미 완료한 임무의 무기 몫은 주지 않는다 | 배포 간격이 짧고, 완료 번호로 다시 계산하는 코드는 한 번만 쓰인다 |
| D9 와이어: 그대로 두고 성장 알림을 만들지 않는다 | `info:result`에 자리가 이미 있고 원본에도 성장 문구가 없다 |
| D10 처치 임무: 이 작업에서는 뺐다 | 뒤에 따로 이식했다. 기준은 [`quests.md`](quests.md)다 |

숙련 하향(#396)의 결정이다.

| Decision | Rationale |
|----------|-----------|
| D1 전쟁 조건: 전쟁 상대에게 죽으면 대련장처럼 숙련을 줄이지 않는다 | 원본이 숙련과 장비에 같은 `check_war` 조건을 둔다(creature.c:405-517) |
| D2 대련장: RSUVIV 방의 사망에서는 숙련을 줄이지 않는다. 경험치 손실은 유지한다 | 원본이 숙련 블록에만 이 조건을 둔다 |
| D3 경험치 손실이 0인 도망·백치술·흡수: 아무것도 하지 않는다 | 원본은 이때도 가장 큰 무기 칸을 1024로 올리지만, 경험치가 0인 캐릭터에서만 생긴다. 도망은 되돌아왔고 손실이 없으면 저장하지 않는 규칙을 지킨다 |
| D4 레벨 유지와의 관계: 하한으로 되끌어올린 경험치를 기준으로 센다 | 원본도 경험치를 조정한 뒤 숙련을 센다. 레벨 강등은 옮기지 않았다 |
| D5 경험치 흡수: 실제로 뺀 경험치와 같은 양으로 줄인다 | 원본과 같다(update.c:434). 적용 자리는 아래 "경험치 흡수" 표에 있다 |
| D6 알림: 만들지 않는다 | 원본에도 없다 |
| D7 소급: 이 규칙이 생기기 전의 사망·도망은 소급하지 않는다 | 기록이 없다 |
| D8 몬스터 대상 백치술: 숙련을 줄이지 않는다 | 몬스터 숙련을 읽는 곳(MMAGIO 시전 확률)이 이식되지 않았다 |

경험치 흡수(#396)의 결정이다.

| Decision | Rationale |
|----------|-----------|
| D1 차감 자리: 라운드 통지기가 아니라 반격 앞의 전투 틱 seam에서 뺀다 | 통지기는 사망 처리 뒤에 돈다. 거기서 빼면 부활한 문서에서 빠져 사망 손실의 기준이 원본과 다르다 |
| D2 상한: 라이브 문서를 읽는 seam이 적용한다 | 전투상태에 경험치를 두면 경험치를 바꾸는 모든 곳이 두 값을 맞춰야 한다 |
| D3 통지: 본인은 `combat:round`의 필드로, 방은 새 이벤트로 알린다 | 본인은 라운드마다 요약을 받는다. 방의 다른 사람은 몬스터 라운드를 받지 않아 실을 곳이 없다 |
| D4 본인 문구: 원문 두 줄 대신 요약 조각 하나로 쓴다 | 몬스터 라운드는 이미 한 줄 요약이고, 양과 사실이 모두 남는다 |
| D5 저장 형식: 바꾸지 않는다 | 경험치·숙련·영역 필드가 이미 있다 |

재로그인 뒤 회복·주기 피해의 일정(#429)의 결정이다.

| Decision | Rationale |
|----------|-----------|
| D1 두는 곳: 처리기의 메모리에 두고 저장하지 않는다 | 세션을 넘기는 대기(#426)와 같다. 저장하면 문서 형식이 바뀐다. 서버를 다시 시작하면 처음부터 잡힌다 |
| D2 나가 있는 시간: 나가 있는 동안에도 시각이 흐른다 | 세션을 넘기는 대기(#426)와 같은 규칙이다. 원본은 멈추지만, 지난 일정을 첫 tick에 처리하므로 피해를 피하는 길은 되지 않는다. 회복도 한 번뿐이라 접속해 있을 때보다 늘지 않는다 |
| D3 지난 일정: 지우지 않고 남긴다 | 지우면 나갔다 들어오는 것으로 다시 미룰 수 있다 |
| D4 밀린 횟수: 한 번만 처리한다 | 원본도 들어올 때 한 번 평가해 시각이 지났을 때만 처리한다(`player.c:219`, `player.c:587`). 몰아서 처리하면 오래 쉰 사람이 들어오자마자 죽는다 |

무기 떨굼(#554)의 결정이다.

| Decision | Rationale |
|----------|-----------|
| 처리 시점: 떨어뜨린 순간 | 같은 라운드에 죽어도 무기가 소지품에 남는다(원본 순서) |
| 전투 상태: 같은 객체의 값을 바꾼다 | 진행 중인 라운드가 그 객체를 쥐고 있다 |
| 무기가 가는 곳: 소지품 | 원본 `add_obj_crt` |
| 알림: 원본 문장 한 줄 | 자동 반격은 `반격 불발`만 나와 알 수 없다 |
| 기존 요약 문구: 그대로 둔다 | 관찰자와 상대도 쓰는 문구다 |
| 대상의 체력 막대를 보이는 자리: 로그의 결과 줄 끝(#553) | 원본은 피해 문장과 함께 그린다. 줄이 늘지 않고 결과와 체력을 한눈에 본다. 한곳에 고정하면 싸우는 대상이 여럿일 때 무엇을 보일지, 싸움이 끝난 때를 어떻게 알지 새로 정해야 한다. 문장 가운데에 넣으면 좁은 화면에서 문장이 끊긴다 |
| 막대의 정확도: 칸 수와 색 단계만 보낸다(#553) | 원본은 숫자를 보이지 않는다. 숫자를 와이어에 실으면 화면에 안 그려도 알 수 있다 |
| 빗나간 공격의 막대: 그리지 않는다(#553) | 원본과 같다. 체력이 바뀌지 않았다 |
| 실명한 공격자의 막대: 막지 않는다(#553) | 원본의 `display_status`와 부르는 쪽 모두 실명을 보지 않는다. 직접 때려 얻은 결과라 `상태` 명령의 거부와 다르다 |
| 구경꾼과 피해자: 막대를 보내지 않는다(#553) | 원본은 공격자에게만 그린다 |
| 싸우지 않는 동안의 회복: 다음에 맞혔을 때 새 값으로 나온다(#553) | 원본과 같다. 그 사이에는 `상태` 명령으로 본다 |
| 사람 대상의 막대: 그린다(#553) | 원본은 대상 종류를 가리지 않는다 |
| 기습, 맹공, 교란, 혈도봉쇄의 막대: 그리지 않는다(#553) | 원본에서 `display_status`를 부르지 않는다. 이어지는 반격이나 공격이 맞으면 막대가 나온다 |
| 처치한 공격의 막대: 빈 막대를 그린다(#553) | 원본은 죽음을 처리하기 전에 그린다. "맞으면 막대가 있다"는 규칙도 예외 없이 지켜진다 |
| 막대를 읽어 주는 말: 짧은 이름 하나로 읽는다(#553) | 눈으로 보는 것과 같은 정보를 주되 기호를 하나씩 읽지 않게 한다 |
| `targetHealth`: 선택 필드가 아니라 `null`을 허용하는 필수 필드로 둔다(#553) | 조립에서 빠뜨리면 컴파일과 검증에서 드러난다 |
| 싸움 상태의 판정: 같은 방 몬스터의 적 목록으로 정한다(#559) | 원본 `ply_is_attacking`과 같다. 도망이 거부되는 때와 버튼이 어긋나지 않는다 |
| 싸움 상태를 보내는 방법: `world:room`에 싣지 않고 따로 보낸다(#559) | `world:room`은 방의 전원에게 가고 전투마다 오지 않는다. 본인의 상태는 본인에게만 보내는 편이 새지 않는다 |
| 싸움 상태가 바뀐 것을 아는 방법: 명령 뒤와 틱 끝에 견준다(#559) | 적 목록을 바꾸는 자리가 흩어져 있다. 견주면 앞으로 늘어나는 자리도 빠지지 않는다 |
| 싸움 상태의 늦어짐: 남이 바꾼 것은 최대 1초다(#559) | 몬스터의 행동도 1초 틱이다. 버튼이 1초 늦게 바뀌어도 잘못 누른 명령은 서버가 거부한다 |
| 보이지 않는 상대: 식별자를 빼고 `fighting`만 참으로 둔다(#559) | 도망 명령으로도 싸우는 중인지는 알 수 있다. 누구인지는 방 화면이 감추는 것이라 알리지 않는다 |
| 사람과의 싸움: 싸움 상태로 세지 않는다(#559) | 원본의 도망과 이동이 보지 않는다. 세면 `도망`을 눌러도 거부된다 |
| 싸움 상태의 상대: 이름 없이 식별자만 싣는다(#559) | 같은 이름의 번호는 화면이 방 정보로 붙인다. 두 곳에서 오면 어긋난다 |
