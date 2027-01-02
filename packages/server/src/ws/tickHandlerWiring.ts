import type { RoomNode, ServerEvent } from 'shared'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { CreatureLedgers } from '../combat/creatureLedgers.js'
import { defaultCombatRng } from '../combat/dice.js'
import { createCombatTick } from '../combat/combatTick.js'
import { crtSpell } from '../magic/crtSpell.js'
import type { MarkObjectDirty } from '../save/markObjectDirty.js'
import type { OnCombatTick } from '../world/creatureTick.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { DeathSeams } from './assembleDeathSeams.js'
import type { TickAwardCollector } from './tickAwardCollector.js'
import type { FleeHandlerDeps } from './handlers/flee.js'
import { createAutoFlee } from './autoFleeWiring.js'
import { createCombatRoundNotifier, type CombatRoundNotifierDeps } from './combatRoundNotifier.js'
import { createAggroNotifier } from './aggroNotifier.js'
import { createExperienceDrain } from './experienceDrain.js'
import { createHealthPulseHandler, type HealthPulseWiringDeps } from './healthPulseWiring.js'
import { safeLogError } from './isolate.js'
import type { LiveWorldWiringBundle } from './liveWorldWiringBundle.js'
import type { SendToRoom } from './roomBroadcast.js'
import { createWeaponDrop } from './weaponDrop.js'
import { createWeaponGrowth } from './weaponGrowth.js'

/**
 * 틱 처리기 조립 — `createLiveWorldWiring`이 1회씩 만든 인스턴스로 몬스터 전투 tick·플레이어 health-pulse
 * 처리기를 조립해 묶음의 지연 바인딩 슬롯에 꽂는다. liveWorldWiring.ts 파일 크기 관리를 위해 분리했다(동작 동일).
 * 잠력격발 만료 처리기 조립·바인딩은 `upDmgWiring.ts`의 `assembleUpDmg`가 맡는다.
 */

/** 전투 tick 조립 재료 — `createLiveWorldWiring`이 공격 핸들러용으로 1회씩 만든 인스턴스들이다(#3). */
export interface CombatTickParts {
  readonly combatRegistry: CombatRegistry
  readonly ledgers: CreatureLedgers
  readonly deathSeams: DeathSeams
  readonly awardCollector: TickAwardCollector
  readonly notifierDeps: CombatRoundNotifierDeps
  /** tick 시각 P-flag 합성 — presence 방송기와 같은 `resolveActorFlags` 참조다(#3). */
  readonly resolveActorFlags: (characterId: string) => string
  /** 도망 실행 코어 의존 — 도망 명령 핸들러와 같은 `fleeDeps` 인스턴스다(#3, 자동 도주 PD3). */
  readonly fleeDeps: FleeHandlerDeps
  /** 바뀐 물건 문서 저장 표시 — 아이템 명령 묶음과 같은 참조다(#3). */
  readonly markObjectDirty: MarkObjectDirty
}

/**
 * 몬스터 전투 tick을 1회 조립해 묶음의 슬롯에 꽂는다(스펙 §3.3).
 *
 * 공격 핸들러와 같은 레지스트리·원장 라우터·사망 seam·굴림 seam·시계로 combatTick을 만들고, 라운드 보고는
 * 통지기로 보낸다. 선공 보고(`onAggro`)는 라운드 통지기와 같은 방 송신기·이름 리졸버·묶음 logger로 만든 선공
 * 통지기(`createAggroNotifier`)로 보낸다(#195 A2 — 새 인스턴스를 만들지 않는다).
 * 자동 도주 seam(`autoFlee`, #198)은 `createAutoFlee`(`autoFleeWiring.ts`)로 만든다 — 도망 명령과 같은 `fleeDeps`,
 * 선공과 같은 `resolveActorFlags`, 라운드 통지기와 같은 송신기·묶음 logger를 싣는다(#3). seam은 판정 입력 조립과
 * 실행을 스스로 격리하므로 아래 몬스터 단위 래퍼까지 예외가 올라오지 않는다(D7).
 * 핸들러는 수집기 래퍼로 감싼다 — 호출 시작에 `begin()`, `finally`에서 `end()`라 tick이
 * throw해도 수집기가 켜진 채 남지 않는다. 다음 tick의 `begin()`이 잔여를 비우므로 켜진 채 남아도 통지가
 * 섞이지는 않는다 — `finally` 해제는 "범위 밖에서는 꺼져 있고 수령자를 보관하지 않는다"는 방어적 불변식이다.
 *
 * 예외는 **몬스터 단위로 격리**한다 — 래퍼가 잡아 `{ err, creatureInstanceId, roomId }`를 로그로 남기고
 * 삼킨다. creatureTick은 `onCombatTick`을 try/catch 없이 부르므로, 올리면 한 몬스터의 예외가 그 tick의
 * 나머지 방·몬스터(autonomic·전투) 전체를 건너뛰게 하고 WorldClock 슬롯 catch는 어느 몬스터인지 남기지
 * 않는다. 로깅 자체의 실패도 `safeLogError`가 삼킨다.
 *
 * 사망 seam은 준비·확정 분리와 단계 격리로 I1~I5를 스스로 보장한다(`assembleDeathSeams.ts` 헤더) — 확정
 * 단계의 외부 호출 예외는 seam 안에서 삼켜진다. 여기까지 올라오는 것은 준비 단계의 예외뿐이고(확정 단계의
 * 대입은 던지지 않는다), 몬스터 사망이면 그때도 방 제거·원장 폐기는 끝나 있다.
 */
