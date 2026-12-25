import type { CreatureInstance, ItemInstance, OwnedObject, RoomNode } from 'shared'
import { applyAlignmentDelta } from '../character/alignment.js'
import { composeCharacterFlags } from '../character/flags.js'
import { applyVitals } from '../combat/applyVitals.js'
import {
  assemblePlayerCombatState,
  toCarry,
  type CombatStateCarry,
} from '../combat/assemblePlayerCombatState.js'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import { forgetEnemy, type CreatureLedgers } from '../combat/creatureLedgers.js'
import type { ResolveContext } from '../combat/resolveAttack.js'
import {
  distributeCreatureDeath,
  type DeathAward,
  type DeathDistribution,
} from '../combat/deathDistribution.js'
import type { FirePlayerDeath } from '../combat/playerDeathSeam.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { syncProficiency } from '../combat/proficiencySync.js'
import type { FamilyWar } from '../family/familyWar.js'
import {
  applyDeathDropToInventory,
  planDeathEquipmentDrop,
  toDeathFloorItems,
} from '../items/deathDrop.js'
import { applyPlayerDeath, DEFAULT_REVIVE_ROOM } from '../progression/death.js'
import {
  applyKillQuest,
  selectKillQuestRecipient,
  type KillQuestOutcome,
  type KillQuestResult,
} from '../quest/killQuest.js'
import type { MarkObjectDeleted } from '../save/markObjectDeleted.js'
import type { MarkObjectDirty } from '../save/markObjectDirty.js'
import { hasFlag } from '../world/door.js'
import { RSUVIV } from '../world/moveGates.js'
import type { TryMoveDeps } from '../world/tryMove.js'
import type { MoveActor } from '../world/moveTypes.js'
import { onCreatureDeath, type CreatureDeathDeps } from '../world/creatureDeath.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { insertFloorItem } from '../world/nameOrder.js'
import { isWarDeath } from './familyWarDeath.js'
import { isolateCall, safeLogError, type SafeLogError } from './isolate.js'

