import {
  resolveEffectiveHpMax,
  type ClientCommand,
  type CreatureInstance,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { SP_BOARD } from '../../board/boardGates.js'
import { composeCharacterFlags } from '../../character/flags.js'
import {
  computeConsider,
  computeMonsterWound,
  computePlayerWound,
  isMirrorName,
  monsterGlow,
  playerGlow,
} from '../../info/lookCreature.js'
import { judgeLookItem, type LookItemInput } from '../../info/lookItem.js'
import { LOOK_MESSAGES } from '../../info/lookMessages.js'
import { resolveCarriedObject, wornInSlotOrder } from '../../items/carriedTargetResolver.js'
import { isMarried } from '../../marriage/marriageRules.js'
import { hasFlag, XCLOSD } from '../../world/door.js'
import { findExit } from '../../world/findExit.js'
import { F_ISSET, MMALES, PBLIND, PINVIS, PKNOWA } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { isInvisibleTo } from '../../world/occupantVisibility.js'
import { RONFML, RONMAR } from '../../world/roomFlags.js'
import { resolveRoomItem } from '../../world/roomTargetResolvers.js'
import { projectRoomView } from '../../world/roomView.js'
import type { InfoHandlerDeps } from '../infoDeps.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedFor } from '../observerBroadcast.js'
import type { RecipientEventBuilder } from '../roomBroadcast.js'
import { startBoardListing } from './board.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'
import { emittedDescription } from '../../character/titleDescription.js'

/**
 * 봐(look) — 원본 `look`(command2.c:34-273)의 판정 순서를 그대로 잇는다(스펙 §1.1·§3.1·§3.3).
 *
 * ## 판정 순서(첫 일치에서 멈춘다)
 *   ① 인자 없음 → 현재 방을 가 본 방으로 기록(보일 때만, ③의 엿보기는 기록하지 않는다) → 현재 방 뷰
 *      (`projectRoomView`, 실명·어둠은 투영기의 시야 게이트가 가린다).
 *   ② P-flag 1회 합성(`composeCharacterFlags`) → 실명(PBLIND)이면 거부.
 *   ③ 출구(`findExit`) → 닫힘·대상 방 없음/현재 방·RONMAR/RONFML 거부, 아니면 대상 방 뷰.
 *   ④ 소지품(`resolveCarriedObject`, 미착용 → 착용) → 방 바닥(`resolveRoomItem`) → 아이템 판정(`judgeLookItem`).
 *   ⑤ 인자가 정확히 `나`면 자신, 아니면 방 몬스터(`deps.resolveRoomCreature`).
 *   ⑥ 방 사람(`deps.resolveRoomPlayer` → 라이브 조회).
 *   ⑦ 거부("그런 건 보이지 않습니다.").
 *
 * 생물 결과(⑤·⑥) 뒤에만 같은 방 다른 점유자에게 `info:observed`를 보낸다(원본 `broadcast_rom`, 스펙 Goal 6).
 * 투명한 대상 사람의 이름은 감지 못 하는 수신자에게 가린다(`target: null`).
 * 방·아이템 결과와 거부에는 보내지 않는다. 거부는 `error{rule_rejected, LOOK_MESSAGES 원문}`이고 명령 `id`를
 * 반향한다.
 *
 * `infoCommand.ts`를 import하지 않는다(순환 방지) — 장면 타입은 같은 모양을 여기서 따로 선언한다.
 */

type LookCommand = Extract<ClientCommand, { type: 'info:query'; action: 'look' }>
type LookResult = Extract<ServerEvent, { type: 'info:result'; action: 'look' }>
type CreatureResult = Extract<LookResult, { kind: 'creature' }>
type EquipmentLine = CreatureResult['equipment'][number]

/** 라이브·방 해석을 통과한 명령 장면 — `infoCommand.ts`의 `InfoScene`과 같은 모양이다. */
export interface LookScene {
  readonly deps: InfoHandlerDeps
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly now: number
}

/** 판정 단계가 공유하는 관찰자 문맥 — 장면에 합성 P-flag와 명령을 더한다. */
interface LookContext extends LookScene {
  readonly command: LookCommand
  readonly flags: string
}

// 원본 `strcmp(cmnd->str[1], "나")`(command2.c:162).
const SELF_TARGET = '나'
// 원본 `gender == MALE`(사람 갈래) — 포트 `Character.gender` 1이 남성이다.
const MALE_GENDER = 1

/** `info:query{action:'look'}`를 원본 판정 순서로 처리한다. */
export function runLook(scene: LookScene, command: LookCommand): HandlerResult {
  if (command.target === '') {
    // 결과보다 먼저다 — 방금 불을 켠 방도 이 결과에서 아는 방이다.
    scene.deps.recordExploredRoom?.(scene.room, scene.live.character._id)
    return roomResult(scene, scene.room)
  }
  const flags = composeCharacterFlags(scene.live.character, scene.now)
  if (F_ISSET(flags, PBLIND)) return ruleRejected(LOOK_MESSAGES.blind, command.id)
  const ctx: LookContext = { ...scene, command, flags }
  return lookExit(ctx) ?? lookItem(ctx) ?? lookCreature(ctx) ?? notFound(ctx)
}

// ── 방 ───────────────────────────────────────────────────────────────────────

/** 관찰자 기준 방 뷰 결과(원본 `display_rom`). */
function roomResult(scene: LookScene, room: RoomNode): LookResult {
  const { deps } = scene
  const view = projectRoomView(room, deps, scene.live.character._id)
  return { type: 'info:result', action: 'look', kind: 'room', view }
}

/** ③ 출구 엿보기(command2.c:61-86). 출구가 맞지 않으면 `undefined`(다음 단계로). */
function lookExit(ctx: LookContext): HandlerResult | undefined {
  const { command, room } = ctx
  const exit = findExit(room, command.target, command.ordinal ?? 1, ctx.flags)
  if (exit === undefined) return undefined
  if (hasFlag(exit.flags, XCLOSD)) return ruleRejected(LOOK_MESSAGES.exitClosed, command.id)
  const target = ctx.deps.resolveRoomById(exit.targetRoomId)
  if (target === undefined || target.roomId === room.roomId) {
    return ruleRejected(LOOK_MESSAGES.noMap, command.id)
  }
  if (hasFlag(target.flags, RONMAR) || hasFlag(target.flags, RONFML)) {
    return ruleRejected(LOOK_MESSAGES.roomUnseeable, command.id)
  }
  return roomResult(ctx, target)
}

// ── 아이템 ───────────────────────────────────────────────────────────────────

/**
 * ④ 소지품(미착용 → 착용) → 방 바닥 아이템(command2.c:88-158). 없으면 `undefined`.
 * 게시판 물건이면 게시판 deps가 있을 때 목록 경로 결과(`[]` 또는 거부)를 돌려준다(command2.c:110-114).
 */
function lookItem(ctx: LookContext): HandlerResult | undefined {
  const { command } = ctx
  const carried = resolveCarriedObject(
    ctx.live.inventory,
    command.target,
    ctx.flags,
    command.ordinal,
  )
  const item: (LookItemInput & { readonly name: string; readonly special: number }) | undefined =
    carried?.instance ?? resolveRoomItem(ctx.room, command.target, ctx.flags, command.ordinal)
  if (item === undefined) return undefined
  const { board } = ctx.deps
  if (item.special === SP_BOARD && board !== undefined) {
    const scene = { characterId: ctx.live.character._id, room: ctx.room }
    return startBoardListing(board, scene, item, command.id)
  }
  const judgement = judgeLookItem(item, ctx.flags)
  return {
    type: 'info:result',
    action: 'look',
    kind: 'item',
    name: item.name,
    ...judgement,
    contents: judgement.contents === null ? null : [...judgement.contents],
  }
}

// ── 생물 ─────────────────────────────────────────────────────────────────────

/** ⑤·⑥ 자신 → 방 몬스터 → 방 사람. 결과가 있으면 관찰 통지를 보낸다. 없으면 `undefined`. */
function lookCreature(ctx: LookContext): LookResult | undefined {
  const found = resolveCreatureResult(ctx)
  if (found === undefined) return undefined
  notifyLookObservers(ctx, found)
  return found.result
}

/** 생물 결과와, 대상이 사람이면 그 characterId(관찰 통지의 수신자별 이름 가림에 쓴다). */
interface CreatureFound {
  readonly result: CreatureResult
  readonly targetPlayerId?: string
}

function resolveCreatureResult(ctx: LookContext): CreatureFound | undefined {
  const { command, deps } = ctx
  if (command.target === SELF_TARGET) return { result: selfResult(ctx) }
  const creature = deps.resolveRoomCreature(ctx.room, command.target, ctx.flags, command.ordinal)
  if (creature !== undefined) return { result: monsterResult(ctx, creature) }
  const observer = { characterId: ctx.live.character._id, flags: ctx.flags }
  const playerId = deps.resolveRoomPlayer(ctx.room, command.target, observer, command.ordinal)
  const player = playerId === undefined ? undefined : deps.liveRegistry.get(playerId)
  if (player === undefined) return undefined
  return { result: playerResult(ctx, player), targetPlayerId: player.character._id }
}

/** 몬스터 갈래(command2.c:178-226). 몬스터는 포트에 착용 슬롯이 없어 장비가 비어 있다. */
function monsterResult(ctx: LookContext, creature: CreatureInstance): CreatureResult {
  const observer = ctx.live.character
  return {
    type: 'info:result',
    action: 'look',
    kind: 'creature',
    subject: 'monster',
    name: creature.name,
    mirror: isMirrorName(creature.name, observer.name),
    male: F_ISSET(creature.flags, MMALES),
    description: creature.description ?? '',
    glow: monsterGlow(creature.alignment ?? 0, F_ISSET(ctx.flags, PKNOWA)),
    wound: computeMonsterWound(creature.hpcur, creature.hpmax),
    angry: creature.enemies.includes(observer._id),
    fighting: fightingOf(ctx, creature.enemies[0]),
    consider: computeConsider(observer.level, creature.level),
    equipment: [],
  }
}

/** 몬스터의 첫 적(command2.c:219-225) — 관찰자면 `{you}`, 이름이 해석되면 `{name}`, 아니면 null. */
function fightingOf(ctx: LookContext, firstEnemy: string | undefined): CreatureResult['fighting'] {
  if (firstEnemy === undefined) return null
  if (firstEnemy === ctx.live.character._id) return { you: true }
  const name = ctx.deps.resolveCharacterName(firstEnemy)
  return name === undefined || name === '' ? null : { name }
}

/**
 * 자신(`나`) 갈래 — 몬스터 규칙에 본인 값을 넣는다(command2.c:162-226). 부상의 최대 체력은 잠력격발을 반영한
 * 유효 최대치다 — 스탯 통지·재생과 같은 시계로 읽는다(계획 P4).
 */
function selfResult(ctx: LookContext): CreatureResult {
  const { character, inventory } = ctx.live
  return {
    type: 'info:result',
    action: 'look',
    kind: 'creature',
    subject: 'self',
    name: character.name,
    mirror: true,
    male: character.gender === MALE_GENDER,
    description: emittedDescription(character),
    glow: monsterGlow(character.alignment, F_ISSET(ctx.flags, PKNOWA)),
    wound: computeMonsterWound(character.hpCurrent, resolveEffectiveHpMax(character, ctx.now)),
    angry: false,
    fighting: null,
    consider: 0,
    equipment: equipmentOf(inventory),
    ...spouseOf(character),
  }
}

/** 사람 갈래(command2.c:228-266). 사람 묘사는 저장값을 송출 정규화해 싣는다(title-description-commands). */
function playerResult(ctx: LookContext, target: LiveCharacter): CreatureResult {
  const { character, inventory } = target
  return {
    type: 'info:result',
    action: 'look',
    kind: 'creature',
    subject: 'player',
    name: character.name,
    mirror: false,
    male: character.gender === MALE_GENDER,
    description: emittedDescription(character),
    glow: playerGlow(character.alignment, F_ISSET(ctx.flags, PKNOWA)),
    wound: computePlayerWound(character.hpCurrent, resolveEffectiveHpMax(character, ctx.now)),
    angry: false,
    fighting: null,
    consider: null,
    equipment: equipmentOf(inventory),
    ...spouseOf(character),
  }
}

/** 기혼자의 배우자 이름(command2.c:178·240). 미혼이면 키를 싣지 않는다. */
function spouseOf(character: LiveCharacter['character']): Pick<CreatureResult, 'spouse'> {
  return isMarried(character) ? { spouse: character.spouseName } : {}
}

/** 착용품을 슬롯 오름차순으로(원본 `equip_list`의 `ready[]` 순서). */
function equipmentOf(inventory: readonly ObjectInstance[]): EquipmentLine[] {
  return wornInSlotOrder(inventory).map(({ slot, name }) => ({ slot, name }))
}

// ── 관찰 통지 ────────────────────────────────────────────────────────────────

/**
 * 생물 관찰 통지 — 본인을 뺀 같은 방 점유자에게 `info:observed{actor, mirror, target}`(command2.c:171·176·239
 * `broadcast_rom`). 거울이면 `mirror: true`·`target: null`이다. `merchantObservers.ts` 선례.
 *
 * - 투명(PINVIS) 행위자는 감지(PDINVI) 못 하는 관찰자에게 보내지 않는다(`actorObservedFor`, #259).
 * - 대상이 사람이고 그 수신자에게 투명(`isInvisibleTo`)하면 `target: null`로 이름을 가린다 — 원본 `%M`(crt_str,
 *   misc.c:138-140)이 PDINVI 없는 수신자에게 "누군가"를 찍는 동작이다. 몬스터 대상은 가리지 않는다.
 * - 행위자 이름이 해석되지 않으면(`undefined`·빈 문자열) 생략한다.
 * - 전송을 격리한다 — 던져도 로그만 남기고 본인 결과를 막지 않는다.
 */
function notifyLookObservers(ctx: LookContext, found: CreatureFound): void {
  const { deps, room } = ctx
  const actorId = ctx.live.character._id
  const fields = { actorId, roomId: room.roomId, step: 'infoObserved' }
  isolateCall(safeLogError(deps.logger), fields, '봐 관찰자 통지 전송 실패', () => {
    const actor = deps.resolveCharacterName(actorId)
    if (actor === undefined || actor === '') return
    const { result, targetPlayerId } = found
    const event: ServerEvent = {
      type: 'info:observed',
      actor,
      mirror: result.mirror,
      target: result.mirror ? null : result.name,
    }
    deps.sendToRoom(room, observedFor(deps, event, actorId, targetPlayerId), new Set([actorId]))
  })
}

/**
 * 수신자별 관찰 통지 — 대상 사람이 투명하지 않으면 행위자 투명 필터(`actorObservedFor`)만 건다. 투명하면
 * 수신자마다 행위자를 못 보면 생략, 대상을 못 보면 `target: null`로 가린 이벤트를 돌려준다. 대상 flags는 1회 읽는다.
 */
function observedFor(
  deps: InfoHandlerDeps,
  event: Extract<ServerEvent, { type: 'info:observed' }>,
  actorId: string,
  targetPlayerId: string | undefined,
): ServerEvent | RecipientEventBuilder {
  const targetFlags = targetPlayerId === undefined ? '' : deps.resolveActorFlags(targetPlayerId)
  if (targetPlayerId === undefined || !F_ISSET(targetFlags, PINVIS)) {
    return actorObservedFor(deps.resolveActorFlags, event, actorId)
  }
  const actorFlags = deps.resolveActorFlags(actorId)
  const masked = { ...event, target: null }
  return (observerId) => {
    const observerFlags = deps.resolveActorFlags(observerId)
    if (isInvisibleTo(actorFlags, observerFlags, actorId, observerId)) return undefined
    return isInvisibleTo(targetFlags, observerFlags, targetPlayerId, observerId) ? masked : event
  }
}

// ── 거부 ─────────────────────────────────────────────────────────────────────

/** ⑦ 어느 단계에도 맞지 않음(command2.c:270). */
function notFound(ctx: LookContext): HandlerResult {
  return ruleRejected(LOOK_MESSAGES.notFound, ctx.command.id)
}
