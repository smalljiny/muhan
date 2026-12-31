import type { ServerEvent } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { F_ISSET, PHIDDN } from '../../world/hexFlags.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { playerSelfDice } from '../../combat/attackStats.js'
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
import { characterStatsEvent } from '../characterStatsEvent.js'
import { isolateCall, pushThenRun, safeLogError, type SafeLogError } from '../isolate.js'
import { actorRefFor, broadcastToObservers, type ActorRef } from '../observerBroadcast.js'
import { notifyPlayerDeath } from '../playerDeathNotice.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'
import { liveMissingError } from '../writeBackCaster.js'
import { TARGET_STATE_MISSING_MESSAGE, victimHealthBar, writeBackVitals } from './attackCommon.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'
import {
  buildMeleeObserved,
  buildMeleeReceived,
  buildMeleeResult,
  playerMeleeTarget,
  type MeleeOutcome,
  type MeleeResultEvent,
  type PlayerMeleeTarget,
} from './meleeSkillEvents.js'
import {
  isMaleAttacker,
  registerSkillState,
  releaseSkillInvisibility,
  releaseSkillStealth,
  respondSkill,
  skillAttacker,
  startSkill,
  type SkillExecAttacker,
  type PreparedSkill,
  type RegisteredSkillAttacker,
} from './skillExecCommon.js'

/**
 * 직업 전투 기술 사람 대상 실행 모듈(melee-attack-skills 스펙 §3.2·§3.3).
 *
 * 사전 단계(`meleeSkill.ts`, 부작용 없음 — PvP 관문·매혹 거부 포함, OQ8)를 통과한 준비값을 받는다. 실행 첫
 * 단계로 피해자 전투상태를 재조립·등록하고(`refreshCombatState` — 물약으로 바꾼 flags·벗은 장비 armor를 실행
 * 직전 문서로 다시 파생 — 사전 단계는 부작용이 없어야 해서 여기서 한다), 그 뒤 기술별 공격자 쪽 순서는 몬스터 대상
 * (`meleeSkillCreature.ts`)과 같은 공통 단계(`skillExecCommon.ts`)로 한다. 몬스터 전용 단계(무적 거부·적대
 * 등록·원장)는 사람에게 없다.
 *
 * - 명중 임계는 재조립된 피해자 armor, 성공률의 대상 level·민첩·flags도 재조립 값이다. 교란의 MNOCIR 비트는
 *   원본(command8.c:435)이 대상 종류를 보지 않아 피해자 flags를 그대로 넘긴다.
 * - PvP 대기 증분은 0이다(D7 — 근접 공격의 +3 없음). 기술 간격만 쓴다.
 * - 피해는 피해자 전투상태 `hpCurrent -= n`, 대상 class > CARETAKER면 1. 피해자 HP가 이미 1 미만(사망 취소
 *   상태)이면 굴림·피해·사망 없이 빗맞음이다(D10).
 * - 사람에게는 혼동을 남기지 않는다(원본 LT_BEFUD를 사람에게 읽는 곳이 없다, OQ6). 원본처럼 지속 굴림은 하고
 *   버린다(굴림 순서 보존). 교란 대기는 성공 2·실패 3초다.
 *
 * 통지(스펙 §3.2 수신자별 순서표):
 * - 생존: 피해자 `skill:meleeReceived` → 관찰자 `skill:meleeObserved`(공격자·피해자 제외, 둘 중 하나를 못 보는
 *   관찰자 제외) → 피해자 되쓰기·`character:stats`(격리) → 공격자 반환 `[...lead, skill:meleeResult, character:stats]`.
 * - 사망: 피해자 `skill:meleeReceived{died}` → 관찰자 `skill:meleeObserved{died}` → 공격자 몫
 *   `[...lead, skill:meleeResult, character:stats]`를 **push**(재조회·송신 격리) → `notifyPlayerDeath`(사망 seam
 *   `firePvpDeath(dead, room, now, attackerId)` → 사망 공지(처치자 `killerId`, D16) → 부활 알림 → death 스냅샷 →
 *   사망한 방 `world:room` → 부활 문서 stats). 핸들러는 아무것도 반환하지 않는다 — 반환은 핸들러 종료 뒤
 *   송신되어 공격자가 피해자 퇴장을 처치 결과보다 먼저 보게 된다(`attackPlayer.ts` D10). 피해자 사망 처리는
 *   공격자 쪽 실패와 무관하게 항상 실행한다(`attackPlayer.ts` D18).
 */

