import type { CreatureInstance, ServerEvent } from 'shared'
import { projectRoomView } from '../../world/roomView.js'
import { F_ISSET, MBEFUD, MENONL, MMALES, MMGONL, MUNKIL, PHIDDN } from '../../world/hexFlags.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { applyCombatantDamage, toCombatant } from '../../combat/combatant.js'
import { accumulateDamage, registerEnemy } from '../../combat/enmity.js'
import { forgetCharmOnKill } from '../../combat/charmList.js'
import { playerSelfDice } from '../../combat/attackStats.js'
import { CARETAKER } from '../../combat/constants.js'
import {
  BACKSTAB_MISS_MULTIPLIER,
  BASH_INTERVAL,
  CIRCLE_INTERVAL_FAIL,
  CIRCLE_INTERVAL_SUCCESS,
  KICK_HIT_INTERVAL,
  KICK_INTERVAL,
  backstabDamage,
  backstabInterval,
  bashBefuddleDuration,
  bashChance,
  bashDamage,
  capCaretakerTarget,
  circleChance,
  circleDuration,
  kickChance,
  kickDamage,
  rollSkillChance,
  rollSkillHit,
  skillHitThreshold,
  type MeleeSkill,
  type SkillTarget,
} from '../../combat/meleeSkill.js'
import { MELEE_SKILL_TEXT } from '../../combat/meleeSkillRules.js'
import { applyDebuffToCreature } from '../../magic/castDebuff.js'
import { realmGrowthAmount } from '../../magic/realmGrowth.js'
import { notifyContributors } from '../notifyContributors.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import { withOpenerAwards } from '../withOpenerAwards.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'
import {
  buildMeleeObserved,
  buildMeleeResult,
  creatureMeleeTarget,
  type MeleeOutcome,
} from './meleeSkillEvents.js'
import {
  isMaleAttacker,
  registerSkillState,
  rejectMeleeSkill,
  releaseSkillInvisibility,
  releaseSkillStealth,
  respondMeleeSkill,
  skillAttacker,
  startMeleeSkill,
  type MeleeSkillAttacker,
  type PreparedMeleeSkill,
  type RegisteredSkillAttacker,
  type SkillCommand,
} from './meleeSkillExecCommon.js'

/**
 * 직업 전투 기술 몬스터 대상 실행 모듈(melee-attack-skills 스펙 §3.3).
 *
 * 사전 단계(`meleeSkill.ts`, 부작용 없음)를 모두 통과한 준비값을 받아 원본 순서대로 해제·전투상태 재조립·대기
 * 소모·무적 거부·적대 등록·굴림·피해·원장·혼동·처치·통지·되쓰기를 한다. 기술마다 순서가 섞이므로 실행 순서는
 * 단계 이름 표가 아니라 기술별 함수 표 `CREATURE_FLOWS`로 두고, 공격자 쪽 공통
 * 단계(해제·재조립·거부·응답)는 `meleeSkillExecCommon.ts`에 두어 사람 대상 실행(`meleeSkillPlayer.ts`)과 공유한다.
 *
 * | 기술 | 실행 순서 | 원본 |
 * |---|---|---|
 * | 기습 | 투명 해제 → 재조립 → `nextAttackAt = now + (민첩 > 18 ? 1 : 2)` → 적대 → MMGONL/MENONL(클래스 조건 없음, 은신 유지) → 은신 스냅샷 → 은신 해제 → 1d20 → 빗맞음이면 대기 ×3 | command7.c:428-520 |
 * | 교란 | 은신 → 투명 해제 → 재조립 → MUNKIL(대기 미소모) → 적대 → 1d100 → 혼동 → `nextAttackAt = now + 2/3` | command8.c:422-473 |
 * | 맹공 | 재조립 → `nextAttackAt = now + 1` → 은신·투명 해제 → MUNKIL·MMGONL·MENONL(적대 미등록) → 적대 → 1d100 → 1d20 → 혼동 → 피해 | command8.c:575-699 |
 * | 차기 | 재조립 → `nextKickAt = now + 2` → 은신·투명 해제 → MUNKIL·MMGONL·MENONL(`class < CARETAKER`) → 적대 → 1d100 → 1d20 → 피해 → `nextKickAt = now + 3` | command8.c:1240-1332 |
 *
 * - 투명 해제는 공통 단계 `releaseSkillInvisibility`가 `releaseInvisibility(id, 'skill')`로 한다(해제 문구 선두 `unveiledLead`).
 * - 기습 은신 판정은 준비값 `flags`의 PHIDDN 스냅샷이다(해제 전 값).
 * - 실행 단계 거부는 `[...lead, error{rule_rejected}]`만 낸다 — 관찰자 통지·`character:stats` 없음(OQ1·OQ7).
 *   기습 거부의 찌르기 문구가 빠지는 것은 알려진 차이다.
 * - 대상 HP < 1(사망 취소 상태)이면 굴림·피해·원장·사망 없이 빗맞음이다(D10, `resolveAttack` 진입 가드).
 * - 혼동은 `applyDebuffToCreature`(혼동술과 같은 필드·만료, D18). 무기 마모는 옮기지 않는다(D11).
 * - 기습·맹공은 피해 적용 앞에서 무기 숙련 성장을 알린다(`notifyWeaponGrowth`). 교란·차기에는 없다.
 * - 처치: `forgetCharmOnKill` → `fireCreatureDeath` 1회(`withOpenerAwards` 안) → 기여자 통지(공격자 제외) →
 *   관찰자 `skill:meleeObserved{died}` → `world:room`. 공격자 응답은 재조회 문서로 되쓴 뒤
 *   `[...lead, skill:meleeResult, character:stats, (처치면) world:room]`이다(사망 seam 재조회 — `attack.ts` 헤더).
 */

