import { defaultCombatRng } from '../combat/dice.js'
import { resolveRoomCreature, resolveRoomCreatureById } from '../world/roomTargetResolvers.js'
import type { RoomViewSources } from '../world/roomView.js'
import type {
  AttackHandlerDeps,
  CastHandlerDeps,
  SpellWorldDeps,
} from './handlers/combatHandlerDeps.js'
import type { FleeHandlerDeps } from './handlers/flee.js'
import type { MoveBaseDeps } from './handlers/move.js'
import { createHideWiring, type HideWiring, type HideWiringParts } from './hideWiring.js'
import { createCastDeps } from './castWiring.js'
import { createFleeDeps } from './fleeWiring.js'
import type { DeathSeams } from './assembleDeathSeams.js'
import { createPvpAttackDeps } from './pvpWiring.js'
import { createWeaponDrop } from './weaponDrop.js'
import { createWeaponGrowth } from './weaponGrowth.js'

/** 은신과 전투가 공유하는 부품 — wiring이 1회씩 만든 인스턴스를 두 조립에 같은 참조로 넘긴다(#3). */
type SharedParts = Omit<HideWiringParts, 'mrand'> & RoomViewSources

/** 숨어·은신 조립. 해제 헬퍼가 진입 래퍼·이동에도 필요해 전투 조립보다 먼저 부른다. 굴림은 공격과 같은 rng다. */
export function assembleStealth(parts: SharedParts): HideWiring {
  return createHideWiring({ ...parts, mrand: defaultCombatRng })
}

interface CombatParts extends Pick<
  AttackHandlerDeps,
  | 'resolveRoomPlayer'
  | 'resolveRoomPlayerById'
  | 'ledgers'
  | 'openerAwards'
  | 'sendToCharacter'
  | 'familyWar'
> {
  readonly deathSeams: DeathSeams
  readonly moveDeps: MoveBaseDeps
  readonly hide: HideWiring
  readonly spellWorld: SpellWorldDeps
}

/** 전투 명령 의존성 — 시전은 공격에서, 도망은 이동과 공격에서 파생한다. */
interface CombatCommandDeps {
  readonly attackDeps: AttackHandlerDeps
  readonly castDeps: CastHandlerDeps
  readonly fleeDeps: FleeHandlerDeps
}

/**
 * 공격·시전·도망 의존성 조립. 상태 없는 숙련 성장·무기 떨굼 함수 말고는 전부 받은 참조를 그대로 싣는다(#3).
 * `resolveCharacterName`은 world:room 생산자와, `sendToCharacter`·`sendToRoom`은 presence 방송기·라운드 통지기와,
 * `ledgers`는 사망 seam과 같은 참조여야 한다. `openerAwards`는 tick 수집기와 **다른** 오프너 인스턴스다.
 * 필드별 계약은 `AttackHandlerDeps` JSDoc이 단일 출처다.
 */
export function assembleCombatCommands(shared: SharedParts, parts: CombatParts): CombatCommandDeps {
  const {
    deathSeams,
    moveDeps,
    hide,
    resolveRoomPlayer,
    resolveRoomPlayerById,
    ledgers,
    openerAwards,
    sendToCharacter,
    familyWar,
  } = parts
  const base: Omit<AttackHandlerDeps, 'pvp'> = {
    ...deathSeams,
    // 공유 부품은 필드를 명시해 싣는다 — 은신 부품이 늘어도 전투 의존성에 딸려 오지 않는다.
    liveRegistry: shared.liveRegistry,
    combatRegistry: shared.combatRegistry,
    markCharacterDirty: shared.markCharacterDirty,
    now: shared.now,
    resolveRoom: shared.resolveRoom,
    resolveCharacterName: shared.resolveCharacterName,
    sendToRoom: shared.sendToRoom,
    resolveActorFlags: shared.resolveActorFlags,
    resolveSightTraits: shared.resolveSightTraits,
    resolveKnownRoom: shared.resolveKnownRoom,
    currentHour: shared.currentHour,
    presence: shared.presence,
    logger: shared.logger,
    resolveRoomCreature,
    resolveRoomCreatureById,
    resolveRoomPlayer,
    resolveRoomPlayerById,
    rng: defaultCombatRng,
    ledgers,
    openerAwards,
    sendToCharacter,
    familyWar,
    releaseStealth: hide.releaseStealth,
    releaseInvisibility: hide.releaseInvisibility,
    growWeaponProficiency: createWeaponGrowth(shared),
    dropWeapon: createWeaponDrop({
      liveRegistry: shared.liveRegistry,
      markObjectDirty: parts.spellWorld.markObjectDirty,
      logger: shared.logger,
    }),
  }
  // PvP 사망 통지 의존 — 위 공격 의존과 기본 이동 묶음의 참조만 싣는다(pvp-gate-opening §3.7, D14).
  const attackDeps: AttackHandlerDeps = { ...base, pvp: createPvpAttackDeps(base, moveDeps) }
  const castDeps = createCastDeps(attackDeps, parts.spellWorld)
  const fleeDeps = createFleeDeps(moveDeps, attackDeps)
  return { attackDeps, castDeps, fleeDeps }
}
