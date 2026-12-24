import type { ClientCommand, CreatureInstance, ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import { F_ISSET, MMALES, MPOISN, MUNDED, MUNKIL } from '../../world/hexFlags.js'
import { projectRoomView } from '../../world/roomView.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { ATTACK_COOLDOWN_INTERVAL } from '../../combat/constants.js'
import { registerEnemy } from '../../combat/enmity.js'
import {
  TURN_COOLDOWN_SKILL_RULES,
  canUseTurnCooldownSkill,
  resolveTurnCooldownSkill,
  type TurnCooldownResolution,
} from '../../combat/turnCooldownSkill.js'
import { TURN_COOLDOWN_SKILL_TEXT } from '../../combat/turnCooldownSkillText.js'
import { applyDebuffToCreature } from '../../magic/castDebuff.js'
import { castWaitMessage } from '../castGates.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import { makeErrorEvent } from '../serverEvent.js'
import { liveMissingError } from '../writeBackCaster.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'
import {
  registerSkillState,
  rejectSkill,
  releaseSkillInvisibility,
  respondSkill,
  startSkill,
  type PreparedSkill,
  type RegisteredSkillAttacker,
} from './skillExecCommon.js'
import { strikeCreature, type CreatureStrikeResult } from './skillStrike.js'
import {
  buildTurnCooldownObserved,
  buildTurnCooldownResult,
  turnCooldownTarget,
} from './turnCooldownSkillEvents.js'

/**
 * 직업 대기 공유 기술 핸들러(turn-cooldown-skills 스펙 §3.3, D1·D3·D5~D11·D17) — 혈도봉쇄 `magic_stop`
 * (command7.c:1203-1304)·독살포 `poison_mon`(:1308-1411)·방혼술 `turn`(magic3.c:155-274)·흡성대법 `absorb`
 * (:283-398).
 *
 * 명령당 `now`를 1회 읽고 `composeCharacterFlags`를 1회 합성한다.
 *
 * ## 사전 단계(읽기만, D3)
 * 라이브 → 방 → 클래스(`canUseTurnCooldownSkill`) → 대상(`resolveRoomCreature`만 — 사람 해석 없음, D1) →
 * (방혼술) 대상 MUNDED. 거부되면 투명·은신·대기·적대·등록 전투상태가 그대로이고 응답은 `error` 하나다.
 *
 * ## 실행 단계(원본 순서)
 * 1. 투명 해제(`releaseSkillInvisibility(…, 'turnCooldown')`) — 은신은 풀지 않는다(D11).
 * 2. 대기 — 지금 등록된 전투상태의 `nextTurnAt ?? 0`(LT_TURNS, 네 기술 공유, D8). 미등록(첫 사용)은 대기 없음.
 *    해제가 대기보다 앞이라 대기 거부에도 `world:unveiled`가 붙는다.
 * 3. MUNKIL — 대기 미소모·적대 미등록·전투상태 미등록.
 * 4. 재조립·등록 → 적대 → `nextTurnAt = now + 간격` → `nextAttackAt = max(기존, now + 1)`(D9).
 * 5. `resolveTurnCooldownSkill` — 대상 hp < 1이면 굴림 없이 `resisted`(D10, 규칙 모듈).
 * 6. 적용 — 독살포 성공 MPOISN(D5) → 흡성대법 반동 본인 MP 0 / 흡수 본인 HP 증가(상한 없음, D7) → 피해가
 *    있으면 `strikeCreature`(원장 → 피해 → 처치면 매혹 정리·사망 seam·기여자 통지, D14).
 * 7. 관찰자 `skill:turnCooldownObserved`(처치면 이어 `world:room`) → 재조회 되쓰기 →
 *    `[...lead, skill:turnCooldownResult, character:stats, (임무) quest:*, (처치) world:room]`.
 *
 * 실행 단계 거부(대기·MUNKIL)는 `[...lead, error]`뿐이다 — 관찰자 통지·`character:stats` 없음(D17).
 * 다른 type → undefined(라우터는 `skill:turnCooldown`에만 연결한다).
 */

export type TurnCooldownSkillCommand = Extract<ClientCommand, { type: 'skill:turnCooldown' }>

/** 사전 단계를 통과한 준비값 — 대상 몬스터를 더한다. */
interface PreparedTurnCooldownSkill extends PreparedSkill<TurnCooldownSkillCommand> {
  readonly creature: CreatureInstance
}

/** 사전 단계 — 거부·조립 오류면 응답할 error 이벤트, 통과면 준비값. 읽기만 한다. */
function prepareTurnCooldownSkill(
  deps: AttackHandlerDeps,
  command: TurnCooldownSkillCommand,
  actor: ActorContext,
): ServerEvent | PreparedTurnCooldownSkill {
  const now = deps.now()
  const live = deps.liveRegistry.get(actor.characterId)
  if (live === undefined) return liveMissingError(command.id)
  const room = deps.resolveRoom(actor.characterId)
  if (room === undefined) {
    return makeErrorEvent('internal', '현재 방을 찾을 수 없습니다', command.id)
  }
  const flags = composeCharacterFlags(live.character, now)
  const { skill, target, ordinal, id } = command
  const text = TURN_COOLDOWN_SKILL_TEXT[skill]
  if (!canUseTurnCooldownSkill(skill, live.character.class)) {
    return makeErrorEvent('rule_rejected', text.classOnly, id)
  }
  const creature = deps.resolveRoomCreature(room, target, flags, ordinal)
  if (creature === undefined) return makeErrorEvent('rule_rejected', text.noCreature, id)
  if (TURN_COOLDOWN_SKILL_RULES[skill].requiresUndead && !F_ISSET(creature.flags, MUNDED)) {
    return makeErrorEvent('rule_rejected', text.notUndead ?? text.noCreature, id)
  }
  const registered = deps.combatRegistry.get(actor.characterId)
  return { actor, command, now, room, live, flags, registered, creature }
}

/** 판정 결과를 본인·대상에 적용하고 피해·처치를 수행한다. */
function applyResolution(
  deps: AttackHandlerDeps,
  attacker: RegisteredSkillAttacker<TurnCooldownSkillCommand>,
  creature: CreatureInstance,
  resolution: TurnCooldownResolution,
): CreatureStrikeResult {
  const { state, prepared } = attacker
  if (resolution.poison === true) {
    applyDebuffToCreature(creature, { applied: true, flag: MPOISN }, prepared.now)
  }
  if (resolution.drainSelfMp === true) state.mpCurrent = 0
  if (resolution.selfHpGain !== undefined) state.hpCurrent += resolution.selfHpGain
  const { damage } = resolution
  return strikeCreature(deps, attacker, creature, {
    succeeded: true,
    ...(damage === undefined ? {} : { damage }),
  })
}

/** 실행 단계 — 해제 → 대기 → MUNKIL → 등록·적대·대기 소모 → 굴림 → 적용 → 통지 → 응답. */
function executeTurnCooldownSkill(
  deps: AttackHandlerDeps,
  prepared: PreparedTurnCooldownSkill,
): ServerEvent | readonly ServerEvent[] {
  const { actor, command, now, room, creature } = prepared
  const { skill } = command
  const attacker = startSkill(prepared)
  releaseSkillInvisibility(deps, attacker, 'turnCooldown')
  const wait = castWaitMessage(now, deps.combatRegistry.get(actor.characterId)?.nextTurnAt ?? 0)
  if (wait !== undefined) return rejectSkill(attacker, wait)
  if (F_ISSET(creature.flags, MUNKIL)) {
    const male = F_ISSET(creature.flags, MMALES)
    return rejectSkill(attacker, TURN_COOLDOWN_SKILL_TEXT[skill].unkillable(male))
  }

  registerSkillState(deps, attacker)
  registerEnemy(creature, actor.characterId)
  const { state } = attacker
  state.nextTurnAt = now + TURN_COOLDOWN_SKILL_RULES[skill].interval
  state.nextAttackAt = Math.max(state.nextAttackAt, now + ATTACK_COOLDOWN_INTERVAL)

  const resolution = resolveTurnCooldownSkill(deps.rng, {
    skill,
    attacker: state,
    target: {
      level: creature.level,
      hpCurrent: creature.hpcur,
      hpMax: creature.hpmax,
      undead: F_ISSET(creature.flags, MUNDED),
    },
  })
  const { died, questEvents } = applyResolution(deps, attacker, creature, resolution)

  const target = turnCooldownTarget(creature)
  // 관찰자 통지는 처치·기여자 통지 뒤, 공격자 재조회 앞이다(`executeCreatureMeleeSkill`과 같다).
  broadcastToObservers(deps, room, actor.characterId, {
    observed: (name) =>
      buildTurnCooldownObserved(
        skill,
        { characterId: actor.characterId, name },
        target,
        resolution,
        died,
      ),
    killed: died,
    logFields: { attackerId: actor.characterId, targetInstanceId: creature.instanceId, skill },
  })
  // 처치면 사망 seam이 방 creatures[]에서 이미 뺐다 — 공격자 소켓에만 임무 이벤트와 방 뷰를 덧붙인다.
  const tail: ServerEvent[] = died
    ? [...questEvents, { type: 'world:room', ...projectRoomView(room, deps, actor.characterId) }]
    : []
  const result = buildTurnCooldownResult(skill, target, resolution, died)
  return respondSkill(deps, attacker, result, tail)
}

/** `skill:turnCooldown` 핸들러 팩토리 — deps는 근접 공격 묶음 그대로다(D13). */
export function createTurnCooldownSkillHandler(deps: AttackHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    if (command.type !== 'skill:turnCooldown') return undefined
    const prepared = prepareTurnCooldownSkill(deps, command, actor)
    if ('type' in prepared) return prepared
    return executeTurnCooldownSkill(deps, prepared)
  }
}