/** 몬스터 대상 준비값. */
export interface PreparedCreatureMeleeSkill extends PreparedMeleeSkill {
  readonly creature: CreatureInstance
}

/**
 * 굴림까지 간 판정. `damage`는 피해를 주는 명중에만 있다 — `amount`는 운영진 상한 뒤 실제로 깎을 값, `ledger`는
 * 원장 `m`(원본 순서의 상한 전 값). 교란 성공은 `succeeded`여도 피해가 없어 `damage`가 없다.
 */
export interface CreatureStrike {
  readonly succeeded: boolean
  readonly damage?: { readonly amount: number; readonly ledger: number }
}

/** 기술 흐름의 결과 — 실행 단계 거부 문구이거나, 등록을 마친 공격자와 굴림 판정. */
type FlowResult =
  | { readonly rejected: string }
  | { readonly attacker: RegisteredSkillAttacker; readonly strike: CreatureStrike }

type CreatureFlow = (
  deps: AttackHandlerDeps,
  attacker: MeleeSkillAttacker,
  creature: CreatureInstance,
) => FlowResult

const MISS: CreatureStrike = { succeeded: false }

function creatureTarget(creature: CreatureInstance): SkillTarget {
  return {
    kind: 'monster',
    level: creature.level,
    dexterity: creature.dexterity,
    flags: creature.flags,
  }
}

/**
 * 몬스터 무적 거부 문구(없으면 undefined). MUNKIL은 기습이 사전 단계에서 봐서 `checkUnkillable`로 가른다.
 * MMGONL·MENONL 문구가 없는 기술(교란)은 그 검사도 없다. MENONL은 무기 adjustment < 1(맨손 포함)이면
 * 거부하며, 클래스 조건(`class < CARETAKER`)은 차기에만 있다(command8.c:1261 vs command7.c:448·command8.c:597).
 */
function creatureImmunity(
  skill: MeleeSkill,
  state: PlayerCombatState,
  creature: CreatureInstance,
  checkUnkillable: boolean,
): string | undefined {
  const text = MELEE_SKILL_TEXT[skill]
  const { flags, name } = creature
  if (checkUnkillable && F_ISSET(flags, MUNKIL)) return text.unkillable(F_ISSET(flags, MMALES))
  if (text.magicOnly !== undefined && F_ISSET(flags, MMGONL)) return text.magicOnly(name)
  const classGated = skill === 'kick' && state.class >= CARETAKER
  const unenchanted = state.weapon === null || state.weapon.adjustment < 1
  if (text.enchantedOnly !== undefined && F_ISSET(flags, MENONL) && !classGated && unenchanted) {
    return text.enchantedOnly(name)
  }
  return undefined
}

/** 명중 임계(1d20) — 기습은 은신 스냅샷을 쓴다. */
function threshold(
  skill: MeleeSkill,
  state: PlayerCombatState,
  creature: CreatureInstance,
  hidden = false,
): number {
  return skillHitThreshold({ skill, thaco: state.thaco, armor: creature.armor, hidden })
}

/** 혼동 부여(교란 성공·맹공 명중) — 혼동술과 같은 필드·만료(D18). */
function befuddle(creature: CreatureInstance, dur: number, now: number): void {
  applyDebuffToCreature(creature, { applied: true, flag: MBEFUD, dur }, now)
}