/** 사람 대상 준비값 — 사전 단계가 읽은 피해자 라이브 엔트리(읽기만, 재조립은 실행 첫 단계). */
export interface PreparedPlayerMeleeSkill extends PreparedSkill {
  readonly victimId: string
  readonly victim: LiveCharacter
}

/** 굴림 판정. `damage`는 피해를 주는 명중에만 있다(운영진 상한 뒤 실제로 깎을 값). */
interface PlayerStrike {
  readonly succeeded: boolean
  readonly damage?: number
}

type PlayerFlow = (
  deps: AttackHandlerDeps,
  attacker: SkillExecAttacker,
  victim: PlayerCombatState,
) => { readonly attacker: RegisteredSkillAttacker; readonly strike: PlayerStrike }

const MISS: PlayerStrike = { succeeded: false }

function victimTarget(victim: PlayerCombatState): SkillTarget {
  return { kind: 'player', level: victim.level, dexterity: victim.dexterity, flags: victim.flags }
}

function threshold(
  skill: MeleeSkill,
  state: PlayerCombatState,
  victim: PlayerCombatState,
  hidden = false,
): number {
  return skillHitThreshold({ skill, thaco: state.thaco, armor: victim.armor, hidden })
}

function hitFor(raw: number, victim: PlayerCombatState): PlayerStrike {
  return { succeeded: true, damage: capCaretakerTarget(raw, victim.class) }
}

/** 기습 — command7.c:428-520(사람 갈래: 적대·무적 거부 없음). */
const backstab: PlayerFlow = (deps, attacker, victim) => {
  const { now, flags: snapshot } = attacker.prepared
  releaseSkillInvisibility(deps, attacker)
  registerSkillState(deps, attacker)
  const interval = backstabInterval(attacker.state.dexterity)
  attacker.state.nextAttackAt = now + interval
  const hidden = F_ISSET(snapshot, PHIDDN)
  releaseSkillStealth(deps, attacker)
  const { state } = attacker
  const hit =
    victim.hpCurrent >= 1 && rollSkillHit(deps.rng, threshold('backstab', state, victim, hidden))
  if (!hit) {
    state.nextAttackAt = now + interval * BACKSTAB_MISS_MULTIPLIER
    return { attacker, strike: MISS }
  }
  const dice = state.weapon ?? playerSelfDice(state)
  const raw = backstabDamage(deps.rng, { dice, attackerClass: state.class })
  return { attacker, strike: hitFor(raw, victim) }
}

/** 교란 — command8.c:422-473. 피해·처치·혼동이 없다. */
const circle: PlayerFlow = (deps, attacker, victim) => {
  const { now } = attacker.prepared
  releaseSkillStealth(deps, attacker)
  releaseSkillInvisibility(deps, attacker)
  registerSkillState(deps, attacker)
  const { state } = attacker
  const succeeded = rollSkillChance(
    deps.rng,
    circleChance(skillAttacker(state), victimTarget(victim)),
  )
  // 원본은 사람에게도 지속을 굴려 LT_BEFUD에 쓰지만 읽는 곳이 없다 — 굴림만 하고 버린다.
  if (succeeded) circleDuration(deps.rng, state.class)
  state.nextAttackAt = now + (succeeded ? CIRCLE_INTERVAL_SUCCESS : CIRCLE_INTERVAL_FAIL)
  return { attacker, strike: { succeeded } }
}

