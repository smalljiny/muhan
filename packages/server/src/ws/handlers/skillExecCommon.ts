import type { ClientCommand, RoomNode, ServerEvent, UnveilCause } from 'shared'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import type { SkillAttacker } from '../../combat/meleeSkill.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { unveiledLead, withLead } from '../invisibilityRelease.js'
import { makeErrorEvent } from '../serverEvent.js'
import { liveMissingError } from '../writeBackCaster.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'
import { writeBackVitals } from './attackCommon.js'

/**
 * 직업 기술 실행 단계 공통(melee-attack-skills 스펙 §3.3) — 근접 기술의 몬스터 대상(`meleeSkillCreature.ts`)·
 * 사람 대상(`meleeSkillPlayer.ts`) 실행과 대기 공유 기술(`turnCooldownSkill.ts`)이 공유하는 준비값 타입과
 * 공격자 쪽 단계(해제·재조립·거부·되쓰기 응답)다.
 *
 * - 해제가 엔트리를 바꾸면 같은 `now`로 flags를 다시 합성하고, 이미 등록했으면 다시 조립·등록한다(소모한 대기는
 *   carry로 이어받는다). 투명 해제 헬퍼도 등록 상태를 재조립하므로(`refreshCombatState`) 이후 단계는 늘
 *   `attacker.state`의 최신 등록 상태를 쓴다.
 * - 재조립 carry는 지금 등록된 상태에서 잇는다 — 첫 재조립이면 사전 단계의 `registered`와 같은 상태(또는 투명
 *   해제가 그것을 재조립한 상태)이고, 미등록(첫 사용)이면 문서 값으로 시작한다(`attack.ts` (8)과 같다).
 * - 명령 타입 `C`(기본값 근접 기술)·투명 해제 원인(기본값 `'skill'`)을 일반화하고 결과는 `SkillResultEvent`로
 *   받아 대기 공유 기술도 같은 단계를 쓴다 — 근접 기술 동작은 바뀌지 않는다(turn-cooldown-skills D14).
 */

export type MeleeSkillCommand = Extract<ClientCommand, { type: 'skill:melee' }>
/** 공통 단계가 명령에서 읽는 것은 상관 id뿐이다. */
export type SkillCommand = { readonly id?: string | undefined }
/** 응답 함수가 받는 결과 — 근접 기술과 대기 공유 기술의 결과 이벤트뿐이다. */
export type SkillResultEvent = Extract<
  ServerEvent,
  { type: 'skill:meleeResult' | 'skill:turnCooldownResult' }
>

/**
 * 사전 단계를 통과한 준비값 — 근접 기술(몬스터·사람)과 대기 공유 기술 실행이 공유한다.
 * `flags`는 사전 단계가 1회 합성한 스냅샷이다.
 */
export interface PreparedSkill<C extends SkillCommand = MeleeSkillCommand> {
  readonly actor: ActorContext
  readonly command: C
  readonly now: number
  readonly room: RoomNode
  readonly live: LiveCharacter
  readonly flags: string
  /**
   * 사전 단계가 읽은 등록 전투상태(미등록이면 undefined). 근접 기술(`meleeSkill.ts`)은 이 값으로 대기 게이트
   * (`nextAttackAt`·`nextKickAt`)를 판정하고, 대기 공유 기술(`turnCooldownSkill.ts`)은 담기만 한다.
   * 실행 단계는 이 값을 읽지 않고 `combatRegistry`에서 다시 읽는다 — 투명 해제가 그사이 재조립할 수 있어서다.
   */
  readonly registered: PlayerCombatState | undefined
}

/**
 * 실행 중 공격자 — 해제마다 `current`·`flags`가, 재조립마다 `state`가 바뀐다(라이브 가변 carve-out, `attack.ts`
 * 재조립과 같은 모델). `lead`는 투명 해제 응답 선두다.
 */
export interface SkillExecAttacker<C extends SkillCommand = MeleeSkillCommand> {
  readonly prepared: PreparedSkill<C>
  current: LiveCharacter
  flags: string
  state: PlayerCombatState | undefined
  lead: readonly ServerEvent[]
}

/** 전투상태를 등록한 뒤의 공격자 — `state`는 늘 지금 등록된 객체다(해제가 재등록하면 함께 바뀐다). */
export type RegisteredSkillAttacker<C extends SkillCommand = MeleeSkillCommand> =
  SkillExecAttacker<C> & {
    state: PlayerCombatState
  }

/** 실행 단계의 시작 — 아직 해제·등록 전이다. */
export function startSkill<C extends SkillCommand = MeleeSkillCommand>(
  prepared: PreparedSkill<C>,
): SkillExecAttacker<C> {
  return {
    prepared,
    current: prepared.live,
    flags: prepared.flags,
    state: undefined,
    lead: [],
  }
}