/**
 * assembleDeathSeams — `ResolveContext`의 사망 seam 두 개(`fireCreatureDeath`·`firePlayerDeath`)를
 * 라이브 상태에 연결해 만들어 준다. `initiateAttack`이 HP<1을 판정한 뒤 `fireDeath`로 부르는 지점이
 * 여기로 들어온다.
 *
 * 이 모듈은 보상 산술도 방 처리도 담당하지 않는다. `distributeCreatureDeath`(exp 분배·전리품 계산)와
 * `onCreatureDeath`(perm 리스폰 타이머·MSUMMO 소환·방 제거)가 각각 담당하고, 여기서는 **둘을 어떤
 * 순서로 잇고 결과를 라이브 레지스트리와 방 바닥에 어떻게 반영하는지**만 정한다.
 *
 * ## 처리 순서가 load-bearing이다
 * `fireCreatureDeath`는 다음 순서를 지킨다:
 *   1. `ledgers.for(dead.instanceId)`로 이 몬스터 원장을 읽어 `distributeCreatureDeath`에 넘긴다.
 *   2. 기여자 경험치·성향·처치 임무 보상을 라이브 레지스트리에 적립하고 관찰자에 수령자와 임무 결과를 알린다(D11).
 *   3. 분배 결과의 드롭(인벤 + 금화)을 `room.items` 끝에 넣는다(#196 — 아래 "drops를 방에 넣는다").
 *   4. `onCreatureDeath`로 방에서 제거하고 리스폰 타이머를 리셋한다.
 *   5. `ledgers.discard(dead.instanceId)`로 원장을 버린다.
 *
 * ## 준비·확정 분리와 단계 격리 — 어느 단계가 던져도 I1·I2·I3·I5가 성립한다
 * 위 순서를 바꾸지 않고 **격리로 끝까지 실행됨을 보장**해 다음 불변식을 지킨다:
 * 기여자마다 경험치 최대 1회(I1), seam이 끝나면 죽은 몬스터는 방에 없고 원장은 폐기됨(I2), 한 기여자의
 * 실패가 다른 기여자를 막지 않음(I3), 삼킨 예외는 로그 1건(I5).
 *   - **준비**(`try`): (1) 분배 계산과 기여자별 "적립 후 라이브 문서" 생성. 라이브 미등록 기여자는
 *     여기서 걸러진다. 상태를 바꾸지 않으므로 여기서 던지면 아무도 적립되지 않는다. 처치 임무를 얹는 계산만
 *     격리한다(`applyKillQuest`) — 던지면 임무만 건너뛰고 적립은 그대로 확정한다.
 *   - **확정**(`try`): (2) 기여자마다 `register`와 `markCharacterDirty`를 **각각** 격리해 실행하고,
 *     (2') `onCreatureDeathAwards`를 격리해 부른다. 수령자 목록의 기준은 "적립 문서가 라이브 레지스트리에
 *     등록됐는가"다(#197 D3) — `register`가 던진 기여자는 빠지고(영속 마킹도 하지 않는다), `markCharacterDirty`만
 *     던진 기여자는 라이브 경험치가 실제로 올랐으므로 들어간다.
 *     `register`가 성공한 기여자는 그 사이에 등록 전투상태 성향 동기화(`syncCombatAlignment`)를, 임무를 새로
 *     완료했으면 숙련·영역 동기화(`syncCombatProficiency`)도 격리해 부른다.
 *   - **정리**(`finally`): 방 소속(`room.creatures.includes(dead)`)을 1회 평가한 뒤, (3) 드롭 투입과
 *     (4) `onCreatureDeath`를 각각 격리해 부르고 (5) 원장을 폐기한다. `onCreatureDeath`는 내부에서 방
 *     제거를 `finally`로 보장하므로 타이머·소환이 던져도 몬스터는 방에서 빠진다. 투입이 던져도 (4)·(5)는
 *     실행된다(#196 D4).
 *   - 격리해서 삼킨 예외는 `{ err, step, characterId?, creatureInstanceId, roomId }` 로그 1건을 남긴다(I5).
 *     `step`은 `applyKillQuest`·`register`·`syncCombatAlignment`·`syncCombatProficiency`·`markCharacterDirty`·
 *     `onCreatureDeathAwards`·`placeDrops`·`onCreatureDeath` 중 하나이고, `characterId`는 기여자 단위 단계에만
 *     싣는다. 로거 자체의 실패도 `safeLogError`가 삼킨다.
 *
 * **준비 단계 예외는 삼키지 않는다.** `distributeCreatureDeath` 등이 던지면 `finally`가 방 제거·원장 폐기를
 * 끝낸 뒤 예외가 그대로 올라간다(I2 우선). 그 사망의 보상은 사라지고, tick 경로에서는 tick 래퍼가 몬스터
 * 단위 로그를 남기며, 오프너 경로에서는 공격 핸들러 호출자로 올라간다. 이때 수령자 관찰자(D11)는 불리지
 * 않는다. 분배 결과가 없으므로 드롭도 넣지 않는다. 같은 몬스터로 seam이 다시 불려도(재진입) 원장이 이미
 * 폐기돼 기여자가 없으므로 보상은 다시 나가지 않고, 2회차 `for()`가 만든 빈 원장도 `finally`가 다시 지운다.
 * 몬스터가 이미 방에 없으므로 (3)·(4)도 건너뛰어 드롭 재투입·perm 리셋·MSUMMO 소환이 다시 일어나지 않는다.
 *
 * ## 이 seam은 턴 도중에 레지스트리 엔트리를 교체한다
 * 경험치 적립은 새 `LiveCharacter`를 `liveRegistry.register`한다. 따라서 `initiateAttack`을 부른
 * 호출자가 그 호출을 가로질러 예전 `live` 참조를 들고 있다가 그것으로 되쓰면, 여기서 올린 경험치가
 * 조용히 사라진다. **호출자는 `initiateAttack` 뒤에 반드시 레지스트리를 다시 읽어야 한다.**
 *
 * **원장을 먼저 읽고 나중에 버려야 한다.** 순서를 뒤집으면 `discard` 뒤의 `for()`가 빈 원장을 새로
 * 만들어 주므로(`creatureLedgers.ts` 계약) 기여자 집합이 통째로 비고 — `distributeCreatureDeath`의
 * 기여자 게이트가 `ledger.get(id) > 0`이다 — 보상이 조용히 0이 된다. 예외도 로그도 남지 않아
 * "경험치가 안 오른다"는 증상으로만 드러나므로, 이 순서를 테스트로 고정한다.
 *
 * ## 경험치 수령자 관찰자 (D11)
 * 선택 의존성 `onCreatureDeathAwards`를 주면 `fireCreatureDeath`가 (2) 적립 루프를 마친 직후 실제로
 * 적립된 **라이브** 플레이어 id 목록으로 관찰자를 사망 1건당 정확히 1회 부른다. 미등록 기여자는 적립되지
 * 않으므로 목록에 없다. 적립된 사람이 없어도 빈 목록으로 부른다 — "사망 1건 = 호출 1회" 불변식을
 * 지켜 수집 측이 분기 없이 합집합만 쌓으면 되게 한다. 관찰자가 불리는 시점에 수령자의 레지스트리
 * 경험치는 이미 올라가 있다. 이 seam은 여전히 아무것도 전송하지 않는다 — 수령자에게 스탯을 보내는
 * 일은 관찰자를 소비하는 쪽(라운드 통지기)이 맡는다. 관찰자를 주지 않으면 동작은 이전과 같다.
 * 처치 임무가 라이브에 확정됐을 때만 같은 호출의 둘째 인자로 결과(`KillQuestResult`)를 넘긴다.
 *
 * 오프너(`ws/handlers/attack.ts`)와 combatTick은 **같은** seam 인스턴스를 쓰므로 오프너 처치에서도
 * 관찰자가 실행된다. 프로덕션 관찰자는 범위 수집기 두 인스턴스(`ws/tickAwardCollector.ts`)에 `record`하는
 * fan-out이다 — tick 인스턴스는 wiring의 combatTick 래퍼가, 오프너 인스턴스는 공격 핸들러가 `begin()`~
 * `end()`로 켠 동안에만 기록한다. 공격 핸들러는 오프너 인스턴스에서 읽어 공격자를 뺀 기여자에게
 * `character:stats`를 보낸다(공격자 본인은 핸들러 반환, 스펙 §3.4·§3.5). 오프너 처치 기록이 tick
 * 인스턴스에 남지 않는 것은 방어적 불변식이다 — 남더라도 다음 tick의 `begin()`이 비우므로 라운드 통지에
 * 섞이지는 않는다. 두 인스턴스를 나누는 이유는 한 가변 집합에 두 범위를 결합하지 않기 위해서다(OQ3).
 *
 * ## 처치 성향을 적립한다 (성향 스칼라 범위 토픽 D6·D7)
 * 기여자마다 `alignment = applyAlignmentDelta(alignment, award.alignmentDelta)`(더한 뒤 ±1000 클램프,
 * creature.c:305-309)를 경험치와 **같은 적립 문서**에 싣는다. 같은 `register`·같은 `markCharacterDirty`로
 * 확정되므로 #197 원자성 규칙을 그대로 받는다 — `register`가 던진 기여자는 경험치·성향 모두 미적용이고,
 * `markCharacterDirty`만 던진 기여자는 둘 다 라이브에 올라 있다(원본도 같은 루프에서 함께 바꾼다).
 *
 * `register`가 성공한 기여자는 이어서 등록 전투상태의 `alignment`를 **같은 객체에 in-place로** 맞춘다
 * (격리 단계 `syncCombatAlignment`). 원본은 매 판정에 `ply->alignment`를 읽으므로 다음 자동 라운드의
 * PALADIN 보정·성향형 선공이 새 값을 봐야 한다. 새 객체로 교체(`register`)하지 않는 이유는 호출자가
 * 쥔 옛 참조로 하는 `nextAttackAt`·`hpCurrent` in-place 갱신이 유실되기 때문이다(`ws/handlers/attack.ts`).
 * 전투상태가 등록되지 않은 기여자는 건드리지 않는다 — 등록·제거는 진입 래퍼 몫이다.
 * PvP 처치(`firePvpDeath`)는 원본대로 성향을 바꾸지 않는다.
 *
 * ## 처치 임무를 확정한다 (monster-kill-quests 스펙 §3.2·§3.3)
 * 몬스터에 임무 번호가 있으면 적립 문서가 만들어진 기여자 중 적 목록의 마지막 한 사람이 받는다. 완료는 그
 * 사람의 적립 문서에 얹으므로 처치 경험치와 같은 `register`·`markCharacterDirty` 한 번으로 확정된다. 그
 * `register`가 던지면 임무 결과는 없고(이미 완료 안내도 없다) 다른 사람에게 넘기지 않는다. 새로 완료했으면
 * 숙련·영역을 등록 전투상태의 **같은 객체**에 대입한다(성향과 같은 이유).
 *
 * ## drops를 방에 넣는다 (D8 해제, #196)
 * **투입 규칙** — `DeathDistribution.drops`(MTRADE가 아니면 인벤토리, 이어서 gold > 0이면 금화)를 적립
 * 확정 뒤, `onCreatureDeath` 앞에서 `room.items` 끝에 그 순서대로 넣는다. 오라클 `die`의 순서(보상 루프 →
 * 인벤 이동 → 금화, creature.c)와 같다. 투입은 격리 단계(`placeDrops`)라 던져도 로그 1건을 남기고 몬스터
 * 제거·원장 폐기가 계속된다. 드롭은 경험치 루프와 독립이므로 적립 준비(`prepareCredits`)가 던져도 분배
 * 결과가 있으면 투입한다. `room.items`는 방 아이템 가변 carve-out(creatureTick scavenge와 같다)이라 제자리
 * push가 의도다. 다른 점유자에게 보이는 일은 라운드 뒤 통지기의 `world:room`이 맡는다(seam 헤더 D10).
 *
 * **재진입 규칙** — 투입은 `onCreatureDeath`와 같은 방 소속 검사(`finally`에서 1회 평가한
 * `stillInRoom`) 아래에 둔다. 재호출 시 몬스터는 이미 방에서 빠져 있으므로 빈 원장으로 다시 계산된
 * `drops`(같은 인벤, 같은 id의 금화)는 버린다 — 첫 투입 뒤 누가 금화를 주워 갔어도 다시 생기지 않는다.
 * 준비 단계(분배 계산)가 던져 분배 결과가 없으면 투입하지 않는다(보상과 드롭은 같은 분배 결과에서 나온다).
 *
 * **금화 id 유일성** — 금화 id `${dead.instanceId}:gold`는 몬스터 instanceId가 방별 단조 발급
 * (`world/spawn.ts` `createInstanceIdAllocator`, 사망·제거와 무관하게 재사용하지 않음)이라 프로세스 안에서
 * 유일하다. 줍기 쪽 제거는 id가 아니라 참조 동일성으로 한다.
 *
 * ## firePlayerDeath는 상태만 바꾼다 (스펙 §3.5)
 * 몬스터 반격·시전·DoT로 플레이어 HP가 1 미만이 되면 이 seam이 상태를 바꾼다. 몬스터 사망과 같이 준비·확정을
 * 나누고 외부 호출을 격리해, 끝나면 점유·라이브 문서 `currentRoom`·전투 레지스트리 hp·mp·flags가 모두
 * "부활 방, 풀회복"을 가리킨다(I4). 선행 조건 실패로 아무것도 바꾸지 않은 경우만 예외다. 착용 장비는 오라클
 * `die()` PLAYER 분기(`creature.c:471-497`)대로 사망한 방 바닥 또는 소지품으로 옮긴다(#226).
 *
 * **준비** — 상태를 바꾸지 않는다:
 *   0. 부활 방을 `resolveRoom`으로 **먼저** 조회한다. 부팅이 존재를 확인하므로(D9) 실패는 조립
 *      오류다 — 로그만 남기고 아무것도 바꾸지 않는다. 문서의 방 번호와 점유가 갈라지지 않게
 *      하려는 선행 조건이다. 라이브 엔트리가 없을 때도 같은 이유로 로그만 남긴다.
 *   0'. 라이브 문서에 `applyPlayerDeath`(경험치 손실·숙련 손실·부활 방·hp/mp 풀회복·독/질병 해제)를 적용한 부활
 *      문서와, 풀회복 값을 실은 **새** 전투상태 객체를 만든다. 인자 `dead`는 바꾸지 않는다 — 이번 라운드
 *      보고서의 시전 피해 산출(D5)과 반격 자격 판정이 옛 값을 계속 봐야 한다.
 *      사망한 방이 RSUVIV거나 전쟁 상대에게 죽었으면(`isWarDeath`) `survivalRoom`을 넘겨 숙련 손실만 건너뛴다(PvP 갈래도 같다).
 *      새 전투상태의 `flags`는 부활 문서로 `composeCharacterFlags`를 다시 합성한다(D15). `dead.flags`를
 *      그대로 복사하면 해제한 독·질병의 PPOISN·PDISEA 비트가 남아, 전투상태 flags를 읽는
 *      소비처(명중 판정 등)가 부활한 플레이어를 여전히 독·질병 상태로 본다. 실명(PBLIND)은 부활 문서에
 *      남아 있으므로 그대로 선다.
 *   0''. 장비 낙하 준비 — 라이브 소지품·사망 원인(`killer` 있음 → `'creature'`, 없음 → `'player'`, 스펙 D2)·
 *      같은 `survivalRoom`으로 `planDeathEquipmentDrop`을 계산하고, 부활 소지품(바닥 문서 제거, 내린 문서는 같은
 *      자리에서 `equipped:false`·`slot:null`)과 바닥 아이템(`drop:<_id>`, 무기만 temp_perm)을 만든다.
 *      계획·변환이 던지면 `prepareDeathDrops` 로그 1건을 남기고 장비 처리 없이 부활을 계속한다(스펙 D5,
 *      I4 우선). 낙하할 것이 없으면 라이브 소지품 참조를 그대로 쓴다.
 *      부활 전투상태는 `{...dead}` 복사가 아니라 부활 라이브 엔트리로 `assemblePlayerCombatState`를 다시
 *      조립해 armor·thaco·무기를 낙하 뒤 장비로 파생한다. carry는 `{ ...toCarry(dead), hpCurrent, mpCurrent }`
 *      (hp·mp는 부활 문서 풀회복 값)다 — 조립기가 carry 5필드를 덮어쓰므로 dead의 hp·mp를 넘기면 I4가
 *      깨진다. `nextAttackAt`·`nextCastAt`·`charmList`는 dead에서 이어받는다(스펙 D10 — 원본 매혹 목록은
 *      접속 단위라 사망으로 지워지지 않는다). 재조립이 던지면
 *      `assembleRevivedCombat` 로그 1건을 남기고 `{ ...dead, ...carry, flags }`로 폴백한다 — 장비 파생 값과
 *      숙련·영역은 사망 전 그대로 남지만 I4(부활 방·풀회복)는 지킨다.
 *
 * **확정** — 대입은 그대로, 바닥 투입과 외부 호출(`onRoomLeft`·`onRoomEntered`·`markCharacterDirty`·
 * objects 마킹)은 각각 격리한다. 하나가 던져도 뒤의 대입과 호출이 실행된다:
 *   1. 죽인 몬스터(`killer`)에서만, 원장과 짝으로 사망자 항목을 지운다 — `forgetEnemy`가 `enemies`와
 *      원장 항목을 함께 지운다(오라클 `creature.c:400-413` `die()` → `del_enm_crt`, #197 D7).
 *      같은 방의 다른 몬스터는 사망자를 계속 적으로 기억하고 누적 피해도 남는다 — 부활한 플레이어가 돌아오면
 *      다시 공격하고, 그 몬스터를 잡으면 사망 전 피해가 보상에 들어간다(오라클 동작). `killer`가 없으면
 *      (DoT 사망) 어느 몬스터에서도 지우지 않는다. 두 대입 모두 던지지 않으므로 격리하지 않는다.
 *   1'. 바닥 아이템을 사망한 방 `room.items` 끝에 붙인다(격리 단계 `placeDeathDrops`, 스펙 D6). 오라클
 *      순서(낙하 → `del_ply_rom`)대로 점유 이동보다 앞이다. 바닥 아이템이 없으면 부르지 않는다.
 *   2. 출발 방과 부활 방이 다르면 출발 방 점유 제거 → `onRoomLeft`(격리) → 부활 방 점유 추가 →
 *      `onRoomEntered`(격리). `relocateOccupant`의 점유 제거 → onRoomLeft → 점유 추가 → onRoomEntered 구간과 같은 순서다. 훅이 던지면 그 훅이 맡은 방 활성화 상태는
 *      실제 점유와 어긋난 채 남을 수 있다 — 불변식 밖이며 다음 입·퇴장 훅이 다시 맞춘다(#197 D2).
 *   3. 새 전투상태를 전투 레지스트리에 등록한다.
 *   4. 라이브 레지스트리에 재등록하고 `markCharacterDirty`(격리)를 1회 부른다. 마킹이 던져도 라이브 상태는
 *      확정된 값으로 둔다 — 같은 캐릭터의 다음 마킹이 최신 스냅샷을 다시 올린다(#197 D3).
 *   5. 내린 문서마다 `markObjectDirty` → (1')이 성공했을 때만 바닥 문서마다 `markObjectDeleted`(지우는 쪽
 *      나중). 문서 단위로 격리한다. 투입이 던졌는데 툼스톤을 쓰면 아이템이 바닥에도 저장소에도 없어지므로
 *      건너뛴다 — 다음 로그인에 소지품으로 돌아오는 쪽이 잃는 쪽보다 안전하다(스펙 D5와 같은 방향).
 *
 * **재진입** — 같은 사망자로 다시 불리면 착용품이 이미 바닥으로 갔거나 내려져 계획이 비므로 바닥 아이템이
 * 다시 생기지 않는다(대상은 매번 라이브 소지품에서 다시 계산한다).
 *
 * 레지스트리 등록(3·4)을 훅보다 앞으로 옮기지 않는다 — 훅은 지금처럼 사망 전 라이브 문서·전투상태를 본다.
 * 격리해서 삼킨 예외와 선행 조건 실패는 `safeLogError`로 로그 1건을 남긴다. 격리 로그 context는
 * `{ err, step, characterId, roomId }`(사망한 방, objects 문서 단위 마킹이면 `objectId`도)이고 몬스터 id는
 * 싣지 않는다(I5).
 *
 * ## 전송하지 않는다 (seam 헤더 D10)
 * 이 seam은 어떤 이벤트도 보내지 않는다 — deps에 전송 함수 자체가 없다. 시전 치사는 라운드 도중에
 * 이 seam을 실행하므로 여기서 보내면 `combat:round` → 스탯 → 방 뷰 → 이동 알림 순서가 뒤집힌다.
 * presence를 포함한 모든 전송은 라운드가 끝난 뒤 통지기가 몰아서 한다. 훅(`onRoomLeft`·
 * `onRoomEntered`)은 방 활성화·리스폰 같은 월드 상태 훅이지 전송 경로가 아니다.
 *
 * ## 장비 낙하는 옮긴다, 전체 방송은 옮기지 않는다 (E7 #37)
 * 오라클 `creature.c` die의 플레이어 장비 낙하는 위 (0'')·(1')·(5)로 옮겼다(#226). 그 결과를 본인 소지품
 * 스냅샷과 사망한 방 `world:room`으로 알리는 일은 이 seam이 아니라 통지 지점이 맡는다(seam 헤더 D10).
 * 사망 전체 방송은 전역 채널이 없어 알려진 차이로 남긴다(E7 #37).
 *
 * ## firePvpDeath — 사람에게 죽은 플레이어 (pvp-gate-opening 스펙 §3.4, D8·D9)
 * `firePlayerDeath`의 `killer?: CreatureInstance`를 넓히지 않고 별도 seam `firePvpDeath(dead, room, now, killerId)`를
 * 둔다. 넓히면 `killer === undefined ? 'player' : 'creature'` 판정이 플레이어 처치자를 몬스터 원인으로 읽는다.
 * 준비·확정은 `firePlayerDeathImpl`을 그대로 공유하고 세 가지만 다르다:
 *   1. 부활 문서 — 라이브 문서에 `applyVitals(live.character, dead)`로 전투상태 hp·mp를 먼저 얹고(mp 하한이
 *      세션 권위 값을 보게) `applyPlayerDeath(…, { reviveRoom, killedBy: 'player', survivalRoom })`를 적용한다. 경험치
 *      무손실, 숙련 손실은 몬스터 사망과 같은 식, hp 풀, mp `max(현재, trunc(유효 최대/10))`(creature.c:378·461-462).
 *   2. 장비 낙하 원인 `'player'` — `killer`를 넘기지 않으므로 기존 판정이 그대로 `'player'`를 고른다(무기만
 *      temp_perm, 나머지 바닥, RSUVIV거나 전쟁 상대면 유지).
 *   3. `forgetEnemy`를 부르지 않는다 — 처치자가 몬스터가 아니다. 같은 방 몬스터의 적 목록·원장은 남는다.
 * `killerId`는 격리·선행 조건 로그 context에만 싣는다. 처치자 보상은 없고(원본 die() PLAYER 분기), 이 seam도
 * 아무것도 보내지 않는다(seam 헤더 D10).
 */

