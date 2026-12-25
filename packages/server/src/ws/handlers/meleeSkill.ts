import type { ClientCommand, CreatureInstance, ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import { F_ISSET, MMALES, MUNKIL, PBLIND } from '../../world/hexFlags.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { findWieldedPair } from '../../items/equipStats.js'
import { pairObjects } from '../../items/objectPairing.js'
import { SHARP, THRUST } from '../../items/taxonomy.js'
import { eucKrByteLength } from '../../world/eucKrByteLength.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { isCharmed, isPlayerCharmRefused } from '../../combat/charmList.js'
import { MELEE_SKILL_SLOT, canUseMeleeSkill } from '../../combat/meleeSkill.js'
import {
  MELEE_SKILL_PLAYER_QUERY_MIN_BYTES,
  MELEE_SKILL_STEPS,
  MELEE_SKILL_TEXT,
  SKILL_PVP_RULES,
  isVictimCharmRefused,
  type MeleeSkillStep,
} from '../../combat/meleeSkillRules.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { checkPvpGate, checkWar } from '../../combat/pvp.js'
import { castWaitMessage } from '../castGates.js'
import { makeErrorEvent } from '../serverEvent.js'
import { TARGET_STATE_MISSING_MESSAGE } from './attackCommon.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'
import { executeCreatureMeleeSkill } from './meleeSkillCreature.js'
import { executePlayerMeleeSkill } from './meleeSkillPlayer.js'
import type { MeleeSkillCommand, PreparedSkill } from './skillExecCommon.js'

/**
 * 직업 전투 기술 사전 단계 핸들러(melee-attack-skills 스펙 §1.1.1·§3.3, D3·D12·D13, OQ8).
 *
 * `skill:melee{skill, target, ordinal?}`를 받아 공통 전처리(`now` 1회 → 라이브 → `composeCharacterFlags` 1회 → 방 →
 * 등록 전투상태) 뒤 `MELEE_SKILL_STEPS[skill]` 순서로 사전 단계를 실행하고, 모두 통과하면 실행 모듈에 넘긴다.
 *
 * ## 사전/실행 경계(OQ8)
 * 사전 단계(이 파일)는 **읽기만** 한다 — 거부되면 은신·투명·대기·적대·등록 전투상태가 그대로다(`register` 미호출).
 * 해제·재조립·대기 소모·실행 단계 무적 거부·적대 등록·굴림은 실행 모듈(`meleeSkillCreature.ts`, 사람은
 * `meleeSkillPlayer.ts`)이 원본 순서로 한다. 원본 순서는 기습 command7.c:352-427, 교란 command8.c:352-420, 맹공
 * :499-573, 차기 :1169-1238이며, 모두 이 구간이 해제·`ltime` 앞이다.
 *
 * ## 대상 해석
 * 방 몬스터를 먼저 `resolveRoomCreature`(공격자 flags로 가시성, 서수)로 해석한다 — 원본 `find_crt(first_mon)`에는
 * 질의 길이 검사가 없어 한 바이트 질의도 몬스터와 맞으면 해석한다(네 기술 공통). 근접 공격(`attack.ts`
 * `resolveAttackTarget`)과 같은 2단 해석이다(차이: 기술은 `instanceId` 지목이 없다, D14). 몬스터가 없으면 같은 방
 * 사람을 `resolveRoomPlayer`(공격자에게 투명한 사람 제외)로 해석하고, 자기·질의 2바이트 미만
 * (`MELEE_SKILL_PLAYER_QUERY_MIN_BYTES`)은 대상 없음이다(command7.c:375-381, command8.c:370-378·517-525, 차기
 * :1187-1195는 자기만). 사람이면 이 단계가 피해자 라이브·등록 전투상태를 **읽기만** 하고, 하나라도 없으면
 * `error{internal}`이다(진입 래퍼가 짝으로 등록하는 불변식 위반). `target`과 `pvp` 사이 단계(`fighting`)는 몬스터
 * 전용이라 피해자 조회 위치(`pvp` 대신 `target`)는 관측되지 않는다.
 *
 * ## 사람 대상 단계(D7·D8·OQ2)
 * - `pvp`: `checkPvpGate(…, SKILL_PVP_RULES[skill])` — 피해자 flags는 `composeCharacterFlags(victim.character, now)`
 *   (등록 상태 flags가 옛 값이어도 문서 기준, OQ8), 패거리는 `checkWar`(지금 전쟁을 넘긴다). 이어 플레이어 매혹:
 *   기습은 공격자 방향 `isPlayerCharmRefused`(command7.c:412), 교란·맹공·차기는 피해자 방향
 *   `isVictimCharmRefused`(command8.c:407·560·1225). 매혹 목록을 지우지 않는다.
 * - `charm2`(기습): 공격자 매혹 중 ∧ 공격자 `charmedPlayers`에 피해자(command7.c:424 `is_charm_crt(crt, ply)`).
 * - `fighting`·`munkil`은 원본처럼 몬스터에만 붙는다(:383·:418 `else if`).
 *
 * 반환:
 *   - 사전 단계 거부 → `error{rule_rejected, 원문}`(id 있으면 correlationId 반향). 대기는 `castWaitMessage`(`pleaseWaitMessage(올림 초)`).
 *   - 라이브 미등록 actor·방 미해석 → `error{internal}`.
 *   - 사람 대상의 피해자 라이브·등록 전투상태 미등록 → `error{internal}`.
 *   - 통과 → 실행 모듈의 반환(`meleeSkillCreature.ts`·`meleeSkillPlayer.ts` 머리 주석, 사람 사망 갈래는 undefined).
 *   - 다른 type → undefined(라우터는 `skill:melee`에만 연결한다).
 */

/** 사람 대상 — 사전 단계가 읽은 피해자 라이브 엔트리와 등록 전투상태(읽기만). */
interface PlayerTarget {
  readonly kind: 'player'
  readonly victimId: string
  readonly victim: LiveCharacter
  readonly victimState: PlayerCombatState
}

/** 해석된 대상. */
type MeleeSkillTarget =
  { readonly kind: 'creature'; readonly creature: CreatureInstance } | PlayerTarget

/** 사전 단계 진행 상태 — `target` 단계가 대상을 채운다(표에서 `target`은 대상 의존 단계보다 늘 앞이다). */
interface StepContext {
  readonly deps: AttackHandlerDeps
  readonly prepared: PreparedSkill
  target?: MeleeSkillTarget
}

/** 사전 단계 — 거부면 그 문구(또는 그대로 응답할 error 이벤트), 통과면 undefined. 읽기만 한다. */
type StepFn = (ctx: StepContext) => string | ServerEvent | undefined

/** 대상이 몬스터면 그 몬스터. */
const creatureOf = (ctx: StepContext): CreatureInstance | undefined =>
  ctx.target?.kind === 'creature' ? ctx.target.creature : undefined

/** 대상이 사람이면 그 사람. */
const playerOf = (ctx: StepContext): PlayerTarget | undefined =>
  ctx.target?.kind === 'player' ? ctx.target : undefined

/** 대상 해석 — 몬스터(길이 검사 없음) → 같은 방 사람(자기·짧은 질의 제외) → 피해자 조회. */
function resolveTarget(ctx: StepContext): string | ServerEvent | undefined {
  const { deps, prepared } = ctx
  const { room, command, flags, actor } = prepared
  const creature = deps.resolveRoomCreature(room, command.target, flags, command.ordinal)
  if (creature !== undefined) {
    ctx.target = { kind: 'creature', creature }
    return undefined
  }
  const viewer = { characterId: actor.characterId, flags }
  const victimId = deps.resolveRoomPlayer(room, command.target, viewer, command.ordinal)
  if (
    victimId === undefined ||
    victimId === actor.characterId ||
    eucKrByteLength(command.target) < MELEE_SKILL_PLAYER_QUERY_MIN_BYTES[command.skill]
  ) {
    return MELEE_SKILL_TEXT[command.skill].notFound
  }
  const victim = deps.liveRegistry.get(victimId)
  const victimState = deps.combatRegistry.get(victimId)
  if (victim === undefined || victimState === undefined) {
    return makeErrorEvent('internal', TARGET_STATE_MISSING_MESSAGE, command.id)
  }
  ctx.target = { kind: 'player', victimId, victim, victimState }
  return undefined
}

/** PvP 관문 → 플레이어 매혹 거부(command7.c:388-415, command8.c:381-411·534-563·1199-1229). */
function checkPlayerGates(ctx: StepContext): string | undefined {
  const player = playerOf(ctx)
  if (player === undefined) return undefined
  const { command, actor, live, flags, room, now, registered } = ctx.prepared
  const { victim, victimState } = player
  const gate = checkPvpGate(
    {
      attacker: { flags, level: live.character.level },
      defender: {
        flags: composeCharacterFlags(victim.character, now),
        level: victim.character.level,
      },
      room,
      checkWarResult: checkWar(
        live.character.family?.id ?? 0,
        victim.character.family?.id ?? 0,
        ctx.deps.familyWar?.atWarFor(actor.characterId, player.victimId),
      ),
    },
    SKILL_PVP_RULES[command.skill],
  )
  if (!gate.ok) return gate.reason
  const refused =
    command.skill === 'backstab'
      ? registered !== undefined && isPlayerCharmRefused(registered, victimState, now)
      : isVictimCharmRefused(victimState, actor.characterId, now)
  return refused ? MELEE_SKILL_TEXT[command.skill].playerCharmed(victim.character.name) : undefined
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
  pvp: checkPlayerGates,
  munkil: (ctx) => {
    const creature = creatureOf(ctx)
    if (creature === undefined || !F_ISSET(creature.flags, MUNKIL)) return undefined
    return MELEE_SKILL_TEXT[ctx.prepared.command.skill].unkillable(F_ISSET(creature.flags, MMALES))
  },
  // 매혹2 — 공격자 매혹 중(`charmedUntil >= now`, 0은 매혹 아님) ∧ 대상이 공격자 매혹 목록에 있음(:424-427).
  // 몬스터는 이름으로 `charmList`, 사람은 characterId로 `charmedPlayers`를 본다.
  charm2: (ctx) => {
    const { target } = ctx
    const { command, now, registered } = ctx.prepared
    if (target === undefined || registered === undefined) return undefined
    const { charmedUntil } = registered
    if (charmedUntil === 0 || charmedUntil < now) return undefined
    const [list, key, name] =
      target.kind === 'creature'
        ? [registered.charmList, target.creature.name, target.creature.name]
        : [registered.charmedPlayers, target.victimId, target.victim.character.name]
    return isCharmed(list, key) ? MELEE_SKILL_TEXT[command.skill].charm2?.(name) : undefined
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
    if (typeof message === 'string') return makeErrorEvent('rule_rejected', message, command.id)
    if (message !== undefined) return message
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
    const { target, prepared } = ctx
    // 네 기술 표 모두 `target` 단계를 가져 도달 불가 — 표가 바뀌어도 대상 없이 실행하지 않는 방어선이다.
    if (target === undefined) {
      return makeErrorEvent('rule_rejected', MELEE_SKILL_TEXT[command.skill].notFound, command.id)
    }
    if (target.kind === 'player') {
      const { victimId, victim } = target
      return executePlayerMeleeSkill(deps, { ...prepared, victimId, victim })
    }
    return executeCreatureMeleeSkill(deps, { ...prepared, creature: target.creature })
  }
}