/**
 * 전투상태 재조립·등록 — `assemblePlayerCombatState(current, flags, toCarry(등록 상태))`. carry는 지금 등록된
 * 상태(첫 등록이면 사전 단계의 `registered`, 투명 해제가 재조립했으면 그 상태)에서 이어받는다. 미등록이면 문서 값.
 * 호출 뒤 `attacker.state`는 등록한 객체로 좁혀진다.
 */
export function registerSkillState<C extends SkillCommand = MeleeSkillCommand>(
  deps: Pick<AttackHandlerDeps, 'combatRegistry'>,
  attacker: SkillExecAttacker<C>,
): asserts attacker is RegisteredSkillAttacker<C> {
  const registered = deps.combatRegistry.get(attacker.prepared.actor.characterId)
  const carry = registered === undefined ? undefined : toCarry(registered)
  const state = assemblePlayerCombatState(attacker.current, attacker.flags, carry)
  deps.combatRegistry.register(state)
  attacker.state = state
}

/**
 * 해제가 돌려준 엔트리를 받아들인다. 바뀌지 않았으면 무동작. 아직 등록 전이면 flags만 다시 합성한다. 등록 뒤라면
 * 투명 해제 헬퍼가 이미 재조립·등록한 상태(등록 객체가 바뀜)는 다시 읽기만 하고, 은신 해제처럼 등록 상태를
 * 건드리지 않는 해제는 같은 `now`로 다시 조립·등록한다(소모한 대기는 carry로 이어받는다).
 */
function adopt<C extends SkillCommand>(
  deps: Pick<AttackHandlerDeps, 'combatRegistry'>,
  attacker: SkillExecAttacker<C>,
  next: LiveCharacter | undefined,
): void {
  if (next === undefined || next === attacker.current) return
  attacker.current = next
  const latest = deps.combatRegistry.get(attacker.prepared.actor.characterId)
  if (attacker.state !== undefined && latest !== undefined && latest !== attacker.state) {
    attacker.state = latest
    attacker.flags = latest.flags
    return
  }
  attacker.flags = composeCharacterFlags(next.character, attacker.prepared.now)
  if (attacker.state !== undefined) registerSkillState(deps, attacker)
}

/** 은신 해제(`F_CLR(PHIDDN)`). */
export function releaseSkillStealth<C extends SkillCommand = MeleeSkillCommand>(
  deps: AttackHandlerDeps,
  attacker: SkillExecAttacker<C>,
): void {
  adopt(deps, attacker, deps.releaseStealth(attacker.prepared.actor.characterId))
}

/** 투명 해제 — cause 기본값 `'skill'`("드러납니다", D9). 활성 투명이었으면 응답 선두에 `world:unveiled`를 싣는다. */
export function releaseSkillInvisibility<C extends SkillCommand = MeleeSkillCommand>(
  deps: AttackHandlerDeps,
  attacker: SkillExecAttacker<C>,
  cause: UnveilCause = 'skill',
): void {
  const id = attacker.prepared.actor.characterId
  const unveil = deps.releaseInvisibility(id, cause)
  adopt(deps, attacker, unveil.live)
  const name = attacker.current.character.name
  attacker.lead = unveiledLead({ characterId: id, name }, cause, unveil.unveiled)
}

/** 실행 단계 거부 — 해제 문구 선두 뒤 error 하나. */
export function rejectSkill<C extends SkillCommand = MeleeSkillCommand>(
  attacker: SkillExecAttacker<C>,
  message: string,
): ServerEvent | readonly ServerEvent[] {
  const { id } = attacker.prepared.command
  return withLead(attacker.lead, makeErrorEvent('rule_rejected', message, id))
}

/** 관찰자·피해자 문구의 대명사 — `gender === 1`만 남성(미설정은 false, OQ3). */
export function isMaleAttacker(attacker: SkillExecAttacker): boolean {
  return attacker.current.character.gender === 1
}

/**
 * 공격자 재조회 → hp·mp 되쓰기·마킹 → `[...lead, result, character:stats, ...tail]`. 재조회 실패는
 * `[...lead, error{internal}]`(`attackerMissing`과 같은 순서).
 */
export function respondSkill<C extends SkillCommand = MeleeSkillCommand>(
  deps: AttackHandlerDeps,
  attacker: RegisteredSkillAttacker<C>,
  result: SkillResultEvent,
  tail: readonly ServerEvent[] = [],
): ServerEvent | readonly ServerEvent[] {
  const { actor, command, now } = attacker.prepared
  const character = writeBackVitals(deps, actor.characterId, attacker.state)
  if (character === undefined) return withLead(attacker.lead, liveMissingError(command.id))
  return [...attacker.lead, result, characterStatsEvent(character, now), ...tail]
}

/** 성공률 식의 공격자 입력(유효 능력치, D6). */
export function skillAttacker(state: PlayerCombatState): SkillAttacker {
  return {
    level: state.level,
    dexterity: state.dexterity,
    effectiveStrength: state.effectiveStrength,
    class: state.class,
    blind: F_ISSET(state.flags, PBLIND),
  }
}
