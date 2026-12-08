/**
 * magic 배럴 — 몬스터·플레이어 공유 Caster 추상과 주문 디스패치의 공개 인터페이스(#84).
 *
 * 카탈로그(SPELL_CATALOG·spellByNo·OSPELL_GRID)는 shared/magic이 담당하므로 여기서 재노출하지
 * 않는다 — server 모듈은 시전 어댑터(Caster)·연결(SpellDispatch)·게이트(gate)·spell_fail과
 * 공격주문 데미지 effect(mprofic·offensiveSpell·registerOffensiveSpells)를 노출한다.
 */
export { toCaster, type Caster } from './caster.js'
export { SpellDispatch, type ResolveResult } from './dispatch.js'
export type { CastContext } from './castContext.js'
export {
  evaluateGate,
  applyCastGate,
  type GateResult,
  type GateFailure,
  type CastRequirement,
} from './gate.js'
export { spellFail, spellFailChance, rollsSpellFail } from './spellFail.js'
export { mprofic } from './mprofic.js'
export {
  offensiveSpell,
  computeBns,
  registerOffensiveSpells,
  REARTH,
  RWINDR,
  RFIRER,
  RWATER,
  TIER5_MAGE_ONLY,
  type SpellDamageOutcome,
  type SpellBlocked,
  type OffensiveSpellRequest,
  type OffensiveSpellHandler,
} from './offensiveSpell.js'
export {
  castOffensiveAt,
  castOffensiveSelf,
  type CastOffensiveResult,
  type CastOffensiveSelfResult,
  type CastMageOnly,
  type SelfCastContext,
} from './castOffensive.js'
export { crtSpell, selectSpell, isSelfTargetSpell } from './crtSpell.js'
export {
  resistBuff,
  projectResistFlags,
  registerResistBuffs,
  RESIST_SPELLS,
  registerTimedBuffs,
  projectBuffFlags,
  TIMED_BUFF_SPELLS,
  type BuffEffectRequest,
  type BuffEffectHandler,
} from './buffEffects.js'
export {
  registerDebuffs,
  DEBUFF_SPELLS,
  type DebuffOutcome,
  type DebuffEffectRequest,
  type DebuffEffectHandler,
} from './debuffEffects.js'
export {
  registerInstantEffects,
  registerCureEffects,
  INSTANT_SPELLS,
  type HealOutcome,
  type InstantOutcome,
  type InstantEffectRequest,
  type InstantEffectHandler,
  type CureEffectHandler,
} from './instantEffects.js'
export {
  canTeachSpllv,
  study,
  teach,
  type SpellBook,
  type StudyChar,
  type StudyFailure,
  type StudyResult,
  type TeachCaster,
  type TeachTarget,
  type TeachFailure,
  type TeachResult,
} from './learning.js'