/** 조립 오류를 기록하는 최소 logger seam(console 금지 — save/logger·EntryLogger 관례 미러). */
interface DeathSeamLogger {
  error(context: Record<string, unknown>, message: string): void
}

/**
 * 사망 seam 조립 의존성(전역 금지 — 인자 주입).
 *
 * `liveRegistry`는 기여자 조회·교체 등록에 쓰는 두 메서드만 요구한다(최소 인터페이스). `ledgers`는 몬스터별
 * 원장 라우터로, 공격 누적에 쓴 것과 **같은 인스턴스**여야 한다 — 다른 인스턴스를 주면 원장이 비어
 * 보상이 0이 된다. `creatureDeathDeps`는 `onCreatureDeath`가 소유하는 템플릿·id 발급기·rng seam이다.
 */
export interface DeathSeamDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly ledgers: CreatureLedgers
  readonly markCharacterDirty: MarkCharacterDirty
  readonly creatureDeathDeps: CreatureDeathDeps
  readonly logger: DeathSeamLogger
  /** 몬스터 사망 1건마다 실제로 적립된 라이브 플레이어 id 목록과 확정된 처치 임무 결과를 받는 선택 관찰자(D11). */
  readonly onCreatureDeathAwards?: (
    awardedPlayerIds: readonly string[],
    quest?: KillQuestResult,
  ) => void
  /** 플레이어 사망 처리 의존성(스펙 §3.5). 전송 함수는 의도적으로 없다(seam 헤더 D10). */
  readonly playerDeathDeps: PlayerDeathDeps
  /** 지금 전쟁 — 전쟁 상대에게 죽은 사람은 숙련과 장비를 잃지 않는다. */
  readonly familyWar?: Pick<FamilyWar, 'atWar'>
}

