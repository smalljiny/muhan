import type { CreatureInstance, HealthBar, ServerEvent } from 'shared'
import type { MeleeSkill } from '../../combat/meleeSkill.js'
import type { ActorRef } from '../observerBroadcast.js'

/**
 * 직업 전투 기술 이벤트 빌더(melee-attack-skills 스펙 §3.2) — 본인 `skill:meleeResult`, 사람 피해자
 * `skill:meleeReceived`, 관찰자 `skill:meleeObserved`를 한 함수씩으로 짓는다.
 *
 * 이벤트 타입은 `ServerEvent`에서 파생하고 반환 타입을 명시한다(`attackCommon.ts` `toWireAttack` 선례) —
 * 와이어 스키마가 strict라 필드가 새면 프레임 전체가 런타임에 거부되므로, 그 드리프트를 이 파일의 컴파일
 * 에러로 끌어온다. 관찰자 이벤트는 원본 방 문구에 수치가 없어 `damage`를 싣지 않는다. 교란은 피해·처치가
 * 없어 `died`를 항상 false로 싣는다(스키마 refine과 같은 규칙).
 */

export type MeleeResultEvent = Extract<ServerEvent, { type: 'skill:meleeResult' }>
export type MeleeReceivedEvent = Extract<ServerEvent, { type: 'skill:meleeReceived' }>
export type MeleeObservedEvent = Extract<ServerEvent, { type: 'skill:meleeObserved' }>

/** 와이어 대상 — 몬스터·사람 판별 유니온. */
export type MeleeTarget = MeleeResultEvent['target']

/** 세 이벤트가 공유하는 판정 결과. `damage`는 대상에 실제로 깎은 값(실패·교란 0)이다. */
export interface MeleeOutcome {
  readonly succeeded: boolean
  readonly damage: number
  readonly died: boolean
}

/** 몬스터 대상 — 죽은 뒤에도 "방금 지목한 그 개체"의 식별자를 싣는다. */
export function creatureMeleeTarget(creature: CreatureInstance): MeleeTarget {
  return { kind: 'creature', instanceId: creature.instanceId, name: creature.name }
}

/** 사람 대상 와이어 target. */
export type PlayerMeleeTarget = Extract<MeleeTarget, { kind: 'player' }>

/** 사람 대상 — 사망 뒤 부활해도 "방금 지목한 그 캐릭터"의 식별자를 싣는다. */
export function playerMeleeTarget(victim: ActorRef): PlayerMeleeTarget {
  return { kind: 'player', characterId: victim.characterId, name: victim.name }
}

/** 교란은 처치가 없다 — `died`를 false로 고정한다. */
function diedFor(skill: MeleeSkill, outcome: MeleeOutcome): boolean {
  return skill !== 'circle' && outcome.died
}

/**
 * 본인 결과 — 상태 이벤트라 correlationId를 싣지 않는다. 대상의 체력 막대는 차기가 맞았을 때만 있고 본인에게만
 * 보내므로, 세 이벤트가 함께 쓰는 `MeleeOutcome`이 아니라 인자로 받는다.
 */
export function buildMeleeResult(
  skill: MeleeSkill,
  target: MeleeTarget,
  outcome: MeleeOutcome,
  targetHealth: HealthBar | null,
): MeleeResultEvent {
  return {
    type: 'skill:meleeResult',
    skill,
    target,
    succeeded: outcome.succeeded,
    damage: outcome.damage,
    died: diedFor(skill, outcome),
    targetHealth,
  }
}

/** 사람 피해자 통지 — 피해자에게 투명한 공격자는 `attacker: null`(`actorRefFor`)이다. */
export function buildMeleeReceived(
  skill: MeleeSkill,
  attacker: ActorRef | null,
  attackerMale: boolean,
  outcome: MeleeOutcome,
): MeleeReceivedEvent {
  return {
    type: 'skill:meleeReceived',
    skill,
    attacker,
    attackerMale,
    succeeded: outcome.succeeded,
    damage: outcome.damage,
    died: diedFor(skill, outcome),
  }
}

/** 관찰자 통지 — 피해 수치를 싣지 않는다. */
export function buildMeleeObserved(
  skill: MeleeSkill,
  actor: ActorRef,
  actorMale: boolean,
  target: MeleeTarget,
  outcome: MeleeOutcome,
): MeleeObservedEvent {
  return {
    type: 'skill:meleeObserved',
    skill,
    actor,
    actorMale,
    target,
    succeeded: outcome.succeeded,
    died: diedFor(skill, outcome),
  }
}