export function assembleAndBindCombatTick(
  bundle: LiveWorldWiringBundle,
  parts: CombatTickParts,
): void {
  const tick = createCombatTick({
    rng: defaultCombatRng,
    registry: parts.combatRegistry,
    ledgers: parts.ledgers,
    fireCreatureDeath: parts.deathSeams.fireCreatureDeath,
    firePlayerDeath: parts.deathSeams.firePlayerDeath,
    now: bundle.now,
    castSpell: crtSpell,
    onRoundResolved: createCombatRoundNotifier(parts.notifierDeps),
    // 선공 시작 통지 — 라운드 통지기와 같은 deps(송신기·리졸버·logger)를 그대로 쓴다(A2).
    onAggro: createAggroNotifier(parts.notifierDeps),
    // 선공 자격은 tick 시각 flags로 판정한다 — 진입 스냅샷의 만료된 PINVIS로 후보를 빼지 않는다.
    currentFlags: parts.resolveActorFlags,
    // 근접 명중 뒤 자동 도주(#198) — 판정 입력·실행·실패 격리는 autoFleeWiring.ts가 맡는다.
    autoFlee: createAutoFlee({
      fleeDeps: parts.fleeDeps,
      liveRegistry: bundle.liveRegistry,
      resolveActorFlags: parts.resolveActorFlags,
      sendToCharacter: parts.notifierDeps.sendToCharacter,
      logger: bundle.logger,
    }),
    // 반격 타격의 숙련 성장 — 라운드 되쓰기와 같은 레지스트리·저장 표시를 쓴다.
    growWeaponProficiency: createWeaponGrowth({ ...parts.notifierDeps, logger: bundle.logger }),
    // 반격에서 떨어뜨린 무기의 착용 해제 — 공격 명령과 같은 레지스트리·저장 표시를 쓴다.
    dropWeapon: createWeaponDrop({
      liveRegistry: bundle.liveRegistry,
      markObjectDirty: parts.markObjectDirty,
      logger: bundle.logger,
    }),
    // 몬스터의 경험치 흡수 — 통지기는 사망 처리 뒤에 돌므로 차감은 전투 틱 안에서 한다.
    drainExperience: createExperienceDrain({ ...parts.notifierDeps, logger: bundle.logger }),
  })
  const collector = parts.awardCollector
  const logError = safeLogError(bundle.logger)
  const handler: OnCombatTick = (creature, room) => {
    collector.begin()
    try {
      tick(creature, room)
    } catch (err) {
      logError(
        { err, creatureInstanceId: creature.instanceId, roomId: room.roomId },
        '몬스터 전투 tick 실패 — 이 몬스터만 건너뛴다',
      )
    } finally {
      collector.end()
    }
  }
  bundle.bindCombatTick?.(handler)
}

/** health-pulse 조립 재료 — `createLiveWorldWiring`이 공격 핸들러·전투 tick용으로 1회씩 만든 인스턴스들이다(#3). */
export interface HealthPulseParts {
  readonly combatRegistry: CombatRegistry
  readonly deathSeams: DeathSeams
  readonly markCharacterDirty: MarkCharacterDirty
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  /** 방 송신기 — presence 방송기·라운드 통지기와 같은 인스턴스다(#3, 사망한 방 world:room). */
  readonly sendToRoom: SendToRoom
  readonly resolveRoomById: (roomId: number) => RoomNode | undefined
  readonly revival: HealthPulseWiringDeps['revival']
}

/**
 * 플레이어 health-pulse 처리기를 1회 조립해 묶음의 슬롯에 꽂는다(스펙 §3.3). 공격 핸들러·전투 tick과 같은
 * 레지스트리·사망 seam·굴림 seam·시계를 쓴다. 예외 격리는 처리기 자신이 한다(`ws/healthPulseWiring.ts` 7단계).
 */
export function assembleAndBindHealthPulse(
  bundle: LiveWorldWiringBundle,
  parts: HealthPulseParts,
): void {
  const handler = createHealthPulseHandler({
    liveRegistry: bundle.liveRegistry,
    combatRegistry: parts.combatRegistry,
    resolveRoomById: parts.resolveRoomById,
    now: bundle.now,
    rng: defaultCombatRng,
    markCharacterDirty: parts.markCharacterDirty,
    sendToCharacter: parts.sendToCharacter,
    sendToRoom: parts.sendToRoom,
    firePlayerDeath: parts.deathSeams.firePlayerDeath,
    revival: parts.revival,
    familyWar: bundle.familyStore?.war,
    logger: bundle.logger,
  })
  bundle.bindHealthPulse?.(handler)
}
