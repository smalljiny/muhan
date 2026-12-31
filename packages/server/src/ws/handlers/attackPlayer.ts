import type { Character, RoomNode, ServerEvent } from 'shared'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { toCombatant } from '../../combat/combatant.js'
import { createDamageLedger } from '../../combat/enmity.js'
import { initiateAttack } from '../../combat/initiateAttack.js'
import { checkWar } from '../../combat/pvp.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { isolateCall, safeLogError, type SafeLogError } from '../isolate.js'
import { actorRefFor, broadcastToObservers, type ActorRef } from '../observerBroadcast.js'
import { notifyPlayerDeath } from '../playerDeathNotice.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'
import { withLead } from '../invisibilityRelease.js'
import { weaponDropEvents } from '../weaponDropNotice.js'
import {
  attackerMissing,
  logAttackResult,
  logRejected,
  toWireAttack,
  victimHealthBar,
  TARGET_STATE_MISSING_MESSAGE,
  writeBackVitals,
  writeBackAttacker,
  type AttackOutcome,
  type PlayerTarget,
  type RegisteredAttack,
} from './attackCommon.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'

/**
 * 근접 공격의 사람 대상 실행(pvp-gate-opening 스펙 §3.1 (9')~(12), §3.5) — `attack.ts`가 대상 해석·피해자 조회·
 * 은신·투명 해제·공격자 전투상태 등록·기본 쿨다운 소모까지 마친 공격을 받는다.
 *
 * 순서:
 *   (9')  피해자 전투상태 재조립(`refreshCombatState`) — 물약으로 바꾼 PCHAOS·벗은 장비 armor를 공격 직전 문서로
 *         다시 파생하고 hp·mp·쿨다운은 이어받는다(D6). 재조립 결과가 없으면 internal(쿨다운은 이미 소모).
 *   (10)  `initiateAttack` — 안전지대·선악·패거리 게이트(`checkWar`에 지금 전쟁을 넘긴다) → 다중공격 타격.
 *         몬스터 원장 라우터를 건드리지 않게 일회용 원장을 넘긴다(P5). 사망 seam 자리에는 `{dead, room, now}`를
 *         기록만 하는 클로저를 넘기고, 아래 통지 뒤 실제 PvP 사망 seam을 부른다(D11).
 *   (10') 피해자 `combat:pvpReceived` → 관찰자 `combat:pvpObserved`(공격자·피해자 제외, 피해자를 못 보는 관찰자
 *         제외, D13) → 생존이면 피해자 되쓰기(D7).
 *   (11)  쿨다운 +3(command5.c:201) — 게이트 통과에서만 더한다.
 *   (12)  공격자 재조회·되쓰기.
 *
 * 사망 갈래는 공격자 이벤트를 먼저 push하고 `notifyPlayerDeath`를 부른 뒤 아무것도 반환하지 않는다(D10 —
 * 핸들러 반환은 핸들러 종료 뒤 송신되어 공격자가 피해자 퇴장을 처치 결과보다 먼저 보게 된다). 공격자 쪽
 * 재조회·되쓰기·송신은 각각 격리하고, 피해자 사망 처리는 그 실패와 무관하게 항상 실행한다(D18 — 피해자 HP가
 * 이미 1 미만이라 건너뛰면 사망 처리 없이 방에 남는다).
 *
 * 게이트 거부는 공격자에게만 원본 문구를 돌려준다 — 피해자·관찰자에게는 아무것도 보내지 않는다.
 */

/** 기록된 사망 — `initiateAttack`이 사망 seam 자리에서 넘긴 인자 그대로다. */
interface RecordedDeath {
  readonly dead: PlayerCombatState
  readonly room: RoomNode
  readonly now: number
}

type PvpAttackedEvent = Extract<ServerEvent, { type: 'combat:pvpAttacked' }>

/** 세 PvP 이벤트가 공유하는 판정 필드(스펙 §3.6). */
type PvpJudgement = Pick<PvpAttackedEvent, 'hit' | 'damage' | 'critical' | 'died' | 'attacks'>

/**
 * 판정 필드를 한 함수로 짓는다 — 공격자·피해자·관찰자 이벤트의 필드 드리프트를 구조로 막는다(`attack.ts`
 * `judgementFields`와 같은 방식, 원소 변환은 `toWireAttack` 재사용).
 */
function pvpJudgement(outcome: AttackOutcome): PvpJudgement {
  return {
    hit: outcome.hit,
    damage: outcome.damage,
    critical: outcome.critical,
    died: outcome.died,
    attacks: outcome.messageInputs.attacks.map(toWireAttack),
  }
}

