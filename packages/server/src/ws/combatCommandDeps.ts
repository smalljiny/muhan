import { defaultCombatRng } from '../combat/dice.js'
import { resolveRoomCreature, resolveRoomCreatureById } from '../world/roomTargetResolvers.js'
import type { AttackHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { MoveHandlerDeps } from './handlers/move.js'
import { createHideWiring, type HideWiring, type HideWiringParts } from './hideWiring.js'
import { createCastDeps } from './castWiring.js'
import { createFleeDeps } from './fleeWiring.js'
import type { DeathSeams } from './assembleDeathSeams.js'

// 은신과 전투가 공유하는 참조를 한 번만 묶는다. 은신 해제는 진입 래퍼와 이동 조립에도 필요하다.
type SharedParts = Omit<HideWiringParts, 'mrand'>
export function assembleStealth(parts: SharedParts) {
  return createHideWiring({ ...parts, mrand: defaultCombatRng })
}

interface CombatParts extends Pick<
  AttackHandlerDeps,
  'resolveRoomPlayer' | 'resolveRoomPlayerById' | 'ledgers' | 'openerAwards' | 'sendToCharacter'
> {
  readonly deathSeams: DeathSeams
  readonly moveDeps: MoveHandlerDeps
  readonly hide: HideWiring
}

export function assembleCombatCommands(shared: SharedParts, parts: CombatParts) {
  const {
    deathSeams,
    moveDeps,
    hide,
    resolveRoomPlayer,
    resolveRoomPlayerById,
    ledgers,
    openerAwards,
    sendToCharacter,
  } = parts
  const attackDeps: AttackHandlerDeps = {
    ...deathSeams,
    ...shared,
    resolveRoomCreature,
    resolveRoomCreatureById,
    resolveRoomPlayer,
    resolveRoomPlayerById,
    rng: defaultCombatRng,
    ledgers,
    openerAwards,
    sendToCharacter,
    releaseStealth: hide.releaseStealth,
    releaseInvisibility: hide.releaseInvisibility,
  }
  const castDeps = createCastDeps(attackDeps)
  const fleeDeps = createFleeDeps(moveDeps, attackDeps)
  return { attackDeps, castDeps, fleeDeps }
}