/**
 * 플레이어 사망 seam 의존성. 점유 이동 훅은 `TryMoveDeps`에서 그대로 가져와 시그니처가 어긋나지 않게 한다
 * (프로덕션 묶음의 훅을 그대로 넘길 수 있다).
 */
interface PlayerDeathDeps extends Pick<TryMoveDeps, 'onRoomEntered' | 'onRoomLeft'> {
  /** 방 번호 → 라이브 방 노드. 부활 방 조회에 쓴다. */
  readonly resolveRoom: (roomId: number) => RoomNode | undefined
  /**
   * 새 전투상태를 등록할 레지스트리 — 공격 핸들러와 같은 인스턴스여야 한다. 몬스터 사망 적립도 같은
   * 인스턴스로 등록 전투상태를 찾는다(D8).
   */
  readonly combatRegistry: Pick<CombatRegistry, 'get' | 'register'>
  /** 부활 방 번호. 미지정 시 `DEFAULT_REVIVE_ROOM`(1008). */
  readonly reviveRoom?: number
  /** 소지품으로 내린 문서의 objects upsert 마킹 — 아이템 명령과 같은 인스턴스여야 한다(#3). */
  readonly markObjectDirty: MarkObjectDirty
  /** 바닥으로 간 문서의 objects 툼스톤 마킹 — 버리기와 같은 인스턴스여야 한다(#3, 스펙 D8). */
  readonly markObjectDeleted: MarkObjectDeleted
}