/** 맹공 — command8.c:575-699. */
const bash: PlayerFlow = (deps, attacker, victim) => {
  const { now } = attacker.prepared
  registerSkillState(deps, attacker)
  attacker.state.nextAttackAt = now + BASH_INTERVAL
  releaseSkillStealth(deps, attacker)
  releaseSkillInvisibility(deps, attacker)
  const { state } = attacker
  const hit =
    victim.hpCurrent >= 1 &&
    rollSkillChance(deps.rng, bashChance(skillAttacker(state), victimTarget(victim))) &&
    rollSkillHit(deps.rng, threshold('bash', state, victim))
  if (!hit) return { attacker, strike: MISS }
  // 원본 LT_BEFUD 지속 굴림 — 사람에게는 읽는 곳이 없어 버린다.
  bashBefuddleDuration(deps.rng)
  const { damage } = bashDamage(deps.rng, {
    weapon: state.weapon,
    selfDice: playerSelfDice(state),
    attackerClass: state.class,
    targetHp: victim.hpCurrent,
  })
  return { attacker, strike: hitFor(damage, victim) }
}

/** 차기 — command8.c:1240-1332. LT_KICK(`nextKickAt`)만 쓴다. */
const kick: PlayerFlow = (deps, attacker, victim) => {
  const { now } = attacker.prepared
  registerSkillState(deps, attacker)
  attacker.state.nextKickAt = now + KICK_INTERVAL
  releaseSkillStealth(deps, attacker)
  releaseSkillInvisibility(deps, attacker)
  const { state } = attacker
  const hit =
    victim.hpCurrent >= 1 &&
    rollSkillChance(deps.rng, kickChance(skillAttacker(state), victimTarget(victim))) &&
    rollSkillHit(deps.rng, threshold('kick', state, victim))
  if (!hit) return { attacker, strike: MISS }
  const strike = hitFor(kickDamage(deps.rng, playerSelfDice(state)), victim)
  state.nextKickAt = now + KICK_HIT_INTERVAL
  return { attacker, strike }
}

/** 기술별 실행 순서(스펙 §3.3 표, 사람 갈래). */
const PLAYER_FLOWS: Readonly<Record<MeleeSkill, PlayerFlow>> = { backstab, circle, bash, kick }

/**
 * 사람 대상 실행 — 피해자 재조립 → 기술별 흐름 → 피해 → 피해자·관찰자 통지 → 생존 되쓰기 또는 PvP 사망.
 * 사망 갈래는 모든 이벤트를 push하고 undefined를 반환한다(파일 머리 주석).
 */
export function executePlayerMeleeSkill(
  deps: AttackHandlerDeps,
  prepared: PreparedPlayerMeleeSkill,
): ServerEvent | readonly ServerEvent[] | undefined {
  const { actor, command, now, room, victimId, victim } = prepared
  const { skill } = command
  const attackerId = actor.characterId

  // 피해자 재조립 — 사전 단계가 등록을 확인했으므로 undefined는 불변식 위반이다. 아직 해제·대기 소모 전이다.
  const victimState = refreshCombatState(deps, victim, now)
  if (victimState === undefined) {
    return makeErrorEvent('internal', TARGET_STATE_MISSING_MESSAGE, command.id)
  }

  const { attacker, strike } = PLAYER_FLOWS[skill](deps, startSkill(prepared), victimState)
  const damage = strike.damage ?? 0
  // 피해 없는 판정(빗맞음·교란)은 0을 빼므로 hp가 그대로다 — D10 대상(hp < 1)은 흐름이 굴림 전에 빗맞음으로 끝낸다.
  victimState.hpCurrent -= damage
  const died = damage > 0 && victimState.hpCurrent < 1
  const outcome: MeleeOutcome = { succeeded: strike.succeeded, damage, died }

  const logError = safeLogError(deps.logger)
  const attackerRef: ActorRef = { characterId: attackerId, name: attacker.current.character.name }
  const victimRef: ActorRef = { characterId: victimId, name: victim.character.name }
  const target = playerMeleeTarget(victimRef)
  notifyVictimAndObservers(deps, attacker, attackerRef, target, outcome, logError)
  // 막대를 그리는 기술은 차기뿐이다(command8.c:1301). 사망 처리가 체력을 되살리기 전에 만든다.
  const targetHealth =
    skill === 'kick' && strike.succeeded
      ? victimHealthBar(victimState, victim.character, now)
      : null
  const result = buildMeleeResult(skill, target, outcome, targetHealth)

  if (!died) {
    isolateCall(
      logError,
      { attackerId, victimId, step: 'victim-writeback' },
      '기술 PvP 피해자 되쓰기 실패',
      () => writeBackVictim(deps, victimId, victimState, now, logError),
    )
    return respondSkill(deps, attacker, result)
  }

  // 공격자 몫을 이벤트마다 격리해 push한 뒤 피해자 사망 처리를 항상 실행한다(송신 실패와 무관).
  pushThenRun(
    deps,
    attackerId,
    attackerDeathEvents(deps, attacker, result, logError),
    () =>
      notifyPlayerDeath(
        { ...deps.pvp, firePlayerDeath: (d, r, n) => deps.firePvpDeath(d, r, n, attackerId) },
        { characterId: victimId, state: victimState, room, now, killerId: attackerId },
        logError,
        'melee-skill-pvp',
      ),
    '기술 PvP 사망 갈래 공격자 송신 실패',
  )
  return undefined
}