/** 원장 `m = min(hpcur, n)`과 운영진 상한 피해 — 기습·차기(상한 전 원장). */
function strikeOf(raw: number, creature: CreatureInstance): CreatureStrike {
  const damage = {
    amount: capCaretakerTarget(raw, creature.class),
    ledger: Math.min(creature.hpcur, raw),
  }
  return { succeeded: true, damage }
}

/** 기습 — command7.c:428-520. */
const backstab: CreatureFlow = (deps, attacker, creature) => {
  const { now, actor, flags: snapshot } = attacker.prepared
  releaseSkillInvisibility(deps, attacker)
  registerSkillState(deps, attacker)
  const interval = backstabInterval(attacker.state.dexterity)
  attacker.state.nextAttackAt = now + interval
  registerEnemy(creature, actor.characterId)
  const rejected = creatureImmunity('backstab', attacker.state, creature, false)
  if (rejected !== undefined) return { rejected }
  const hidden = F_ISSET(snapshot, PHIDDN)
  releaseSkillStealth(deps, attacker)
  const { state } = attacker
  const hit =
    creature.hpcur >= 1 && rollSkillHit(deps.rng, threshold('backstab', state, creature, hidden))
  if (!hit) {
    state.nextAttackAt = now + interval * BACKSTAB_MISS_MULTIPLIER
    return { attacker, strike: MISS }
  }
  // 원본은 맨손이면 자기 주사위로 떨어진다(무기 단계가 먼저 막아 도달하지 않는다).
  const dice = state.weapon ?? playerSelfDice(state)
  const raw = backstabDamage(deps.rng, { dice, attackerClass: state.class })
  return { attacker, strike: strikeOf(raw, creature) }
}

/** 교란 — command8.c:422-473. 피해·처치가 없다. */
const circle: CreatureFlow = (deps, attacker, creature) => {
  const { now, actor } = attacker.prepared
  releaseSkillStealth(deps, attacker)
  releaseSkillInvisibility(deps, attacker)
  registerSkillState(deps, attacker)
  const { state } = attacker
  const rejected = creatureImmunity('circle', state, creature, true)
  if (rejected !== undefined) return { rejected }
  registerEnemy(creature, actor.characterId)
  const chance = circleChance(skillAttacker(state), creatureTarget(creature))
  const succeeded = rollSkillChance(deps.rng, chance)
  if (succeeded) befuddle(creature, circleDuration(deps.rng, state.class), now)
  state.nextAttackAt = now + (succeeded ? CIRCLE_INTERVAL_SUCCESS : CIRCLE_INTERVAL_FAIL)
  return { attacker, strike: { succeeded } }
}

/** 맹공 — command8.c:575-699. */
const bash: CreatureFlow = (deps, attacker, creature) => {
  const { now, actor } = attacker.prepared
  registerSkillState(deps, attacker)
  attacker.state.nextAttackAt = now + BASH_INTERVAL
  releaseSkillStealth(deps, attacker)
  releaseSkillInvisibility(deps, attacker)
  const { state } = attacker
  const rejected = creatureImmunity('bash', state, creature, true)
  if (rejected !== undefined) return { rejected }
  registerEnemy(creature, actor.characterId)
  const hit =
    creature.hpcur >= 1 &&
    rollSkillChance(deps.rng, bashChance(skillAttacker(state), creatureTarget(creature))) &&
    rollSkillHit(deps.rng, threshold('bash', state, creature))
  if (!hit) return { attacker, strike: MISS }
  befuddle(creature, bashBefuddleDuration(deps.rng), now)
  const { damage, ledgerAmount } = bashDamage(deps.rng, {
    weapon: state.weapon,
    selfDice: playerSelfDice(state),
    attackerClass: state.class,
    targetHp: creature.hpcur,
  })
  const amount = capCaretakerTarget(damage, creature.class)
  return { attacker, strike: { succeeded: true, damage: { amount, ledger: ledgerAmount } } }
}

/** 차기 — command8.c:1240-1332. LT_KICK(`nextKickAt`)만 쓰고 `nextAttackAt`은 건드리지 않는다. */
const kick: CreatureFlow = (deps, attacker, creature) => {
  const { now, actor } = attacker.prepared
  registerSkillState(deps, attacker)
  attacker.state.nextKickAt = now + KICK_INTERVAL
  releaseSkillStealth(deps, attacker)
  releaseSkillInvisibility(deps, attacker)
  const { state } = attacker
  const rejected = creatureImmunity('kick', state, creature, true)
  if (rejected !== undefined) return { rejected }
  registerEnemy(creature, actor.characterId)
  const hit =
    creature.hpcur >= 1 &&
    rollSkillChance(deps.rng, kickChance(skillAttacker(state), creatureTarget(creature))) &&
    rollSkillHit(deps.rng, threshold('kick', state, creature))
  if (!hit) return { attacker, strike: MISS }
  const strike = strikeOf(kickDamage(deps.rng, playerSelfDice(state)), creature)
  state.nextKickAt = now + KICK_HIT_INTERVAL
  return { attacker, strike }
}