/**
 * 사망 seam 쌍 — 시그니처를 다시 적지 않고 단일 출처에서 가져온다. `fireCreatureDeath`는 소비처
 * `ResolveContext`에서 파생하고, `firePlayerDeath`는 `killer`를 받는 4인자 단일 출처
 * `combat/playerDeathSeam.ts`의 `FirePlayerDeath`를 쓴다(`CombatTickDeps.firePlayerDeath`와 같은 타입).
 *
 * 단일 출처가 load-bearing이다. 시그니처를 복사해 두면 나중에 출처의 seam에 인자가 하나 붙어도 이 조립기는
 * **타입 에러 없이 통과한다** — TypeScript가 인자 적은 함수를 인자 많은 함수 타입에 할당하도록 허용하기
 * 때문이다. 그러면 새 인자를 조용히 무시하는 사본이 남는다. `killer`가 선택 인자라 `FirePlayerDeath`는
 * `ResolveContext['firePlayerDeath']`(3인자) 자리에 그대로 들어가므로, 공격 핸들러·health-pulse는 이 seam을
 * 그대로 넘기고 `killer` 없이 부른다.
 */
export type DeathSeams = Pick<ResolveContext, 'fireCreatureDeath'> & {
  readonly firePlayerDeath: FirePlayerDeath
  /** 사람에게 죽은 플레이어의 사망 seam(파일 상단 "firePvpDeath" 절). `killerId`는 처치자 캐릭터 id다. */
  readonly firePvpDeath: (
    dead: PlayerCombatState,
    room: RoomNode,
    now: number,
    killerId: string,
  ) => void
}

/** 사망 seam 쌍을 조립한다. 반환 seam은 deps만 클로저로 쥐고 전역을 조회하지 않는다. */
export function assembleDeathSeams(deps: DeathSeamDeps): DeathSeams {
  // 로깅 자체의 실패도 seam 밖으로 새지 않게 삼킨다 — 격리한 단계의 로그가 던지면 격리가 무의미하다.
  const logError = safeLogError(deps.logger)

  return {
    fireCreatureDeath(dead, room, now) {
      const site: CreatureStepSite = {
        seam: 'fireCreatureDeath',
        creatureInstanceId: dead.instanceId,
        roomId: room.roomId,
      }
      // 분배 결과는 finally의 드롭 투입이 본다. 준비 단계가 던지면 undefined로 남아 투입하지 않는다.
      let distribution: DeathDistribution | undefined
      try {
        // 준비 — (1) 이 몬스터에 스코핑된 원장으로 보상·드롭을 계산하고 적립 문서를 미리 만든다.
        //   deps 슬롯이 빈 인터페이스라 `{}`를 넘긴다.
        distribution = distributeCreatureDeath(dead, room, deps.ledgers.for(dead.instanceId), {})
        const awarded = prepareCredits(deps, distribution.awards)
        const credits = prepareKillQuest(logError, site, dead.questnum ?? 0, awarded)

        // 확정 — (2) 기여자 단위로 격리해 적립하고, (2') 적립을 마친 뒤 수령자 관찰자에 알린다
        //   (D11 — 파일 상단 참조). 전송은 하지 않는다.
        const { awardedPlayerIds, quest } = commitCredits(deps, logError, site, credits)
        const observer = deps.onCreatureDeathAwards
        if (observer !== undefined) {
          isolateStep(logError, site, 'onCreatureDeathAwards', () =>
            quest === undefined ? observer(awardedPlayerIds) : observer(awardedPlayerIds, quest),
          )
        }
      } finally {
        // 방 소속을 1회만 평가해 (3)·(4)에 같은 값을 쓴다 — 방에 이미 없으면(재진입) 둘 다 건너뛴다.
        const stillInRoom = room.creatures.includes(dead)

        // (3) 드롭 투입 — 분배 결과가 있을 때만 room.items 끝에 순서대로 넣는다(파일 상단 "drops를 방에
        //     넣는다" 참조). room.items는 방 아이템 가변 carve-out이라 제자리 push가 의도다.
        const drops = distribution?.drops
        if (stillInRoom && drops !== undefined) {
          isolateStep(logError, site, 'placeDrops', () => {
            for (const item of drops) insertFloorItem(room.items, item)
          })
        }

        // (4) perm 리스폰 타이머 리셋 → MSUMMO 소환 → 방 creatures[] 제거. 제거는 onCreatureDeath
        //     내부 finally가 보장하고, 여기서는 그 예외를 삼켜 (5)까지 가게 한다.
        //     소환·perm 리셋은 사망 1회에 1번만 일어나야 하므로 방에 이미 없으면 건너뛴다.
        if (stillInRoom) {
          isolateStep(logError, site, 'onCreatureDeath', () =>
            onCreatureDeath(dead, room, now, deps.creatureDeathDeps),
          )
        }

        // (5) 원장 폐기 — 반드시 (1) 이후다(파일 상단 "처리 순서가 load-bearing이다" 참조).
        //     격리하지 않는다: `discard`는 Map.delete라 던지지 않는 대입이다(#197 스펙 §3.2의 분류).
        deps.ledgers.discard(dead.instanceId)
      }
    },

    firePlayerDeath(dead, room, now, killer) {
      firePlayerDeathImpl(deps, logError, dead, room, now, killer)
    },

    firePvpDeath(dead, room, now, killerId) {
      // killer 없이 부르므로 낙하 원인은 'player', forgetEnemy는 불리지 않는다(파일 상단 "firePvpDeath" 절).
      firePlayerDeathImpl(deps, logError, dead, room, now, undefined, { killerId })
    },
  }
}

/** seam별로 격리하는 단계 이름(I5 로그의 `step`) — 파일 상단 각 절의 격리 대상 목록과 같다. */
interface DeathSteps {
  readonly fireCreatureDeath:
    | 'applyKillQuest'
    | 'register'
    | 'syncCombatAlignment'
    | 'syncCombatProficiency'
    | 'markCharacterDirty'
    | 'onCreatureDeathAwards'
    | 'placeDrops'
    | 'onCreatureDeath'
  readonly firePlayerDeath:
    | 'prepareDeathDrops'
    | 'assembleRevivedCombat'
    | 'placeDeathDrops'
    | 'onRoomLeft'
    | 'onRoomEntered'
    | 'markCharacterDirty'
    | 'markObjectDirty'
    | 'markObjectDeleted'
}

