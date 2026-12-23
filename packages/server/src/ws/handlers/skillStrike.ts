import type { CreatureInstance, ServerEvent } from 'shared'
import { applyCombatantDamage, toCombatant } from '../../combat/combatant.js'
import { accumulateDamage } from '../../combat/enmity.js'
import { forgetCharmOnKill } from '../../combat/charmList.js'
import { killQuestEventsFor } from '../killQuestEvents.js'
import { notifyContributors } from '../notifyContributors.js'
import { withOpenerAwards } from '../withOpenerAwards.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'
import type { RegisteredSkillAttacker, SkillCommand } from './skillExecCommon.js'

/**
 * 직업 기술의 몬스터 타격 단계 — 근접 기술(`meleeSkillCreature.ts`)과 대기 공유 기술(`turnCooldownSkill.ts`)이
 * 함께 쓴다.
 */

/**
 * 굴림까지 간 판정. `damage`는 피해를 주는 명중에만 있다 — `amount`는 운영진 상한 뒤 실제로 깎을 값, `ledger`는
 * 원장 `m`(원본 순서의 상한 전 값). 교란 성공은 `succeeded`여도 피해가 없어 `damage`가 없다.
 */
export interface CreatureStrike {
  readonly succeeded: boolean
  readonly damage?: { readonly amount: number; readonly ledger: number }
}

/** 타격의 결과 — 처치 여부와, 응답의 `character:stats` 바로 뒤에 실을 행위자 본인의 임무 이벤트. */
export interface CreatureStrikeResult {
  readonly died: boolean
  readonly questEvents: readonly ServerEvent[]
}

const SURVIVED: CreatureStrikeResult = { died: false, questEvents: [] }

/** 피해 적용 → (처치면) 매혹 정리·사망 seam·기여자 통지. 피해 없는 판정(빗맞음·교란)은 건너뛴다. */
export function strikeCreature<C extends SkillCommand>(
  deps: AttackHandlerDeps,
  attacker: RegisteredSkillAttacker<C>,
  creature: CreatureInstance,
  strike: CreatureStrike,
): CreatureStrikeResult {
  if (strike.damage === undefined) return SURVIVED
  const { actor, room, now } = attacker.prepared
  accumulateDamage(deps.ledgers.for(creature.instanceId), actor.characterId, strike.damage.ledger)
  applyCombatantDamage(toCombatant(creature), strike.damage.amount)
  if (creature.hpcur >= 1) return SURVIVED
  // 오프너 범위 수집기를 사망 seam 한 번에만 켠다 — 기여자 수령자를 `end()` 전에 복사한다.
  const awards = withOpenerAwards(deps, () => {
    forgetCharmOnKill(attacker.state, creature)
    deps.fireCreatureDeath(creature, room, now)
  })
  notifyContributors(deps, awards, actor.characterId, now)
  return { died: true, questEvents: killQuestEventsFor(awards.quests, actor.characterId) }
}
