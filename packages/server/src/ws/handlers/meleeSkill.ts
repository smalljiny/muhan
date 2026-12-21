import type { ClientCommand, CreatureInstance, ServerEvent } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import { F_ISSET, MMALES, MUNKIL, PBLIND } from '../../world/hexFlags.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { findWieldedPair } from '../../items/equipStats.js'
import { pairObjects } from '../../items/objectPairing.js'
import { SHARP, THRUST } from '../../items/taxonomy.js'
import { isCharmed } from '../../combat/charmList.js'
import { MELEE_SKILL_SLOT, canUseMeleeSkill } from '../../combat/meleeSkill.js'
import {
  MELEE_SKILL_STEPS,
  MELEE_SKILL_TEXT,
  type MeleeSkillStep,
} from '../../combat/meleeSkillRules.js'
import { castWaitMessage } from '../castGates.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'
import { executeCreatureMeleeSkill } from './meleeSkillCreature.js'
import type { MeleeSkillCommand, PreparedMeleeSkill } from './meleeSkillExecCommon.js'

/**
 * 직업 전투 기술 사전 단계 핸들러(melee-attack-skills 스펙 §1.1.1·§3.3, D3·D12·D13, OQ8, Story 6).
 *
 * `skill:melee{skill, target, ordinal?}`를 받아 공통 전처리(`now` 1회 → 라이브 → `composeCharacterFlags` 1회 → 방 →
 * 등록 전투상태) 뒤 `MELEE_SKILL_STEPS[skill]` 순서로 사전 단계를 실행하고, 모두 통과하면 실행 모듈에 넘긴다.
 *
 * ## 사전/실행 경계(OQ8)
 * 사전 단계(이 파일)는 **읽기만** 한다 — 거부되면 은신·투명·대기·적대·등록 전투상태가 그대로다(`register` 미호출).
 * 해제·재조립·대기 소모·실행 단계 무적 거부·적대 등록·굴림은 실행 모듈(`meleeSkillCreature.ts`, 사람은 Story 8의
 * `meleeSkillPlayer.ts`)이 원본 순서로 한다. 원본 순서는 기습 command7.c:352-427, 교란 command8.c:352-420, 맹공
 * :499-573, 차기 :1169-1238이며, 모두 이 구간이 해제·`ltime` 앞이다.
 *
 * ## 대상 해석
 * 방 몬스터만 `resolveRoomCreature`(공격자 flags로 가시성, 서수)로 해석한다 — 원본 `find_crt(first_mon)`에는 질의
 * 길이 검사가 없어 한 바이트 질의도 몬스터와 맞으면 해석한다(네 기술 공통). 근접 공격(`attack.ts`
 * `resolveAttackTarget`)의 몬스터 해석과 같은 호출이다(차이: 기술은 `instanceId` 지목이 없다, D14). 질의 2바이트
 * 검사(`MELEE_SKILL_PLAYER_QUERY_MIN_BYTES`)와 자기 제외는 원본처럼 사람 해석에만 붙는다(command7.c:378,
 * command8.c:375·522, 차기 :1192는 자기만).
 *
 * **2a 상태(스펙 §1.3)**: 사람 해석이 아직 없어 사람 이름·자기 이름은 기술별 "그런 …없습니다"로 거부된다. Story 9가
 * `target` 단계에 몬스터 미해석 시의 사람 해석을, `pvp` 단계에 피해자 조회·`checkPvpGate(SKILL_PVP_RULES)`·
 * 매혹 거부를, `fighting`·`munkil`·`charm2`에 사람 갈래를 더하고, 핸들러 끝의 대상 종류 분기에서 사람 실행으로 넘긴다.
 *
 * 반환:
 *   - 사전 단계 거부 → `error{rule_rejected, 원문}`(id 있으면 correlationId 반향). 대기는 `castWaitMessage`(`pleaseWaitMessage(올림 초)`).
 *   - 라이브 미등록 actor·방 미해석 → `error{internal}`.
 *   - 통과 → 실행 모듈의 반환(`meleeSkillCreature.ts` 머리 주석).
 *   - 다른 type → undefined(라우터는 `skill:melee`에만 연결한다).
 */

/** 해석된 대상 — Story 9가 사람 갈래를 더한다. */
type MeleeSkillTarget = { readonly kind: 'creature'; readonly creature: CreatureInstance }

/** 사전 단계 진행 상태 — `target` 단계가 대상을 채운다(표에서 `target`은 대상 의존 단계보다 늘 앞이다). */
interface StepContext {
  readonly deps: AttackHandlerDeps
  readonly prepared: PreparedMeleeSkill
  target?: MeleeSkillTarget
}

/** 사전 단계 — 거부면 그 문구, 통과면 undefined. 읽기만 한다. */
type StepFn = (ctx: StepContext) => string | undefined

/** 대상이 몬스터면 그 몬스터. */
const creatureOf = (ctx: StepContext): CreatureInstance | undefined =>
  ctx.target?.kind === 'creature' ? ctx.target.creature : undefined