/**
 * 격리 로그에 싣는 사망 지점(I5) — 어느 seam인지와 식별자. `seam`은 메시지 접두사로만 쓰고, 나머지
 * 필드가 단계 이름·예외와 함께 로그 context 한 건으로 남는다. 몬스터 사망은 `creatureInstanceId`(기여자
 * 단위 단계면 `characterId`도), 플레이어 사망은 `characterId`(objects 문서 단위 마킹이면 `objectId`도)를 싣는다.
 * `roomId`는 사망한 방이다.
 */
type StepSite =
  | {
      readonly seam: 'fireCreatureDeath'
      readonly creatureInstanceId: string
      readonly roomId: number
      readonly characterId?: string
    }
  | {
      readonly seam: 'firePlayerDeath'
      readonly characterId: string
      readonly roomId: number
      readonly objectId?: string
      /** PvP 사망(`firePvpDeath`)이면 처치자 캐릭터 id. */
      readonly killerId?: string
    }

type CreatureStepSite = Extract<StepSite, { readonly seam: 'fireCreatureDeath' }>
type PlayerStepSite = Extract<StepSite, { readonly seam: 'firePlayerDeath' }>

/** PvP 사망 모드 — `firePvpDeath`만 넘긴다(파일 상단 "firePvpDeath" 절). */
interface PvpDeathMode {
  readonly killerId: string
}

/**
 * 사망 seam 확정 단계의 외부 호출 하나를 격리한다(#197 스펙 §3.2-3). 던지면 `{ err, step, ...식별자 }`
 * 로그 1건을 남기고 삼켜 다음 단계가 계속 실행되게 한다(I5). 격리 자체는 공용 `isolateCall`이 한다.
 *
 * @returns `work`가 끝까지 실행됐으면 `true`, 던져서 삼켰으면 `false`.
 */
function isolateStep<S extends StepSite>(
  logError: SafeLogError,
  site: S,
  step: DeathSteps[S['seam']],
  work: () => void,
): boolean {
  const { seam, ...fields } = site
  return isolateCall(
    logError,
    { step, ...fields },
    `${seam}: 단계 실패(${step}) — 나머지 단계를 계속한다`,
    work,
  )
}

/** 준비 단계가 만든 적립 1건 — 분배가 지목한 기여자 id(수령자 목록의 키)와 적립 후 라이브 문서. */
interface PreparedCredit {
  readonly playerId: string
  readonly merged: LiveCharacter
  /** 이 문서에 얹은 처치 임무의 결과 — 받을 한 사람에게만 있다. */
  readonly quest?: KillQuestOutcome
}

/**
 * 준비 — 기여자별 "적립 후 라이브 문서"를 상태 변경 전에 만든다. 라이브 미등록(접속 종료·캐릭터 전환)은
 * 여기서 조용히 걸러진다 — 세션 종결(`release`) 시 적 항목·원장 항목이 정리되지만, 그 정리가 실패해
 * 격리된 경우(`step: 'clearCharacterEnmity'` 로그) 등 원장에 미등록 기여자가 남을 수 있으므로 미등록은 정상
 * 상태이지 오류가 아니다.
 *
 * 라이브 문서를 in-place로 고치지 않고 새 `LiveCharacter`·새 `Character`를 만든다(immutability 규칙).
 * markDirty 스냅샷 복사는 `markCharacterDirty`가 단독으로 담당하므로 여기서 다시 복사하지 않는다.
 */
function prepareCredits(
  deps: DeathSeamDeps,
  awards: readonly DeathAward[],
): readonly PreparedCredit[] {
  const credits: PreparedCredit[] = []
  for (const award of awards) {
    const live = deps.liveRegistry.get(award.playerId)
    if (live === undefined) continue
    credits.push({
      playerId: award.playerId,
      merged: {
        ...live,
        character: {
          ...live.character,
          experience: live.character.experience + award.exp,
          // 처치 성향 적립 — 더한 뒤 ±1000 클램프(파일 상단 "처치 성향을 적립한다" 참조).
          alignment: applyAlignmentDelta(live.character.alignment, award.alignmentDelta),
        },
      },
    })
  }
  return credits
}

/** 준비 — 받을 한 사람의 적립 문서에 처치 임무를 얹는다. 던지면 로그 1건을 남기고 적립을 그대로 돌려준다. */
function prepareKillQuest(
  logError: SafeLogError,
  site: CreatureStepSite,
  questnum: number,
  credits: readonly PreparedCredit[],
): readonly PreparedCredit[] {
  const recipient = selectKillQuestRecipient(questnum, credits)
  if (recipient === undefined) return credits
  let prepared = credits
  isolateStep(logError, { ...site, characterId: recipient.playerId }, 'applyKillQuest', () => {
    const { character, outcome } = applyKillQuest(recipient.merged.character, questnum)
    const withQuest = { ...recipient, merged: { ...recipient.merged, character }, quest: outcome }
    prepared = credits.map((credit) => (credit === recipient ? withQuest : credit))
  })
  return prepared
}

/**
 * 확정 — 기여자 한 명 단위로 `register` → `syncCombatAlignment` → (임무를 새로 완료했으면)
 * `syncCombatProficiency` → `markCharacterDirty`를 격리해 실행한다(#197 D4·I3).
 *
 * 수령자 목록의 기준은 "라이브 레지스트리에 적립 문서가 등록됐는가"다(#197 D3). `register`가 던진 기여자는
 * 라이브 경험치가 오르지 않았으므로 목록에서 빼고, 등록되지 않은 문서를 영속 마킹하지도 않는다(라이브와
 * 저장본이 갈린다). `markCharacterDirty`만 던진 기여자는 라이브 경험치가 실제로 올랐으므로 목록에 넣는다
 * — `character:stats` 통지가 가야 하고, 저장본은 같은 캐릭터의 다음 마킹이 최신 스냅샷으로 다시 올린다.
 */
function commitCredits(
  deps: DeathSeamDeps,
  logError: SafeLogError,
  site: CreatureStepSite,
  credits: readonly PreparedCredit[],
): { readonly awardedPlayerIds: readonly string[]; readonly quest?: KillQuestResult } {
  const awardedPlayerIds: string[] = []
  let quest: KillQuestResult | undefined
  for (const { playerId: characterId, merged, quest: outcome } of credits) {
    const playerSite: CreatureStepSite = { ...site, characterId }
    if (!isolateStep(logError, playerSite, 'register', () => deps.liveRegistry.register(merged))) {
      continue
    }
    awardedPlayerIds.push(characterId)
    if (outcome !== undefined) quest = { characterId, outcome }
    // 등록 전투상태가 있으면 같은 객체에 성향만 대입한다(D6 — 새 객체 교체·register 금지).
    isolateStep(logError, playerSite, 'syncCombatAlignment', () => {
      const combat = deps.playerDeathDeps.combatRegistry.get(characterId)
      if (combat !== undefined) combat.alignment = merged.character.alignment
    })
    if (outcome?.kind === 'completed') {
      isolateStep(logError, playerSite, 'syncCombatProficiency', () => {
        const combat = deps.playerDeathDeps.combatRegistry.get(characterId)
        if (combat !== undefined) syncProficiency(combat, merged.character)
      })
    }
    isolateStep(logError, playerSite, 'markCharacterDirty', () =>
      deps.markCharacterDirty(merged.character._id, merged.character),
    )
  }
  return { awardedPlayerIds, quest }
}

