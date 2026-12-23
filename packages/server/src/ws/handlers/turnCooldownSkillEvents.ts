import type { CreatureInstance, ServerEvent } from 'shared'
import type { TurnCooldownResolution, TurnCooldownSkill } from '../../combat/turnCooldownSkill.js'
import type { ActorRef } from '../observerBroadcast.js'

/**
 * 직업 대기 공유 기술 이벤트 빌더(turn-cooldown-skills 스펙 §3.2) — 본인 `skill:turnCooldownResult`, 관찰자
 * `skill:turnCooldownObserved`를 한 함수씩으로 짓는다.
 *
 * - 이벤트 타입은 `ServerEvent`에서 파생하고 반환 타입을 명시한다 — strict 스키마와 어긋나면 컴파일 에러가 된다
 *   (`meleeSkillEvents.ts` 선례).
 * - 와이어 `damage`는 `wireDamage`(D6) — `outcome === 'damaged'`일 때만 피해량을 싣는다. 방혼술 소멸의 내부 보고
 *   `damage:{amount: hpcur}`는 사망 경로(`strikeCreature`) 재사용용이라 와이어에는 0이다(스키마 refine
 *   `damage > 0 ⇒ damaged`).
 * - 관찰자 이벤트는 대명사 필드가 없다(원문 "그의" 고정).
 */

export type TurnCooldownResultEvent = Extract<ServerEvent, { type: 'skill:turnCooldownResult' }>
export type TurnCooldownObservedEvent = Extract<ServerEvent, { type: 'skill:turnCooldownObserved' }>

/** 와이어 대상 — 몬스터뿐이다. */
export type TurnCooldownWireTarget = TurnCooldownResultEvent['target']

/** 몬스터 대상 — 죽은 뒤에도 "방금 지목한 그 개체"의 식별자를 싣는다. */
export function turnCooldownTarget(creature: CreatureInstance): TurnCooldownWireTarget {
  return { instanceId: creature.instanceId, name: creature.name }
}

/** 와이어 피해 — `outcome === 'damaged' ? amount : 0`(D6). */
export function wireDamage(resolution: TurnCooldownResolution): number {
  return resolution.outcome === 'damaged' ? (resolution.damage?.amount ?? 0) : 0
}

/** 두 이벤트 공통 필드(skill·target·outcome·damage·died). */
function outcomeFields(
  skill: TurnCooldownSkill,
  target: TurnCooldownWireTarget,
  resolution: TurnCooldownResolution,
  died: boolean,
) {
  return { skill, target, outcome: resolution.outcome, damage: wireDamage(resolution), died }
}

/** 본인 결과 — 상태 이벤트라 correlationId를 싣지 않는다. */
export function buildTurnCooldownResult(
  skill: TurnCooldownSkill,
  target: TurnCooldownWireTarget,
  resolution: TurnCooldownResolution,
  died: boolean,
): TurnCooldownResultEvent {
  return { type: 'skill:turnCooldownResult', ...outcomeFields(skill, target, resolution, died) }
}

/** 관찰자 통지 — 혈도봉쇄·독살포 방 문구가 수치를 쓰므로 `damage`를 싣는다. */
export function buildTurnCooldownObserved(
  skill: TurnCooldownSkill,
  actor: ActorRef,
  target: TurnCooldownWireTarget,
  resolution: TurnCooldownResolution,
  died: boolean,
): TurnCooldownObservedEvent {
  return {
    type: 'skill:turnCooldownObserved',
    actor,
    ...outcomeFields(skill, target, resolution, died),
  }
}