/** 대상 해석 — 몬스터만(2a). 질의 길이 검사 없음(find_crt). */
function resolveTarget(ctx: StepContext): string | undefined {
  const { deps, prepared } = ctx
  const { room, command, flags } = prepared
  const creature = deps.resolveRoomCreature(room, command.target, flags, command.ordinal)
  if (creature === undefined) return MELEE_SKILL_TEXT[command.skill].notFound
  ctx.target = { kind: 'creature', creature }
  return undefined
}

const STEPS: Readonly<Record<MeleeSkillStep, StepFn>> = {
  class: ({ prepared: { command, live } }) =>
    canUseMeleeSkill(command.skill, live.character.class)
      ? undefined
      : MELEE_SKILL_TEXT[command.skill].classRejected,
  blind: ({ prepared: { command, flags } }) =>
    F_ISSET(flags, PBLIND) ? MELEE_SKILL_TEXT[command.skill].noTarget : undefined,
  // 착용 무기가 SHARP·THRUST가 아니면 거부(command7.c:361-365).
  weapon: ({ prepared: { command, live } }) => {
    const type = findWieldedPair(pairObjects(live.inventory))?.template.type
    return type === SHARP || type === THRUST
      ? undefined
      : MELEE_SKILL_TEXT[command.skill].weaponRequired
  },
  // 미등록(첫 사용)은 게이트 없음(`attack.ts` (6) 선례). 차기는 LT_KICK(`nextKickAt`)만 본다.
  wait: ({ prepared: { command, now, registered } }) => {
    if (registered === undefined) return undefined
    const slot =
      MELEE_SKILL_SLOT[command.skill] === 'kick'
        ? (registered.nextKickAt ?? 0)
        : registered.nextAttackAt
    // 원본 please_wait(남은 초 올림)과 같은 식이라 시전 대기 판정을 그대로 쓴다.
    return castWaitMessage(now, slot)
  },
  target: resolveTarget,
  fighting: (ctx) => {
    const creature = creatureOf(ctx)
    const { command, actor } = ctx.prepared
    if (creature === undefined || !creature.enemies.includes(actor.characterId)) return undefined
    return MELEE_SKILL_TEXT[command.skill].alreadyFighting?.(F_ISSET(creature.flags, MMALES))
  },
  // 사람 대상 PvP 관문·매혹 거부 — 2a에는 사람 대상이 없어 무동작(Story 9).
  pvp: () => undefined,
  munkil: (ctx) => {
    const creature = creatureOf(ctx)
    if (creature === undefined || !F_ISSET(creature.flags, MUNKIL)) return undefined
    return MELEE_SKILL_TEXT[ctx.prepared.command.skill].unkillable(F_ISSET(creature.flags, MMALES))
  },
  // 매혹2 — 공격자 매혹 중(`charmedUntil >= now`, 0은 매혹 아님) ∧ 대상 이름이 공격자 매혹 목록에 있음(:424-427).
  charm2: (ctx) => {
    const creature = creatureOf(ctx)
    const { command, now, registered } = ctx.prepared
    if (creature === undefined || registered === undefined) return undefined
    const { charmedUntil, charmList } = registered
    if (charmedUntil === 0 || charmedUntil < now || !isCharmed(charmList, creature.name)) {
      return undefined
    }
    return MELEE_SKILL_TEXT[command.skill].charm2?.(creature.name)
  },
}

/** 공통 전처리 → 사전 단계. 거부·조립 오류면 응답할 error 이벤트, 통과면 진행 상태. */
function prepareMeleeSkill(
  deps: AttackHandlerDeps,
  command: MeleeSkillCommand,
  actor: ActorContext,
): ServerEvent | StepContext {
  const now = deps.now()
  const live = deps.liveRegistry.get(actor.characterId)
  if (live === undefined) {
    return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
  }
  const flags = composeCharacterFlags(live.character, now)
  const room = deps.resolveRoom(actor.characterId)
  if (room === undefined) {
    return makeErrorEvent('internal', '현재 방을 찾을 수 없습니다', command.id)
  }
  const registered = deps.combatRegistry.get(actor.characterId)
  const ctx: StepContext = {
    deps,
    prepared: { actor, command, now, room, live, flags, registered },
  }
  for (const step of MELEE_SKILL_STEPS[command.skill]) {
    const message = STEPS[step](ctx)
    if (message !== undefined) return makeErrorEvent('rule_rejected', message, command.id)
  }
  return ctx
}

/** `skill:melee` 핸들러 팩토리 — deps는 근접 공격 묶음 그대로다(D13). */
export function createMeleeSkillHandler(deps: AttackHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    if (command.type !== 'skill:melee') return undefined
    const ctx = prepareMeleeSkill(deps, command, actor)
    if ('type' in ctx) return ctx
    // 대상 종류 분기 — Story 9가 사람 갈래(`executePlayerMeleeSkill`)를 더한다.
    const { target, prepared } = ctx
    // 네 기술 표 모두 `target` 단계를 가져 도달 불가 — 표가 바뀌어도 대상 없이 실행하지 않는 방어선이다.
    if (target === undefined) {
      return makeErrorEvent('rule_rejected', MELEE_SKILL_TEXT[command.skill].notFound, command.id)
    }
    return executeCreatureMeleeSkill(deps, { ...prepared, creature: target.creature })
  }
}