/**
 * 플레이어 사망 seam 본체 — 단계 번호는 파일 상단 "firePlayerDeath는 상태만 바꾼다"와 같다.
 *
 * 준비(`preparePlayerRevival`)를 상태 변경 전에 끝내고, 확정((1)~(5))에서는 바닥 투입과 외부 호출
 * (`onRoomLeft`·`onRoomEntered`·`markCharacterDirty`·objects 마킹)만 격리해 뒤의 대입이 반드시 실행되게
 * 한다(I4·I5).
 */
function firePlayerDeathImpl(
  deps: DeathSeamDeps,
  logError: SafeLogError,
  dead: PlayerCombatState,
  room: RoomNode,
  now: number,
  killer: CreatureInstance | undefined,
  pvp?: PvpDeathMode,
): void {
  const characterId = dead.characterId
  const site: PlayerStepSite = {
    seam: 'firePlayerDeath',
    characterId,
    roomId: room.roomId,
    ...(pvp !== undefined && { killerId: pvp.killerId }),
  }
  const prepared = preparePlayerRevival(deps, logError, site, dead, room, now, killer, pvp)
  if (prepared === undefined) return
  const { reviveRoom, revived, revivedCombat, drop } = prepared

  // 확정 (1) 죽인 몬스터에서만 적 항목과 원장 항목을 짝으로 지운다(오라클 die() → del_enm_crt, #197 D7).
  //   DoT 사망(killer 없음)은 어느 몬스터에서도 지우지 않는다.
  if (killer !== undefined) {
    forgetEnemy(deps.ledgers, killer, characterId)
  }

  // 확정 (1') 바닥 투입 — 사망한 방 바닥 끝에 붙인다(스펙 D6). 오라클 순서(낙하 → del_ply_rom)대로 점유
  //   이동보다 앞이다. room.items는 방 아이템 가변 carve-out이라 제자리 push가 의도다.
  const { floorItems } = drop
  const placed =
    floorItems.length > 0 &&
    isolateStep(logError, site, 'placeDeathDrops', () => {
      for (const item of floorItems) insertFloorItem(room.items, item)
    })

  // 확정 (2) 점유 이동 — 같은 방이면 아무것도 하지 않는다. 훅은 격리한다.
  if (room.roomId !== reviveRoom.roomId) {
    movePlayerToReviveRoom(deps.playerDeathDeps, logError, site, room, reviveRoom)
  }

  // 확정 (3)·(4) 레지스트리 등록은 훅 뒤다 — 훅이 보는 상태(사망 전 문서)를 바꾸지 않는다(#197 스펙 §3.2).
  //   applyPlayerDeath가 최대치로 풀회복했으므로 applyVitals 클램프가 필요 없다. 두 `register`는 던지지
  //   않는 Map 대입이라 격리하지 않는다 — 몬스터 seam이 `register`를 격리하는 것은 기여자 단위 독립(I3)을
  //   위한 방어다.
  deps.playerDeathDeps.combatRegistry.register(revivedCombat)
  deps.liveRegistry.register(revived)
  isolateStep(logError, site, 'markCharacterDirty', () =>
    deps.markCharacterDirty(revived.character._id, revived.character),
  )

  // 확정 (5) objects 마킹 — 캐릭터 마킹 뒤, 내린 문서 → 바닥 문서 순서다(지우는 쪽 나중, `docs/specs/save-policy.md` 플레이어 사망 장비 처리 행).
  markDeathDropObjects(deps.playerDeathDeps, logError, site, drop, placed)
}

/**
 * 확정 (5) — 내린 문서마다 `markObjectDirty`, 이어 바닥 투입(1')이 성공했을 때만 바닥 문서마다
 * `markObjectDeleted`를 문서 단위로 격리해 부른다. 투입이 던졌는데 툼스톤을 쓰면 아이템이 바닥에도
 * 저장소에도 없어진다 — 툼스톤을 건너뛰면 다음 로그인에 소지품으로 돌아온다(스펙 D5와 같은 "잃지 않는 쪽").
 */
function markDeathDropObjects(
  playerDeathDeps: PlayerDeathDeps,
  logError: SafeLogError,
  site: PlayerStepSite,
  drop: PreparedDeathDrop,
  placed: boolean,
): void {
  for (const doc of drop.unequipped) {
    isolateStep(logError, { ...site, objectId: doc._id }, 'markObjectDirty', () =>
      playerDeathDeps.markObjectDirty(doc),
    )
  }
  if (!placed) return
  for (const doc of drop.dropped) {
    isolateStep(logError, { ...site, objectId: doc._id }, 'markObjectDeleted', () =>
      playerDeathDeps.markObjectDeleted(doc._id),
    )
  }
}

/** 준비 단계가 만든 부활 확정 재료 — 확정 단계는 이것만 대입·호출한다. */
interface PreparedRevival {
  readonly reviveRoom: RoomNode
  /** 부활 문서를 실은 라이브 엔트리(등록할 그대로). */
  readonly revived: LiveCharacter
  readonly revivedCombat: PlayerCombatState
  readonly drop: PreparedDeathDrop
}

/** 준비 단계가 만든 장비 낙하 재료(0''). 준비가 실패하면 빈 값이다(스펙 D5). */
interface PreparedDeathDrop {
  /** 부활 소지품 — 바닥 문서를 빼고 내린 문서를 같은 자리에서 바꾼 것. */
  readonly inventory: readonly OwnedObject[]
  /** 사망한 방 바닥 끝에 붙일 아이템(temp_perm 적용 끝). */
  readonly floorItems: readonly ItemInstance[]
  /** 바닥으로 간 소유 문서 — 툼스톤 대상. */
  readonly dropped: readonly OwnedObject[]
  /** 내린 뒤의 소유 문서(`equipped:false`·`slot:null`) — upsert 대상. */
  readonly unequipped: readonly OwnedObject[]
}

/**
 * 준비 — 상태를 바꾸지 않는다. (0) 선행 조건(부활 방·라이브 엔트리)이 실패하면 로그 1건을 남기고
 * `undefined`를 돌려준다(아무것도 바꾸지 않는다). 성공하면 경험치·숙련 손실·부활 방·풀회복을 적용한 부활
 * 문서, (0'') 장비 낙하 재료, 부활 라이브 엔트리로 다시 조립한 새 전투상태를 만든다. 인자 dead는 바꾸지
 * 않는다(D5·반격 자격 판정이 옛 값을 본다). flags는 부활 문서로 다시 합성해 해제된 독·질병 비트를 내린다(D15).
 */