/** (9')~(12) 사람 대상 실행. 사망 갈래는 모든 이벤트를 push하고 undefined를 반환한다. */
export function executePlayerAttack(
  deps: AttackHandlerDeps,
  attack: RegisteredAttack,
  target: PlayerTarget,
): ServerEvent | readonly ServerEvent[] | undefined {
  const { state, actor, command, now, lead } = attack
  const attackerId = actor.characterId
  const { victimId, victim } = target

  // (9') 피해자 전투상태 재조립 — 등록 상태는 (7')에서 확인했으므로 undefined는 불변식 위반이다.
  const victimState = refreshCombatState(deps, victim, now)
  if (victimState === undefined) {
    logRejected(deps, attackerId, 'internal', TARGET_STATE_MISSING_MESSAGE)
    return withLead(lead, makeErrorEvent('internal', TARGET_STATE_MISSING_MESSAGE, command.id))
  }

  // (10) 게이트 → 타격. 사망 seam은 기록만 한다(D11).
  const { result, death: recorded } = strikeVictim(deps, attack, victim, victimState)
  if (!result.ok) {
    // 게이트 거부 — 문구는 게이트가 담당한다. 은신·투명 해제와 기본 쿨다운은 이미 일어났고 +3은 없다(D4).
    logRejected(deps, attackerId, 'rule_rejected', result.reason)
    return withLead(lead, makeErrorEvent('rule_rejected', result.reason, command.id))
  }

  logAttackResult(
    deps,
    attack,
    { id: victimId, name: victim.character.name, hp: victimState.hpCurrent },
    result.outcome,
  )

  const judgement = pvpJudgement(result.outcome)
  const logError = safeLogError(deps.logger)
  const attackerRef: ActorRef = { characterId: attackerId, name: attack.attacker.name }
  const victimRef: ActorRef = { characterId: victimId, name: victim.character.name }

  notifyVictimAndObservers(deps, attack, attackerRef, victimRef, judgement, logError)

  const attacked: PvpAttackedEvent = {
    type: 'combat:pvpAttacked',
    target: victimRef,
    ...judgement,
    fumble: result.outcome.fumble,
    // 사망 처리가 체력을 되살리기 전에 만든다.
    targetHealth: result.outcome.hit ? victimHealthBar(victimState, victim.character, now) : null,
  }

  if (recorded === undefined) {
    return finishSurvivedPvp(
      deps,
      attack,
      victimId,
      victimState,
      attacked,
      result.outcome,
      result.cooldownIncrement,
    )
  }

  // 사망 갈래 — (11) +3 → (12) 공격자 선송신 → 피해자 사망 통지.
  state.nextAttackAt += result.cooldownIncrement
  pushAttackerDeathEvents(deps, attack, attacked, result.outcome, logError)
  const death = recorded
  const deathAt = { state: death.dead, room: death.room, now: death.now }
  notifyPlayerDeath(
    { ...deps.pvp, firePlayerDeath: (d, r, n) => deps.firePvpDeath(d, r, n, attackerId) },
    { characterId: victimId, ...deathAt, killerId: attackerId },
    logError,
    'pvp',
  )
  return undefined
}

/** (10) 게이트 → 타격 — 사망 seam 자리에는 `{dead, room, now}`를 기록만 하는 클로저를 넘긴다(D11, P5). */
function strikeVictim(
  deps: AttackHandlerDeps,
  attack: RegisteredAttack,
  victim: PlayerTarget['victim'],
  victimState: PlayerCombatState,
): {
  readonly result: ReturnType<typeof initiateAttack>
  readonly death: RecordedDeath | undefined
} {
  let death: RecordedDeath | undefined
  const result = initiateAttack(toCombatant(attack.state), toCombatant(victimState), {
    rng: deps.rng,
    room: attack.room,
    now: attack.now,
    fireCreatureDeath: deps.fireCreatureDeath,
    firePlayerDeath: (dead, deathRoom, deathNow) => {
      death = { dead, room: deathRoom, now: deathNow }
    },
    ledger: createDamageLedger(),
    dropWeapon: deps.dropWeapon,
    checkWarResult: checkWar(
      attack.attacker.familyId,
      victim.character.family?.id ?? 0,
      deps.familyWar?.atWarFor(attack.actor.characterId, victim.character._id),
    ),
  })
  return { result, death }
}