/** 피해자 `skill:meleeReceived`(격리) → 관찰자 `skill:meleeObserved`(공격자·피해자 제외, 못 보는 관찰자 제외). */
function notifyVictimAndObservers(
  deps: AttackHandlerDeps,
  attacker: RegisteredSkillAttacker,
  attackerRef: ActorRef,
  target: PlayerMeleeTarget,
  outcome: MeleeOutcome,
  logError: SafeLogError,
): void {
  const { skill } = attacker.prepared.command
  const attackerId = attackerRef.characterId
  const victimId = target.characterId
  const male = isMaleAttacker(attacker)
  const logFields = { attackerId, victimId, skill }
  // 투명한 공격자는 null — 실제로는 결과 통지 전에 투명이 이미 풀려 이 갈래에 닿지 않는다.
  isolateCall(logError, { ...logFields, step: 'melee-received' }, '기술 PvP 피해자 통지 실패', () =>
    deps.sendToCharacter(
      victimId,
      buildMeleeReceived(
        skill,
        actorRefFor(deps.resolveActorFlags, attackerRef, victimId),
        male,
        outcome,
      ),
    ),
  )
  // 사망한 방 world:room은 사망 통지 헬퍼가 보내므로 killed는 항상 false다.
  broadcastToObservers(deps, attacker.prepared.room, attackerId, {
    observed: (name) =>
      buildMeleeObserved(skill, { characterId: attackerId, name }, male, target, outcome),
    killed: false,
    alsoExclude: [victimId],
    subjectIds: [victimId],
    logFields,
  })
}

/** 생존 피해자 되쓰기 — 재조회 문서에 hp·mp를 얹어 등록·마킹하고 `character:stats`를 보낸다. */
function writeBackVictim(
  deps: AttackHandlerDeps,
  victimId: string,
  victimState: PlayerCombatState,
  now: number,
  logError: SafeLogError,
): void {
  const character = writeBackVitals(deps, victimId, victimState)
  if (character === undefined) {
    logError({ victimId }, '기술 PvP 피해자 되쓰기: 라이브 엔트리 없음')
    return
  }
  deps.sendToCharacter(victimId, characterStatsEvent(character, now))
}

/**
 * 사망 갈래 공격자 몫 — 재조회·되쓰기 결과 이벤트 배열. 재조회 실패면 `[...lead, error{internal}]`에 로그 1건,
 * 되쓰기가 던지면 같은 응답에 로그 1건이다. 던지지 않아 뒤따르는 피해자 사망 처리가 실행된다(`attackPlayer.ts` D18).
 */
function attackerDeathEvents(
  deps: AttackHandlerDeps,
  attacker: RegisteredSkillAttacker,
  result: MeleeResultEvent,
  logError: SafeLogError,
): readonly ServerEvent[] {
  const attackerId = attacker.prepared.actor.characterId
  try {
    const response = respondSkill(deps, attacker, result)
    const events = 'type' in response ? [response] : response
    if (events.some((event) => event.type === 'error')) {
      logError({ attackerId }, '기술 PvP 사망 갈래: 공격자 라이브 엔트리 없음')
    }
    return events
  } catch (err) {
    logError(
      { err, attackerId, step: 'attacker-writeback' },
      '기술 PvP 사망 갈래 공격자 되쓰기 실패',
    )
    return [...attacker.lead, liveMissingError(attacker.prepared.command.id)]
  }
}
