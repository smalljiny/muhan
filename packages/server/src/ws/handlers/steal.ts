import { StatIndex, bonusOf, effectiveStatsAt, type ClientCommand, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { resolveUnwornObject } from '../../items/carriedTargetResolver.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import {
  PEEK_STEAL_TEXT,
  STEAL_WAIT_SEC,
  canPeekOrSteal,
  resolveCreatureItem,
  stealChance,
  stealCreatureGate,
  stealPlayerGate,
  type StealChanceInput,
} from '../../world/peekSteal.js'
import type { ActorContext } from '../actorContext.js'
import { pleaseWaitMessage } from '../castGates.js'
import { unveiledLead, withLead } from '../invisibilityRelease.js'
import type { PeekStealHandlerDeps } from '../peekStealDeps.js'
import {
  isMaleTarget,
  resolveRoomTarget,
  targetFlagsOf,
  targetStatsOf,
  type RoomTarget,
} from './peekStealTarget.js'
import type { CommandHandler } from '../commandHandler.js'
import { makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'
import {
  commitStealFailure,
  commitStealFromCreature,
  commitStealFromPlayer,
  type StealCommitBase,
} from './stealCommit.js'

type StealCommand = Extract<ClientCommand, { type: 'world:steal' }>

/** 대상 해석 결과 — 대상과 그 flags(몬스터 `creature.flags`, 사람 합성 flags: 게이트 S13·확률 MUNSTL). */
interface ResolvedVictim {
  readonly target: RoomTarget
  readonly flags: string
}

/** 판정 공통 문맥 — 해제 뒤 엔트리와 그 flags, 응답 선두. */
interface StealContext {
  readonly deps: PeekStealHandlerDeps
  readonly command: StealCommand
  readonly base: StealCommitBase
  readonly flags: string
  readonly reject: (message: string) => HandlerResult
}

/**
 * (6) 대상(command6.c:772-785) — 몬스터 → 사람. 사람이 없거나 본인이거나 행위자가 실명이면 S8. 사람의 라이브
 * 엔트리가 없으면 `error{internal}`(대기는 이미 기록됐다).
 */
function resolveVictim(ctx: StealContext): ResolvedVictim | { readonly reply: HandlerResult } {
  const { deps, command, base, flags } = ctx
  const thiefId = base.thief.character._id
  const target = resolveRoomTarget(
    deps,
    base.room,
    { name: command.victim, ordinal: command.victimOrdinal },
    { characterId: thiefId, flags },
    (victimId) => victimId === thiefId || F_ISSET(flags, PBLIND),
  )
  if (target === 'notFound') return { reply: ctx.reject(PEEK_STEAL_TEXT.stealNotFound) }
  if (target === 'noLive') {
    const error = makeErrorEvent('internal', '대상 라이브 상태를 찾을 수 없습니다', command.id)
    return { reply: withLead(base.lead, error) }
  }
  return { target, flags: targetFlagsOf(deps, target) }
}

/** (7) 게이트(command6.c:787-814) — 몬스터는 MUNKIL·적 목록, 사람은 원본 고유 게이트(PS7). */
function gateReason(ctx: StealContext, victim: ResolvedVictim): string | undefined {
  const { thief, room } = ctx.base
  if (victim.target.kind === 'creature') {
    return stealCreatureGate(victim.target.creature, thief.character._id)
  }
  return stealPlayerGate({
    roomFlags: room.flags,
    actorFlags: ctx.flags,
    actorClass: thief.character.class,
    victimFlags: victim.flags,
  })
}

/** (10) 확률 굴림(command6.c:828-852) — 굴림 1회, `rng(1,100) <= chance`면 성공. */
function rollSucceeds(
  ctx: StealContext,
  victim: ResolvedVictim,
  item: StealChanceInput['item'],
  now: number,
): boolean {
  const { character } = ctx.base.thief
  const stats = targetStatsOf(victim.target)
  const chance = stealChance({
    actorClass: character.class,
    actorLevel: character.level,
    dexBonus: bonusOf(effectiveStatsAt(character, now)[StatIndex.dexterity]),
    victimClass: stats.class,
    victimLevel: stats.level,
    victimFlags: victim.flags,
    item,
  })
  return ctx.deps.rng(1, 100) <= chance
}

/**
 * (9) 물건(command6.c:819-826) → (10) 굴림 → 성공(:854-866)·실패(:868-880) 처리. 사람은 미착용 소지품
 * (`resolveUnwornObject`), 몬스터는 `resolveCreatureItem`(OHIDDN도 지목)으로 해석한다.
 */
function rollAndCommit(ctx: StealContext, victim: ResolvedVictim, now: number): HandlerResult {
  const { deps, command, base, flags } = ctx
  const { target } = victim
  const noItem = () => ctx.reject(PEEK_STEAL_TEXT.stealNoSuchItem(isMaleTarget(target)))
  const fail = (itemName: string) => commitStealFailure(deps, { ...base, victim: target, itemName })
  if (target.kind === 'creature') {
    const { creature } = target
    const item = resolveCreatureItem(creature, command.target, flags, command.ordinal)
    if (item === undefined) return noItem()
    if (!rollSucceeds(ctx, victim, item, now)) return fail(item.name)
    return commitStealFromCreature(deps, { ...base, creature, item })
  }
  const playerLive = target.live
  const object = resolveUnwornObject(
    playerLive.inventory,
    command.target,
    flags,
    command.ordinal,
  )?.instance
  if (object === undefined) return noItem()
  if (!rollSucceeds(ctx, victim, object, now)) return fail(object.name)
  return commitStealFromPlayer(deps, { ...base, victim: playerLive, object })
}

/**
 * `world:steal{target, ordinal?, victim, victimOrdinal?, id?}`를 원본 steal(command6.c:723-884)로 잇는 핸들러
 * 팩토리(기준 문서 서버 흐름(훔쳐)).
 *
 * ## 단계(원본 순서)
 *   0. `now` 1회, 라이브·방 해석(없으면 `error{internal}`, 부수효과 없음).
 *   1. 직업(:747-750) — 부수효과 없음(은신 유지·대기 미기록).
 *   2. 은신 해제(:752) — **대기 검사 전**이라 대기 거부여도 풀린다.
 *   3. 대기(:754-760) — 투명은 유지한다.
 *   4. 투명 해제(:762-767) — 활성 투명이었으면 이후 모든 응답(거부 포함) 앞에 `world:unveiled{cause:'skill'}`.
 *   5. 대기 기록(:769-770) — 이후 거부도 대기를 남긴다.
 *   6. 대상(:772-785) → 7. 게이트(:787-814) → 8. 실명(:815-818) → 9. 물건(:819-826) → 10. 굴림(:828-880).
 *
 * 해제 뒤 엔트리로 flags를 다시 합성한다. 사람 대상도 PvP 공용 게이트를 거치지 않는다(PS7). 성공·실패 처리는
 * `stealCommit.ts`가 맡는다.
 */
export function createStealHandler(deps: PeekStealHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    if (command.type !== 'world:steal') return undefined
    const rejectEvent = (message: string) => makeErrorEvent('rule_rejected', message, command.id)

    // (0) 시각 1회 → 라이브·방.
    const now = deps.now()
    const characterId = actor.characterId
    const scope = resolveLiveScope(deps, characterId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope

    // (1) 직업 → (2) 은신 해제 → (3) 대기.
    if (!canPeekOrSteal(live.character.class)) return rejectEvent(PEEK_STEAL_TEXT.stealClass)
    const unhidden = deps.releaseStealth(characterId) ?? live
    const wait = deps.stealCooldowns.remaining(characterId, now)
    if (wait > 0) return rejectEvent(pleaseWaitMessage(wait))

    // (4) 투명 해제 → (5) 대기 기록.
    const unveil = deps.releaseInvisibility(characterId, 'skill')
    const thief = unveil.live ?? unhidden
    const lead = unveiledLead({ characterId, name: thief.character.name }, 'skill', unveil.unveiled)
    deps.stealCooldowns.consume(characterId, now, STEAL_WAIT_SEC)

    const ctx: StealContext = {
      deps,
      command,
      base: { room, thief, lead, correlationId: command.id },
      flags: composeCharacterFlags(thief.character, now),
      reject: (message) => withLead(lead, rejectEvent(message)),
    }

    // (6) 대상 → (7) 게이트 → (8) 실명 → (9)·(10) 물건·굴림.
    const resolved = resolveVictim(ctx)
    if ('reply' in resolved) return resolved.reply
    const gate = gateReason(ctx, resolved)
    if (gate !== undefined) return ctx.reject(gate)
    if (F_ISSET(ctx.flags, PBLIND)) return ctx.reject(PEEK_STEAL_TEXT.stealBlind)
    return rollAndCommit(ctx, resolved, now)
  }
}