/** (10') 피해자 `combat:pvpReceived` → 관찰자 `combat:pvpObserved`(공격자·피해자 제외, 피해자를 못 보는 관찰자 제외). */
function notifyVictimAndObservers(
  deps: AttackHandlerDeps,
  attack: RegisteredAttack,
  attackerRef: ActorRef,
  victimRef: ActorRef,
  judgement: PvpJudgement,
  logError: SafeLogError,
): void {
  const attackerId = attackerRef.characterId
  const victimId = victimRef.characterId
  const logFields = { attackerId, victimId }
  // 피해자 통지 — 투명한 공격자는 null(실제로는 (7c)에서 이미 풀린다).
  isolateCall(logError, { ...logFields, step: 'pvp-received' }, 'PvP 피해자 통지 실패', () =>
    deps.sendToCharacter(victimId, {
      type: 'combat:pvpReceived',
      attacker: actorRefFor(deps.resolveActorFlags, attackerRef, victimId),
      ...judgement,
    }),
  )
  // 관찰자 통지 — 사망한 방 world:room은 사망 통지 헬퍼가 보내므로 killed는 항상 false다.
  broadcastToObservers(deps, attack.room, attackerId, {
    observed: (name) => ({
      type: 'combat:pvpObserved',
      attacker: { characterId: attackerId, name },
      target: victimRef,
      ...judgement,
    }),
    killed: false,
    alsoExclude: [victimId],
    subjectIds: [victimId],
    logFields,
  })
}

/** 생존 갈래 — 피해자 되쓰기(D7, 격리) → (11) +3 → (12) 공격자 되쓰기 후 반환. */
function finishSurvivedPvp(
  deps: AttackHandlerDeps,
  attack: RegisteredAttack,
  victimId: string,
  victimState: PlayerCombatState,
  attacked: PvpAttackedEvent,
  outcome: AttackOutcome,
  cooldownIncrement: number,
): readonly ServerEvent[] | ServerEvent {
  const { now, lead } = attack
  const logError = safeLogError(deps.logger)
  isolateCall(
    logError,
    { attackerId: attack.actor.characterId, victimId, step: 'victim-writeback' },
    'PvP 피해자 되쓰기 실패',
    () => writeBackVictim(deps, victimId, victimState, now, logError),
  )
  attack.state.nextAttackAt += cooldownIncrement
  const character = writeBackAttacker(deps, attack)
  if (character === undefined) return attackerMissing(attack)
  return [...lead, attacked, ...weaponDropEvents(outcome), characterStatsEvent(character, now)]
}

/**
 * 생존 피해자 되쓰기(D7) — 재조회한 최신 문서에 전투상태 hp·mp를 얹어 등록·마킹하고 `character:stats`를 보낸다.
 * 다음 pulse까지 미루면 피해자 화면이 맞은 사실을 모르고, 그사이 종료되면 피해가 영속되지 않는다.
 */
function writeBackVictim(
  deps: AttackHandlerDeps,
  victimId: string,
  victimState: PlayerCombatState,
  now: number,
  logError: SafeLogError,
): void {
  const character = writeBackVitals(deps, victimId, victimState)
  if (character === undefined) {
    logError({ victimId }, 'PvP 피해자 되쓰기: 라이브 엔트리 없음')
    return
  }
  deps.sendToCharacter(victimId, characterStatsEvent(character, now))
}

/**
 * 사망 갈래 공격자 몫 — 재조회·되쓰기와 송신을 각각 격리한다. 재조회 실패·되쓰기 예외면 로그 1건을 남기고
 * `[...lead, error{internal}]`을 보낸다. 어느 경우에도 던지지 않아 뒤따르는 피해자 사망 통지가 실행된다(D18).
 */
function pushAttackerDeathEvents(
  deps: AttackHandlerDeps,
  attack: RegisteredAttack,
  attacked: PvpAttackedEvent,
  outcome: AttackOutcome,
  logError: SafeLogError,
): void {
  const attackerId = attack.actor.characterId
  let character: Character | undefined
  try {
    character = writeBackAttacker(deps, attack)
    if (character === undefined) {
      logError({ attackerId }, 'PvP 사망 갈래: 공격자 라이브 엔트리 없음')
    }
  } catch (err) {
    logError({ err, attackerId, step: 'attacker-writeback' }, 'PvP 사망 갈래 공격자 되쓰기 실패')
  }
  // 이벤트 배열 생성도 격리 안에 둔다 — 변환이 던져도 뒤따르는 피해자 사망 통지는 실행돼야 한다(D18).
  isolateCall(
    logError,
    { attackerId, step: 'attacker-send' },
    'PvP 사망 갈래 공격자 송신 실패',
    () => {
      const events: readonly ServerEvent[] =
        character === undefined
          ? toArray(attackerMissing(attack))
          : [
              ...attack.lead,
              attacked,
              ...weaponDropEvents(outcome),
              characterStatsEvent(character, attack.now),
            ]
      for (const event of events) deps.sendToCharacter(attackerId, event)
    },
  )
}

function toArray(response: ServerEvent | readonly ServerEvent[]): readonly ServerEvent[] {
  return 'type' in response ? [response] : response
}
