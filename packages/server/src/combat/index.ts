/**
 * combat 배럴 — dice 프리미티브·기본 CombatRng·전투 튜닝 상수의 공개 인터페이스.
 * 결정적 stub(dice.testutil.ts)은 test-only이므로 배럴에서 제외한다.
 */
export { dice, mdice, defaultCombatRng } from './dice.js'
export {
  CRIT_MULTIPLIER_MIN,
  CRIT_MULTIPLIER_MAX,
  HIT_ROLL_MAX_PLAYER,
  HIT_ROLL_MAX_MONSTER,
  PVP_COOLDOWN_INCREMENT,
  BARBARIAN,
  CLERIC,
  MAGE,
  PALADIN,
  INVINCIBLE,
  MONSTER_SPELL_CAST_CHANCE,
  ATTACK_COOLDOWN_INTERVAL,
  ATTACK_COOLDOWN_BLIND,
} from './constants.js'
export { toPlayerCombatState } from './playerState.js'
export type { PlayerCombatState } from './playerState.js'
export { assemblePlayerCombatState } from './assemblePlayerCombatState.js'
export { createCombatRegistry } from './combatRegistry.js'
export { toCombatant } from './combatant.js'
export {
  hitThreshold,
  playerBaseDamage,
  monsterDamage,
  applyPaladinAlignment,
} from './attackStats.js'
export { checkTargetImmunityPre, checkTargetImmunityPost, checkPvpGate } from './pvp.js'
export { registerEnemy, createDamageLedger, accumulateDamage } from './enmity.js'
export { createCreatureLedgers } from './creatureLedgers.js'
export type { AttackOutcome } from './resolveAttack.js'
export { createCombatTick } from './combatTick.js'
export type {
  CombatTickDeps,
  CombatRoundReport,
  IncomingAction,
  AggroReport,
} from './combatTick.js'
export { initiateAttack } from './initiateAttack.js'