function preparePlayerRevival(
  deps: DeathSeamDeps,
  logError: SafeLogError,
  site: PlayerStepSite,
  dead: PlayerCombatState,
  room: RoomNode,
  now: number,
  killer: CreatureInstance | undefined,
  pvp: PvpDeathMode | undefined,
): PreparedRevival | undefined {
  const reviveRoomId = deps.playerDeathDeps.reviveRoom ?? DEFAULT_REVIVE_ROOM
  const characterId = dead.characterId
  // PvP 사망이면 선행 조건 로그에도 처치자 id를 싣는다.
  const killerField = pvp !== undefined ? { killerId: pvp.killerId } : {}

  const reviveRoom = deps.playerDeathDeps.resolveRoom(reviveRoomId)
  if (reviveRoom === undefined) {
    logError(
      { characterId, roomId: room.roomId, reviveRoomId, now, ...killerField },
      'firePlayerDeath: 부활 방을 찾을 수 없다(조립 오류)',
    )
    return undefined
  }
  const live = deps.liveRegistry.get(characterId)
  if (live === undefined) {
    logError(
      { characterId, roomId: room.roomId, now, ...killerField },
      'firePlayerDeath: 사망자의 라이브 엔트리가 없다(조립 오류)',
    )
    return undefined
  }

  const survivalRoom =
    hasFlag(room.flags, RSUVIV) || isWarDeath(deps, live.character, pvp?.killerId)
  // PvP 사망은 전투상태 hp·mp를 먼저 얹어 mp 하한이 세션 권위 값을 보게 한다(파일 상단 "firePvpDeath" 절).
  const character =
    pvp === undefined
      ? applyPlayerDeath(live.character, now, { reviveRoom: reviveRoomId, survivalRoom })
      : applyPlayerDeath(applyVitals(live.character, dead), now, {
          reviveRoom: reviveRoomId,
          killedBy: 'player',
          survivalRoom,
        })
  const drop = prepareDeathDrop(logError, site, live.inventory, survivalRoom, killer)
  const revived: LiveCharacter = { ...live, character, inventory: drop.inventory }
  // 재조립 — 낙하 뒤 장비로 armor·thaco를 다시 파생한다. carry의 hp·mp는 부활 문서 풀회복 값(I4),
  //   쿨다운은 dead에서 이어받는다(스펙 D10). flags는 부활 문서로 다시 합성한다(seam D15).
  const flags = composeCharacterFlags(character, now)
  const carry: CombatStateCarry = {
    ...toCarry(dead),
    hpCurrent: character.hpCurrent,
    mpCurrent: character.mpCurrent,
  }
  const revivedCombat = assembleRevivedCombat(logError, site, revived, flags, carry, dead)
  return { reviveRoom, revived, revivedCombat, drop }
}

/**
 * 준비 — 부활 라이브 엔트리로 전투상태를 다시 조립한다. 조립이 던지면 `assembleRevivedCombat` 로그 1건을
 * 남기고 `{ ...dead, ...carry, flags }`로 폴백한다 — 장비 파생 값(armor·thaco·무기)과 숙련 환산값·영역은
 * 사망 전 그대로지만 부활 방·풀회복(I4)은 지킨다. 낡은 파생 값은 다음 재조립(장비 교체·버프 만료)이 바로잡는다.
 */
function assembleRevivedCombat(
  logError: SafeLogError,
  site: PlayerStepSite,
  revived: LiveCharacter,
  flags: string,
  carry: CombatStateCarry,
  dead: PlayerCombatState,
): PlayerCombatState {
  let assembled: PlayerCombatState | undefined
  isolateStep(logError, site, 'assembleRevivedCombat', () => {
    assembled = assemblePlayerCombatState(revived, flags, carry)
  })
  return assembled ?? { ...dead, ...carry, flags }
}

/**
 * 준비 (0'') — 낙하 계획을 계산해 부활 소지품·바닥 아이템을 만든다. 원인은 `killer` 유무(스펙 D2),
 * `survivalRoom`은 대련장이거나 전쟁 상대에게 죽었으면 참이다. 계획·변환이 던지면 `prepareDeathDrops` 로그
 * 1건을 남기고 빈 값으로 돌려준다 — 장비 처리 없이 부활을 계속한다(스펙 D5, I4 우선).
 *
 * 낙하할 것이 없으면 라이브 소지품 참조를 그대로 쓴다(교체 등록이 소지품을 바꾸지 않는다).
 */
function prepareDeathDrop(
  logError: SafeLogError,
  site: PlayerStepSite,
  inventory: readonly OwnedObject[],
  survivalRoom: boolean,
  killer: CreatureInstance | undefined,
): PreparedDeathDrop {
  const none: PreparedDeathDrop = { inventory, floorItems: [], dropped: [], unequipped: [] }
  let prepared = none
  isolateStep(logError, site, 'prepareDeathDrops', () => {
    const plan = planDeathEquipmentDrop(
      inventory,
      killer === undefined ? 'player' : 'creature',
      survivalRoom,
    )
    if (plan.toFloor.length === 0 && plan.unequip.length === 0) return
    const nextInventory = applyDeathDropToInventory(inventory, plan)
    // 마킹 문서는 내린 뒤의 라이브 문서이고 순서는 계획 순서(슬롯 오름차순)다.
    const byId = new Map(nextInventory.map((doc) => [doc._id, doc]))
    prepared = {
      inventory: nextInventory,
      floorItems: toDeathFloorItems(plan),
      dropped: plan.toFloor,
      unequipped: plan.unequip.flatMap((doc) => byId.get(doc._id) ?? []),
    }
  })
  return prepared
}

/**
 * 출발 방 점유 제거 → onRoomLeft(격리) → 부활 방 점유 추가 → onRoomEntered(격리) (점유 가변 carve-out).
 *
 * `tryMove`(5b~5d)와 같은 순서·같은 actor 관례를 따른다 — actor는 이동 전 위치(출발 방)를 싣고, 점유
 * 제거가 `onRoomLeft`보다 먼저여야 빈 방 비활성화가 성립한다. 훅이 던져도 점유 추가는 실행되므로 점유가
 * 두 방에 걸치거나 어디에도 없는 상태로 남지 않는다(I4). 훅이 맡은 방 활성화 상태의 어긋남은 수용한다(#197 D2).
 */
function movePlayerToReviveRoom(
  playerDeathDeps: PlayerDeathDeps,
  logError: SafeLogError,
  site: PlayerStepSite,
  from: RoomNode,
  to: RoomNode,
): void {
  const { characterId } = site
  const actor: MoveActor = { characterId, currentRoomId: from.roomId }
  from.occupants.delete(characterId)
  isolateStep(logError, site, 'onRoomLeft', () => playerDeathDeps.onRoomLeft(from, actor))
  to.occupants.add(characterId)
  isolateStep(logError, site, 'onRoomEntered', () => playerDeathDeps.onRoomEntered(to, actor))
}