/** 기술별 실행 순서(스펙 §3.3 표). */
const CREATURE_FLOWS: Readonly<Record<MeleeSkill, CreatureFlow>> = { backstab, circle, bash, kick }

/** 피해 적용 → (처치면) 매혹 정리·사망 seam·기여자 통지. 처치했으면 true. 피해 없는 판정(빗맞음·교란)은 건너뛴다. */
export function strikeCreature<C extends SkillCommand>(
  deps: AttackHandlerDeps,
  attacker: RegisteredSkillAttacker<C>,
  creature: CreatureInstance,
  strike: CreatureStrike,
): boolean {
  if (strike.damage === undefined) return false
  const { actor, room, now } = attacker.prepared
  accumulateDamage(deps.ledgers.for(creature.instanceId), actor.characterId, strike.damage.ledger)
  applyCombatantDamage(toCombatant(creature), strike.damage.amount)
  if (creature.hpcur >= 1) return false
  // 오프너 범위 수집기를 사망 seam 한 번에만 켠다 — 기여자 수령자를 `end()` 전에 복사한다.
  const { awardedIds } = withOpenerAwards(deps, () => {
    forgetCharmOnKill(attacker.state, creature)
    deps.fireCreatureDeath(creature, room, now)
  })
  notifyContributors(deps, awardedIds, actor.characterId, now)
  return true
}

/**
 * 기습·맹공의 무기 숙련 성장 통지(command7.c:488-499, command8.c:646-658) — 양은 원장 `m`으로 계산한다.
 * `strikeCreature`는 성장이 없는 대기 공유 기술도 쓰므로 그 안에 두지 않는다.
 */
function notifyWeaponGrowth(
  deps: AttackHandlerDeps,
  { state, prepared }: RegisteredSkillAttacker,
  { experience, hpmax }: CreatureInstance,
  { damage }: CreatureStrike,
): void {
  const { skill } = prepared.command
  const index = state.weapon?.proficiencyIndex
  if ((skill !== 'backstab' && skill !== 'bash') || !damage || index === undefined) return
  const amount = realmGrowthAmount(damage.ledger, experience ?? 0, hpmax)
  if (amount > 0) deps.growWeaponProficiency?.(state.characterId, index, amount)
}

/**
 * 몬스터 대상 실행 — 기술별 흐름 → 숙련 성장 → 피해·처치 → 관찰자 통지 → 되쓰기·응답. 반환 규칙은 파일 머리 주석.
 */
export function executeCreatureMeleeSkill(
  deps: AttackHandlerDeps,
  prepared: PreparedCreatureMeleeSkill,
): ServerEvent | readonly ServerEvent[] {
  const { creature, command, actor, room } = prepared
  const { skill } = command
  const started = startMeleeSkill(prepared)
  const result = CREATURE_FLOWS[skill](deps, started, creature)
  if ('rejected' in result) return rejectMeleeSkill(started, result.rejected)
  const { attacker, strike } = result

  notifyWeaponGrowth(deps, attacker, creature, strike)
  const died = strikeCreature(deps, attacker, creature, strike)
  const damage = strike.damage?.amount ?? 0
  const outcome: MeleeOutcome = { succeeded: strike.succeeded, damage, died }
  const target = creatureMeleeTarget(creature)
  const male = isMaleAttacker(attacker)
  // 관찰자 통지는 처치·기여자 통지 뒤, 공격자 재조회 앞이다 — 재조회 실패와 무관하게 방이 처치를 안다(D10 선례).
  broadcastToObservers(deps, room, actor.characterId, {
    observed: (name) =>
      buildMeleeObserved(skill, { characterId: actor.characterId, name }, male, target, outcome),
    killed: died,
    logFields: { attackerId: actor.characterId, targetInstanceId: creature.instanceId, skill },
  })
  // 처치면 사망 seam이 방 creatures[]에서 이미 뺐다 — 공격자 소켓에만 방 뷰를 덧붙인다.
  const tail: ServerEvent[] = died
    ? [{ type: 'world:room', ...projectRoomView(room, deps, actor.characterId) }]
    : []
  return respondMeleeSkill(deps, attacker, buildMeleeResult(skill, target, outcome), tail)
}
